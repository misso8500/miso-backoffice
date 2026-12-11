import test from 'node:test';
import assert from 'node:assert/strict';
import {completionCell,completionProgress} from '../src/lib/staff-training-print.ts';

test('a completed item shows month.day and the method', () => {
  assert.deepEqual(completionCell({date:'2026-03-02',method:'online'}, true), {kind:'done',text:'03.02 온라인'});
  assert.deepEqual(completionCell({date:'2026-11-20',method:'center'}, false), {kind:'done',text:'11.20 센터 대면'});
  assert.deepEqual(completionCell({date:'2026-04-05',method:'other'}, null), {kind:'done',text:'04.05 기타'});
});
test('without a completion: required → 미수료, unknown birth year → 생년 확인, otherwise —', () => {
  assert.deepEqual(completionCell(null, true), {kind:'missing',text:'미수료'});
  assert.deepEqual(completionCell(null, null), {kind:'unknown',text:'생년 확인'});
  assert.deepEqual(completionCell(null, false), {kind:'none',text:'—'});
  assert.deepEqual(completionCell(null, undefined), {kind:'none',text:'—'});
});
test('progress counts only required items', () => {
  const entries = {a:{date:'2026-01-02',method:'online'}, c:{date:'2026-01-03',method:'online'}};
  assert.deepEqual(completionProgress(['a','b','c','d'], {a:true,b:true,c:false,d:null}, id => entries[id] ?? null), {done:1,due:2});
});
