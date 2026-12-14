import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { handleWorkTasks } from '../server/work-tasks.mjs';
import { connectionOf, handleInboxCron, maskAccount, sourcesInfo } from '../server/inbox-routes.mjs';

const user = { id: 'google-a', email: 'a@example.com', name: '센터장' };
const outsider = { id: 'google-x', email: 'x@example.com' };

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const prev = process.env.AUTH_ALLOWED_EMAILS;
  process.env.AUTH_ALLOWED_EMAILS = 'a@example.com';
  t.after(() => { if (prev === undefined) delete process.env.AUTH_ALLOWED_EMAILS; else process.env.AUTH_ALLOWED_EMAILS = prev; });
  return createSqliteWorkStore(db, () => true);
}
const req = (method, url, body, headers = {}) => ({ method, url, headers, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); } });
function res() {
  const r = { status: 0, headers: {}, body: null, raw: null,
    writeHead(s, h = {}) { r.status = s; r.headers = h; }, end(b) { r.raw = b; } };
  return r;
}
const sendJson = (r, status, payload) => { r.status = status; r.body = payload; };
const call = async (store, method, url, body, who = user, deps) => {
  const r = res();
  assert.equal(await handleWorkTasks(req(method, url, body), r, sendJson, store, who, deps), true);
  return r;
};
const item = (over = {}) => ({ kind: 'mail', sourceKey: 'mail:1', label: '금천구청', sender: 'a@geumcheon.go.kr', subject: '서류 안내', bodyText: '본문', linkUrl: null, receivedAt: '2026-12-10T01:00:00.000Z', attachments: [], ...over });

test('inbox routes require login and an allowed account', async t => {
  const store = await setup(t);
  assert.equal((await call(store, 'GET', '/api/work/inbox', undefined, null)).status, 401);
  assert.equal((await call(store, 'GET', '/api/work/inbox', undefined, outsider)).status, 403);
});

