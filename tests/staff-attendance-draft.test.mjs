import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceDraft, attendanceKindPatch, attendanceTimePatch, documentDraft, parseClock, visitTagIssues, workedHours } from '../shared/staff-records.mjs';

const profile = { name: '김복지', organization: '센터', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8 };

test('attendance draft follows visits, leave and weekends, and leaves future or edited days alone', () => {
  const rows = documentDraft('attendance', '2026-11', profile).rows;
  rows[9] = { ...rows[9], kind: 'off', note: '공휴일' }; // already edited
  const visits = [{ date: '2026-11-07', recipient: '이수급', start: '10:00', end: '10:40' }]; // Saturday visit
  const drafted = attendanceDraft(rows, { profile, visits, leaveDates: [{ date: '2026-11-03', days: 0.5 }], today: '2026-11-20' });
  const byDate = date => drafted.find(row => row.date === date);
  assert.deepEqual([byDate('2026-11-02').kind, byDate('2026-11-02').start, byDate('2026-11-02').hours], ['work', '09:00', 8]);
  assert.deepEqual([byDate('2026-11-03').kind, byDate('2026-11-03').leaveDays], ['leave', 0.5]);
  assert.equal(byDate('2026-11-07').kind, 'work', 'a weekend visit is a work day');
  assert.equal(byDate('2026-11-08').kind, 'off');
  assert.deepEqual([byDate('2026-11-10').kind, byDate('2026-11-10').note], ['off', '공휴일'], 'edited days stay');
  assert.equal(byDate('2026-11-23').kind, 'pending', 'days after today stay open');
});

test('visit tags outside the hours or on a non-work day are flagged', () => {
  const visits = [{ date: '2026-11-02', recipient: '이수급', start: '08:30', end: '09:10' }, { date: '2026-11-02', recipient: '박수급', start: '', end: '' }];
  assert.deepEqual(visitTagIssues({ date: '2026-11-02', kind: 'work', start: '09:00', end: '18:00' }, visits), ['이수급 태그 08:30–09:10이 출퇴근 시간 밖입니다.']);
  assert.equal(visitTagIssues({ date: '2026-11-02', kind: 'work', start: '08:00', end: '18:00' }, visits).length, 0);
  assert.equal(visitTagIssues({ date: '2026-11-02', kind: 'off', start: '', end: '' }, visits).length, 2);
});

test('visitTagIssues treats a half day with times like a worked day', () => {
  const half = { date: '2026-11-02', kind: 'leave', start: '09:00', end: '13:30', leaveDays: 0.5 };
  assert.deepEqual(visitTagIssues(half, [{ date: '2026-11-02', recipient: 'A', start: '10:00', end: '11:00' }]), []);
  assert.equal(visitTagIssues(half, [{ date: '2026-11-02', recipient: 'A', start: '15:00', end: '16:00' }]).length, 1);
  assert.equal(visitTagIssues({ ...half, start: '', end: '', leaveDays: 1 }, [{ date: '2026-11-02', recipient: 'A', start: '10:00', end: '11:00' }]).length, 1);
});

test('a provisional month fills the days after today up to the given date', () => {
  const rows = documentDraft('attendance', '2026-11', profile).rows;
  rows[24] = { ...rows[24], kind: 'off', note: '휴무 예정' };
  const drafted = attendanceDraft(rows, { profile, leaveDates: [{ date: '2026-11-24', days: 1 }], today: '2026-11-20', through: '2026-11-30' });
  assert.equal(drafted.filter(row => row.kind === 'pending').length, 0);
  assert.deepEqual([22, 23, 24, 27].map(index => drafted[index].kind), ['work', 'leave', 'off', 'off']);
  assert.equal(drafted[24].note, '휴무 예정');
  assert.ok(drafted.every(row => !row.reviewed));
});

test('typed times are read the way people write them', () => {
  for (const [typed, expected] of [['9', '09:00'], ['18', '18:00'], ['930', '09:30'], ['1830', '18:30'], ['0900', '09:00'], ['9:5', '09:05'], ['9시 30분', '09:30'], ['9시', '09:00'], ['', ''], ['25', null], ['970', null], ['아침', null]]) assert.equal(parseClock(typed), expected, typed);
  assert.equal(parseClock('6', '09:00'), '18:00');
  assert.equal(parseClock('630', '09:00'), '18:30');
  assert.equal(parseClock('0630', '09:00'), '06:30', 'a leading zero is taken as written');
});

test('hours follow the typed times and the usual break', () => {
  assert.equal(workedHours('09:00', '18:00', profile), 8);
  assert.equal(workedHours('12:00', '18:00', profile), 5);
  assert.equal(workedHours('10:00', '14:00', profile), 4);
  assert.equal(workedHours('18:00', '09:00', profile), 0);
  assert.equal(workedHours('09:00', '18:00', { startTime: '09:00', endTime: '12:30', hours: 3.5 }), 8);
  const [row] = documentDraft('attendance', '2026-11', profile).rows;
  assert.deepEqual(attendanceKindPatch(row, 'work', profile), { kind: 'work', start: '09:00', end: '18:00', hours: 8 });
  assert.deepEqual(attendanceKindPatch({ ...row, start: '10:00', end: '18:00' }, 'work', profile), { kind: 'work' });
  assert.deepEqual(attendanceTimePatch(row, { start: '13:00' }, profile), { kind: 'work', start: '13:00', end: '18:00', hours: 4 });
  assert.deepEqual(attendanceTimePatch({ ...row, kind: 'work', start: '09:00', end: '18:00', hours: 8 }, { end: '' }, profile), { kind: 'work', start: '09:00', end: '', hours: 0 });
});
