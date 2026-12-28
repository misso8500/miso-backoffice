import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { handleWorkTasks } from '../server/work-tasks.mjs';
import { carePlanTestDatabase } from './fixtures/care-plan-db.mjs';
import { resolveRates, resolveHolidays, normalizeGrade, careYearDefaults, visitMinutes, gradeKeys } from '../shared/care-rates.mjs';
import { payday, dutiesFor } from '../shared/duty-rules.mjs';

const user = { id: 'google-a', email: 'a@example.com', name: '가상직원' };

async function setup(t) {
  const db = carePlanTestDatabase();
  db.exec('CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT NOT NULL,contract_start_date TEXT NOT NULL,contract_end_date TEXT,is_draft INTEGER NOT NULL DEFAULT 0,enabled INTEGER NOT NULL DEFAULT 1,worker_birth_date TEXT NOT NULL DEFAULT \'\');');
  t.after(() => db.close());
  const store = createSqliteWorkStore(db, () => true);
  process.env.AUTH_ALLOWED_EMAILS = user.email;
  const a = await store.members(user, [user.email]);
  return { db, store, a };
}

test('2026 값이 공단 표와 같다', () => {
  const r = resolveRates(2026);
  assert.deepEqual(r.visit, { 30: 17450, 60: 25320, 90: 34120, 120: 43430, 150: 50640, 180: 57020, 210: 63530, 240: 70080 });
  assert.deepEqual(r.limits, { '1등급': 2512900, '2등급': 2331200, '3등급': 1528200, '4등급': 1409700, '5등급': 1208900, '인지지원등급': 676320 });
  assert.equal(r.verified, true); assert.equal(r.overridden, false);
  assert.equal(r.source, '국민건강보험공단 월 한도액 및 급여비용(2026.1.1. 기준)');
});

test('2027은 확인 전 값과 빈 구간', () => {
  const r = resolveRates(2027);
  assert.equal(r.visit[180], 59190); assert.equal(r.visit[60], null);
  assert.equal(r.verified, false); assert.equal(r.notice, '2027 수가표 확인 필요');
  assert.deepEqual(r.limits, { '1등급': 2891400, '2등급': 2682300, '3등급': 1586300, '4등급': 1462000, '5등급': 1254900, '인지지원등급': 700200 });
  assert.equal(careYearDefaults[2027].source, '언론 보도(복지부 발표 인용), 공식 고시 확인 전');
  assert.equal(careYearDefaults[2027].holidaySource, '한국천문연구원 월력 자료, 2027은 월력요항 공식 발표 전');
});

test('등급 표준화', () => {
  assert.equal(normalizeGrade('1등급'), '1등급'); assert.equal(normalizeGrade('3'), '3등급');
  assert.equal(normalizeGrade('인지지원등급'), '인지지원등급'); assert.equal(normalizeGrade(' 인지지원 '), '인지지원등급');
  assert.equal(normalizeGrade(''), null); assert.equal(normalizeGrade('6등급'), null);
});

test('저장값이 기본값을 덮어쓴다', () => {
  const r = resolveRates(2027, { rates: { visit: { 60: 30000 }, limits: { '1등급': 3000000 } } });
  assert.equal(r.visit[60], 30000); assert.equal(r.visit[180], 59190); assert.equal(r.limits['1등급'], 3000000);
  assert.equal(r.overridden, true); assert.equal(r.verified, false);
  const h = resolveHolidays(2026, { holidays: { added: ['2026-06-04'], removed: ['2026-12-25'] } });
  assert.ok(h.includes('2026-06-04')); assert.ok(!h.includes('2026-12-25'));
  assert.equal(resolveHolidays(2026).length, 21); assert.equal(resolveHolidays(2027).length, 24);
});

test('공휴일 기본값 개수와 지급일', () => {
  assert.ok(resolveHolidays(2026).includes('2026-12-25'));
  const h26 = resolveHolidays(2026);
  assert.equal(payday('2026-12', h26), '2026-12-24');
  assert.equal(dutiesFor('2026-12', { holidays: h26 }).find(d => d.id === 'payroll').due, '2026-12-22');
  const h27 = resolveHolidays(2027);
  assert.equal(new Date('2027-09-25T00:00:00Z').getUTCDay(), 6);
  assert.equal(payday('2027-09', h27), '2027-09-24');
  for (const d of ['2027-09-14', '2027-09-15', '2027-09-16']) assert.ok(h27.includes(d));
  // 추석 연휴(9/14~16)는 휴일 목록에 있어 평일 계산에서 빠진다: 9/17 지급일이면 9/13까지 거슬러 간다.
  assert.equal(payday('2027-09', [...h27, '2027-09-24', '2027-09-23', '2027-09-22', '2027-09-21', '2027-09-20', '2027-09-17']), '2027-09-13');
});