test('list, summary, item, review and attachment download', async t => {
  const store = await setup(t);
  await store.saveCollected([item({ attachments: [
    { filename: '안내 (1).pdf', mimeType: 'application/pdf', size: 3, content: Buffer.from('pdf') },
    { filename: 'a.html', mimeType: 'text/html', size: 3, content: Buffer.from('<b>') },
    { filename: 'x.svg', mimeType: 'image/svg+xml', size: 3, content: Buffer.from('<svg>') },
    { filename: 'p.png', mimeType: 'IMAGE/PNG', size: 3, content: Buffer.from('png') }] })]);
  const list = await call(store, 'GET', '/api/work/inbox?status=unreviewed');
  assert.equal(list.status, 200); assert.equal(list.body.length, 1);
  const id = list.body[0].id;
  const summary = await call(store, 'GET', '/api/work/inbox/summary');
  assert.equal(summary.body.unreviewed, 1);
  assert.deepEqual(Object.keys(summary.body.lastSuccessAt), ['mail', 'notices', 'digest']);
  assert.equal(typeof summary.body.connection.mail.configured, 'boolean');
  assert.equal(summary.body.sources.length, 2);
  const detail = await call(store, 'GET', `/api/work/inbox/${id}`);
  assert.equal(detail.body.attachments.length, 4);
  const pdf = detail.body.attachments.find(a => a.filename.endsWith('.pdf')), html = detail.body.attachments.find(a => a.filename.endsWith('.html'));
  const svg = detail.body.attachments.find(a => a.filename.endsWith('.svg')), png = detail.body.attachments.find(a => a.filename.endsWith('.png'));
  const svgInline = await call(store, 'GET', `/api/work/inbox/attachments/${svg.id}?inline=1`);
  assert.match(svgInline.headers['Content-Disposition'], /^attachment;/); assert.equal(svgInline.headers['Content-Type'], 'application/octet-stream');
  const pngInline = await call(store, 'GET', `/api/work/inbox/attachments/${png.id}?inline=1`);
  assert.match(pngInline.headers['Content-Disposition'], /^inline;/); assert.equal(pngInline.headers['Content-Type'], 'image/png');
  assert.equal(pngInline.headers['Content-Security-Policy'], "sandbox; default-src 'none'");
  const download = await call(store, 'GET', `/api/work/inbox/attachments/${pdf.id}`);
  assert.equal(download.status, 200);
  assert.equal(download.headers['Content-Disposition'], `attachment; filename*=UTF-8''${encodeURIComponent('안내 (1).pdf').replace(/[()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
  assert.equal(download.headers['Cache-Control'], 'private, no-store'); assert.equal(download.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(download.raw.toString(), 'pdf');
  const pdfInline = await call(store, 'GET', `/api/work/inbox/attachments/${pdf.id}?inline=1`);
  assert.match(pdfInline.headers['Content-Disposition'], /^inline;/);
  assert.doesNotMatch(pdfInline.headers['Content-Security-Policy'], /sandbox/); assert.match(pdfInline.headers['Content-Security-Policy'], /frame-ancestors 'self'/);
  assert.match(download.headers['Content-Security-Policy'], /sandbox/);
  assert.match(svgInline.headers['Content-Security-Policy'], /sandbox/);
  const htmlInline = await call(store, 'GET', `/api/work/inbox/attachments/${html.id}?inline=1`);
  assert.match(htmlInline.headers['Content-Disposition'], /^attachment;/); assert.equal(htmlInline.headers['Content-Type'], 'application/octet-stream');
  const reviewed = await call(store, 'POST', `/api/work/inbox/${id}/review`, { decision: 'none', version: 1 });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
  assert.equal((await call(store, 'GET', '/api/work/inbox')).body.length, 0);
});

test('senders: invalid pattern is 400, add and delete work', async t => {
  const store = await setup(t);
  assert.equal((await call(store, 'POST', '/api/work/inbox/senders', { pattern: 'geumcheon', label: 'x' })).status, 400);
  const added = await call(store, 'POST', '/api/work/inbox/senders', { pattern: '@geumcheon.go.kr', label: '금천구청' });
  assert.equal(added.status, 201);
  assert.equal((await call(store, 'GET', '/api/work/inbox/senders')).body.length, 1);
  assert.equal((await call(store, 'DELETE', `/api/work/inbox/senders/${added.body.id}`)).status, 200);
  assert.equal((await call(store, 'GET', '/api/work/inbox/senders')).body.length, 0);
});

test('collect runs mail then notices with injected adapters', async t => {
  const store = await setup(t);
  const calls = [];
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const deps = { mailClient: { async fetchSince() { calls.push('mail'); return { messages: [], cursor: '1', remaining: 0 }; } },
    fetchText: async () => { calls.push('notices'); return ''; } };
  const r = await call(store, 'POST', '/api/work/inbox/collect', {}, user, deps);
  assert.equal(r.status, 200); assert.deepEqual(Object.keys(r.body), ['mail', 'notices']);
  assert.equal(calls[0], 'mail'); assert(calls.includes('notices'));
});

test('cron rejects wrong, missing and empty secrets; accepts the right one and runs only its job', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  await store.saveCollected([item()]);
  const ran = { mail: 0, notices: 0, digest: 0 };
  const deps = { transport: { async send() { ran.digest++; } }, mailClient: { async fetchSince() { ran.mail++; return { messages: [], cursor: null, remaining: 0 }; } }, fetchText: async () => { ran.notices++; return ''; } };
  const run = async (method, url, authorization, secret) => {
    const r = res();
    const handled = await handleInboxCron(req(method, url, undefined, authorization ? { authorization } : {}), r, sendJson, { store, env: { CRON_SECRET: secret }, deps });
    return { handled, status: r.status, body: r.body };
  };
  for (const job of ['mail', 'notices', 'digest']) {
    const url = `/api/cron/inbox-${job}`;
    assert.equal((await run('GET', url, 'Bearer wrong', 's3cret')).status, 401);
    assert.equal((await run('GET', url, 'Bearer s3cret-longer', 's3cret')).status, 401);
    assert.equal((await run('GET', url, undefined, 's3cret')).status, 401);
    assert.equal((await run('GET', url, 'Bearer ', '')).status, 401);
    assert.equal((await run('GET', url, 'Bearer undefined', undefined)).status, 401);
    assert.equal((await run('POST', url, 'Bearer s3cret', 's3cret')).status, 401);
    assert.deepEqual(ran, { mail: 0, notices: 0, digest: 0 }, 'rejected requests must not run anything');
    assert.equal((await run('GET', url, 'Bearer s3cret', 's3cret')).status, 200);
    assert.equal(ran[job] > 0, true, `${job} must run`);
    for (const other of Object.keys(ran).filter(k => k !== job)) assert.equal(ran[other], 0, `${other} must not run for ${job}`);
    for (const k of Object.keys(ran)) ran[k] = 0;
  }
  assert.equal((await run('GET', '/api/work/inbox', 'Bearer s3cret', 's3cret')).handled, false);
});

test('summary tells the screen what is connected, never the secrets', () => {
  assert.equal(maskAccount('misso8500@naver.com'), 'mis***@naver.com');
  assert.equal(maskAccount('misso8500'), 'mis***@naver.com');
  assert.equal(maskAccount('ab'), 'ab@naver.com');
  assert.equal(maskAccount(''), '');
  const off = connectionOf({}, 0);
  assert.deepEqual(off, { mail: { configured: false, account: '' }, appUrl: false, cron: false, senders: 0 });
  const on = connectionOf({ NAVER_MAIL_USER: 'misso8500@naver.com', NAVER_MAIL_PASSWORD: 'app-pass-1234', MISO_APP_URL: 'https://x', CRON_SECRET: 's' }, 3);
  assert.deepEqual(on, { mail: { configured: true, account: 'mis***@naver.com' }, appUrl: true, cron: true, senders: 3 });
  assert.ok(!JSON.stringify(on).includes('app-pass-1234') && !JSON.stringify(on).includes('misso8500'));
  assert.equal(connectionOf({ NAVER_MAIL_USER: 'a@naver.com' }, 0).mail.configured, false, 'a password is needed too');
  assert.deepEqual(sourcesInfo.map(source => source.name), ['노인장기요양보험 공지사항', '공단 법령 고시 개정']);
  assert.ok(sourcesInfo.every(source => /^https:\/\//.test(source.url) && !('parse' in source)));
});

test('dismissed list, batch dismiss with a rule, restore, filters and summary', async t => {
  const store = await setup(t);
  await store.saveCollected([item({ sourceKey: 'ad', subject: '(광고) 특가' }), item({ sourceKey: 'a', subject: '안내 1', receivedAt: '2026-12-11T01:00:00.000Z' }),
    item({ sourceKey: 'b', subject: '안내 2' })]);
  const all = await call(store, 'GET', '/api/work/inbox?status=all');
  assert.deepEqual(all.body.map(i => i.sourceKey), ['a', 'b'], '전체 leaves out dismissed items');
  const dismissed = await call(store, 'GET', '/api/work/inbox?status=dismissed');
  assert.equal(dismissed.status, 200);
  assert.deepEqual([dismissed.body[0].dismissedReason, dismissed.body[0].dismissedRule, dismissed.body[0].dismissedRuleId], ['rule', '제목에 "(광고)"', 'filter-ad']);
  assert.equal((await call(store, 'GET', '/api/work/inbox/summary')).body.dismissed, 1);
  assert.equal((await call(store, 'GET', `/api/work/inbox/${dismissed.body[0].id}`)).body.dismissedRuleActive, true);
  const blocked = await call(store, 'POST', `/api/work/inbox/${dismissed.body[0].id}/review`, { decision: 'none', version: 1 });
  assert.deepEqual([blocked.status, blocked.body.error], [409, '먼저 미확인으로 되돌려 주세요.']);

  const refs = all.body.map(i => ({ id: i.id, version: i.version }));
  assert.equal((await call(store, 'POST', '/api/work/inbox/dismiss', { items: [] })).status, 400);
  assert.equal((await call(store, 'POST', '/api/work/inbox/dismiss', { items: [refs[0], { ...refs[1], version: 5 }] })).status, 409);
  assert.equal((await call(store, 'GET', '/api/work/inbox?status=unreviewed')).body.length, 2, 'a conflict cancels all');
  assert.equal((await call(store, 'GET', '/api/work/inbox/dismiss')).status, 405);
  const done = await call(store, 'POST', '/api/work/inbox/dismiss', { items: refs, rule: { field: 'sender', pattern: '@geumcheon.go.kr' } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.dismissed, 2);
  assert.equal(done.body.rule.pattern, '@geumcheon.go.kr');
  const manual = (await call(store, 'GET', '/api/work/inbox?status=dismissed')).body.find(i => i.sourceKey === 'a');
  assert.deepEqual([manual.dismissedReason, manual.reviewedByName, manual.version], ['manual', '센터장', 2]);

  assert.equal((await call(store, 'POST', '/api/work/inbox/restore', { items: [{ id: manual.id, version: 1 }] })).status, 409);
  const restored = await call(store, 'POST', '/api/work/inbox/restore', { items: [{ id: manual.id, version: 2 }] });
  assert.deepEqual([restored.status, restored.body], [200, { restored: 1 }]);
  assert.equal((await call(store, 'GET', '/api/work/inbox/summary')).body.unreviewed, 1);

  const filters = await call(store, 'GET', '/api/work/inbox/filters');
  assert.deepEqual(filters.body.map(f => f.pattern), ['(광고)', '@geumcheon.go.kr']);
  assert.equal((await call(store, 'POST', '/api/work/inbox/filters', { field: 'subject', pattern: '(광고)' })).status, 409);
  assert.equal((await call(store, 'POST', '/api/work/inbox/filters', { field: 'sender', pattern: 'nope' })).status, 400);
  const added = await call(store, 'POST', '/api/work/inbox/filters', { field: 'subject', pattern: '세미나 안내' });
  assert.equal(added.status, 201);
  assert.equal((await call(store, 'DELETE', `/api/work/inbox/filters/${added.body.id}`)).status, 200);
  assert.equal((await call(store, 'DELETE', `/api/work/inbox/filters/${added.body.id}`)).status, 200, 'already deleted is fine');
  assert.equal((await call(store, 'PUT', `/api/work/inbox/filters/${added.body.id}`)).status, 405);
  assert.equal((await call(store, 'GET', '/api/work/inbox/filters')).body.length, 2);
  assert.equal((await call(store, 'GET', '/api/work/inbox?status=nope')).status, 400);
});
