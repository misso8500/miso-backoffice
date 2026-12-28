// Postgres smoke test for the R1-R3 work-store SQL (memo transfer, staff records, today tab).
// SQLite tests cannot catch Postgres-only bugs (e.g. BOOLEAN compared with 0/1), so this runs the
// real store against a real, THROWAWAY Postgres.
//
// Usage (never point this at production; it creates and drops its own database):
//   initdb -D <dir>/data -U postgres --auth=trust
//   pg_ctl -D <dir>/data -o "-p 55432 -c unix_socket_directories='' -c listen_addresses=localhost" start
//   PG_SMOKE_URL=postgres://postgres@localhost:55432/postgres node tests/postgres-smoke.mjs
//   pg_ctl -D <dir>/data stop && rm -rf <dir>
// Without PG_SMOKE_URL it prints SKIP and exits 0. It never reads .env.local or DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { parse as parseConnection } from 'pg-connection-string';
import { ensureSchema } from '../server/postgres/schema-version.mjs';
import { createPostgresWorkStore } from '../server/work-task-stores.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';

const base = process.env.PG_SMOKE_URL;
if (!base) { console.log('SKIP postgres smoke: PG_SMOKE_URL not set'); process.exit(0); }
const url = new URL(base);
// Refuse anything that could reach a non-local server: query params (?host=) override the hostname
// in pg-connection-string, and PGHOST/PGHOSTADDR/PGSERVICE env can redirect libpq-style defaults.
const allowed = ['localhost', '127.0.0.1', '::1', '[::1]'];
const parsed = parseConnection(base);
const refuse = reason => { console.error(`PG_SMOKE_URL refused (${reason}); use a local throwaway server`); process.exit(1); };
if (url.search) refuse('query parameters are not allowed');
if (!allowed.includes(url.hostname)) refuse('host is not local');
if (!allowed.includes(parsed.host ?? '')) refuse('parsed host is not local');
if (parsed.hostaddr && !allowed.includes(parsed.hostaddr)) refuse('hostaddr is not local');
for (const name of ['PGHOST', 'PGHOSTADDR', 'PGSERVICE']) if (process.env[name]) refuse(`${name} is set`);

const dbName = `miso_smoke_${Date.now()}_${randomUUID().slice(0, 8).replace(/-/g, '')}`;
const admin = new pg.Pool({ connectionString: base, max: 1 });
try {
  for (const role of ['anon', 'authenticated']) {
    await admin.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  }
  await admin.query(`CREATE DATABASE ${dbName}`);
} catch (error) { await admin.end(); throw error; }
url.pathname = '/' + dbName;
const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });

