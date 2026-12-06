import { createHash } from "node:crypto";

export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const getPublicAuthConfig = (env = process.env) => {
  const configuredUrl = env.SUPABASE_URL?.trim() ?? "";
  const url = URL.canParse(configuredUrl) ? new URL(configuredUrl) : null;
  const safeUrl = url && ["https:", "http:"].includes(url.protocol) &&
    !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  let safeKey = publishableKey?.startsWith("sb_publishable_");
  if (publishableKey?.startsWith("eyJ")) {
    try {
      safeKey = JSON.parse(Buffer.from(publishableKey.split(".")[1], "base64url").toString()).role === "anon";
    } catch { safeKey = false; }
  }
  if (!safeUrl || !safeKey) throw new AuthError(503, "로그인 설정을 확인해 주세요. 관리자에게 문의해 주세요.");
  return { url: url.origin, publishableKey };
};

// Verified sessions are reused briefly so each API call does not wait on a Supabase round-trip.
// Only provider-verified Google identities are stored, keyed by a token hash (never the token itself).
// The allowlist is re-checked on every request, so removing an email takes effect immediately.
// A signed-out or revoked token can keep working for at most AUTH_CACHE_TTL_MS.
export const AUTH_CACHE_TTL_MS = 60_000;

const tokenExpiresAt = (token) => {
  try {
    const exp = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).exp;
    return Number.isFinite(exp) ? exp * 1000 : null;
  } catch { return null; }
};

export const createAuthCache = ({ ttl = AUTH_CACHE_TTL_MS, limit = 200, now = Date.now } = {}) => {
  const entries = new Map();
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= now()) { entries.delete(key); return null; }
      return entry.user;
    },
    set(key, user, token) {
      const expiresAt = Math.min(now() + ttl, tokenExpiresAt(token) ?? Infinity);
      if (expiresAt <= now()) return;
      entries.delete(key);
      entries.set(key, { user, expiresAt });
      while (entries.size > limit) entries.delete(entries.keys().next().value);
    },
    clear() { entries.clear(); }
  };
};

export const sharedAuthCache = createAuthCache();

const cacheKey = (url, token) => createHash("sha256").update(`${url}
${token}`).digest("hex");

export const requireGoogleUser = async (request, env = process.env, fetchUser = fetch, cache = fetchUser === fetch ? sharedAuthCache : null) => {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "")?.[1];
  if (!token) throw new AuthError(401, "구글 로그인이 필요합니다.");
  const allowedEmails = new Set((env.AUTH_ALLOWED_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));
  if (!allowedEmails.size) throw new AuthError(503, "로그인 허용 계정이 설정되지 않았습니다. 관리자에게 문의해 주세요.");
  const { url, publishableKey } = getPublicAuthConfig(env);
  const key = cache && cacheKey(url, token);
  const cached = cache?.get(key);
  if (cached) {
    if (!allowedEmails.has(cached.email?.toLowerCase())) throw new AuthError(403, "사용 권한이 없는 계정입니다. 승인된 구글 계정으로 로그인해 주세요.");
    return { ...cached };
  }
  let response;
  try {
    response = await fetchUser(`${url}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw new AuthError(503, "로그인 확인에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  if (response.status >= 500 || response.status === 429) throw new AuthError(503, "로그인 확인이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.");
  if (!response.ok) throw new AuthError(401, "로그인이 만료되었습니다. 다시 로그인해 주세요.");
  const user = await response.json();
  if (!user.id || !user.email_confirmed_at || user.app_metadata?.provider !== "google" ||
      !user.identities?.some((identity) => identity.provider === "google")) {
    throw new AuthError(403, "확인된 구글 계정으로 로그인해 주세요.");
  }
  const verified = { id: user.id, email: user.email, name: user.user_metadata?.full_name || user.email };
  cache?.set(key, verified, token);
  if (!allowedEmails.has(user.email?.toLowerCase())) throw new AuthError(403, "사용 권한이 없는 계정입니다. 승인된 구글 계정으로 로그인해 주세요.");
  return verified;
};

export const handleAuthRequest = async (request, response, sendJson) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/api/auth/config" && request.method === "GET") {
    sendJson(response, 200, getPublicAuthConfig());
    return { handled: true };
  }
  const user = await requireGoogleUser(request);
  if (path === "/api/auth/me" && request.method === "GET") {
    sendJson(response, 200, user);
    return { handled: true, user };
  }
  return { handled: false, user };
};
