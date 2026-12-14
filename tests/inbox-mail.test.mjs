import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { collectMail, createNaverImapClient, parseMail, senderMatches } from '../server/inbox-mail.mjs';

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  return createSqliteWorkStore(db, () => true);
}
const mail = ({ id = '<m1@x>', from = '"금천구청" <kim@geumcheon.go.kr>', subject = 'hello', attachments = [] } = {}) => {
  const boundary = 'bb';
  const parts = [`--${boundary}`, 'Content-Type: text/plain; charset=utf-8', '', '본문입니다', ...attachments.flatMap(a => [`--${boundary}`,
    `Content-Type: ${a.type ?? 'application/octet-stream'}${a.name ? `; name="${a.name}"` : ''}`,
    `Content-Disposition: attachment${a.name ? `; filename="${a.name}"` : ''}`, 'Content-Transfer-Encoding: base64', '', a.content.toString('base64')]), `--${boundary}--`, ''];
  return Buffer.from([`From: ${from}`, 'To: c@naver.com', `Subject: ${subject}`, ...(id ? [`Message-ID: ${id}`] : []), 'Date: Mon, 14 Dec 2026 09:00:00 +0900',
    'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '', ...parts].join('\r\n'));
};
const fakeClient = (batches, calls = []) => ({ async fetchSince(cursor, sinceDate, limit) {
  calls.push({ cursor, sinceDate, limit });
  const next = batches.shift();
  if (next instanceof Error) throw next;
  return next;
} });
const NOW = new Date('2026-12-14T00:00:00.000Z');

test('senderMatches handles display names, case, subdomains', () => {
  const senders = [{ pattern: '@geumcheon.go.kr', label: '금천구청' }, { pattern: 'exact@공단.kr'.replace('공단', 'nhis'), label: '공단' }];
  const addr = '"금천구청" <Kim@Geumcheon.go.kr>';
  assert.deepEqual(senderMatches(addr, senders), { label: '금천구청' });
  assert.deepEqual(senderMatches('x@mail.geumcheon.go.kr', senders), { label: '금천구청' });
  assert.equal(senderMatches('x@notgeumcheon.go.kr', senders), null);
  assert.deepEqual(senderMatches('Exact@NHIS.kr', senders), { label: '공단' });
  assert.equal(senderMatches('other@nhis.kr', senders), null);
});

test('parseMail decodes EUC-KR subject, body and attachment filename', async () => {
  const parsed = await parseMail(readFileSync(new URL('./fixtures/inbox-euckr.eml', import.meta.url)));
  assert.equal(parsed.subject, '서류 제출 안내');
  assert.match(parsed.text, /12월 20일/);
  assert.equal(parsed.attachments[0].filename, '신청서.pdf');
  assert.equal(parsed.messageId, '<euckr-1@geumcheon.go.kr>');
  assert.match(parsed.from, /Geumcheon/i);
});

test('collectMail saves only registered senders, once, with size limit and defaults', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const big = Buffer.alloc(15 * 1024 * 1024 + 1);
  const calls = [];
  const raws = [
    mail({ id: '<a@x>', attachments: [{ name: 'big.bin', content: big }, { content: Buffer.from('hi') }] }),
    mail({ id: '<a@x>' }),
    mail({ id: '<b@x>', from: 'spam@evil.com' }),
    mail({ id: null, subject: '메시지 아이디 없음' }),
    Buffer.from('')
  ];
  const batch = { messages: raws.map((raw, i) => ({ uid: i + 1, raw })), cursor: '1:5', remaining: true };
  const client = fakeClient([batch], calls);
  const result = await collectMail({ store, client, now: NOW });
  assert.deepEqual(result, { saved: 2, remaining: true });
  assert.equal(calls[0].cursor, null);
  assert.equal(calls[0].limit, 30);
  assert.equal(calls[0].sinceDate.toISOString(), '2026-11-30T00:00:00.000Z');
  const list = await store.inboxList({ status: 'all' });
  assert.equal(list.length, 2);
  assert(list.every(i => i.label === '금천구청' && i.kind === 'mail'));
  const full = await store.inboxItem(list.find(i => i.attachmentCount === 2).id);
  const bigFile = full.attachments.find(a => a.filename === 'big.bin');
  assert.equal(bigFile.skippedReason, 'too_large');
  assert.equal(bigFile.hasContent, false);
  const nameless = full.attachments.find(a => a.filename === '첨부파일');
  assert.equal(nameless.mimeType, 'application/octet-stream');
  assert.equal(nameless.hasContent, true);
  const run = await store.inboxRun('mail');
  assert.equal(run.cursor, '1:5');
  assert(run.lastSuccessAt);
  // repeat run with same mail saves nothing and next call receives the cursor
  const again = await collectMail({ store, client: fakeClient([{ messages: [{ uid: 1, raw: raws[1] }], cursor: '1:6', remaining: false }], calls), now: NOW });
  assert.deepEqual(again, { saved: 0, remaining: false });
  assert.equal(calls[1].cursor, '1:5');
});

test('collectMail without senders saves nothing and records success', async t => {
  const store = await setup(t);
  const client = fakeClient([{ messages: [{ uid: 1, raw: mail() }], cursor: '1:1', remaining: false }]);
  assert.deepEqual(await collectMail({ store, client, now: NOW }), { saved: 0, remaining: false });
  assert.equal((await store.inboxList({ status: 'all' })).length, 0);
  assert(((await store.inboxRun('mail')).lastSuccessAt));
});

test('collectMail records failure without throwing', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const result = await collectMail({ store, client: fakeClient([new Error('접속 실패')]), now: NOW });
  assert.equal(result.saved, 0);
  const run = await store.inboxRun('mail');
  assert.equal(run.lastError, '접속 실패');
  assert(run.lastFailureAt);
});

