import test from 'node:test';
import assert from 'node:assert/strict';
import { payday, dutiesFor, dueTone, sortTodo } from '../shared/duty-rules.mjs';

const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const find = (list, id) => list.find((d) => d.id === id);

test('payday falls back to the previous weekday', () => {
  assert.equal(dow('2027-09-25'), 6); // Saturday
  assert.equal(payday('2027-09'), '2027-09-24');
  assert.equal(payday('2026-12', ['2026-12-25']), '2026-12-24');
  assert.equal(payday('2026-12'), '2026-12-25'); // Friday, no holiday given
});

test('payroll is due 2 weekdays before payday', () => {
  assert.equal(dow('2026-12-24'), 4); // Thursday
  const d = find(dutiesFor('2026-12', { holidays: ['2026-12-25'] }), 'payroll');
  assert.equal(d.due, '2026-12-22');
  assert.equal(dow(d.due), 2); // Tuesday
  // Two weekdays before payday skips the weekend: 2026-08-25 is Tuesday -> 08-21 Friday
  assert.equal(find(dutiesFor('2026-08'), 'payroll').due, '2026-08-21');
});

test('fixed dues and seasonal duties', () => {
  const jan = dutiesFor('2027-01');
  assert.equal(find(jan, 'visits').due, '2027-01-15');
  assert.equal(find(jan, 'insurance').due, '2027-01-22');
  assert.equal(find(jan, 'copayDocs').due, '2027-01-31');
  assert.equal(find(jan, 'monitoring'), undefined);
  assert.equal(find(jan, 'staffCounsel'), undefined);
  const jun = dutiesFor('2027-06');
  assert.equal(find(jun, 'monitoring').due, '2027-06-20');
  assert.equal(find(jun, 'staffCounsel').due, '2027-06-30');
  assert.ok(find(dutiesFor('2027-03'), 'staffCounsel'));
  assert.equal(find(dutiesFor('2028-02'), 'copayDocs').due, '2028-02-29');
});

test('hires create event items', () => {
  const list = dutiesFor('2026-12', { hires: [{ name: '가나다', contractDate: '2026-12-08' }] });
  const events = list.filter((d) => d.kind === 'event');
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((d) => d.id).sort(), ['hireReport', 'insurance']);
  for (const e of events) { assert.equal(e.due, '2026-12-09'); assert.equal(e.ref, '가나다'); }
  assert.equal(list.filter((d) => d.id === 'insurance' && d.kind === 'monthly').length, 1);
  assert.equal(dutiesFor('2026-12', { hires: [{ name: '라마바', contractDate: '2026-12-31' }] }).find((d) => d.id === 'hireReport').due, '2027-01-01');
});

test('dueTone', () => {
  const today = '2026-12-28';
  assert.equal(dueTone('2026-12-27', null, today), 'late');
  assert.equal(dueTone('2026-12-28', null, today), 'warn');
  assert.equal(dueTone('2026-12-30', null, today), 'warn');
  assert.equal(dueTone('2026-12-31', null, today), 'warn');
  assert.equal(dueTone('2027-01-01', null, today), 'todo');
  assert.equal(dueTone('2026-12-01', '2026-12-02', today), 'done');
});

test('sortTodo order', () => {
  const today = '2026-12-28';
  const items = [
    { k: 'none', due: null, mine: true },
    { k: 'later', due: '2027-01-10', mine: true },
    { k: 'd3', due: '2026-12-30', mine: true },
    { k: 'todayOthers', due: '2026-12-28', mine: false },
    { k: 'todayMine', due: '2026-12-28', mine: true },
    { k: 'late-new', due: '2026-12-27', mine: true },
    { k: 'late-old', due: '2026-12-20', mine: false },
    { k: 'later2', due: '2027-01-05', mine: false },
  ];
  assert.deepEqual(sortTodo(items, today).map((i) => i.k),
    ['late-old', 'late-new', 'todayMine', 'todayOthers', 'd3', 'later2', 'later', 'none']);
});
