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

test('근거는 선택한 지표만 포함하고 합계와 같은 중복·완료 기준을 쓴다',()=>{
  const visit={item:{name:'테스트',number:'L1234567890',date:'2026-01-02',flags:[],actual:{worker:'직 원',minutes:60,end:'11:00'}}};
  const missing={item:{...visit.item,actual:undefined,plan:{worker:'직원'},flags:['전송기록 없음']},
    status:'예외 처리 완료',history:[{reason:'기타'},{reason:'서비스 취소'}]};
  const detail=key=>summarizeMonth(month,batch,[visit,visit,missing,{...visit,orphan:true,open:true}],
    [{...visit.item,count:2,minutes:120}],key);
  for(const key of ['workers','singleDay','recipients','scheduledPeople','missing','서비스 취소','open','planned','incomplete','기타','visits']){
    const data=detail(key);
    assert.equal(data.rows.length,data.value,key);
    assert.ok(!JSON.stringify(data).includes(visit.item.number));
  }
  assert.equal(detail('minutes').value,120);
  assert.equal(detail('claimMinutes').rows[0].at(-1),'120분');
  assert.equal(detail('claims').value,2);
  assert.equal(detail('through'),null);
});
