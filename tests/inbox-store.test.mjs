import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { buildDigest } from '../server/inbox-digest.mjs';

const userA = { id: 'google-a', email: 'a@example.com', name: '센터장' };

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  return { db, store, a: await store.members(userA, ['a@example.com']) };
}
const item = (over = {}) => ({ kind: 'mail', sourceKey: 'mail:1', label: '금천구청', sender: '"금천구청" <a@geumcheon.go.kr>', subject: '서류 제출 안내',
  bodyText: '본문', linkUrl: null, receivedAt: '2026-12-10T01:00:00.000Z', attachments: [], ...over });
const memo = (a, over = {}) => ({ title: '제출', dueDate: '2026-12-20', dueKind: 'deadline', assigneeId: a.assignees[0].id, ...over });

test('senders are lowercased and validated', async t => {
  const { store } = await setup(t);
  const s = await store.saveInboxSender({ pattern: '@GeumCheon.go.kr', label: '금천구청' });
  assert.equal(s.pattern, '@geumcheon.go.kr');
  await assert.rejects(store.saveInboxSender({ pattern: 'geumcheon', label: 'x' }), { status: 400 });
  await assert.rejects(store.saveInboxSender({ pattern: 'a@b.kr', label: '' }), { status: 400 });
  assert.equal((await store.inboxSenders()).length, 1);
  await store.deleteInboxSender(s.id);
  assert.equal((await store.inboxSenders()).length, 0);
});

test('same sourceKey is saved once', async t => {
  const { store } = await setup(t);
  assert.deepEqual(await store.saveCollected([item(), item()]), { saved: 1 });
  assert.deepEqual(await store.saveCollected([item()]), { saved: 0 });
  assert.equal((await store.inboxList({ status: 'all' })).length, 1);
});

test('schedule creates linked post-its, adds more, and shows the source label', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item({ attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', size: 3, content: Buffer.from('abc'), skippedReason: null }] })]);
  const [listed] = await store.inboxList({ status: 'unreviewed' });
  assert.equal(listed.attachmentCount, 1);
  assert.equal(listed.version, 1);
  await assert.rejects(store.reviewInboxItem(listed.id, { version: 1, decision: 'schedule', memos: [] }, a), { status: 400 });
  const done = await store.reviewInboxItem(listed.id, { version: 1, decision: 'schedule', memos: [memo(a), memo(a, { title: '회신' })] }, a);
  assert.equal(done.status, 'scheduled');
  assert.equal(done.version, 2);
  assert.equal(done.memos.length, 2);
  const board = (await store.quickMemos(false, null, null, a.me.id)).items;
  assert.equal(board.length, 2);
  assert(board.every(m => m.inboxItemId === listed.id && m.sourceLabel === '금천구청' && m.category === 'unclassified'));
  const more = await store.reviewInboxItem(listed.id, { version: 2, decision: 'schedule', memos: [memo(a, { title: '추가' })] }, a);
  assert.equal(more.memos.length, 3);
  assert.equal((await store.inboxList({ status: 'scheduled' }))[0].memos.length, 3);
  await assert.rejects(store.reviewInboxItem(listed.id, { version: 3, decision: 'schedule', memos: [memo(a, { assigneeId: 'x' })] }, a), { status: 400 });
  assert.equal((await store.inboxItem(listed.id)).attachments[0].filename, 'a.pdf');
  assert.equal('content' in (await store.inboxItem(listed.id)).attachments[0], false);
  assert.equal((await store.inboxAttachment((await store.inboxItem(listed.id)).attachments[0].id)).content.toString(), 'abc');
});

test('none, reopen, stale version', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item()]);
  const id = (await store.inboxList({ status: 'all' }))[0].id;
  await assert.rejects(store.reviewInboxItem(id, { version: 9, decision: 'none' }, a), { status: 409 });
  await assert.rejects(store.reviewInboxItem(id, { version: 1, decision: 'reopen' }, a), { status: 409 });
  const none = await store.reviewInboxItem(id, { version: 1, decision: 'none' }, a);
  assert.equal(none.status, 'no_deadline');
  assert.equal(none.reviewedBy, a.me.id);
  await assert.rejects(store.reviewInboxItem(id, { version: 2, decision: 'none' }, a), { status: 409 });
  assert.equal((await store.reviewInboxItem(id, { version: 2, decision: 'reopen' }, a)).status, 'unreviewed');
  await store.reviewInboxItem(id, { version: 3, decision: 'schedule', memos: [memo(a)] }, a);
  await assert.rejects(store.reviewInboxItem(id, { version: 4, decision: 'reopen' }, a), { status: 409 });
  await assert.rejects(store.reviewInboxItem('nope', { version: 1, decision: 'none' }, a), { status: 404 });
});

