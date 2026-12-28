import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';

const user = { id: 'google-a', email: 'a@example.com', name: '가명' };
const key = '["가명일","1970-01-01"]';

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER,long_term_care_number TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  const a = await store.members(user, [user.email]);
  db.prepare("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES('2026-11',1,?,'google-a','x')")
    .run(JSON.stringify({ schema: 2, status: 'draft', rows: [{ id: 'h1', workerKey: key, workerName: '가명일' }, { id: 'h2', workerKey: key, workerName: '가명일' }] }));
  db.prepare("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES('2026-10',1,?,'google-a','x')")
    .run(JSON.stringify({ schema: 2, status: 'imported', rows: [], snapshot: { lines: [{ workerKey: key, workerName: '가명일' }] } }));
  return { store, a };
}

test('list workers of the month and create requests', async t => {
  const { store, a } = await setup(t);
  assert.deepEqual((await store.payrollRequests('2026-11')).workers, [{ key, name: '가명일' }]);
  assert.deepEqual((await store.payrollRequests('2026-10')).workers, [{ key, name: '가명일' }]);
  assert.deepEqual((await store.payrollRequests('2026-09')).workers, []);
  await assert.rejects(store.payrollRequests('2026-13'), { status: 400 });
  await assert.rejects(store.createPayrollRequest({ month: '2026-09', workerKey: key, item: '수당' }, a), { status: 400 });
  await assert.rejects(store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '' }, a), { status: 400 });
  await assert.rejects(store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '수당', amount: -1 }, a), { status: 400 });
  await assert.rejects(store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '수당', amount: 1.5 }, a), { status: 400 });
  const made = await store.createPayrollRequest({ month: '2026-11', workerKey: key, item: ' 수당 ', note: '메모' }, a);
  assert.equal(made.item, '수당'); assert.equal(made.amount, null); assert.equal(made.status, 'requested'); assert.equal(made.version, 1);
  assert.equal(made.workerName, '가명일'); assert.equal(made.requestedBy, a.me.id);
  assert.equal((await store.payrollRequests('2026-11')).requests.length, 1);
});

test('status moves forward only, with version checks', async t => {
  const { store, a } = await setup(t);
  const made = await store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '공제', amount: 5000 }, a);
  await assert.rejects(store.updatePayrollRequest(made.id, { status: 'checked', version: 1 }, a), { status: 409 });
  await assert.rejects(store.updatePayrollRequest(made.id, { status: 'requested', version: 1 }, a), { status: 400 });
  await assert.rejects(store.updatePayrollRequest('nope', { status: 'applied', version: 1 }, a), { status: 404 });
  const applied = await store.updatePayrollRequest(made.id, { status: 'applied', version: 1 }, a);
  assert.equal(applied.status, 'applied'); assert.equal(applied.version, 2); assert.equal(applied.appliedBy, a.me.id); assert.ok(applied.appliedAt);
  await assert.rejects(store.updatePayrollRequest(made.id, { status: 'checked', version: 1 }, a), { status: 409 });
  await assert.rejects(store.updatePayrollRequest(made.id, { status: 'applied', version: 2 }, a), { status: 409 });
  const checked = await store.updatePayrollRequest(made.id, { status: 'checked', version: 2 }, a);
  assert.equal(checked.status, 'checked'); assert.equal(checked.checkedBy, a.me.id);
  await assert.rejects(store.updatePayrollRequest(made.id, { status: 'checked', version: 3 }, a), { status: 409 });
});
