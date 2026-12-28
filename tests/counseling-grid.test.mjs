import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quarterRange, groupedWorkers, counselingGrid } from '../shared/counseling-grid.mjs';

const row = (id, name, start, end = '', extra = {}) => ({ id, worker_name: name, worker_birth_date: '1970-01-01', job_title: '요양보호사',
  contract_start_date: start, contract_end_date: end, enabled: 1, is_draft: 0, resident_registration_number: '', ...extra });
const rec = (id, contractId, date, extra = {}) => ({ id, employeeContractId: contractId, date, counselorName: '가상상담자', hasContent: true, archived: false, ...extra });
const grid = (rows, records, today) => counselingGrid({ workers: groupedWorkers(rows), records, year: 2026, today });

test('quarterRange', () => {
  assert.deepEqual(quarterRange(2026, 1), { start: '2026-01-01', end: '2026-03-31' });
  assert.equal(quarterRange(2026, 4).end, '2026-12-31');
});

test('groupedWorkers groups by resident number only', () => {
  const rrn = '7001011234567';
  assert.equal(groupedWorkers([row('a', '가상갑', '2025-01-01', '2025-12-31', { resident_registration_number: rrn }), row('b', '가상갑', '2026-01-01', '', { resident_registration_number: rrn })]).length, 1);
  assert.equal(groupedWorkers([row('a', '가상갑', '2025-01-01'), row('b', '가상갑', '2026-01-01')]).length, 2);
});

test('open-ended contract: past quarters late, current warn, defaultDate', () => {
  const g = grid([row('a', '가상갑', '2026-02-10')], [], '2026-12-28');
  const c = g.cells[g.rows[0].workerId];
  assert.deepEqual(['1', '2', '3', '4'].map(q => c[q].tone), ['late', 'late', 'late', 'warn']);
  assert.equal(c['4'].defaultDate, '2026-12-28');
  assert.equal(c['1'].defaultDate, '2026-03-31');
  assert.equal(c['1'].contractId, 'a');
});

test('mid-year contract only covers overlapped quarters', () => {
  const g = grid([row('a', '가상갑', '2026-05-01', '2026-08-15')], [], '2026-12-28');
  const c = g.cells[g.rows[0].workerId];
  assert.equal(c['1'], null); assert.equal(c['4'], null);
  assert.ok(c['2'] && c['3']);
});

test('latest record wins, archived ignored, other contract of same person counts', () => {
  const rrn = '7001011234567';
  const rows = [row('old', '가상갑', '2025-01-01', '2026-03-31', { resident_registration_number: rrn }), row('new', '가상갑', '2026-04-01', '', { resident_registration_number: rrn })];
  const g = grid(rows, [rec('r1', 'old', '2026-04-10'), rec('r2', 'new', '2026-06-20'), rec('r3', 'new', '2026-08-01', { archived: true }), rec('r4', 'old', '2026-02-01')], '2026-12-28');
  const c = g.cells[g.rows[0].workerId];
  assert.equal(c['2'].tone, 'done'); assert.equal(c['2'].recordId, 'r2');
  assert.equal(c['3'].tone, 'late');
  assert.equal(c['1'].recordId, 'r4');
  assert.equal(c['3'].contractId, 'new');
});

test('draft-only and disabled workers are excluded; future quarters null; remaining', () => {
  const g = grid([row('a', '가상갑', '2026-01-01'), row('b', '가상을', '2026-01-01', '', { is_draft: 1 }), row('c', '가상병', '2026-01-01', '', { enabled: 0 }), row('d', '가상정', '2026-01-01')],
    [rec('r1', 'd', '2026-05-01')], '2026-06-01');
  assert.deepEqual(g.rows.map(r => r.name), ['가상갑', '가상정']);
  const c = g.cells[g.rows[0].workerId];
  assert.equal(c['3'], null); assert.equal(c['4'], null);
  assert.deepEqual(g.remaining(2).map(r => r.name), ['가상갑']);
  assert.deepEqual(g.remaining(4), []);
});
