import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { workError } from './work-tasks.mjs';

// Login details caregivers share for online mandatory training sites.
// Stored encrypted (AES-256-GCM, key from TRAINING_CREDENTIAL_KEY). Reading them needs an unlock
// token issued after the viewing password (TRAINING_UNLOCK_PASSWORD) is entered once per session.
export const UNLOCK_TTL_MS = 8 * 60 * 60 * 1000;

function credentialKey(env = process.env) {
  const raw = env.TRAINING_CREDENTIAL_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw workError(500, '교육 계정 암호화 키 설정을 확인해 주세요.');
  return key;
}
export const credentialsConfigured = (env = process.env) => Boolean(env.TRAINING_CREDENTIAL_KEY?.trim() && env.TRAINING_UNLOCK_PASSWORD);

export function encryptCredential(value, env = process.env) {
  const key = credentialKey(env);
  if (!key) throw workError(503, '교육 계정 보관 설정이 없습니다. 관리자에게 TRAINING_CREDENTIAL_KEY 설정을 요청해 주세요.');
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decryptCredential(text, env = process.env) {
  const key = credentialKey(env);
  if (!key) throw workError(503, '교육 계정 보관 설정이 없습니다.');
  const [version, iv, tag, data] = String(text).split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw workError(500, '보관된 교육 계정 형식을 확인할 수 없습니다.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
  } catch {
    throw workError(500, '교육 계정을 복호화하지 못했습니다. 암호화 키가 바뀌었는지 확인해 주세요.');
  }
}

const digest = value => createHash('sha256').update(String(value), 'utf8').digest();
export function unlockPasswordMatches(input, env = process.env) {
  const expected = env.TRAINING_UNLOCK_PASSWORD;
  if (!expected) throw workError(503, '교육 계정 열람 비밀번호가 설정되지 않았습니다.');
  return typeof input === 'string' && timingSafeEqual(digest(input), digest(expected));
}

const signer = env => createHmac('sha256', credentialKey(env) ?? Buffer.alloc(0)).update('training-unlock');
function signature(userId, expiresAt, env) {
  return createHmac('sha256', signer(env).digest()).update(`${userId}.${expiresAt}`).digest('base64url');
}
export function issueUnlockToken(userId, env = process.env, now = Date.now()) {
  const expiresAt = now + UNLOCK_TTL_MS;
  return { token: `${expiresAt}.${signature(userId, expiresAt, env)}`, expiresAt: new Date(expiresAt).toISOString() };
}
export function verifyUnlockToken(token, userId, env = process.env, now = Date.now()) {
  const [time, sig] = String(token ?? '').split('.');
  const expiresAt = Number(time);
  if (!sig || !Number.isFinite(expiresAt) || expiresAt < now) return false;
  const expected = Buffer.from(signature(userId, expiresAt, env)), actual = Buffer.from(sig);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