test('oversize attachment has no content (404)', async t => {
  const { store } = await setup(t);
  await store.saveCollected([item({ attachments: [{ filename: 'big.zip', mimeType: 'application/zip', size: 20_000_000, content: null, skippedReason: 'too_large' }] })]);
  const id = (await store.inboxList({ status: 'all' }))[0].id;
  const att = (await store.inboxItem(id)).attachments[0];
  assert.equal(att.skippedReason, 'too_large');
  await assert.rejects(store.inboxAttachment(att.id), { status: 404 });
});

test('inboxSummary reports failures until a later success', async t => {
  const { store } = await setup(t);
  await store.saveCollected([item()]);
  assert.deepEqual(await store.inboxSummary(), { unreviewed: 1, dismissed: 0, failures: [] });
  await store.recordInboxRun('mail', { ok: false, error: '설정 안 됨' });
  const failed = await store.inboxSummary();
  assert.equal(failed.failures.length, 1);
  assert.equal(failed.failures[0].source, 'mail');
  assert.equal(failed.failures[0].error, '설정 안 됨');
  await store.recordInboxRun('mail', { ok: true, cursor: '5' });
  assert.equal((await store.inboxSummary()).failures.length, 0);
  assert.equal((await store.inboxRun('mail')).cursor, '5');
  assert.equal((await store.inboxRun('notices')).cursor, null);
});

test('digestData buckets open dated memos and lists unreviewed oldest first', async t => {
  const { store, a } = await setup(t);
  for (const [title, dueDate] of [['지난', '2026-12-10'], ['오늘', '2026-12-15'], ['사흘', '2026-12-18'], ['이레', '2026-12-22'], ['먼', '2027-02-01'], ['도장', '2026-12-16']]) {
    await store.createQuickMemo({ title, dueDate, requestId: crypto.randomUUID() }, a);
  }
  const stamp = (await store.quickMemos(false, null, null, a.me.id)).items.find(m => m.title === '도장');
  await store.closeQuickMemo(stamp.id, { assigneeId: a.assignees[0].id }, a, false);
  await store.saveCollected([item({ sourceKey: 'k2', receivedAt: '2026-12-12T00:00:00.000Z' }), item({ sourceKey: 'k1', receivedAt: '2026-12-11T00:00:00.000Z' })]);
  const d = await store.digestData('2026-12-15');
  assert.deepEqual([d.overdue, d.today, d.d3, d.d7].map(l => l.map(m => m.title)), [['지난'], ['오늘'], ['사흘'], ['이레']]);
  assert.deepEqual(d.unreviewed.map(i => i.receivedAt), ['2026-12-11T00:00:00.000Z', '2026-12-12T00:00:00.000Z']);
  assert.deepEqual(d.failures, []);
});