test('naver client reports missing settings', async () => {
  await assert.rejects(createNaverImapClient({}).fetchSince(null, NOW, 30), { message: '네이버 메일 접속 정보가 설정되지 않았습니다.' });
});

test('collectMail saves a placeholder when a mail cannot be parsed', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const parse = async raw => { if (raw.toString() === 'bad') throw new Error('broken'); return parseMail(raw); };
  const batch = { messages: [{ uid: 7, raw: Buffer.from('bad') }, { uid: 8, raw: mail({ id: '<ok@x>' }) }], cursor: '99:8', remaining: false, uidValidity: '99' };
  assert.deepEqual(await collectMail({ store, client: fakeClient([batch, batch]), now: NOW, parse }), { saved: 2, remaining: false });
  const list = await store.inboxList({ status: 'unreviewed' });
  const placeholder = list.find(i => i.label === '확인 필요');
  assert.equal(placeholder.sourceKey, 'mail:uid:99:7');
  assert.equal(placeholder.subject, '(읽지 못한 메일)');
  assert.equal(placeholder.attachmentCount, 0);
  assert.deepEqual(await collectMail({ store, client: fakeClient([batch]), now: NOW, parse }), { saved: 0, remaining: false });
});

test('a display name holding a registered address does not pass the sender check', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const spoof = mail({ id: '<spoof@x>', from: '"<x@geumcheon.go.kr>" <a@evil.com>' });
  assert.equal((await parseMail(spoof)).fromAddress, 'a@evil.com');
  const batch = { messages: [{ uid: 1, raw: spoof }], cursor: '1:1', remaining: false };
  assert.deepEqual(await collectMail({ store, client: fakeClient([batch]), now: NOW }), { saved: 0, remaining: false });
  const genuine = { messages: [{ uid: 2, raw: mail({ id: '<real@x>' }) }], cursor: '1:2', remaining: false };
  assert.deepEqual(await collectMail({ store, client: fakeClient([genuine]), now: NOW }), { saved: 1, remaining: false });
});

