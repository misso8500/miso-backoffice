import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPreset, applyPresetToDates, monthSummary, dayEvidence, fitToVisits, journalLine } from '../shared/attendance-board.mjs';

const profile = { startTime: '09:00', endTime: '18:00', hours: 8 };
const blank = date => ({ date, reviewed: true, kind: 'pending', start: '', end: '', hours: 0, leaveDays: 1, note: '', signature: '', morning: '', afternoon: '', unknown: '', morningNote: '', afternoonNote: '', other: '' });

test('amHalf starts after half of the span, hours/2, leaveDays 0.5', () => {
  const row = applyPreset(blank('2026-12-01'), 'amHalf', profile);
  assert.deepEqual({ kind: row.kind, start: row.start, end: row.end, hours: row.hours, leaveDays: row.leaveDays, reviewed: row.reviewed }, { kind: 'leave', start: '13:30', end: '18:00', hours: 4, leaveDays: 0.5, reviewed: false });
});
test('pmHalf ends before half of the span', () => {
  const row = applyPreset(blank('2026-12-01'), 'pmHalf', profile);
  assert.equal(row.end, '13:30'); assert.equal(row.start, '09:00'); assert.equal(row.hours, 4); assert.equal(row.kind, 'leave'); assert.equal(row.leaveDays, 0.5);
});
test('full, leave, off presets', () => {
  assert.deepEqual(applyPreset(blank('d'), 'full', profile), { ...blank('d'), reviewed: false, kind: 'work', start: '09:00', end: '18:00', hours: 8, leaveDays: 1 });
  assert.deepEqual(applyPreset(blank('d'), 'leave', profile), { ...blank('d'), reviewed: false, kind: 'leave', hours: 0, leaveDays: 1 });
  assert.deepEqual(applyPreset(blank('d'), 'off', profile), { ...blank('d'), reviewed: false, kind: 'off', hours: 0, leaveDays: 1 });
});
test('custom hours = profile.hours x worked/profile span, floored to 0.5 (09:00-15:20 -> 5.5)', () => {
  const row = applyPreset(blank('d'), { custom: { start: '09:00', end: '15:20' } }, profile);
  assert.equal(row.hours, 5.5); assert.equal(row.kind, 'work'); assert.equal(row.leaveDays, 1);
});
test('custom with start >= end throws', () => {
  assert.throws(() => applyPreset(blank('d'), { custom: { start: '18:00', end: '09:00' } }, profile));
  assert.throws(() => applyPreset(blank('d'), { custom: { start: '09:00', end: '09:00' } }, profile));
});
test('applyPresetToDates skips exactly the future date and the planned-leave date', () => {
  const rows = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-30'].map(blank);
  const out = applyPresetToDates(rows, ['2026-12-01', '2026-12-02', '2026-12-30'], 'full', { profile, today: '2026-12-27', leaveDates: [{ date: '2026-12-02', days: 1 }] });
  assert.deepEqual(out.skipped, [{ date: '2026-12-02', reason: 'plannedLeave' }, { date: '2026-12-30', reason: 'future' }]);
  assert.equal(out.rows[0].kind, 'work'); assert.equal(out.rows[1].kind, 'pending'); assert.equal(out.rows[3].kind, 'pending'); assert.equal(out.rows[2].kind, 'pending');
});
test('leave preset is allowed on a planned-leave day', () => {
  const out = applyPresetToDates([blank('2026-12-02')], ['2026-12-02'], 'leave', { profile, today: '2026-12-27', leaveDates: [{ date: '2026-12-02', days: 1 }] });
  assert.deepEqual(out.skipped, []); assert.equal(out.rows[0].kind, 'leave');
});
test('monthSummary counts days, hours, leave, pending, tag issues', () => {
  const p = (d, k) => applyPreset(blank(d), k, profile);
  const rows = [p('2026-12-01', 'full'), p('2026-12-02', 'full'), p('2026-12-03', 'amHalf'), p('2026-12-04', 'leave'), p('2026-12-05', 'off'), blank('2026-12-06')];
  const visits = [{ date: '2026-12-03', recipient: 'A', start: '10:00', end: '11:00' }, { date: '2026-12-01', recipient: 'B', start: '10:00', end: '11:00' }];
  assert.deepEqual(monthSummary(rows, visits), { workHours: 20, workDays: 3, leaveDays: 1.5, offDays: 1, pending: 1, issues: 1 });
});
test('dayEvidence flags an open tag and filters by date', () => {
  const visits = [{ date: 'd1', recipient: 'A', start: '10:00', end: '' }, { date: 'd2', recipient: 'B', start: '10:00', end: '11:00' }];
  const executions = [{ id: '1', version: 1, date: 'd1', period: 'morning', content: 'x' }, { id: '2', version: 1, date: 'd2', period: 'morning', content: 'y', fromMemo: true }];
  const e = dayEvidence('d1', { visits, executions });
  assert.equal(e.openTag, true); assert.equal(e.visits.length, 1); assert.deepEqual(e.executions.map(x => x.fromMemo), [false]);
  assert.equal(dayEvidence('d2', { visits, executions }).openTag, false);
  assert.equal(dayEvidence('d2', { visits, executions }).executions[0].fromMemo, true);
});
test('fitToVisits extends to tags; hours = profile.hours x worked/profile span, floored to 0.5 (09:00-19:40 -> 9)', () => {
  const row = { ...blank('d'), kind: 'work', start: '09:00', end: '18:00', hours: 8 };
  const fit = fitToVisits(row, [{ date: 'd', recipient: 'A', start: '17:50', end: '19:40' }], profile);
  assert.equal(fit.end, '19:40'); assert.equal(fit.start, '09:00'); assert.equal(fit.hours, 9); assert.equal(fit.reviewed, false);
});
test('fitToVisits returns null with no tag or an open tag', () => {
  const row = { ...blank('d'), kind: 'work', start: '09:00', end: '18:00', hours: 8 };
  assert.equal(fitToVisits(row, [], profile), null);
  assert.equal(fitToVisits(row, [{ date: 'd', recipient: 'A', start: '17:50', end: '' }], profile), null);
});
test('journalLine splits by period; unknown goes to morning; visits by 12:00', () => {
  const ev = {
    visits: [{ date: 'd', recipient: '김OO', start: '14:00', end: '15:00' }],
    executions: [{ id: '1', version: 1, date: 'd', period: 'morning', content: '상담', fromMemo: false }, { id: '2', version: 1, date: 'd', period: 'unknown', content: '전화', fromMemo: false }, { id: '3', version: 1, date: 'd', period: 'morning', content: '상담', fromMemo: false }],
    openTag: false,
  };
  assert.deepEqual(journalLine('d', ev), { morning: '상담, 전화', afternoon: '김OO 라운딩' });
});
test('dayEvidence derives fromMemo from stamped; no flag -> false', () => {
  const executions = [{ id: '1', version: 1, date: 'd', period: 'morning', content: 'a', stamped: true }, { id: '2', version: 1, date: 'd', period: 'morning', content: 'b' }];
  assert.deepEqual(dayEvidence('d', { executions }).executions.map(x => x.fromMemo), [true, false]);
});
test('journalLine puts a visit with no start into the morning', () => {
  assert.deepEqual(journalLine('d', { visits: [{ date: 'd', recipient: '박OO', start: '', end: '' }], executions: [], openTag: false }), { morning: '박OO 라운딩', afternoon: '' });
});
test('fitToVisits returns null for non-work rows', () => {
  assert.equal(fitToVisits({ ...blank('d'), kind: 'leave' }, [{ date: 'd', recipient: 'A', start: '10:00', end: '11:00' }], profile), null);
});
test('zero-span profile falls back to profile.hours; odd span rounds half to whole minutes', () => {
  assert.equal(applyPreset(blank('d'), { custom: { start: '09:00', end: '10:00' } }, { startTime: '09:00', endTime: '09:00', hours: 8 }).hours, 8);
  assert.equal(applyPreset(blank('d'), 'amHalf', { startTime: '09:00', endTime: '09:01', hours: 8 }).start, '09:01');
});

