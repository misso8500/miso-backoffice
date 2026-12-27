import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLongtermAttendance, applyTalkJournal, longtermAttendance, readTalkJournal, recognizedHours, routineJournalDays } from '../shared/staff-imports.mjs';
import { documentDraft } from '../shared/staff-records.mjs';

// The shape of 롱텀케어 "근무내역 조회": three header rows, then day columns where some days span two merged
// cells (exceljs repeats a merged value in every cell it covers).
function sheet(month, cells) {
  const fixed = ['NO', '성명', '생년월일', '직종', '의무사복', '사복가산제외', '근무형태', '총계', '합계', '주간', '야간', '휴가', '사유', '일수', '시간(시)', '퇴직(시)', '근무인정', '근무동'];
  const labels = ['1', '1', '2', '3', '4', '4', '5', '6', '7'];
  const value = { 1: '', 2: '0900\n1800', 3: '1200\n1800', 4: '본인\n연차', 5: '0800\n1200', 6: '0630\n1800', 7: '교육' };
  const days = labels.map(label => value[label]);
  return [
    [], ['', '', '', '대상년월', month.replace('-', ''), '출력일자', '2026-12-07'],
    [...fixed, ...labels], [...fixed, ...labels], [...fixed, ...labels],
    ['1', '김테스트', '90-01-01', '3.사회복지사', 'O', '', '전임', '35시간30분', '35시간30분', '27시간30분', '0시간0분', '8시간0분', '', '', '', '', '', '', ...days],
    ...cells,
  ];
}

test('each 롱텀케어 break rule', () => {
  assert.deepEqual([['1200', '1800'], ['1000', '1400'], ['0900', '1630']].map(([s, e]) => recognizedHours(s, e)), [5, 4, 6.5]);
  assert.deepEqual([['0900', '1730'], ['0900', '1230'], ['0900', '1800']].map(([s, e]) => recognizedHours(s, e, 'from9')), [8.5, 3.5, 8]);
});

test('recognized hours leave out the part of the day inside the 12:00–13:00 lunch hour', () => {
  assert.equal(recognizedHours('0900', '1800', 'lunch'), 8);
  assert.equal(recognizedHours('1200', '1800', 'lunch'), 5);
  assert.equal(recognizedHours('1300', '1800', 'lunch'), 5);
  assert.equal(recognizedHours('0800', '1200', 'lunch'), 4);
  assert.equal(recognizedHours('0630', '1800', 'lunch'), 10.5);
});

test('롱텀케어 work history becomes one attendance entry per day and keeps the sheet totals', () => {
  const result = longtermAttendance(sheet('2026-09', []), { month: '2026-09', name: '김테스트' });
  assert.deepEqual(result.days.map(day => [day.date.slice(8), day.kind, day.start, day.end, day.hours]), [
    ['01', 'off', '', '', 0], ['02', 'work', '09:00', '18:00', 8], ['03', 'work', '12:00', '18:00', 5],
    ['04', 'leave', '', '', 0], ['05', 'work', '08:00', '12:00', 4], ['06', 'work', '06:30', '18:00', 10.5], ['07', 'other', '', '', 0],
  ], 'merged day columns are read once');
  assert.equal(result.days[6].note, '교육');
  assert.equal(result.worked, 27.5);
  assert.equal(result.sheetWorked, 27.5);
  assert.equal(result.sheetLeave, 8);
  assert.throws(() => longtermAttendance(sheet('2026-08', []), { month: '2026-09', name: '김테스트' }), /2026년 8월/);
  assert.throws(() => longtermAttendance(sheet('2026-09', []), { month: '2026-09', name: '이없음' }), /이없음/);
  assert.throws(() => longtermAttendance([['다른 파일']], { month: '2026-09', name: '김테스트' }), /근무내역 조회 파일이 아닙니다/);

  const rows = documentDraft('attendance', '2026-09', { name: '김테스트', organization: '센터', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8 }).rows;
  const applied = applyLongtermAttendance(rows, result.days);
  assert.deepEqual([applied[1].kind, applied[1].hours, applied[3].kind, applied[3].leaveDays], ['work', 8, 'leave', 1]);
  assert.equal(applied[10].kind, 'pending', 'days missing from the sheet stay as they were');
});

test('a chat journal draft fills only empty cells and joins items with commas', () => {
  const draft = readTalkJournal({ kind: 'talk-journal', worker: '김테스트', month: '2026-09', days: [
    { date: '2026-09-02', morning: ['RFID 확인', '급여대장 산출작업'], afternoon: ['본인부담금 명세서 작성'], other: ['확인 필요: 라운딩'] },
    { date: '2026-09-03', morning: ['서류 정리'], afternoon: [], other: [] },
    { date: '2026-10-01', morning: ['다른 달'], afternoon: [], other: [] },
  ] }, { month: '2026-09' });
  assert.equal(draft.days.length, 2, 'days from another month are dropped');
  const rows = documentDraft('journal', '2026-09', { name: '김테스트', organization: '센터', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8 }).rows;
  rows[2] = { ...rows[2], morning: '직접 쓴 내용', reviewed: true };
  const result = applyTalkJournal(rows, draft.days);
  assert.equal(result.rows[1].morning, 'RFID 확인, 급여대장 산출작업');
  assert.equal(result.rows[1].afternoon, '본인부담금 명세서 작성');
  assert.equal(result.rows[1].other, '확인 필요: 라운딩');
  assert.equal(result.rows[2].morning, '직접 쓴 내용', 'written text is never replaced');
  assert.equal(result.rows[2].reviewed, true);
  assert.deepEqual([result.filled, result.kept], [1, 1]);
  assert.throws(() => readTalkJournal({ kind: 'talk-journal', month: '2026-08', days: [] }, { month: '2026-09' }), /2026-08/);
  assert.throws(() => readTalkJournal({ days: [] }, { month: '2026-09' }), /초안 파일이 아닙니다/);
});

test('routine work follows the part of the month, on work days only, and keeps written text', () => {
  const day = (date, kind = 'work', start = '09:00', end = '18:00') => ({ date: `2026-09-${date}`, kind, start, end, hours: kind === 'work' ? 8 : 0 });
  const days = routineJournalDays([day('10'), day('11'), day('20'), day('21'), day('22', 'off', '', ''), day('23', 'leave', '', ''), day('24', 'work', '09:00', '12:30'), day('25', 'work', '13:00')]);
  assert.deepEqual(days.map(item => item.date.slice(-2)), ['10', '11', '20', '21', '24', '25']);
  assert.deepEqual(days[0], { date: '2026-09-10', morning: ['RFID 체크', '근로자 근무시간 계산'], afternoon: ['급여대장 작성 및 산출'], other: [] });
  assert.deepEqual([days[1].afternoon, days[2].afternoon], [['급여 이의 신청 확인'], ['급여 이의 신청 확인']]);
  assert.deepEqual(days[3].afternoon, ['본인부담금 수납대장·명세서 작성', '청구 밑작업']);
  assert.deepEqual([days[4].morning.length, days[4].afternoon.length, days[5].morning.length, days[5].afternoon.length], [4, 0, 0, 4]);
  const rows = documentDraft('journal', '2026-09', { name: '김테스트' }).rows;
  rows[9] = { ...rows[9], morning: '직접 쓴 내용' };
  const result = applyTalkJournal(rows, days);
  assert.deepEqual([result.rows[9].morning, result.rows[9].afternoon, result.rows[21].morning], ['직접 쓴 내용', '급여대장 작성 및 산출', '']);
});