const env = { NAVER_MAIL_USER: 'center@naver.com', NAVER_MAIL_PASSWORD: 'pw' };
const fakeImap = ({ uids, from, uidNext, onDownload = () => {} }) => {
  const log = { locks: [], envelopeRanges: [], downloads: [] };
  const imap = {
    mailbox: null,
    on() {}, async connect() {}, async logout() {},
    async getMailboxLock(path, options) { log.locks.push({ path, options }); imap.mailbox = { uidValidity: 7n, uidNext }; return { release() {} }; },
    async search(query) { log.search = query; return uids; },
    async fetchAll(range, query) {
      log.envelopeRanges.push({ range, query });
      return range.map(uid => ({ uid, envelope: { from: [{ name: '', address: from[uid] }] } }));
    },
    async fetchOne(uid, query) { log.downloads.push(uid); assert.deepEqual(query, { source: true }); onDownload(uid); return { uid, source: Buffer.from(`raw-${uid}`) }; }
  };
  return { imap, log };
};
const registered = address => /@geumcheon\.go\.kr$/.test(address);
const from5 = { 1: 'a@geumcheon.go.kr', 2: 'ad@shop.com', 3: 'b@geumcheon.go.kr', 4: 'news@letter.com', 5: 'c@geumcheon.go.kr', 6: 'ad@shop.com' };

test('naver client reads envelopes first and downloads only registered senders, the limit counting matches only', async () => {
  const { imap, log } = fakeImap({ uids: [1, 2, 3, 4, 5, 6], from: from5, uidNext: 7 });
  const client = createNaverImapClient(env, { createImap: () => imap });
  const first = await client.fetchSince(null, NOW, 2, { accept: registered });
  assert.deepEqual(log.locks, [{ path: 'INBOX', options: { readOnly: true } }]);
  assert.deepEqual(log.envelopeRanges.map(r => r.range), [[1, 2, 3, 4, 5, 6]]);
  assert.equal(log.envelopeRanges[0].query.envelope, true);
  assert.deepEqual(log.downloads, [1, 3]);
  assert.deepEqual(first.messages.map(m => m.uid), [1, 3]);
  assert.equal(first.remaining, true);
  assert.equal(first.cursor, '7:4', 'non-matching uid 4 before the next match is passed over');
  const { imap: next, log: nextLog } = fakeImap({ uids: [5, 6], from: from5, uidNext: 7 });
  const second = await createNaverImapClient(env, { createImap: () => next }).fetchSince(first.cursor, NOW, 2, { accept: registered });
  assert.deepEqual(nextLog.downloads, [5]);
  assert.equal(second.remaining, false);
  assert.equal(second.cursor, '7:6', 'trailing non-matching mail advances the cursor');
});

test('naver client stops starting downloads once the time budget is spent and saves where it stopped', async () => {
  let now = 1000;
  const { imap, log } = fakeImap({ uids: [1, 2, 3, 5], from: from5, uidNext: 6, onDownload: () => { now += 30_000; } });
  const client = createNaverImapClient(env, { createImap: () => imap, clock: () => now });
  const result = await client.fetchSince(null, NOW, 30, { accept: registered, deadline: 1000 + 40_000 });
  assert.deepEqual(log.downloads, [1, 3]);
  assert.deepEqual(result.messages.map(m => m.uid), [1, 3]);
  assert.equal(result.remaining, true);
  assert.equal(result.cursor, '7:4');
});

test('collectMail hands the client its sender check and a 40-second budget, and records the run', async t => {
  const store = await setup(t);
  await store.saveInboxSender({ pattern: '@geumcheon.go.kr', label: '금천구청' });
  const calls = [];
  const client = { async fetchSince(cursor, sinceDate, limit, options) { calls.push(options); return { messages: [], cursor: '7:9', remaining: true }; } };
  assert.deepEqual(await collectMail({ store, client, now: NOW, clock: () => 5000 }), { saved: 0, remaining: true });
  assert.equal(calls[0].accept('kim@geumcheon.go.kr'), true);
  assert.equal(calls[0].accept('spam@evil.com'), false);
  assert.equal(calls[0].deadline, 45_000);
  assert.equal((await store.inboxRun('mail')).cursor, '7:9');
});
