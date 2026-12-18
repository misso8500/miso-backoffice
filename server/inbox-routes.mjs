import { timingSafeEqual } from 'node:crypto';
import { readWorkBody, workError } from './work-tasks.mjs';
import { collectMail, createNaverImapClient } from './inbox-mail.mjs';
import { collectNotices, noticeSources } from './inbox-notices.mjs';
import { sendDigest, createNaverSmtpTransport } from './inbox-digest.mjs';
import { addPortalAttachment, fillPortalDetail, importPortalNotices } from './inbox-portal.mjs';

// SVG and anything scriptable must never render on the app origin, so the allowlist is exact.
const inlineTypes = /^(application\/pdf|image\/(png|jpeg|gif|webp|bmp))$/i;

// 메일 연동 상태 for the screen: which parts are set up, never the secrets themselves.
// The shared account shows only its first three characters and the domain (mis***@naver.com).
export function maskAccount(user) {
  const value = (user ?? '').trim();
  if (!value) return '';
  const [name, domain = 'naver.com'] = value.split('@');
  return `${name.slice(0, 3)}${name.length > 3 ? '***' : ''}@${domain}`;
}
export function connectionOf(env, senderCount) {
  return {
    mail: { configured: Boolean(env.NAVER_MAIL_USER?.trim() && env.NAVER_MAIL_PASSWORD), account: maskAccount(env.NAVER_MAIL_USER) },
    appUrl: Boolean(env.MISO_APP_URL?.trim()), cron: Boolean(env.CRON_SECRET), senders: senderCount,
  };
}
export const sourcesInfo = noticeSources.map(({ key, name, label, listUrl }) => ({ key, name, label, url: listUrl }));

// Production adapters are built lazily so a missing environment only fails the run that needs it.
const mailClientOf = (deps, env) => deps.mailClient ?? createNaverImapClient(env);
const transportOf = (deps, env) => deps.transport ?? createNaverSmtpTransport(env);

async function runMail(store, deps, env) {
  return collectMail({ store, client: mailClientOf(deps, env) });
}
async function runNotices(store, deps) {
  return collectNotices({ store, ...(deps.fetchText ? { fetchText: deps.fetchText } : {}) });
}
async function runDigest(store, deps, env) {
  return sendDigest({ store, transport: transportOf(deps, env), appUrl: env.MISO_APP_URL ?? '' });
}

