import test from 'node:test';
import assert from 'node:assert/strict';
import {missingStatus,nextAction} from '../src/lib/month-workflow.ts';

const data={version:1,through:'2026-11-30T23:59',unlinked:0,open:0,manual:0,missing:0,
  uncovered:0,upcoming:0,provided:3,payroll:0,hasClaims:false};
test('자료 등록과 미해결 항목을 마감보다 먼저 안내한다',()=>{
  assert.equal(nextAction(data,0).target,'달력');
  for(const [patch,target] of [
    [{version:0},'전송자료'],[{through:''},'확인 필요'],
    [{open:1,missing:1,manual:1},'수기 처리 중'],[{open:1,missing:1},'미해결 전송 누락'],
    [{open:1},'확인 필요'],[{unlinked:1},'배정 미연결'],
    [{uncovered:1},'자료 범위 미확인'],[{upcoming:1},'전송자료'],[{provided:0},'전송자료']
  ]){
    const action=nextAction({...data,...patch},1);
    assert.equal(action.target,target);
    assert.ok(action.stage<3);
  }
});
test('저장 대장과 청구 자료 등록 상태를 구분하고 지급 완료를 추정하지 않는다',()=>{
  assert.equal(nextAction({...data,payroll:null},1).target,'근무시간');
  assert.equal(nextAction({...data,payroll:2},1).target,'저장 대장 미반영');
  assert.equal(nextAction(data,1).label,'청구 자료 확인');
  assert.equal(nextAction({...data,hasClaims:true},1).label,'청구·급여 최종 대조');
});

test('누락 0건과 미등록·조회 범위 부족을 구분하고 부분 조회 중에는 조회한 일정만 센다',()=>{
  assert.deepEqual(missingStatus(data,1),{label:'0건',target:'미해결 전송 누락'});
  assert.equal(missingStatus(data,0).target,'달력');
  assert.equal(missingStatus({...data,version:0},1).target,'전송자료');
  assert.equal(missingStatus({...data,through:''},1).label,'기준 시각 미설정');
  assert.equal(missingStatus({...data,upcoming:2},1).label,'조회분 0건');
  const partial={...data,uncovered:1};
  assert.deepEqual(missingStatus(partial,1),{label:'조회 범위 부족',target:'자료 범위 미확인'});
  assert.equal(nextAction({...partial,missing:1,open:1},1).target,'자료 범위 미확인');
  assert.deepEqual(missingStatus({...partial,missing:1},1),{label:'조회분 1건',target:'미해결 전송 누락'});
});
