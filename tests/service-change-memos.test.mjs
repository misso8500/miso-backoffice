import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceChanges} from '../server/service-change-memos.mjs';

const person={enabled:true,service_start_date:'2026-01-01',service_end_date:'2027-05-31'};
const kinds=(date,p={},pause)=>serviceChanges({...person,...p},pause,date).map(c=>c.kind);
test('월말 보정한 갱신 시점과 종료일, 신규와 임시등록 구분',()=>{
  assert.deepEqual(kinds('2027-02-27'),[]);
  assert.deepEqual(kinds('2027-02-28'),['renewal']);
  assert.deepEqual(kinds('2027-05-31'),['renewal']);
  assert.deepEqual(kinds('2027-05-31',{enabled:false}),['end']);
  assert.deepEqual(kinds('2027-05-31',{service_end_date:'2027-05-30'}),['end']);
  assert.deepEqual(kinds('2027-06-01'),['end']);
  assert.deepEqual(kinds('2027-06-08'),[]);
  assert.deepEqual(kinds('2026-01-01'),['start']);
  assert.deepEqual(kinds('2026-01-01',{is_draft:true}),[]);
});
test('중지 중에도 갱신은 유지하고 실제 복귀 후에만 재개한다',()=>{
  const pause={id:'pause',start_date:'2027-01-01',expected_return_date:'2027-03-01'};
  assert.deepEqual(kinds('2027-03-10',{},pause),['pause','renewal']);
  assert.deepEqual(kinds('2027-03-10',{},{...pause,returned_date:'2027-03-10'}),['resume','renewal']);
});
test('계약 화면의 복귀 및 재계약과 신규를 구분한다',()=>{
  const contract={date:'2026-01-01',id:'c',service_start_date:'2026-01-01'};
  for(const [type,kind] of [['restored','resume'],['recontracted','recontract']]){
    const rows=serviceChanges(person,null,'2026-01-01',{...contract,type});
    assert.deepEqual(rows.map(r=>r.kind),[kind]);
  }
});