// Insert a row filling every NOT NULL column without a default with a type-appropriate filler.
const insert = async (table, values) => {
  const { rows } = await pool.query(`SELECT column_name, data_type FROM information_schema.columns
    WHERE table_name=$1 AND is_nullable='NO' AND column_default IS NULL`, [table]);
  const row = { ...values };
  for (const { column_name: name, data_type: type } of rows) {
    if (name in row) continue;
    row[name] = type === 'boolean' ? false : /int|numeric|double|real/.test(type) ? 0 : /json/.test(type) ? '{}' : name.endsWith('_at') ? new Date().toISOString() : `${name}-${randomUUID().slice(0, 6)}`;
  }
  const keys = Object.keys(row);
  await pool.query(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`, keys.map(k => row[k]));
};

let failed = false;
const step = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); }
  catch (error) { failed = true; console.log('FAIL', name); console.log(error); }
};

try {
  await ensureSchema(pool, { force: true });
  const store = createPostgresWorkStore(pool, () => true);
  const user = { id: 'google-a', email: 'a@example.com', name: '가나다' };
  const a = await store.members(user, [user.email]);
  const today = seoulToday();
  const assignee = a.assignees[0].id;
  await insert('recipients', { id: 'r1', name: '가나다', long_term_care_number: 'L-smoke-1', service_start_date: today, service_end_date: '2099-12-31', enabled: true });
  const memo = title => store.createQuickMemo({ title, requestId: randomUUID() }, a);

  await step('R1 transfer task / journal / rfid + undo + recent + list', async () => {
    const m1 = await memo('가나다 업무');
    const task = await store.transferQuickMemo(m1.id, { destination: 'task', assigneeId: assignee }, a);
    assert.ok(task.memo.closedAt); assert.equal(task.transfer.destination, 'task');
    const again = await store.transferQuickMemo(m1.id, { destination: 'task', assigneeId: assignee }, a);
    assert.equal(again.transfer.id, task.transfer.id);
    const m2 = await memo('라마바 일지');
    const journal = await store.transferQuickMemo(m2.id, { destination: 'journal', assigneeId: assignee }, a);
    assert.ok(journal.transfer.target.executionId);
    const m3 = await memo('가나다 11일 미전송');
    const rfid = await store.transferQuickMemo(m3.id, { destination: 'rfid', recipientId: 'r1', date: '2026-12-11', assigneeId: assignee }, a);
    const row = (await pool.query("SELECT payload FROM work_rfid_months WHERE month='2026-12' AND recipient_id='r1'")).rows[0];
    const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    assert.ok(payload.records['2026-12-11'].note.includes('[포스트잇] 가나다 11일 미전송'));
    for (const t of [task, journal, rfid]) {
      const undone = await store.undoMemoTransfer(t.transfer.id, a);
      assert.equal(undone.memo.closedAt, null); assert.ok(undone.transfer.undoneAt);
    }
    const recent = await store.recentMemoTransfers(a);
    assert.equal(recent.length, 3);
    const open = (await store.quickMemos(false, null, null, a.me.id)).items.map(i => i.id).sort();
    assert.deepEqual(open, [m1.id, m2.id, m3.id].sort());
    await store.closeQuickMemo(m1.id, { assigneeId: assignee }, a, false);
    const closed = await store.quickMemos(true, null, null, a.me.id);
    assert.ok(closed.items.some(i => i.id === m1.id));
  });

  await step('R5 payroll request: transfer, forward status, undo 409, today line', async () => {
    const key = '["가명일","1970-01-01"]';
    await pool.query("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES('2026-11',1,$1,'google-a','x')",
      [JSON.stringify({ schema: 2, status: 'draft', rows: [{ id: 'h1', workerKey: key, workerName: '가명일' }] })]);
    const m = await memo('가명일 차량동행 2회');
    const body = { destination: 'payroll', month: '2026-11', workerKey: key, item: '차량동행', amount: 12000, assigneeId: assignee };
    const first = await store.transferQuickMemo(m.id, body, a);
    assert.equal((await store.payrollRequests('2026-11')).requests.length, 1);
    await store.undoMemoTransfer(first.transfer.id, a);
    assert.equal((await store.payrollRequests('2026-11')).requests.length, 0);
    const again = await store.transferQuickMemo(m.id, body, a);
    const listed = await store.payrollRequests('2026-11');
    assert.deepEqual(listed.workers, [{ key, name: '가명일' }]);
    const request = listed.requests[0];
    assert.equal(request.amount, 12000); assert.equal(request.version, 1);
    assert.ok((await store.today(today, a)).todo.some(i => i.kind === 'payroll' && i.title === '급여 적용 요청 1건'));
    const applied = await store.updatePayrollRequest(request.id, { status: 'applied', version: 1 }, a);
    await assert.rejects(store.updatePayrollRequest(request.id, { status: 'checked', version: 1 }, a), { status: 409 });
    await assert.rejects(store.undoMemoTransfer(again.transfer.id, a), { status: 409 });
    assert.equal((await store.updatePayrollRequest(request.id, { status: 'checked', version: applied.version }, a)).status, 'checked');
    assert.ok(!(await store.today(today, a)).todo.some(i => i.kind === 'payroll'));
  });

  await step('R2 attendance save/confirm/submit/reopen + journal sourceChanged', async () => {
    const profile = { staffId: assignee, name: '가나다', organization: '가상 기관', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8, version: 0 };
    await store.saveRecordProfile(profile, a);
    await store.saveLeaveAccount('2026', { version: 0, granted: 15, openingUsed: 0 }, a);
    const month = await store.recordMonth('attendance', '2026-09', a);
    const payload = structuredClone(month.document.payload);
    payload.rows.forEach(r => Object.assign(r, { kind: 'off', start: '', end: '', hours: 0, reviewed: true }));
    Object.assign(payload.rows[0], { kind: 'work', start: '09:00', end: '18:00', hours: 8 });
    const saved = await store.saveRecordMonth('attendance', '2026-09', { action: 'save', version: 0, payload, sourceHash: month.sourceHash }, a);
    const confirmed = await store.saveRecordMonth('attendance', '2026-09', { action: 'confirm', version: saved.version, payload, sourceHash: month.sourceHash }, a);
    assert.equal(confirmed.status, 'confirmed');
    const submitted = await store.saveRecordMonth('attendance', '2026-09', { action: 'submit', version: confirmed.version, submittedAt: new Date().toISOString() }, a);
    assert.ok(submitted.payload.submittedAt);
    const journalBefore = await store.recordMonth('journal', '2026-09', a);
    assert.equal(journalBefore.sourceChanged, false);
    await store.saveRecordMonth('journal', '2026-09', { action: 'save', version: 0, payload: journalBefore.document.payload, sourceHash: journalBefore.sourceHash }, a);
    assert.equal((await store.recordMonth('journal', '2026-09', a)).sourceChanged, false);
    const current = await store.recordMonth('attendance', '2026-09', a);
    const reopened = await store.saveRecordMonth('attendance', '2026-09', { action: 'reopen', version: current.document.version, reason: '시간 정정' }, a);
    assert.equal(reopened.status, 'draft');
    assert.equal((await store.recordMonth('journal', '2026-09', a)).sourceChanged, true);
  });

  await step('R3 today / checkDuty / dismissQuickMemo / BOOLEAN hires', async () => {
    await insert('employment_contracts', { id: 'c1', worker_name: '가상신입', contract_start_date: today, is_draft: false, enabled: true });
    await insert('employment_contracts', { id: 'c2', worker_name: '가상초안', contract_start_date: today, is_draft: true, enabled: true });
    await memo('기한 지남');
    const first = await store.today(today, a);
    assert.deepEqual(first.duties.filter(d => d.ref).map(d => d.ref), ['가상신입', '가상신입']);
    await store.checkDuty(today.slice(0, 7), 'hireReport', { ref: '가상신입', done: true }, a);
    await store.checkDuty(today.slice(0, 7), 'insurance', { done: true }, a);
    await store.checkDuty(today.slice(0, 7), 'insurance', { done: true }, a);
    const service = first.todo.find(i => i.kind === 'service');
    assert.ok(service, 'service-change memo for r1');
    await store.dismissQuickMemo(service.id, { reason: '확인함' }, a);
    await assert.rejects(store.dismissQuickMemo(service.id, { reason: '다시' }, a), { status: 409 });
    const second = await store.today(today, a);
    assert.equal(second.duties.find(d => d.id === 'hireReport').source, 'manual');
    assert.equal(second.duties.find(d => d.id === 'insurance' && !d.ref).source, 'manual');
    assert.ok(!second.todo.some(i => i.kind === 'service'));
    await store.checkDuty(today.slice(0, 7), 'insurance', { done: false }, a);
  });
  await step('R4 care_year_settings / 설정 공휴일', async () => {
    const first = await store.careSettings('2027');
    assert.equal(first.version, 0); assert.equal(first.verified, false);
    const saved = await store.saveCareSettings('2027', { version: 0, rates: { visit: { 60: 31000 } }, holidays: { added: ['2027-02-10'] } }, a);
    assert.equal(saved.version, 1); assert.equal(saved.rates.visit[60], 31000);
    await assert.rejects(store.saveCareSettings('2027', { version: 0 }, a), { status: 409 });
    await store.saveCareSettings('2026', { version: 0, holidays: { removed: ['2026-12-25'] } }, a);
    assert.equal((await store.today('2026-12-05', a)).duties.find(d => d.id === 'payroll').due, '2026-12-23');
  });
  await step('R4 한도 상태 (service month / today)', async () => {
    await insert('recipients', { id: 'r-limit', name: '한도', long_term_care_number: 'L-smoke-limit', care_grade: '3등급', service_start_date: '2026-01-01', service_end_date: '2099-12-31', enabled: true });
    const entries = Array.from({ length: 27 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, start: '09:00', end: '12:00', worker: '김', kind: '방문' }));
    await insert('recipient_service_calendars', { month: '2026-12', recipient_id: 'r-limit', version: 1, payload: JSON.stringify(entries), updated_by: 'x', updated_at: new Date().toISOString() });
    const row = (await store.recipientServiceMonth('2026-12')).rows.find(r => r.id === 'r-limit');
    assert.equal(row.limit.over, true); assert.equal(row.limit.amount, 57020 * 27);
    const line = (await store.today('2026-12-05', a)).todo.find(i => i.kind === 'limit');
    assert.equal(line.title, '한도 초과 예상 1명');
  });
  await step('R4 기초정보 보완 줄 (today / service month)', async () => {
    const count = async () => Number(((await store.today('2026-12-05', a)).todo.find(i => i.kind === 'basics')?.title ?? '0').match(/\d+/)[0]);
    const before = await count();
    await insert('recipients', { id: 'r-basics', name: '보완', long_term_care_number: 'L-smoke-basics', care_grade: '3등급', service_start_date: '', service_end_date: '', representative_phone: '', enabled: true });
    assert.equal(await count(), before + 1);
    const row = (await store.recipientServiceMonth('2026-12')).rows.find(r => r.id === 'r-basics');
    assert.deepEqual(row.basics, ['계약기간 미등록', '담당 미배정', '연락처 없음']);
  });
  await step('R4 RFID 날짜 묶음 점검 (bulkCheck)', async () => {
    const at = (d, h) => Date.parse(`2026-12-${d}T${h}:00:00Z`) / 1000;
    const ok = d => ({ from: at(d, '09'), to: at(d, '10'), start: at(d, '09'), end: at(d, '10'), worker: 'W', kind: '자동전송', line: 3 });
    const versions = async () => Object.fromEntries((await store.rfidMonth('2026-12')).rows.map(r => [r.id, r.document.version]));
    const body = { kind: 'bulkCheck', dates: ['2026-12-14', '2026-12-15'], tags: { r1: { '2026-12-14': [ok('14')], '2026-12-15': [{ ...ok('15'), end: null, kind: '시작전송' }] } } };
    const before = await versions();
    await assert.rejects(store.saveRfid('2026-12', { ...body, versions: { ...before, r1: (before.r1 ?? 0) + 5 } }, a), { status: 409 });
    const result = await store.saveRfid('2026-12', { ...body, versions: before }, a);
    assert.deepEqual(result.checked, ['2026-12-14']); assert.deepEqual(result.skipped.issue, ['2026-12-15']);
    assert.equal(result.documents.r1.version, (before.r1 ?? 0) + 1);
    assert.equal(result.documents.r1.records['2026-12-14'].checked, true);
    // 기록 없는 평일은 월 단위 표시로 점검, 설정 공휴일은 제외. 오늘 탭도 같은 기준.
    const settings = await store.careSettings('2026');
    await store.saveCareSettings('2026', { version: settings.version, holidays: { added: ['2026-12-18'], removed: ['2026-12-25'] } }, a);
    const empty = await store.saveRfid('2026-12', { kind: 'bulkCheck', dates: ['2026-12-16', '2026-12-18'], versions: await versions(), tags: {} }, a);
    assert.deepEqual([empty.checkedEmpty, empty.skipped.holiday], [['2026-12-16'], ['2026-12-18']]);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM work_rfid_checked_days WHERE month='2026-12'")).rows[0].n, 1);
    const due = (await store.today('2026-12-17', a)).todo.find(i => i.kind === 'rfid');
    assert.ok(due && due.due !== '2026-12-16');
  });
  await step('R6 본인부담금 이월 변동 (두 달 읽기)', async () => {
    const payload = rows => JSON.stringify({ rows });
    await pool.query('INSERT INTO copay_months(month,version,payload,updated_by,updated_at) VALUES($1,1,$2,$3,$4),($5,1,$6,$3,$4)',
      ['2026-11', payload([{ id: 1, name: '가', grade: '3', rate: '15.0%', usage: 1, copay: 120000, recipientId: 'r1', payment: { payer: '보호자' } }]), 'actor', new Date().toISOString(),
       '2026-12', payload([{ id: 1, name: '가', grade: '3', rate: '15.0%', usage: 1, copay: 98000, recipientId: 'r1' }])]);
    const d = await store.copayCarryover('2026-12');
    assert.equal(d.hasPrevious, true);
    assert.deepEqual(d.changes.map(c => c.kind), ['changed']);
    assert.doesNotMatch(JSON.stringify(d), /보호자/);
  });
  await step('R6 청구 밑작업 (comparison + reviews)', async () => {
    const d = await store.claimPrep('2026-12');
    assert.equal(d.month, '2026-12');
    assert.ok(Array.isArray(d.recipients));
    for (const r of d.recipients) assert.ok(Number.isInteger(r.open) && Array.isArray(r.days));
    await assert.rejects(store.claimPrep('2026-13'), { status: 400 });
  });
  await step('R7a 구인 조건·복사 이력·관련 항목', async () => {
    const id = (await pool.query('SELECT id FROM recipients LIMIT 1')).rows[0]?.id ?? 'r1';
    const first = await store.recruit(id, '2026-12-28');
    const saved = await store.saveRecruit(id, { version: first.version, profile: { days: '월~금', hours: '09:00–12:00', wage: 12500, transport: '', requirements: '', contact: '', note: '' } }, a);
    await assert.rejects(store.saveRecruit(id, { version: first.version, profile: { days: '', hours: '', wage: null, transport: '', requirements: '', contact: '', note: '' } }, a), { status: 409 });
    await store.recruitCopy(id, { site: 'goyong24' }, a, '2026-12-10T01:00:00Z');
    await store.recruitCopy(id, { site: 'goyong24' }, a, '2026-12-10T03:00:00Z');
    const d = await store.recruit(id, '2026-12-28');
    assert.equal(d.version, saved.version); assert.equal(d.history.length, 1);
    const rel = await store.personRelated('가');
    assert.ok(Array.isArray(rel.memos) && Array.isArray(rel.tasks));
  });
  await step('R7b 직원 카드', async () => {
    await pool.query("INSERT INTO staff_directory_profiles(id,anchor_contract_id,payload,version,updated_by,updated_at) VALUES('smoke-staff',NULL,$1,1,'smoke',now()::text) ON CONFLICT (id) DO NOTHING", [JSON.stringify({ name: '가상직원', birth: '1970-01-01', phone: '', status: '재직', documents: [] })]);
    const id = 'smoke-staff';
    await assert.rejects(store.staffCard('없는직원', '2026-12-28'), { status: 404 });
    {
      const c = await store.staffCard(id, '2026-12-28');
      assert.doesNotMatch(JSON.stringify(c), /1970/);
      assert.ok(Array.isArray(c.payroll) && Array.isArray(c.recipients) && typeof c.summary.trainingMissing === 'number');
    }
  });
} catch (error) { failed = true; console.log('FAIL setup'); console.log(error); }
finally {
  await pool.end();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.end();
}
console.log(failed ? 'postgres smoke FAILED' : 'postgres smoke passed');
process.exit(failed ? 1 : 0);
