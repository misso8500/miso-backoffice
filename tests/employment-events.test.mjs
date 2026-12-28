import { test } from 'node:test';
import assert from 'node:assert/strict';
import { employmentEvents, monthEvents, personKey } from '../shared/employment-events.mjs';
import { dutiesFor } from '../shared/duty-rules.mjs';

const c = (name, start, end) => ({ name, birth: '1980-01-01', start, end });
const kinds = (list, month) => [...monthEvents(employmentEvents(list), month).entries()].map(([k, v]) => [JSON.parse(k)[0], v]);

test('hire and leave inside the month', () => {
  const list = [c('가상갑', '2026-12-10', '2027-12-09'), c('가상을', '2025-01-01', '2026-12-20')];
  assert.deepEqual(kinds(list, '2026-12'), [['가상갑', ['hire']], ['가상을', ['leave']]]);
  assert.deepEqual(kinds(list, '2027-12'), [['가상갑', ['leave']]]);
});

test('month boundaries: start on last day of previous month is not this month hire; end on the 1st is', () => {
  const list = [c('가상갑', '2026-11-30', ''), c('가상을', '2026-01-01', '2026-12-01')];
  assert.deepEqual(kinds(list, '2026-12'), [['가상을', ['leave']]]);
  assert.deepEqual(kinds(list, '2026-11'), [['가상갑', ['hire']]]);
});

test('renewals are neither hire nor leave; a gap makes a new hire', () => {
  const list = [c('가상갑', '2025-01-01', '2025-12-31'), c('가상갑', '2026-01-01', '2026-12-31'), c('가상갑', '2027-01-01', '')];
  assert.deepEqual(kinds(list, '2026-01'), []);
  assert.deepEqual(kinds(list, '2027-01'), []);
  assert.deepEqual(kinds(list, '2025-01'), [['가상갑', ['hire']]]);
  assert.deepEqual(employmentEvents(list).filter(e => e.kind === 'leave'), []);
  const gap = [c('가상을', '2025-01-01', '2025-06-30'), c('가상을', '2025-09-01', '2026-03-31')];
  assert.deepEqual(employmentEvents(gap).map(e => [e.kind, e.date]),
    [['hire', '2025-01-01'], ['leave', '2025-06-30'], ['hire', '2025-09-01'], ['leave', '2026-03-31']]);
});

test('open-ended and overlapping contracts', () => {
  assert.deepEqual(employmentEvents([c('가', '2026-01-01', '2026-06-30'), c('가', '2026-03-01', '')]).map(e => e.kind), ['hire']);
  assert.deepEqual(employmentEvents([c('가', '2026-01-01', '2026-12-31'), c('가', '2026-03-01', '2026-06-30')]).map(e => [e.kind, e.date]),
    [['hire', '2026-01-01'], ['leave', '2026-12-31']]);
  assert.deepEqual(employmentEvents([{ name: '가', start: '잘못' }, { name: '', start: '2026-01-01' }]), []);
  assert.equal(personKey('가', '1990-01-01'), '["가","1990-01-01"]');
});

test('check items and their due dates', () => {
  const events = employmentEvents([c('가상갑', '2026-12-10', ''), c('가상을', '2026-01-01', '2026-12-31'), c('가상병', '2026-01-01', '2026-12-01')]);
  const pick = month => dutiesFor(month, { staffEvents: events }).filter(d => ['insuranceAcq', 'insuranceLoss', 'severance'].includes(d.id)).map(d => [d.id, d.ref, d.due]);
  assert.deepEqual(pick('2026-12'), [['insuranceLoss', '가상병', '2026-12-02'], ['severance', '가상병', '2026-12-15'], ['insuranceAcq', '가상갑', '2026-12-11']]);
  assert.deepEqual(pick('2027-01'), [['insuranceLoss', '가상을', '2027-01-01'], ['severance', '가상을', '2027-01-14']]);
  const boundary = employmentEvents([c('가상정', '2026-11-30', '')]);
  assert.deepEqual(dutiesFor('2026-12', { staffEvents: boundary }).filter(d => d.id === 'insuranceAcq').map(d => d.due), ['2026-12-01']);
  assert.deepEqual(kinds([c('가상정', '2026-11-30', '')], '2026-12'), []);
  assert.deepEqual(dutiesFor('2026-11', { staffEvents: boundary }).filter(d => d.id === 'insuranceAcq'), []);
});

test('people are keyed by normalized name and birth', () => {
  const list = [{ name: '가 상갑', birth: '800101', start: '2025-01-01', end: '2025-12-31' }, { name: '가상갑', birth: '1980-01-01', start: '2026-01-01', end: '' }];
  assert.deepEqual(employmentEvents(list).map(e => [e.kind, e.date]), [['hire', '2025-01-01']]);
  assert.equal(personKey('가 상갑', '800101'), personKey('가상갑', '1980-01-01'));
});

test('same name, different birth: separate people and refs with MMDD only when they collide', () => {
  const events = employmentEvents([{ name: '가상동', birth: '1980-03-05', start: '2026-12-10' }, { name: '가상동', birth: '1990-07-21', start: '2026-12-12' },
    { name: '가상유일', birth: '1970-01-01', start: '2026-12-12' }]);
  assert.equal(events.length, 3);
  const refs = dutiesFor('2026-12', { staffEvents: events }).filter(d => d.id === 'insuranceAcq').map(d => d.ref);
  assert.deepEqual(refs, ['가상동 (0305)', '가상동 (0721)', '가상유일']);
  const one = dutiesFor('2026-12', { staffEvents: events.filter(e => e.birth === '1980-03-05') }).filter(d => d.id === 'insuranceAcq').map(d => d.ref);
  assert.deepEqual(one, ['가상동']);
});
