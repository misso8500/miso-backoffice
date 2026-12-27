import test from 'node:test'; import assert from 'node:assert/strict';
import { suggestMemo } from '../shared/memo-suggest.mjs';
const T = '2026-12-27';
test('rfid reasons', () => {
  assert.deepEqual(suggestMemo('가나다 11일 미전송(응급실)', '가나다', T), { destination: 'rfid', date: '2026-12-11', names: ['가나다'] });
  assert.equal(suggestMemo('라마바 님 26-12-19(토) 0500시작 변경', '라마바', T).date, '2026-12-19');
  assert.equal(suggestMemo('20261207 사아자-차카타 종료미전송', '사아자, 차카타', T).date, '2026-12-07');
});
test('payroll and visit prep are suggested but not R1 destinations', () => {
  assert.equal(suggestMemo('11월 가나다-라마바 차량동행 2회 이용(12월 급여 지급시 적용)', '', T).destination, 'payroll');
  assert.equal(suggestMemo('가나다 님 달력 9.10월 / 제공기록지 9.10월', '가나다', T).destination, 'visitPrep');
});
test('journal, task, none', () => {
  assert.equal(suggestMemo('어제 차량 사용 120 → 1977', '', T).destination, 'journal');
  assert.equal(suggestMemo('직원상담일지 4건 작성', '', T).destination, 'task');
  assert.equal(suggestMemo('456', '', T).destination, 'none');
});
test('day-only date before today+15 stays in this month, otherwise previous month', () => {
  assert.equal(suggestMemo('가나다 3일 미전송', '', '2026-12-27').date, '2026-12-03');
  assert.equal(suggestMemo('가나다 30일 미전송', '', '2026-12-02').date, '2026-11-30');
});
test('edge cases: no false day match, invalid dates, month/year forms', () => {
  assert.equal(suggestMemo('11월 차량동행 2회', '', T).date, null);
  assert.equal(suggestMemo('2월 30일 제출', '', T).date, null);
  assert.equal(suggestMemo('0500시작', '', T).destination, 'rfid');
  assert.equal(suggestMemo('12월 5일 제출', '', T).date, '2026-12-05');
  assert.equal(suggestMemo('30일 확인', '', '2027-01-02').date, '2026-12-30');
  assert.deepEqual(suggestMemo('x', '가나다 라마바,사아자', T).names, ['가나다', '라마바', '사아자']);
  assert.deepEqual(suggestMemo('x', '', T).names, []);
});