test('a job whose last success is older than 36 hours shows as a failure even with no failure recorded', async t => {
  const { db, store } = await setup(t);
  const now = new Date('2026-12-15T00:00:00.000Z');
  await store.recordInboxRun('mail', { ok: true, cursor: '1:5' });
  await store.recordInboxRun('notices', { ok: true, cursor: '{}' });
  db.prepare('UPDATE inbox_runs SET last_success_at=? WHERE source=?').run('2026-12-13T11:59:00.000Z', 'mail');
  db.prepare('UPDATE inbox_runs SET last_success_at=? WHERE source=?').run('2026-12-13T12:01:00.000Z', 'notices');
  const summary = await store.inboxSummary(now);
  assert.deepEqual(summary.failures, [{ source: 'mail', lastFailureAt: null, lastSuccessAt: '2026-12-13T11:59:00.000Z', error: '마지막 성공 후 36시간이 지났습니다.' }]);
  const digest = await store.digestData('2026-12-15', now);
  assert.deepEqual(digest.failures.map(f => [f.source, f.error]), [['mail', '마지막 성공 후 36시간이 지났습니다.']]);
  // a recorded failure keeps its own message; a job that never ran is not stale
  await store.recordInboxRun('notices', { ok: false, error: '접속 실패' });
  db.prepare('UPDATE inbox_runs SET last_success_at=? WHERE source=?').run('2026-12-10T00:00:00.000Z', 'notices');
  const later = await store.inboxSummary(now);
  assert.deepEqual(later.failures.map(f => [f.source, f.error]), [['mail', '마지막 성공 후 36시간이 지났습니다.'], ['notices', '접속 실패']]);
  assert.ok(!later.failures.some(f => f.source === 'digest'));
});

test('deleting the last linked post-it puts the item back to unreviewed; a stamped one keeps it scheduled', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item(), item({ sourceKey: 'mail:2', subject: '두 번째' })]);
  const [second, first] = await store.inboxList({ status: 'unreviewed' });
  const done = await store.reviewInboxItem(first.id, { version: 1, decision: 'schedule', memos: [memo(a), memo(a, { title: '회신' })] }, a);
  await store.deleteQuickMemo(done.memos[0].id, a);
  assert.equal((await store.inboxItem(first.id)).status, 'scheduled');
  assert.equal((await store.inboxItem(first.id)).version, 2);
  await store.deleteQuickMemo(done.memos[1].id, a);
  const back = await store.inboxItem(first.id);
  assert.equal(back.status, 'unreviewed');
  assert.equal(back.version, 3);
  assert.equal(back.memos.length, 0);
  assert.equal((await store.inboxSummary()).unreviewed, 2);
  // deleting again is a no-op and does not bump the version
  await store.deleteQuickMemo(done.memos[1].id, a);
  assert.equal((await store.inboxItem(first.id)).version, 3);
  // a stamped (closed) memo still counts as live, so deleting the other one keeps the item scheduled
  const other = await store.reviewInboxItem(second.id, { version: 1, decision: 'schedule', memos: [memo(a, { title: '도장' }), memo(a, { title: '지울 것' })] }, a);
  await store.closeQuickMemo(other.memos[0].id, { assigneeId: a.assignees[0].id }, a, false);
  await store.deleteQuickMemo(other.memos[1].id, a);
  assert.equal((await store.inboxItem(second.id)).status, 'scheduled');
});

test('digest shows 시행일 post-its only up to their date and never as 지난 마감', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item()]);
  const [listed] = await store.inboxList({ status: 'unreviewed' });
  await store.reviewInboxItem(listed.id, { version: 1, decision: 'schedule', memos: [
    memo(a, { title: '지난 시행', dueDate: '2026-12-10', dueKind: 'effective' }),
    memo(a, { title: '오늘 시행', dueDate: '2026-12-15', dueKind: 'effective' }),
    memo(a, { title: '곧 시행', dueDate: '2026-12-17', dueKind: 'effective' }),
    memo(a, { title: '지난 마감', dueDate: '2026-12-10' })] }, a);
  const d = await store.digestData('2026-12-15');
  assert.deepEqual([d.overdue, d.today, d.d3, d.d7].map(l => l.map(m => m.title)), [['지난 마감'], ['오늘 시행'], ['곧 시행'], []]);
  const digest = buildDigest(d, '2026-12-15');
  assert.match(digest.text, /오늘 시행 · 시행 12\/15/);
  assert.doesNotMatch(digest.text, /지난 시행/);
  // after its date a 시행일 post-it no longer appears or counts
  const later = await store.digestData('2026-12-18');
  assert.deepEqual([later.overdue, later.today, later.d3, later.d7].map(l => l.map(m => m.title)), [['지난 마감'], [], [], []]);
  assert.equal(buildDigest(later, '2026-12-18').subject, '[미소] 미확인 0 · 마감 D-3 0 · 오늘 마감 0');
});
