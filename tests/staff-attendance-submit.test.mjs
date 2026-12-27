import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';

test('attendance submit check: draft save validates, confirmed allows only the submit action', async t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  const store = createSqliteWorkStore(db, () => true);
  const a = await store.members({ id: 'a', email: 'a@example.com', name: '직원 A' }, ['a@example.com', 'b@example.com']);
  await store.saveRecordProfile({ staffId: a.assignees[0].id, name: '직원 A', organization: '기관', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8, version: 0 }, a);
  const month = '2026-09';
  const attendance = await store.recordMonth('attendance', month, a);
  const payload = structuredClone(attendance.document.payload);
  payload.rows.forEach(row => Object.assign(row, { kind: 'off', start: '', end: '', hours: 0, reviewed: true }));
  const stamp = '2027-01-05T09:00:00Z';

  // draft: stored and returned as-is; bad shape is 400
  const draft = await store.saveRecordMonth('attendance', month, { action: 'save', version: 0, payload: { ...payload, submittedAt: stamp }, sourceHash: attendance.sourceHash }, a);
  assert.equal(draft.payload.submittedAt, stamp);
  await assert.rejects(store.saveRecordMonth('attendance', month, { action: 'save', version: draft.version, payload: { ...payload, submittedAt: 'yesterday' }, sourceHash: attendance.sourceHash }, a), { status: 400 });

  const confirmed = await store.saveRecordMonth('attendance', month, { action: 'confirm', version: draft.version, payload: { ...payload, submittedAt: null }, sourceHash: attendance.sourceHash }, a);
  assert.equal(confirmed.status, 'confirmed');
  // plain save stays locked
  await assert.rejects(store.saveRecordMonth('attendance', month, { action: 'save', version: confirmed.version, payload: { ...payload, submittedAt: stamp }, sourceHash: attendance.sourceHash }, a), { status: 409 });

  // submit on confirmed
  const submitted = await store.saveRecordMonth('attendance', month, { action: 'submit', version: confirmed.version, submittedAt: stamp }, a);
  assert.equal(submitted.status, 'confirmed');
  assert.equal(submitted.payload.submittedAt, stamp);
  assert.equal(submitted.version, confirmed.version + 1);
  assert.equal(submitted.confirmedAt, confirmed.confirmedAt);
  assert.equal(submitted.sourceHash, confirmed.sourceHash);
  assert.deepEqual({ ...submitted.payload, submittedAt: null }, { ...confirmed.payload, submittedAt: null });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM staff_record_events WHERE kind='attendance' AND action='submit'").get().n, 1);

  await assert.rejects(store.saveRecordMonth('attendance', month, { action: 'submit', version: confirmed.version, submittedAt: null }, a), { status: 409 });
  await assert.rejects(store.saveRecordMonth('attendance', month, { action: 'submit', version: submitted.version, submittedAt: 'bad' }, a), { status: 400 });
  await assert.rejects(async () => store.saveRecordMonth('journal', month, { action: 'submit', version: 0, submittedAt: stamp }, a), { status: 400 });
  const cleared = await store.saveRecordMonth('attendance', month, { action: 'submit', version: submitted.version, submittedAt: null }, a);
  assert.equal(cleared.payload.submittedAt, null);
});
