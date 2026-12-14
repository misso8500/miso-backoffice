import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';

const userA = { id: 'google-a', email: 'a@example.com', name: '센터장' };
const emails = ['a@example.com'];

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  return { db, store, a: await store.members(userA, emails) };
}
const lastMonth = () => {
  const [year, month] = seoulToday().split('-').map(Number);
  return new Date(Date.UTC(year, month - 2, 15)).toISOString();
};

test('due date is validated', async t => {
  const { store, a } = await setup(t);
  const base = () => ({ title: '서류 제출', requestId: randomUUID() });
  assert.throws(() => store.createQuickMemo({ ...base(), dueDate: '2026-02-30' }, a), { status: 400 });
  assert.throws(() => store.createQuickMemo({ ...base(), assigneeId: 'invented' }, a), { status: 400 });
  const memo = await store.createQuickMemo({ ...base(), dueDate: '2026-12-20', assigneeId: a.assignees[0].id }, a);
  assert.equal(memo.dueDate, '2026-12-20');
  assert.equal(memo.dueKind, 'deadline');
  assert.equal(memo.assigneeId, a.assignees[0].id);
  assert.equal(memo.inboxItemId, null);
  const plain = await store.createQuickMemo(base(), a);
  assert.deepEqual([plain.dueDate, plain.dueKind, plain.assigneeId], [null, null, null]);
});

test('open due memo carries into this month', async t => {
  const { db, store, a } = await setup(t);
  const due = await store.createQuickMemo({ title: '마감 있음', requestId: randomUUID(), dueDate: '2026-12-20' }, a);
  const plain = await store.createQuickMemo({ title: '마감 없음', requestId: randomUUID() }, a);
  db.prepare('UPDATE work_quick_memos SET created_at=?').run(lastMonth());
  const month = seoulToday().slice(0, 7);
  const ids = async (m, closed = false) => (await store.quickMemos(closed, null, m, a.me.id)).items.map(item => item.id);
  assert.deepEqual(await ids(month), [due.id]);
  const previous = new Date(lastMonth()).toISOString().slice(0, 7);
  assert.deepEqual((await ids(previous)).sort(), [due.id, plain.id].sort());
  await store.closeQuickMemo(due.id, { assigneeId: a.assignees[0].id }, a, false);
  assert.deepEqual(await ids(month), []);
});

test('due edit', async t => {
  const { store, a } = await setup(t);
  const memo = await store.createQuickMemo({ title: '고시 확인', requestId: randomUUID(), dueDate: '2026-12-20' }, a);
  const changed = await store.updateQuickMemoDue(memo.id, { dueDate: '2026-12-31', dueKind: 'effective', assigneeId: a.assignees[1].id, title: '고시 시행' }, a);
  assert.deepEqual([changed.dueDate, changed.dueKind, changed.assigneeId, changed.title], ['2026-12-31', 'effective', a.assignees[1].id, '고시 시행']);
  await assert.rejects(store.updateQuickMemoDue(memo.id, { dueDate: '2026-02-30' }, a), { status: 400 });
  await assert.rejects(store.updateQuickMemoDue(memo.id, { assigneeId: 'invented' }, a), { status: 400 });
  const cleared = await store.updateQuickMemoDue(memo.id, { dueDate: null }, a);
  assert.deepEqual([cleared.dueDate, cleared.dueKind], [null, null]);
  await store.closeQuickMemo(memo.id, { assigneeId: a.assignees[0].id }, a, false);
  await assert.rejects(store.updateQuickMemoDue(memo.id, { dueDate: '2026-12-25' }, a), { status: 409 });
});

test('calendar lists open due memos in range, hides stamped and deleted, filters by assignee', async t => {
  const { db, store, a } = await setup(t);
  const [x, y] = a.assignees;
  const make = (title, extra) => store.createQuickMemo({ title, requestId: randomUUID(), ...extra }, a);
  const open = await make('열림', { dueDate: '2026-12-20', assigneeId: x.id });
  const none = await make('미정', { dueDate: '2026-12-21' });
  db.prepare("UPDATE work_quick_memos SET due_kind='effective' WHERE id=?").run(none.id);
  const stamped = await make('도장', { dueDate: '2026-12-22', assigneeId: x.id });
  const deleted = await make('삭제', { dueDate: '2026-12-23', assigneeId: x.id });
  await make('범위 밖', { dueDate: '2027-02-01' }); await make('마감 없음');
  db.prepare('UPDATE work_quick_memos SET closed_at=? WHERE id=?').run(new Date().toISOString(), stamped.id);
  db.prepare('UPDATE work_quick_memos SET deleted_at=? WHERE id=?').run(new Date().toISOString(), deleted.id);
  const ids = async assignee => (await store.calendar('2026-12-01', '2026-12-31', assignee, a)).memoDeadlines.map(m => m.id);
  assert.deepEqual(await ids('all'), [open.id, none.id]);
  assert.deepEqual(await ids(x.id), [open.id]);
  assert.deepEqual(await ids(y.id), []);
  assert.deepEqual(await ids('unassigned'), [none.id]);
  assert.deepEqual((await store.calendar('2026-12-01', '2026-12-31', 'all', a)).memoDeadlines[1], { id: none.id, title: '미정', dueDate: '2026-12-21', dueKind: 'effective', assigneeId: null, inboxItemId: null });
});
