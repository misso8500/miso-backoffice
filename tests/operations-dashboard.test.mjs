import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardMonths,summarizeMonth} from '../server/operations-dashboard.mjs';

const month='2026-01';
const batch={version:2,through:'2026-01-31T23:59'};
test('six months across year end and missing vs zero',()=>{
  assert.deepEqual(dashboardMonths(month),['2025-08','2025-09','2025-10','2025-11','2025-12',month]);
  assert.equal(summarizeMonth(month,{version:0},[],null).visits,null);
  const stats=summarizeMonth(month,batch,[],null);
  assert.equal(stats.visits,0);
  assert.equal(stats.missing,null);
  assert.equal(stats.claims,null);
});
test('worker days, incomplete time, orphan review and latest reason',()=>{
  const visit=(worker,date,end=true)=>({item:{number:'A',date,actual:{worker,end,minutes:60},flags:[]}});
  const cases=[visit('가 나',1),visit('가나',1),visit('다',2),visit('다',3,false),
    {...visit('라',4),orphan:true,open:true},
    {item:{number:'A',plan:{},flags:['전송기록 없음']},status:'예외 처리 완료',history:[{reason:'기타'},{reason:'서비스 취소'}]}];
  const stats=summarizeMonth(month,batch,cases,[{count:3,minutes:null}]);
  assert.equal(stats.visits,4);
  assert.equal(stats.recipients,1);
  assert.equal(stats.workers,2);
  assert.equal(stats.singleDay,1);
  assert.equal(stats.open,1);
  assert.equal(stats.missing,1);
  assert.equal(stats.reasons['서비스 취소'],1);
  assert.equal(stats.reasons['기타'],0);
  assert.equal(stats.minutes,null);
  assert.equal(stats.incomplete,1);
  assert.equal(stats.claims,3);
  assert.equal(stats.claimMinutes,null);
});
