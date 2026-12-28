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

const undoneMessage = { status: 409, message: '이미 처리되어 되돌릴 수 없습니다.' };

test('undo task transfer cancels task and reopens memo', async t => {
  const { db, store, a, memo } = await setup(t);
  const body = { destination: 'task', assigneeId: a.assignees[0].id };
  const { transfer } = await store.transferQuickMemo(memo.id, body, a);
  const undone = await store.undoMemoTransfer(transfer.id, a);
  assert.equal(db.prepare('SELECT status FROM work_tasks WHERE id=?').get(transfer.id).status, 'cancelled');
  assert.equal(undone.memo.closedAt, null);
  assert.equal(undone.memo.taskId, null);
  assert.ok(undone.transfer.undoneAt);
  assert.deepEqual((await store.quickMemos(false, null, null, a.me.id)).items.map(item => item.id), [memo.id]);
  const again = await store.undoMemoTransfer(transfer.id, a);
  assert.deepEqual(again, undone);
  const redo = await store.transferQuickMemo(memo.id, body, a);
  assert.notEqual(redo.transfer.id, transfer.id);
});

test('undo journal transfer voids execution and cancels plan', async t => {
  const { db, store, a, memo } = await setup(t);
  const { transfer } = await store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a);
  await store.undoMemoTransfer(transfer.id, a);
  assert.equal(db.prepare('SELECT status FROM work_executions WHERE id=?').get(transfer.target.executionId).status, 'voided');
  assert.equal(db.prepare('SELECT status FROM work_plans WHERE id=?').get(transfer.target.planId).status, 'cancelled');
});

test('undo rfid transfer removes only the appended line', async t => {
  const { db, store, a, memo } = await setup(t);
  db.prepare("INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES('2026-12','r1',?,3,'x','t')")
    .run(JSON.stringify({ records: { '2026-12-11': { checked: true, note: '기존 메모' } } }));
  const { transfer } = await store.transferQuickMemo(memo.id, { destination: 'rfid', recipientId: 'r1', date: '2026-12-11', assigneeId: a.assignees[0].id }, a);
  await store.undoMemoTransfer(transfer.id, a);
  const row = db.prepare("SELECT * FROM work_rfid_months WHERE month='2026-12' AND recipient_id='r1'").get();
  const day = JSON.parse(row.payload).records['2026-12-11'];
  assert.equal(day.note, '기존 메모');
  assert.equal(day.checked, true);
  assert.equal(row.version, 5);
  assert.equal(db.prepare('SELECT status FROM work_executions WHERE id=?').get(transfer.id).status, 'voided');
});

test('undo refuses when already handled', async t => {
  const { db, store, a, memo } = await setup(t);
  const { transfer } = await store.transferQuickMemo(memo.id, { destination: 'task', assigneeId: a.assignees[0].id }, a);
  db.prepare("UPDATE work_tasks SET completed_at='2026-12-27T00:00:00Z' WHERE id=?").run(transfer.id);
  await assert.rejects(store.undoMemoTransfer(transfer.id, a), undoneMessage);
  const other = await store.createQuickMemo({ title: '두 번째', requestId: randomUUID() }, a);
  const rfid = await store.transferQuickMemo(other.id, { destination: 'rfid', recipientId: 'r1', date: '2026-12-12', assigneeId: a.assignees[0].id }, a);
  const row = db.prepare("SELECT payload FROM work_rfid_months WHERE month='2026-12' AND recipient_id='r1'").get();
  const payload = JSON.parse(row.payload);
  payload.records['2026-12-12'].note = '사람이 고쳐 씀';
  db.prepare("UPDATE work_rfid_months SET payload=? WHERE month='2026-12' AND recipient_id='r1'").run(JSON.stringify(payload));
  await assert.rejects(store.undoMemoTransfer(rfid.transfer.id, a), undoneMessage);
  assert.equal(db.prepare('SELECT undone_at FROM work_memo_transfers WHERE id=?').get(rfid.transfer.id).undone_at, null);
  await assert.rejects(store.undoMemoTransfer(randomUUID(), a), { status: 404 });
});

test('recent transfers include undone ones, newest first', async t => {
  const { store, a, memo } = await setup(t);
  const first = await store.transferQuickMemo(memo.id, { destination: 'task', assigneeId: a.assignees[0].id }, a);
  await store.undoMemoTransfer(first.transfer.id, a);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = await store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a);
  const list = await store.recentMemoTransfers(a);
  assert.deepEqual(list.map(item => item.id), [second.transfer.id, first.transfer.id]);
  assert.ok(list[1].undoneAt);
  assert.equal(list[0].undoneAt, null);
  assert.equal(list[0].memoTitle, memo.title);
  assert.equal((await store.recentMemoTransfers(a, 1)).length, 1);
});

test('transferred journal memo keeps stamp assignee in closed list', async t => {
  const { store, a, memo } = await setup(t);
  await store.transferQuickMemo(memo.id, { destination: 'journal', assigneeId: a.assignees[0].id }, a);
  const closed = (await store.quickMemos(true, null, null, a.me.id)).items;
  assert.equal(closed[0].stampAssigneeId, a.assignees[0].id);
});

// ---- routes ----
import { handleWorkTasks } from '../server/work-tasks.mjs';