test('설정 저장·버전 충돌', async t => {
  const { store, a } = await setup(t);
  const first = await store.careSettings('2027');
  assert.equal(first.version, 0); assert.equal(first.overridden, false); assert.equal(first.verified, false);
  const saved = await store.saveCareSettings('2027', { version: 0, rates: { visit: { 60: 31000 } }, holidays: { added: ['2027-02-10'], removed: [] } }, a);
  assert.equal(saved.version, 1); assert.equal(saved.overridden, true);
  assert.equal(saved.rates.visit[60], 31000); assert.ok(saved.holidays.dates.includes('2027-02-10'));
  await assert.rejects(store.saveCareSettings('2027', { version: 0, rates: {} }, a), { status: 409 });
  await assert.rejects(store.saveCareSettings('2027', { version: 1, rates: { visit: { 45: 1 } } }, a), { status: 400 });
  await assert.rejects(store.saveCareSettings('2027', { version: 1, holidays: { added: ['x'] } }, a), { status: 400 });
  await assert.rejects(store.careSettings('abc'), { status: 400 });
  const second = await store.saveCareSettings('2027', { version: 1, rates: {}, holidays: {} }, a);
  assert.equal(second.version, 2); assert.equal(second.overridden, false);
});

test('빈 값도 막지 않는다', async t => {
  const { store, a } = await setup(t);
  const saved = await store.saveCareSettings('2031', { version: 0 }, a);
  assert.equal(saved.version, 1); assert.equal(saved.rates.verified, false); assert.equal(saved.rates.visit[30], null);
});

test('오늘 탭 분장 기한이 설정 공휴일을 쓴다', async t => {
  const { store, a } = await setup(t);
  const due = async () => (await store.today('2026-12-05', a)).duties.find(d => d.id === 'payroll').due;
  assert.equal(await due(), '2026-12-22');
  await store.saveCareSettings('2026', { version: 0, holidays: { removed: ['2026-12-25'] } }, a);
  assert.equal(await due(), '2026-12-23');
});

test('routes', async t => {
  const { store } = await setup(t);
  const call = async (method, url, body) => {
    const request = { method, url, headers: {}, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    let out;
    await handleWorkTasks(request, {}, (_r, status, json) => { out = { status, json }; }, store, user);
    return out;
  };
  const got = await call('GET', '/api/work/care-settings/2026');
  assert.equal(got.status, 200); assert.equal(got.json.version, 0); assert.equal(got.json.verified, true);
  assert.ok(got.json.rates && got.json.holidays);
  assert.equal((await call('PUT', '/api/work/care-settings/2026', { version: 0, rates: { limits: { '1등급': 2600000 } } })).json.rates.limits['1등급'], 2600000);
  assert.equal((await call('PUT', '/api/work/care-settings/2026', { version: 0 })).status, 409);
  assert.equal((await call('GET', '/api/work/care-settings/x')).status, 400);
  assert.equal((await call('DELETE', '/api/work/care-settings/2026')).status, 405);
});

test('Postgres 스키마에 같은 DDL과 RLS가 있다', () => {
  const pg = readFileSync(new URL('../server/postgres/schema.sql', import.meta.url), 'utf8');
  for (const s of readFileSync(new URL('../server/care-settings-schema.sql', import.meta.url), 'utf8').match(/[^;]+;/g)) assert.ok(pg.includes(s.trim()));
  assert.match(pg, /ALTER TABLE care_year_settings ENABLE ROW LEVEL SECURITY/);
  assert.match(pg, /REVOKE ALL ON care_year_settings FROM PUBLIC, anon, authenticated/);
});

test('14칸을 모두 저장값으로 확인하면 2027도 확인됨', () => {
  const r0 = resolveRates(2027, {});
  const stored = { rates: { visit: Object.fromEntries(visitMinutes.map(m => [m, 1000 + m])), limits: Object.fromEntries(gradeKeys.map(g => [g, 2000000])) } };
  assert.equal(r0.verified, false);
  const r = resolveRates(2027, stored);
  assert.equal(r.verified, true); assert.equal(r.overriddenKeys.length, 14);
});
