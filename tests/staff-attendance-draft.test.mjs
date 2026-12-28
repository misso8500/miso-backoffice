import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceDraft, documentDraft, visitTagIssues } from '../shared/staff-records.mjs';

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
