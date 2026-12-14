import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRecipientYearStatusStore, yearStatusOf } from '../server/recipient-year-status.mjs';
import { markOf, paperMarkup } from '../src/lib/recipient-year-status.ts';

const person = (id, name, extra = {}) => ({ id, name, birth_date: '1940-01-01', care_grade: '3등급', service_type: '방문', ...extra });
const pick = (month, ids) => ({ month, recipient_ids: JSON.stringify(ids) });
const match = (month, id, workers = [{ workerId: 'c-1', serviceType: '방문' }]) => ({ month, recipient_id: id, payload: JSON.stringify(workers) });

test('each month cell: matched, unmatched, or not served that month', () => {
  const result = yearStatusOf(2025, {
    recipients: [person('r1', '김순자'), person('r2', '이말순'), person('r3', '박안씀')],
    selections: [pick('2025-01', ['r1', 'r2']), pick('2025-02', ['r1']), pick('2025-03', [])],
    workerRows: [match('2025-01', 'r1'), match('2025-02', 'r1'), match('2025-01', 'r2', [])],
  });
  assert.deepEqual(result.rows.map(row => row.name), ['김순자', '이말순'], 'someone never chosen this year is left out');
  const [kim, lee] = result.rows;
  assert.deepEqual(kim.cells.slice(0, 3), ['matched', 'matched', null]);
  assert.deepEqual(lee.cells.slice(0, 2), ['unmatched', null], 'an empty worker list is not a match');
  assert.deepEqual([kim.servedMonths, kim.unmatchedMonths, lee.unmatchedMonths], [2, 0, 1]);
  assert.deepEqual(result.months.slice(0, 4).map(m => [m.saved, m.served, m.unmatched]), [[true, 2, 1], [true, 1, 0], [true, 0, 0], [false, 0, 0]]);
  assert.deepEqual(result.unmatched, [{ month: '2025-01', recipientId: 'r2', name: '이말순', birthDate: '1940-01-01' }]);
});

test('a match saved for a month the recipient was not chosen does not count', () => {
  const result = yearStatusOf(2025, { recipients: [person('r1', '김순자')], selections: [pick('2025-05', [])], workerRows: [match('2025-05', 'r1')] });
  assert.deepEqual(result.rows, []);
});

test('the result names no caregiver', () => {
  const result = yearStatusOf(2025, { recipients: [person('r1', '김순자')], selections: [pick('2025-01', ['r1'])], workerRows: [match('2025-01', 'r1', [{ workerId: 'c-9', workerName: '홍요양', serviceType: '가족' }])] });
  assert.ok(!JSON.stringify(result).includes('홍요양') && !JSON.stringify(result).includes('c-9'));
});

test('the store leaves deleted recipients out and reads the institution details', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,birth_date TEXT,care_grade TEXT,service_type TEXT);
    CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY);
    CREATE TABLE recipient_service_months(month TEXT PRIMARY KEY,recipient_ids TEXT,version INTEGER);
    CREATE TABLE recipient_service_workers(month TEXT,recipient_id TEXT,payload TEXT,PRIMARY KEY(month,recipient_id));
    CREATE TABLE copay_months(month TEXT PRIMARY KEY,payload TEXT);
    INSERT INTO recipients VALUES('r1','김순자','1938-02-03','2등급','방문'),('r2','삭제됨','1940-01-01','4등급','방문');
    INSERT INTO recipient_deletions VALUES('r2');
    INSERT INTO recipient_service_months VALUES('2025-03','["r1","r2"]',4),('2024-12','["r1"]',1);
    INSERT INTO recipient_service_workers VALUES('2025-03','r1','[{"workerId":"c-1"}]');
    INSERT INTO copay_months VALUES('2025-12','{"meta":{"provider":"미소 노인재가복지센터","address":"서울","representative":"홍길동"}}');`);
  const transaction = fn => fn(async (sql, values = []) => {
    const params = [];
    return { rows: db.prepare(sql.replace(/\$(\d+)/g, (_, n) => { params.push(values[Number(n) - 1]); return '?'; })).all(...params) };
  });
  const store = createRecipientYearStatusStore(transaction);
  const result = await store.recipientYearStatus('2025');
  assert.deepEqual(result.rows.map(row => [row.name, row.careGrade, row.cells[2], row.servedMonths]), [['김순자', '2등급', 'matched', 1]]);
  assert.equal(result.months[11].saved, false, '2024-12 belongs to the other year');
  assert.deepEqual([result.months[2].version, result.months[0].version], [4, 0], 'each month carries its version for saving');
  assert.equal(result.institution.name, '미소 노인재가복지센터');
  await assert.rejects(() => store.recipientYearStatus('25'), /연도/);

  const markup = paperMarkup(result, '2026-01-05');
  assert.match(markup, /2025년도 월별 수급자 현황/);
  assert.match(markup, /위와 같이 2025년도 월별 수급자 현황을 제출합니다/);
  assert.match(markup, /미소 노인재가복지센터장 홍길동/);
  assert.match(markup, /미등록/, 'months with no saved selection are marked');
  assert.equal(markOf('matched') + markOf('unmatched') + markOf(null), '○△');
});
