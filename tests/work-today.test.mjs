import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { handleWorkTasks } from '../server/work-tasks.mjs';
import { carePlanTestDatabase } from './fixtures/care-plan-db.mjs';
import { readFileSync } from 'node:fs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';
import { addDays } from '../shared/duty-rules.mjs';
import { staffContractsSql } from '../server/work-today.mjs';

const today = seoulToday();

const user = { id: 'google-a', email: 'a@example.com', name: '가상직원' };
const date = '2026-12-05';
const now = '2026-12-01T00:00:00.000Z';

async function setup(t) {
  const db = carePlanTestDatabase();
  db.exec('CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT NOT NULL,contract_start_date TEXT NOT NULL,contract_end_date TEXT,is_draft INTEGER NOT NULL DEFAULT 0,enabled INTEGER NOT NULL DEFAULT 1,worker_birth_date TEXT NOT NULL DEFAULT \'1980-01-01\');');
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  process.env.AUTH_ALLOWED_EMAILS = user.email;
  const a = await store.members(user, [user.email]);
  return { db, store, a };
}
const person = (db, id, start, extra = {}) => db.prepare(`INSERT INTO recipients(id,name,birth_date,long_term_care_number,care_grade,service_start_date,service_end_date,enabled,is_draft,created_at,updated_at,phone,representative_phone,assigned_backoffice_user_id)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, extra.name ?? '가상수급', '1940-01-01', 'L' + id, '3', start, extra.end ?? '2027-12-31', extra.enabled ?? 1, 0, now, now,
  extra.phone ?? '010-0000-0000', extra.representativePhone ?? '', extra.owner === undefined ? 'staff-x' : extra.owner);

test('todo order, tone, targets', async t => {
  const { db, store, a } = await setup(t);
  await store.createQuickMemo({ title: '늦은 포스트잇', requestId: randomUUID(), dueDate: addDays(today, -40) }, a);
  await store.createQuickMemo({ title: '기한 없음', requestId: randomUUID() }, a);
  person(db, 'r1', today);
  const { todo, duties } = await store.today(today, a);
  const memos = todo.filter(item => item.kind === 'memo' || item.kind === 'service');
  assert.deepEqual(memos.map(i => [i.kind, i.tone, i.target]), [
    ['memo', 'late', 'memoSort'], ['service', 'warn', 'recipients'], ['memo', 'todo', 'memoSort']]);
  assert.equal(todo.at(-1).title, '기한 없음');
  assert.equal(todo[0].title, '늦은 포스트잇');
  const dues = todo.map(i => i.due).filter(Boolean);
  assert.deepEqual(dues, [...dues].sort());
  assert.ok(todo.some(i => i.kind === 'duty' && i.target === 'payroll'));
  assert.ok(duties.every(d => d.doneAt === null && d.source === null));
});

test('manual check is idempotent and reversible', async t => {
  const { db, store, a } = await setup(t);
  await store.checkDuty('2026-12', 'insurance', { done: true }, a);
  await store.checkDuty('2026-12', 'insurance', { done: true }, a);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_duty_checks').get().n, 1);
  let row = (await store.today(date, a)).duties.find(d => d.id === 'insurance' && !d.ref);
  assert.ok(row.doneAt); assert.equal(row.source, 'manual'); assert.equal(row.tone, 'done');
  assert.ok(!(await store.today(date, a)).todo.some(i => i.id === 'duty:insurance:'));
  await store.checkDuty('2026-12', 'insurance', { done: false }, a);
  row = (await store.today(date, a)).duties.find(d => d.id === 'insurance' && !d.ref);
  assert.equal(row.doneAt, null); assert.equal(row.source, null);
  await assert.rejects(store.checkDuty('2026-12', 'nope', { done: true }, a), { status: 400 });
  await assert.rejects(store.checkDuty('2026-13', 'payroll', { done: true }, a), { status: 400 });
});

test('auto signals win', async t => {
  const { db, store, a } = await setup(t);
  db.prepare('INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES(?,?,?,?,?)').run('2026-11', 2, JSON.stringify({ status: 'confirmed' }), 'x', now);
  db.prepare('INSERT INTO recipient_periodic_meetings(year,half,payload,version,updated_by,updated_at) VALUES(?,?,?,?,?,?)').run(2026, 2, JSON.stringify({ meetingDate: '2026-12-02', appliedDate: '' }), 1, 'x', now);
  await store.checkDuty('2026-12', 'payroll', { done: true }, a);
  const { duties } = await store.today(date, a);
  assert.equal(duties.find(d => d.id === 'payroll').source, 'auto');
  assert.equal(duties.find(d => d.id === 'monitoring').source, 'auto');
  assert.equal(duties.find(d => d.id === 'visits').source, null);
});

test('hires add event duties', async t => {
  const { db, store, a } = await setup(t);
  db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date,is_draft,enabled) VALUES(?,?,?,?,?,?)').run('c1', '가상신입', '2026-12-03', '2027-12-02', 0, 1);
  db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date,is_draft,enabled) VALUES(?,?,?,?,?,?)').run('c2', '가상초안', '2026-12-03', '', 1, 1);
  const { duties } = await store.today(date, a);
  assert.deepEqual(duties.filter(d => d.ref).map(d => [d.id, d.ref]), [['hireReport', '가상신입'], ['insuranceAcq', '가상신입']]);
  await store.checkDuty('2026-12', 'hireReport', { ref: '가상신입', done: true }, a);
  assert.equal((await store.today(date, a)).duties.find(d => d.id === 'hireReport').source, 'manual');
});

test('staff events: today items, renewal is not a hire, month boundaries', async t => {
  const { db, store, a } = await setup(t);
  const add = (id, name, start, end) => db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date,is_draft,enabled) VALUES(?,?,?,?,?,?)').run(id, name, start, end, 0, 1);
  add('e1', '가상입사', '2026-11-30', '');
  add('e2', '가상퇴사', '2026-01-01', '2026-12-01');
  add('e3', '가상갱신', '2025-01-01', '2025-12-31');
  add('e4', '가상갱신', '2026-01-01', '');
  const staff = d => d.filter(x => ['insuranceAcq', 'insuranceLoss', 'severance'].includes(x.id)).map(x => [x.id, x.ref, x.due, x.month ?? ''].join(' ')).sort();
  const first = await store.today(date, a);
  assert.deepEqual(staff(first.duties), ['insuranceAcq 가상입사 2026-12-01 ', 'insuranceLoss 가상퇴사 2026-12-02 ', 'severance 가상퇴사 2026-12-15 ']);
  assert.ok(!first.duties.some(d => d.ref === '가상갱신'));
  assert.deepEqual(first.duties.filter(d => d.id === 'hireReport').map(d => d.ref), []);
  const todo = first.todo.filter(i => i.kind === 'duty' && i.related && /신고|퇴직금/.test(i.title));
  assert.equal(todo.length, 3);
  assert.ok(todo.every(i => i.target === 'employmentContracts'));
  assert.equal(todo.find(i => i.related === '가상입사').tone, 'late');
  assert.equal(new Set(first.todo.map(i => i.id)).size, first.todo.length);
  await store.checkDuty('2026-12', 'insuranceAcq', { ref: '가상입사', done: true }, a);
  const second = await store.today(date, a);
  assert.equal(second.duties.find(d => d.id === 'insuranceAcq').source, 'manual');
  assert.ok(!second.todo.some(i => i.related === '가상입사'));
});

test('staff events: carry-over across the year, release floor, done items stay unticked-able, same-name refs', async t => {
  const { db, store, a } = await setup(t);
  const add = (id, name, start, end, birth) => db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date,is_draft,enabled,worker_birth_date) VALUES(?,?,?,?,?,?,?)').run(id, name, start, end, 0, 1, birth);
  add('f1', '가상십일월', '2026-10-01', '2026-11-20', '1980-01-01');
  add('f2', '가상십이월', '2026-12-28', '2027-01-20', '1980-01-01');
  add('f3', '가상동', '2026-12-31', '', '800305');
  add('f4', '가상동', '2026-12-31', '', '1990-07-21');
  const rows = (d, month) => d.filter(x => x.month === month).map(x => `${x.id} ${x.ref} ${x.due}`).sort();
  const feb = await store.today('2027-02-10', a);
  assert.deepEqual(rows(feb.duties, '2027-01'), ['insuranceAcq 가상동 (0305) 2027-01-01', 'insuranceAcq 가상동 (0721) 2027-01-01',
    'insuranceLoss 가상십이월 2027-01-21']);
  assert.ok(!feb.duties.some(d => d.month && d.due < '2026-12-01'), 'release floor: nothing due before 2026-12');
  assert.deepEqual(rows(feb.duties, '2026-12').filter(x => x.includes('가상십일월')), ['severance 가상십일월 2026-12-04']);
  assert.ok(feb.duties.some(d => d.id === 'severance' && d.ref === '가상십이월' && !d.month), 'due in Feb, not carried');
  const jan = feb.todo.filter(i => i.id.endsWith(':2027-01'));
  assert.equal(jan.length, 3);
  assert.equal(new Set(feb.todo.map(i => i.id)).size, feb.todo.length);
  await store.checkDuty('2027-01', 'insuranceLoss', { ref: '가상십이월', done: true }, a);
  const next = await store.today('2027-02-10', a);
  const done = next.duties.find(d => d.id === 'insuranceLoss' && d.month === '2027-01');
  assert.equal(done.source, 'manual'); assert.ok(done.doneAt);
  assert.ok(!next.todo.some(i => i.id === 'duty:insuranceLoss:가상십이월:2027-01'));
  await store.checkDuty('2027-01', 'insuranceLoss', { ref: '가상십이월', done: false }, a);
  assert.equal((await store.today('2027-02-10', a)).duties.find(d => d.id === 'insuranceLoss' && d.month === '2027-01').doneAt, null);
  const apr = await store.today('2027-06-10', a);
  assert.deepEqual(apr.duties.filter(d => d.month), [], 'older than 3 months is dropped');
  const dec = (await store.today('2026-12-31', a)).duties.filter(d => d.id === 'hireReport').map(d => d.ref).sort();
  assert.deepEqual(dec, ['가상동 (0305)', '가상동 (0721)', '가상십이월']);
});

test('rfidUnchecked counts days before today', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r2', '2026-01-01');
  const records = Object.fromEntries(['01', '02', '03', '04'].map(d => [`2026-12-${d}`, { checked: d !== '04', note: '' }]));
  db.prepare('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES(?,?,?,?,?,?)').run('2026-12', 'r2', JSON.stringify({ settings: {}, records }), 1, 'x', now);
  const result = await store.today(date, a);
  assert.equal(result.rfidUnchecked, 1);
  const rfid = result.todo.find(i => i.kind === 'rfid');
  assert.equal(rfid.target, 'rfid'); assert.equal(rfid.tone, 'warn');
});

function rfid(db, id, days) {
  const records = Object.fromEntries(Object.entries(days).map(([d, checked]) => [`2026-12-${d}`, { checked, note: '' }]));
  db.prepare('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES(?,?,?,?,?,?)').run('2026-12', id, JSON.stringify({ settings: {}, records }), 1, 'x', now);
}

test('rfidUnchecked skips weekends', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r2', '2026-01-01');
  rfid(db, 'r2', { '01': true, '02': true, '03': true, '04': true, '07': true });
  // 12-05 and 12-06 are Sat/Sun with no records; today (12-08) is excluded.
  assert.equal((await store.today('2026-12-08', a)).rfidUnchecked, 0);
});

test('rfidUnchecked needs every recipient with a record checked', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r2', '2026-01-01'); person(db, 'r3', '2026-01-01', { name: '가상둘' });
  rfid(db, 'r2', { '01': true, '02': true, '03': true, '04': true, '07': true });
  rfid(db, 'r3', { '01': true, '02': true, '03': false, '04': true, '07': true });
  const result = await store.today('2026-12-08', a);
  assert.equal(result.rfidUnchecked, 1);
  assert.equal(result.todo.find(i => i.kind === 'rfid').due, '2026-12-03');
});

test('dismiss service memo stays closed', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r3', today);
  const service = (await store.today(today, a)).todo.find(i => i.kind === 'service');
  await assert.rejects(store.dismissQuickMemo(service.id, { reason: '' }, a), { status: 400 });
  await assert.rejects(store.dismissQuickMemo(service.id, { reason: 'x'.repeat(201) }, a), { status: 400 });
  await store.dismissQuickMemo(service.id, { reason: '중복 등록' }, a);
  const memo = db.prepare('SELECT * FROM work_quick_memos WHERE id=?').get(service.id);
  assert.ok(memo.closed_at); assert.equal(memo.closed_by_name, '가상직원');
  assert.equal(db.prepare('SELECT manual FROM service_change_memos WHERE memo_id=?').get(service.id).manual, 1);
  assert.equal(db.prepare('SELECT reason FROM work_quick_memo_dismissals WHERE memo_id=?').get(service.id).reason, '중복 등록');
  await assert.rejects(store.dismissQuickMemo(service.id, { reason: '다시' }, a), { status: 409 });
  assert.ok(!(await store.today(today, a)).todo.some(i => i.kind === 'service'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_quick_memos WHERE closed_at IS NULL AND deleted_at IS NULL').get().n, 0);
});

test('routes', async t => {
  const { store } = await setup(t);
  const call = async (method, url, body) => {
    const request = { method, url, headers: {}, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    let out;
    await handleWorkTasks(request, {}, (_r, status, json) => { out = { status, json }; }, store, user);
    return out;
  };
  const got = await call('GET', `/api/work/today?date=${date}`);
  assert.equal(got.status, 200); assert.ok(Array.isArray(got.json.todo));
  assert.equal((await call('GET', '/api/work/today?date=bad')).status, 400);
  assert.equal((await call('PUT', '/api/work/duties/2026-12/payroll', { done: true })).status, 200);
  const memo = await store.createQuickMemo({ title: '닫을 것', requestId: randomUUID() }, await store.members(user, [user.email]));
  assert.equal((await call('POST', `/api/work/quick-memos/${memo.id}/dismiss`, {})).status, 400);
  assert.equal((await call('POST', `/api/work/quick-memos/${memo.id}/dismiss`, { reason: '불필요' })).status, 200);
});

test('past or future month does not sync service memos', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r4', today);
  await store.today(addDays(today, -60), a);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM service_change_memos').get().n, 0);
  await store.today(today, a);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM service_change_memos').get().n, 1);
});

test('open memo query is capped', async t => {
  const { db, store, a } = await setup(t);
  for (let i = 0; i < 3; i++) await store.createQuickMemo({ title: '오래된 ' + i, requestId: randomUUID() }, a);
  db.prepare('UPDATE work_quick_memos SET created_at=?').run(new Date(Date.parse(today) - 90 * 86400000).toISOString());
  await store.createQuickMemo({ title: '최근', requestId: randomUUID() }, a);
  await store.createQuickMemo({ title: '오래됐지만 기한 있음', requestId: randomUUID(), dueDate: today }, a);
  db.prepare("UPDATE work_quick_memos SET created_at=? WHERE title='오래됐지만 기한 있음'").run('2020-01-01T00:00:00.000Z');
  const titles = (await store.today(today, a)).todo.filter(i => i.kind === 'memo').map(i => i.title).sort();
  assert.deepEqual(titles, ['오래됐지만 기한 있음', '최근'].sort());
});

test('hire query is portable to Postgres BOOLEAN columns', () => {
  assert.ok(!/COALESCE|=\s*0|<>\s*0/.test(staffContractsSql));
  assert.match(staffContractsSql, /is_draft IS NOT TRUE AND enabled IS NOT FALSE/);
  const pg = readFileSync(new URL('../server/postgres/schema.sql', import.meta.url), 'utf8');
  assert.match(pg, /ALTER TABLE employment_contracts ADD COLUMN IF NOT EXISTS is_draft BOOLEAN/);
  for (const statement of readFileSync(new URL('../server/work-duty-schema.sql', import.meta.url), 'utf8').match(/[^;]+;/g)) assert.ok(pg.includes(statement.trim()));
  for (const name of ['work_duty_checks', 'work_quick_memo_dismissals']) assert.ok(pg.includes(`ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY`));
});

test('postgres-adapter: today, check, dismiss', async t => {
  const db = carePlanTestDatabase();
  db.exec('CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT NOT NULL,contract_start_date TEXT NOT NULL,contract_end_date TEXT,is_draft INTEGER NOT NULL DEFAULT 0,enabled INTEGER NOT NULL DEFAULT 1,worker_birth_date TEXT NOT NULL DEFAULT \'1980-01-01\');');
  t.after(() => db.close());
  createSqliteWorkStore(db, () => true); // creates the same tables the Postgres bootstrap has
  const { createPostgresWorkStore } = await import('../server/work-task-stores.mjs');
  const bridge = { async connect() { return { async query(sql, params = []) {
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) { db.exec(sql); return { rows: [], rowCount: 0 }; }
    const values = [], converted = sql.replace(/ FOR UPDATE/g, '').replace(/\$(\d+)/g, (_, n) => { values.push(params[Number(n) - 1]); return '?'; });
    const rows = db.prepare(converted).all(...values); return { rows, rowCount: rows.length };
  }, release() {} }; } };
  const store = createPostgresWorkStore(bridge, () => true);
  const a = await store.members(user, [user.email]);
  db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date,is_draft,enabled) VALUES(?,?,?,?,?,?)').run('c1', '가상신입', today, '', 0, 1);
  person(db, 'r5', today);
  const first = await store.today(today, a);
  assert.ok(first.duties.some(d => d.id === 'hireReport'));
  await store.checkDuty(today.slice(0, 7), 'hireReport', { ref: '가상신입', done: true }, a);
  const service = first.todo.find(i => i.kind === 'service');
  await store.dismissQuickMemo(service.id, { reason: '확인함' }, a);
  const second = await store.today(today, a);
  assert.equal(second.duties.find(d => d.id === 'hireReport').source, 'manual');
  assert.ok(!second.todo.some(i => i.kind === 'service'));
});

test('한도 초과 예상 줄은 초과자가 있을 때만 recipientServices로 보낸다', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r3', '2026-01-01'); person(db, 'r4', '2026-01-01', { name: '나' });
  const cal = (id, n) => db.prepare('INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at) VALUES(?,?,?,?,?,?)')
    .run('2026-12', id, 1, JSON.stringify(Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, start: '09:00', end: '12:00', worker: '김', kind: '방문' }))), 'x', now);
  cal('r3', 22);
  assert.equal((await store.today(date, a)).todo.some(i => i.kind === 'limit'), false);
  cal('r4', 27);
  const line = (await store.today(date, a)).todo.find(i => i.kind === 'limit');
  assert.equal(line.title, '한도 초과 예상 1명'); assert.equal(line.target, 'recipientServices'); assert.equal(line.tone, 'late');
  const month = await store.recipientServiceMonth('2026-12');
  const row = month.rows.find(r => r.id === 'r4');
  assert.equal(row.limit.over, true); assert.equal(row.limit.amount, 57020 * 27); assert.equal(row.limit.limit, 1528200);
  assert.equal(month.rows.find(r => r.id === 'r3').limit.over, false);
  db.prepare('UPDATE recipients SET enabled=0 WHERE id=?').run('r4');
  assert.equal((await store.today(date, a)).todo.some(i => i.kind === 'limit'), false);
});

test('rfidUnchecked treats bulk-marked empty days and holidays as done', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'r2', '2026-01-01');
  rfid(db, 'r2', { '01': true, '02': true, '03': true, '04': true, '07': true });
  // 21~24일은 기록 없음: 21·22일은 묶음 점검 표시, 23일은 공휴일로 지정, 24일만 남는다. 25일은 기본 공휴일.
  for (const d of ['21', '22']) db.prepare('INSERT INTO work_rfid_checked_days VALUES(?,?,?,?)').run('2026-12', `2026-12-${d}`, 'x', now);
  await store.saveCareSettings('2026', { version: 0, holidays: { added: ['2026-12-23'] } }, a);
  const days = ['08', '09', '10', '11', '14', '15', '16', '17', '18'];
  db.prepare("UPDATE work_rfid_months SET payload=? WHERE recipient_id='r2'").run(JSON.stringify({ settings: {}, records: Object.fromEntries(['01', '02', '03', '04', '07', ...days].map(d => [`2026-12-${d}`, { checked: true, note: '' }])) }));
  const result = await store.today('2026-12-28', a);
  assert.equal(result.rfidUnchecked, 1);
  assert.equal(result.todo.find(i => i.kind === 'rfid').due, '2026-12-24');
});

test('기초정보 보완 줄은 계약기간·담당·연락처가 빈 활성 수급자 수를 recipients로 보낸다', async t => {
  const { db, store, a } = await setup(t);
  person(db, 'b1', '2026-01-01');
  assert.equal((await store.today(date, a)).todo.some(i => i.kind === 'basics'), false);
  person(db, 'b2', '2026-01-01', { end: '' });
  person(db, 'b3', '2026-01-01', { owner: null });
  person(db, 'b4', '2026-01-01', { phone: '', representativePhone: '' });
  person(db, 'b5', '2026-01-01', { phone: '', representativePhone: '010-1111-2222' });
  person(db, 'b6', '', { owner: '', phone: '', enabled: 0 });
  const line = (await store.today(date, a)).todo.find(i => i.kind === 'basics');
  assert.equal(line.title, '기초정보 보완 3명'); assert.equal(line.tone, 'warn'); assert.equal(line.target, 'recipients'); assert.equal(line.due, null);
});

test('unapplied payroll requests add one todo line', async t => {
  const { db, store, a } = await setup(t);
  const key = '["가명일","1970-01-01"]';
  db.prepare("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES('2026-11',1,?,'google-a','x')")
    .run(JSON.stringify({ schema: 2, status: 'draft', rows: [{ id: 'h1', workerKey: key, workerName: '가명일' }] }));
  assert.ok(!(await store.today(date, a)).todo.some(i => i.kind === 'payroll'));
  const first = await store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '수당' }, a);
  await store.createPayrollRequest({ month: '2026-11', workerKey: key, item: '공제' }, a);
  let line = (await store.today(date, a)).todo.find(i => i.kind === 'payroll');
  assert.equal(line.title, '급여 적용 요청 2건'); assert.equal(line.target, 'payroll'); assert.equal(line.tone, 'warn');
  await store.updatePayrollRequest(first.id, { status: 'applied', version: 1 }, a);
  line = (await store.today(date, a)).todo.find(i => i.kind === 'payroll');
  assert.equal(line.title, '급여 적용 요청 1건');
});

test('staff counsel done only when every target has a record', async t => {
  const { db, store, a } = await setup(t);
  const counsel = (id, contractId, day) => db.prepare('INSERT INTO work_staff_counseling(id,employee_contract_id,consultation_date,payload,version,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(id, contractId, day, JSON.stringify({ employeeContractId: contractId, date: day, counselorName: '가상상담자', archived: false }), 1, 'x', 'x', now, now);
  const pick = res => ({ duty: res.duties.find(d => d.id === 'staffCounsel'), item: res.todo.find(i => i.id === 'duty:staffCounsel:') });
  let r = pick(await store.today(date, a));
  assert.equal(r.duty.source, null);
  assert.deepEqual(r.duty.remaining, []);
  assert.equal(r.item.title, '직원 정기 상담');
  db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date) VALUES(?,?,?)').run('e1', '가상직원1', '2026-01-01');
  db.prepare('INSERT INTO employment_contracts(id,worker_name,contract_start_date) VALUES(?,?,?)').run('e2', '가상직원2', '2026-01-01');
  counsel('c1', 'e1', '2026-11-03');
  r = pick(await store.today(date, a));
  assert.equal(r.duty.source, null);
  assert.deepEqual(r.duty.remaining, ['가상직원2']);
  assert.equal(r.item.title, '직원 정기 상담 · 남은 1명');
  counsel('c2', 'e2', '2026-12-01');
  r = pick(await store.today(date, a));
  assert.equal(r.duty.source, 'auto');
  assert.equal(r.item, undefined);
});