export function attachmentHeaders({ filename, mimeType, content }, inline) {
  const type = String(mimeType || '').trim().toLowerCase();
  const safe = inlineTypes.test(type);
  const showInline = inline && safe;
  return {
    'Content-Type': safe ? type : 'application/octet-stream',
    'Content-Length': content.length,
    'Content-Disposition': `${showInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename ?? 'attachment').replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    // Chromium's PDF viewer does not load inside a CSP-sandboxed document, so inline PDFs get a sandbox-free policy.
    'Content-Security-Policy': showInline && type === 'application/pdf' ? "default-src 'none'; frame-ancestors 'self'" : "sandbox; default-src 'none'"
  };
}

export async function handleInboxRequest(path, request, response, sendJson, store, current, deps = {}, env = process.env) {
  if (path !== '/api/work/inbox' && !path.startsWith('/api/work/inbox/')) return false;
  const method = request.method;
  const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
  const rest = path.slice('/api/work/inbox'.length);
  const bad = () => workError(405, '지원하지 않는 요청입니다.');

  if (rest === '') {
    if (method !== 'GET') throw bad();
    sendJson(response, 200, await store.inboxList({ status: query.get('status') ?? undefined, label: query.get('label') || undefined }));
    return true;
  }
  if (rest === '/summary') {
    if (method !== 'GET') throw bad();
    const [summary, mail, notices, digest] = await Promise.all(['summary', 'mail', 'notices', 'digest'].map(key => key === 'summary' ? store.inboxSummary() : store.inboxRun(key)));
    const senders = await store.inboxSenders();
    sendJson(response, 200, { ...summary, lastSuccessAt: { mail: mail.lastSuccessAt, notices: notices.lastSuccessAt, digest: digest.lastSuccessAt },
      connection: connectionOf(env, senders.length), sources: sourcesInfo });
    return true;
  }
  if (rest === '/collect') {
    if (method !== 'POST') throw bad();
    const mail = await runMail(store, deps, env);
    const notices = await runNotices(store, deps);
    sendJson(response, 200, { mail, notices });
    return true;
  }
  if (rest === '/portal') {
    if (method !== 'POST') throw bad();
    sendJson(response, 200, await importPortalNotices(store, await readWorkBody(request, 200000)));
    return true;
  }
  if (rest === '/portal/detail') {
    if (method !== 'POST') throw bad();
    sendJson(response, 200, await fillPortalDetail(store, await readWorkBody(request, 400000)));
    return true;
  }
  if (rest === '/portal/attachment') {
    if (method !== 'POST') throw bad();
    sendJson(response, 200, await addPortalAttachment(store, request, query));
    return true;
  }
  if (rest === '/senders') {
    if (method === 'GET') sendJson(response, 200, await store.inboxSenders());
    else if (method === 'POST') sendJson(response, 201, await store.saveInboxSender(await readWorkBody(request, 4096)));
    else throw bad();
    return true;
  }
  const sender = /^\/senders\/([^/]+)$/.exec(rest);
  if (sender) {
    if (method !== 'DELETE') throw bad();
    sendJson(response, 200, await store.deleteInboxSender(decodeURIComponent(sender[1])));
    return true;
  }
  if (rest === '/dismiss' || rest === '/restore') {
    if (method !== 'POST') throw bad();
    const body = await readWorkBody(request, 40000);
    sendJson(response, 200, rest === '/dismiss' ? await store.dismissInboxItems(body, current) : await store.restoreInboxItems(body, current));
    return true;
  }
  if (rest === '/filters') {
    if (method === 'GET') sendJson(response, 200, await store.inboxFilters());
    else if (method === 'POST') sendJson(response, 201, await store.saveInboxFilter(await readWorkBody(request, 4096)));
    else throw bad();
    return true;
  }
  const filter = /^\/filters\/([^/]+)$/.exec(rest);
  if (filter) {
    if (method !== 'DELETE') throw bad();
    sendJson(response, 200, await store.deleteInboxFilter(decodeURIComponent(filter[1])));
    return true;
  }
  const attachment = /^\/attachments\/([^/]+)$/.exec(rest);
  if (attachment) {
    if (method !== 'GET') throw bad();
    const file = await store.inboxAttachment(decodeURIComponent(attachment[1]));
    response.writeHead(200, attachmentHeaders(file, query.get('inline') === '1'));
    response.end(file.content);
    return true;
  }
  const review = /^\/([^/]+)\/review$/.exec(rest);
  if (review) {
    if (method !== 'POST') throw bad();
    sendJson(response, 200, await store.reviewInboxItem(decodeURIComponent(review[1]), await readWorkBody(request, 20000), current));
    return true;
  }
  const item = /^\/([^/]+)$/.exec(rest);
  if (item) {
    if (method !== 'GET') throw bad();
    sendJson(response, 200, await store.inboxItem(decodeURIComponent(item[1])));
    return true;
  }
  throw workError(404, '업무 API를 찾을 수 없습니다.');
}

const secretMatches = (header, secret) => {
  if (!secret) return false;
  const given = Buffer.from(String(header ?? '')), wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
};

export async function handleInboxCron(request, response, sendJson, { store, env = process.env, deps = {} }) {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const job = /^\/api\/cron\/inbox-(mail|notices|digest)$/.exec(path)?.[1];
  if (!job) return false;
  if (request.method !== 'GET' || !secretMatches(request.headers?.authorization, env.CRON_SECRET)) {
    sendJson(response, 401, { error: '인증이 필요합니다.' });
    return true;
  }
  const result = job === 'mail' ? await runMail(store, deps, env) : job === 'notices' ? await runNotices(store, deps) : await runDigest(store, deps, env);
  sendJson(response, 200, { job, result });
  return true;
}