async function call(store, method, url, body, user = userA) {
  const raw = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = { method, url, async *[Symbol.asyncIterator]() { yield* raw; } };
  let out = null;
  const prev = process.env.AUTH_ALLOWED_EMAILS; process.env.AUTH_ALLOWED_EMAILS = emails.join(',');
  try {
    await handleWorkTasks(request, {}, (_r, status, payload) => { out = { status, payload }; }, store, user)
      .catch(error => { out = { status: error.status, payload: { error: error.message } }; });
  } finally { process.env.AUTH_ALLOWED_EMAILS = prev; }
  return out;
}

test('transfer routes: transfer, recent list, undo are 200', async t => {
  const { store, a, memo } = await setup(t);
  const r = await call(store, 'POST', `/api/work/quick-memos/${memo.id}/transfer`, { destination: 'task', assigneeId: a.assignees[0].id });
  assert.equal(r.status, 200);
  assert.ok(r.payload.transfer.id);
  const list = await call(store, 'GET', '/api/work/memo-transfers');
  assert.equal(list.status, 200);
  assert.equal(list.payload.items.length, 1);
  const undo = await call(store, 'POST', `/api/work/memo-transfers/${r.payload.transfer.id}/undo`, {});
  assert.equal(undo.status, 200);
  assert.ok(undo.payload.transfer.undoneAt);
});

test('transfer routes: wrong method is 405, anonymous is 401, complete route still works', async t => {
  const { store, a, memo } = await setup(t);
  assert.equal((await call(store, 'GET', `/api/work/quick-memos/${memo.id}/transfer`)).status, 405);
  assert.equal((await call(store, 'POST', '/api/work/memo-transfers', {})).status, 405);
  assert.equal((await call(store, 'GET', '/api/work/memo-transfers/x/undo')).status, 405);
  assert.equal((await call(store, 'POST', `/api/work/quick-memos/${memo.id}/transfer`, { destination: 'task' }, null)).status, 401);
  assert.equal((await call(store, 'GET', '/api/work/memo-transfers', undefined, {})).status, 401);
  const done = await call(store, 'POST', `/api/work/quick-memos/${memo.id}/complete`, {});
  assert.notEqual(done.status, 405);
});

const seedPayroll = db => db.prepare("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES('2026-12',1,?,'google-a','2026-12-01')")
  .run(JSON.stringify({ schema: 2, status: 'draft', rows: [{ id: 'h1', workerKey: '["가명일","1970-01-01"]', workerName: '가명일' }] }));

test('payroll transfer creates a request and journal line; undo removes it only while requested', async t => {
  const { db, store, a, memo } = await setup(t);
  seedPayroll(db);
  const body = { destination: 'payroll', month: '2026-12', workerKey: '["가명일","1970-01-01"]', item: '차량동행', amount: 12000, assigneeId: a.assignees[0].id };
  await assert.rejects(store.transferQuickMemo(memo.id, { ...body, workerKey: '["없는사람","1970-01-01"]' }, a), { status: 400 });
  const { transfer } = await store.transferQuickMemo(memo.id, body, a);
  const request = db.prepare('SELECT * FROM payroll_requests WHERE id=?').get(transfer.target.requestId);
  assert.equal(request.status, 'requested'); assert.equal(request.worker_name, '가명일'); assert.equal(request.note, memo.title); assert.equal(request.source_memo_id, memo.id);
  assert.equal(count(db, "SELECT count(*) n FROM work_executions WHERE status='recorded'"), 1);
  await store.undoMemoTransfer(transfer.id, a);
  assert.equal(count(db, 'SELECT count(*) n FROM payroll_requests'), 0);
  assert.equal(count(db, "SELECT count(*) n FROM work_executions WHERE status='recorded'"), 0);

  const again = await store.transferQuickMemo(memo.id, body, a);
  const listed = (await store.payrollRequests('2026-12')).requests[0];
  await store.updatePayrollRequest(listed.id, { status: 'applied', version: listed.version }, a);
  await assert.rejects(store.undoMemoTransfer(again.transfer.id, a), { status: 409 });
  assert.equal(count(db, 'SELECT count(*) n FROM payroll_requests'), 1);
  assert.equal(db.prepare('SELECT undone_at FROM work_memo_transfers WHERE id=?').get(again.transfer.id).undone_at, null);
});

test('old sqlite memo transfer table gains the payroll destination', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER,long_term_care_number TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE work_quick_memos(id TEXT PRIMARY KEY,title TEXT NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL,closed_at TEXT,closed_by_name TEXT,task_id TEXT);
    CREATE TABLE work_memo_transfers (id TEXT PRIMARY KEY, memo_id TEXT NOT NULL REFERENCES work_quick_memos(id), destination TEXT NOT NULL CHECK(destination IN ('task','journal','rfid')), target TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, undone_at TEXT, undone_by TEXT);
    INSERT INTO work_quick_memos(id,title,created_by,created_at) VALUES('m','가','a','2026');
    INSERT INTO work_memo_transfers VALUES('t','m','task','{}','a','2026',NULL,NULL);`);
  try {
    createSqliteWorkStore(db, () => true);
    assert.ok(db.prepare("SELECT sql FROM sqlite_master WHERE name='work_memo_transfers'").get().sql.includes("'payroll'"));
    assert.equal(db.prepare('SELECT count(*) n FROM work_memo_transfers').get().n, 1);
  } finally { db.close(); }
});
