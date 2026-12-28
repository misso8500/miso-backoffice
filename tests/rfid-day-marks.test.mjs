import test from 'node:test';
import assert from 'node:assert/strict';
import {dayMarks,recipientCounts} from '../src/lib/rfid-day-marks.ts';

const d=(date,o={})=>({date,plan:{start:'09:00',end:'10:00'},actual:{start:'09:00',end:'10:00',minutes:60,worker:'w'},mark:null,flags:[],reason:'',...o});
const r=days=>({key:'L1',name:'가',careNumber:'L1',hasCalendar:true,days,open:0,reasoned:0});

test('the worst visit of the day wins: open over done', () => {
  assert.deepEqual(dayMarks(r([d('2026-11-03'),d('2026-11-03',{mark:'open'})])).get('2026-11-03'),{tone:'late',text:'미해결'});
});
test('reason is warn, actual only is done, plan only is todo', () => {
  const m=dayMarks(r([d('2026-11-04',{mark:'reason'}),d('2026-11-02'),d('2026-11-25',{actual:null})]));
  assert.deepEqual(m.get('2026-11-04'),{tone:'warn',text:'사유'});
  assert.deepEqual(m.get('2026-11-02'),{tone:'done',text:'전송'});
  assert.deepEqual(m.get('2026-11-25'),{tone:'todo',text:'예정'});
});
test('reason beats done on the same day', () => {
  assert.equal(dayMarks(r([d('2026-11-05'),d('2026-11-05',{mark:'reason'})])).get('2026-11-05').text,'사유');
});
test('no recipient gives an empty map', () => {
  assert.equal(dayMarks(undefined).size,0);
});
test('recipientCounts counts open, reasoned and sent days', () => {
  assert.deepEqual(recipientCounts(r([d('2026-11-02'),d('2026-11-03'),d('2026-11-03',{mark:'open'}),d('2026-11-04',{mark:'reason'}),d('2026-11-25',{actual:null})])),{open:1,reason:1,sent:1});
});
