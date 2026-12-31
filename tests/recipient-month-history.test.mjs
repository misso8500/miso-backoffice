import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { historyMonths } from '../server/recipient-month-history.mjs';

test('history months count back from the selected month across years', () => {
  assert.deepEqual(historyMonths('2026-02', 4), ['2026-02', '2026-01', '2025-12', '2025-11']);
});

test('one recipient history gathers service, matching, rounding, RFID and copay per month', async t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER,contract_registered_date TEXT,contract_expired_date TEXT,service_start_date TEXT,service_end_date TEXT,care_grade TEXT DEFAULT '');
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT);
    INSERT INTO recipients(id,name,operational_name,is_draft,enabled,contract_registered_date,contract_expired_date,service_start_date,service_end_date) VALUES
      ('r1','김미소','',0,1,'2026-01-01','2027-12-31','2026-01-01','2027-12-31'),('r2','이웃','',0,1,'2026-01-01','2027-12-31','2026-01-01','2027-12-31');
    INSERT INTO employment_contracts(id,worker_name,worker_birth_date,job_title,enabled,is_draft) VALUES('w1','요양 A','1970-01-01','요양보호사',1,0);`);
  const store = createSqliteWorkStore(db, () => true);
  const now = '2026-09-30T00:00:00.000Z';
  db.prepare("INSERT INTO recipient_service_months(month,recipient_ids,version,updated_by,updated_at) VALUES(?,?,1,'u',?)").run('2026-09', JSON.stringify(['r1', 'r2']), now);
  db.prepare("INSERT INTO recipient_service_months(month,recipient_ids,version,updated_by,updated_at) VALUES(?,?,1,'u',?)").run('2026-08', JSON.stringify(['r2']), now);
  db.prepare("INSERT INTO recipient_service_workers(month,recipient_id,payload,updated_by,updated_at) VALUES(?,?,?,'u',?)").run('2026-09', 'r1', JSON.stringify([{ workerId: 'w1', serviceType: '방문요양' }]), now);
  db.prepare('INSERT INTO recipient_service_rounding(month,recipient_id,payload,version) VALUES(?,?,?,1)').run('2026-09', 'r1', JSON.stringify({ status: 'coordinating', date: '2026-09-15', plannedDate: '2026-09-15' }));
  db.prepare("INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES(?,?,?,1,'u',?)").run('2026-09', 'r1', JSON.stringify({ settings: { totalDays: null, totalHours: null, pattern: 'custom', dates: ['2026-09-01', '2026-09-02', '2026-09-03'], notes: '' }, records: { '2026-09-01': { checked: true }, '2026-09-02': { checked: false } } }), now);
  db.prepare("INSERT INTO copay_months(month,version,payload,updated_by,updated_at) VALUES(?,1,?,'u',?)").run('2026-09', JSON.stringify({ rows: [{ recipientId: 'r1', copay: 75000, extra: 5000, payment: { date: '2026-09-20', amount: 80000 } }, { recipientId: 'r1', copay: 3000, payment: { date: '2026-09-22', amount: 2000 } }, { recipientId: 'r2', copay: 1 }] }), now);

  const history = await store.recipientMonthHistory('r1', '2026-09', 3);
  assert.deepEqual(history.months.map(row => row.month), ['2026-09', '2026-08', '2026-07']);
  const [september, august] = history.months;
  assert.equal(september.selected, true);
  assert.deepEqual(september.workers, [{ name: '요양 A', serviceType: '방문요양' }]);
  assert.equal(september.rounding.status, 'coordinating');
  assert.equal(september.rounding.plannedDate, '2026-09-15');
  assert.deepEqual(september.rfid, { scheduled: 3, checked: 1 });
  assert.deepEqual(september.copay, { due: 83000, paid: 82000, paidDate: '2026-09-22' });
  assert.deepEqual(august, { month: '2026-08', selected: false, workers: [], rounding: null, rfid: null, copay: null }, 'other people’s data never shows up');

  await assert.rejects(store.recipientMonthHistory('missing', '2026-09', 3), error => error.status === 404);
  await assert.rejects(store.recipientMonthHistory('r1', '2026-13', 3), error => error.status === 400);
  await assert.rejects(store.recipientMonthHistory('r1', '2026-09', 13), error => error.status === 400);
});
