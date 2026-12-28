import test from 'node:test';
import assert from 'node:assert/strict';
import {rfidSteps} from '../src/lib/rfid-steps.ts';

const view=s=>s.map(x=>`${x.id}:${x.tone}:${x.text}`);
test('nothing uploaded: transfer todo, calendar warn, compare pending', () => {
  assert.deepEqual(view(rfidSteps({transferVersion:0,calendarCount:0,open:0})),['transfer:todo:올리지 않음','calendar:warn:등록 0명','compare:pending:앞 단계 필요']);
});
test('transfers without calendars still needs the calendar step', () => {
  assert.deepEqual(view(rfidSteps({transferVersion:2,calendarCount:0,open:5})),['transfer:done:등록됨','calendar:warn:등록 0명','compare:pending:앞 단계 필요']);
});
test('both ready with open anomalies', () => {
  assert.deepEqual(view(rfidSteps({transferVersion:1,calendarCount:12,open:3})).slice(1),['calendar:done:12명 등록','compare:late:미해결 3건']);
});
test('both ready and all resolved', () => {
  assert.equal(view(rfidSteps({transferVersion:1,calendarCount:12,open:0}))[2],'compare:done:미해결 없음');
});
test('labels name the three steps in order', () => {
  assert.deepEqual(rfidSteps({transferVersion:0,calendarCount:0,open:0}).map(s=>s.label),['① 전송내역','② 급여제공 달력','③ 대조 결과']);
});
