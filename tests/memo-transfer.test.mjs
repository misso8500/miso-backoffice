import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';

const userA = { id: 'google-a', email: 'a@example.com', name: '센터장' };
const emails = ['a@example.com'];

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER,long_term_care_number TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);
    INSERT INTO recipients(id,name,enabled) VALUES('r1','가나다',1);`);
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  const a = await store.members(userA, emails);
  const memo = await store.createQuickMemo({ title: '가나다 11일 미전송(응급실)', requestId: randomUUID() }, a);
  return { db, store, a, memo };
}
const count = (db, sql, ...args) => db.prepare(sql).get(...args).n;

test('task transfer closes memo with task', async t => {
  const { store, a, memo } = await setup(t);
  const { memo: saved, transfer } = await store.transferQuickMemo(memo.id, { destination: 'task', assigneeId: a.assignees[0].id }, a);
  assert.ok(saved.closedAt);
  assert.ok(saved.taskId);
  assert.equal(transfer.destination, 'task');
  assert.deepEqual(transfer.target, { taskId: saved.taskId });
  assert.equal(transfer.memoTitle, memo.title);
  assert.equal(transfer.undoneAt, null);
  assert.deepEqual((await store.quickMemos(false, null, null, a.me.id)).items.map(item => item.id), []);
  await assert.rejects(store.transferQuickMemo(randomUUID(), { destination: 'task', assigneeId: a.assignees[0].id }, a), { status: 404 });
});

test('task transfer needs assignee or due date', async t => {
  const { store, a, memo } = await setup(t);
  await assert.rejects(store.transferQuickMemo(memo.id, { destination: 'task' }, a), { status: 400 });
});

test('journal transfer records an execution', async t => {
  const { db, store, a, memo } = await setup(t);
  const { transfer } = await store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a);
  const rows = db.prepare("SELECT * FROM work_executions WHERE status='recorded'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].content, memo.title);
  assert.deepEqual(transfer.target, { planId: rows[0].plan_id, executionId: rows[0].id });
});

test('rfid transfer writes day note and journal line, idempotently', async t => {
  const { db, store, a, memo } = await setup(t);
  const body = { destination: 'rfid', recipientId: 'r1', date: '2026-12-11', assigneeId: a.assignees[0].id };
  const first = await store.transferQuickMemo(memo.id, body, a);
  const second = await store.transferQuickMemo(memo.id, body, a);
  assert.equal(second.transfer.id, first.transfer.id);
  const row = db.prepare("SELECT * FROM work_rfid_months WHERE month='2026-12' AND recipient_id='r1'").get();
  const payload = JSON.parse(row.payload);
  assert.ok(payload.records['2026-12-11'].note.endsWith('[포스트잇] 가나다 11일 미전송(응급실)'));
  assert.equal(payload.records['2026-12-11'].checked, false);
  assert.equal(payload.records['2026-12-11'].note.split('[포스트잇]').length, 2);
  assert.equal(row.version, 1);
  assert.equal(count(db, "SELECT count(*) n FROM work_executions WHERE status='recorded'"), 1);
  assert.equal(count(db, 'SELECT count(*) n FROM work_memo_transfers'), 1);
  assert.deepEqual(first.transfer.target, { month: '2026-12', recipientId: 'r1', date: '2026-12-11', line: '[포스트잇] 가나다 11일 미전송(응급실)' });
});

test('repeat task transfer is idempotent', async t => {
  const { db, store, a, memo } = await setup(t);
  const body = { destination: 'task', assigneeId: a.assignees[0].id };
  const first = await store.transferQuickMemo(memo.id, body, a);
  const second = await store.transferQuickMemo(memo.id, body, a);
  assert.equal(second.transfer.id, first.transfer.id);
  assert.equal(count(db, 'SELECT count(*) n FROM work_tasks'), 1);
});

test('different destination conflicts', async t => {
  const { store, a, memo } = await setup(t);
  await store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a);
  await assert.rejects(store.transferQuickMemo(memo.id, { destination: 'task', assigneeId: a.assignees[0].id }, a),
    { status: 409, message: '동료가 이미 옮긴 포스트잇입니다.' });
});

test('memo closed by old stamp flow conflicts', async t => {
  const { store, a, memo } = await setup(t);
  await store.closeQuickMemo(memo.id, { assigneeId: a.assignees[0].id }, a, false);
  await assert.rejects(store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a),
    { status: 409, message: '동료가 이미 옮긴 포스트잇입니다.' });
});

test('validation', async t => {
  const { store, a, memo } = await setup(t);
  const base = { destination: 'rfid', recipientId: 'r1', assigneeId: a.assignees[0].id };
  await assert.rejects(store.transferQuickMemo(memo.id, base, a), { status: 400 });
  await assert.rejects(store.transferQuickMemo(memo.id, { ...base, date: '2026-12-32' }, a), { status: 400 });
  await assert.rejects(store.transferQuickMemo(memo.id, { ...base, date: '12/11' }, a), { status: 400 });
  await assert.rejects(store.transferQuickMemo(memo.id, { ...base, recipientId: 'nobody', date: '2026-12-11' }, a), { status: 404 });
  await assert.rejects(store.transferQuickMemo(memo.id, { destination: 'elsewhere' }, a), { status: 400 });
  await store.deleteQuickMemo(memo.id, a);
  await assert.rejects(store.transferQuickMemo(memo.id, { ...base, date: '2026-12-11' }, a), { status: 404 });
});

const undoDirectly = (db, memoId) => {
  const live = db.prepare('SELECT * FROM work_memo_transfers WHERE memo_id=? AND undone_at IS NULL').get(memoId);
  db.prepare("UPDATE work_memo_transfers SET undone_at=?,undone_by='google-a' WHERE id=?").run(new Date().toISOString(), live.id);
  db.prepare("UPDATE work_executions SET status='voided' WHERE id=?").run(live.id);
  db.prepare("UPDATE work_plans SET status='cancelled' WHERE id=?").run(live.id);
  db.prepare("UPDATE work_tasks SET status='cancelled' WHERE id=?").run(live.id);
  db.prepare('UPDATE work_quick_memos SET closed_at=NULL,closed_by_name=NULL,task_id=NULL WHERE id=?').run(memoId);
  return live.id;
};

test('journal transfer can be redone after undo', async t => {
  const { db, store, a, memo } = await setup(t);
  const body = { destination: 'journal', assigneeId: a.assignees[0].id };
  const first = await store.transferQuickMemo(memo.id, body, a);
  assert.notEqual(first.transfer.target.executionId, memo.id);
  assert.equal(undoDirectly(db, memo.id), first.transfer.id);
  const second = await store.transferQuickMemo(memo.id, body, a);
  assert.notEqual(second.transfer.id, first.transfer.id);
  assert.equal(count(db, 'SELECT count(*) n FROM work_executions'), 2);
  assert.equal(count(db, "SELECT count(*) n FROM work_executions WHERE status='recorded'"), 1);
  assert.equal(JSON.parse(db.prepare('SELECT snapshot FROM work_executions WHERE id=?').get(second.transfer.id).snapshot).sourceMemoId, memo.id);
});

test('task transfer can be redone after undo', async t => {
  const { db, store, a, memo } = await setup(t);
  const body = { destination: 'task', assigneeId: a.assignees[0].id };
  const first = await store.transferQuickMemo(memo.id, body, a);
  assert.equal(first.memo.taskId, first.transfer.id);
  undoDirectly(db, memo.id);
  const second = await store.transferQuickMemo(memo.id, body, a);
  assert.equal(second.memo.taskId, second.transfer.id);
  assert.equal(count(db, 'SELECT count(*) n FROM work_tasks'), 2);
});