// The server only accepts leaveDays 0.5 or 1 (1 is the stored default on non-leave days).
test('every preset keeps leaveDays server-valid, and full work days add no leave to the summary', () => {
  for (const k of ['full', 'amHalf', 'pmHalf', 'leave', 'off', { custom: { start: '09:00', end: '17:00' } }]) assert.ok([0.5, 1].includes(applyPreset(blank('d'), k, profile).leaveDays), JSON.stringify(k));
  const imported = { ...blank('2026-12-01'), kind: 'work', start: '09:00', end: '18:00', hours: 8, leaveDays: 1 };
  assert.equal(monthSummary([imported], []).leaveDays, 0);
});

// Ruling K: half days are kind 'leave' with leaveDays 0.5 and the worked times kept (as staff-imports does).
test('a half day counts its worked hours and day, and 0.5 leave', () => {
  const half = applyPreset(blank('2026-12-03'), 'amHalf', profile);
  assert.deepEqual(monthSummary([half], []), { workHours: 4, workDays: 1, leaveDays: 0.5, offDays: 0, pending: 0, issues: 0 });
});
test('fitToVisits works on a half day with times', () => {
  const half = applyPreset(blank('d'), 'pmHalf', profile);
  const fit = fitToVisits(half, [{ date: 'd', recipient: 'A', start: '13:00', end: '14:00' }], profile);
  assert.equal(fit.end, '14:00'); assert.equal(fit.kind, 'leave'); assert.equal(fit.leaveDays, 0.5);
});

test('half-day hours are floored to 0.5 (7.5h profile → 3.5h)', () => {
  const p75 = { startTime: '09:00', endTime: '17:30', hours: 7.5 };
  assert.equal(applyPreset(blank('d'), 'amHalf', p75).hours, 3.5);
  assert.equal(applyPreset(blank('d'), 'pmHalf', p75).hours, 3.5);
});
