import test from 'node:test';
import assert from 'node:assert/strict';
import {initialRecord,validateRecord} from '../shared/manual-record.mjs';
const item={date:'2026-11-02',plan:{start:'10:00',end:'11:00',worker:'예정자'}};
const person={birth_date:'1941-01-01',care_grade:'3등급'};
const meta={provider:'테스트',code:'0000000000'};
test('계획값·서명·서비스 항목은 실제 제공 내용으로 자동 기재하지 않는다',()=>{
  const record=initialRecord(item,person,meta);
  assert.equal(record.worker+record.start+record.end+record.total,'');
  assert.ok(record.tasks.every(v=>!v));assert.ok(record.changes.every(v=>!v));
  assert.equal(record.code,meta.code);assert.equal(record.birth,person.birth_date);
  assert.equal(validateRecord(record),'');
});
test('종료 누락은 총시간으로 채우지 않고 시각 역전·초과 시간은 차단한다',()=>{
  const actual={worker:'직원',start:'2026-11-02 09:01:23',end:null,minutes:60};
  const partial=initialRecord({...item,actual},person,meta);
  assert.equal(partial.start,'09:01');assert.equal(partial.end+partial.total,'');
  const complete=initialRecord({...item,actual:{...actual,end:'2026-11-02 10:02:01'}},person,meta);
  assert.equal(complete.total,'60');assert.equal(complete.end,'10:02');
  assert.match(validateRecord({...complete,end:'09:00'}),/시각/);
  assert.match(validateRecord({...complete,times:['50','15','','','','']}),/총시간/);
});
