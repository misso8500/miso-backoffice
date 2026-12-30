import test from 'node:test';
import assert from 'node:assert/strict';
import {activeChanges,effectivePlan,canRevert,validateChange} from '../shared/schedule-changes.mjs';
import {compareCalendar,needsReview} from '../shared/calendar-comparison.mjs';
import {visitResult} from '../shared/rfid-compare-view.mjs';

const D='2026-11-01';
const plan={date:D,worker:'담당',start:'09:00',end:'10:00',kind:'방문'};
const row={name:'예시',number:'L0000000001',kind:'자동전송',start:D+' 09:00:00',end:D+' 10:00:00',minutes:60,worker:'담당',active:true,service:'방문요양'};
const at=(s,e)=>({...row,start:D+' '+s+':00',end:D+' '+e+':00'});
const noon='2026-11-01T18:00';
let n=0;
const change=(kind,before,after,extra={})=>({id:'c'+(++n),month:'2026-11',recipientId:'r1',date:D,kind,before,after,reason:'사유',actorId:'u1',createdAt:'2026-11-0'+Math.min(9,n)+'T00:00:00Z',...extra});
const v=(start,end,worker='담당')=>({date:D,start,end,worker:{name:worker}});
const judge=(changes,rows)=>{
  const {visits}=effectivePlan([plan],changes);
  return compareCalendar([{name:row.name,careNumber:row.number,schedule:visits}],rows,noon,noon);
};
const flags=(changes,rows)=>judge(changes,rows).map(r=>r.flags);
const time=()=>change('time',v('09:00','10:00'),v('11:00','12:00'));

test('변경이 없으면 기존 판정과 같다',()=>{
  assert.deepEqual(flags([],[row]),[['정상']]);
});
test('시간 변경: 새 시간대로 전송이면 정상',()=>{
  assert.deepEqual(flags([time()],[at('11:00','12:00')]),[['정상']]);
});
test('시간 변경: 원래 시간대로 전송이면 일정 수정',()=>{
  const r=judge([time()],[row]);
  assert.ok(r[0].flags.includes('일정 수정'));
  assert.ok(needsReview(r[0]));
});
test('취소: 전송 없으면 정상(취소됨), 요약은 ok',()=>{
  const r=judge([change('cancel',v('09:00','10:00'),null)],[]);
  assert.deepEqual(r.map(x=>x.flags),[['취소됨']]);
  assert.ok(!needsReview(r[0]));
  assert.equal(visitResult({item:r[0]}).kind,'ok');
});
test('취소: 전송 있으면 계획 외 제공',()=>{
  const r=flags([change('cancel',v('09:00','10:00'),null)],[row]);
  assert.ok(r.some(f=>f.includes('계획 외 제공')));
});
test('추가: 전송 있으면 정상, 없으면 전송기록 없음',()=>{
  const add=change('add',null,v('14:00','15:00'));
  assert.deepEqual(flags([add],[row,at('14:00','15:00')]),[['정상'],['정상']]);
  assert.deepEqual(flags([add],[row]),[['정상'],['전송기록 없음']]);
});
test('대체: 대체 요원이면 정상, 원래 요원이면 요원 다름(오류 아님)',()=>{
  const sub=change('substitute',v('09:00','10:00'),v('09:00','10:00','대체'));
  assert.deepEqual(flags([sub],[{...row,worker:'대체'}]),[['정상']]);
  const r=judge([sub],[row]);
  assert.deepEqual(r[0].flags,['요원 다름']);
  assert.ok(!needsReview(r[0]));
  assert.equal(visitResult({item:r[0]}).kind,'ok');
});
test('activeChanges는 되돌린 변경과 revert를 뺀다',()=>{
  const a=time(),b=change('cancel',v('11:00','12:00'),null);
  const r=change('revert',null,null,{targetId:b.id});
  assert.deepEqual(activeChanges([r,b,a]).map(c=>c.id),[a.id]);
});
test('이미 바뀐 방문은 직전 변경 뒤 시간으로 찾는다',()=>{
  const a=time(),b=change('time',v('11:00','12:00'),v('13:00','14:00'));
  const {visits,warnings}=effectivePlan([plan],[a,b]);
  assert.equal(visits[0].start,'13:00');
  assert.equal(visits[0].original.start,'09:00');
  assert.equal(visits[0].changeId,b.id);
  assert.deepEqual(warnings,[]);
});
test('새 판에 반영된 변경은 applied-in-calendar, 없어지면 visit-missing, 다르면 calendar-differs',()=>{
  const a=time();
  const applied=effectivePlan([{...plan,start:'11:00',end:'12:00'}],[a]);
  assert.deepEqual(applied.warnings,[{changeId:a.id,kind:'applied-in-calendar'}]);
  assert.equal(applied.visits[0].start,'11:00');
  assert.deepEqual(effectivePlan([],[a]).warnings,[{changeId:a.id,kind:'visit-missing'}]);
  const differs=effectivePlan([{...plan,start:'15:00',end:'16:00'}],[a]);
  assert.deepEqual(differs.warnings,[{changeId:a.id,kind:'calendar-differs'}]);
});
test('canRevert: 나중 변경이 같은 방문을 가리키면 막는다',()=>{
  const a=time(),b=change('time',v('11:00','12:00'),v('13:00','14:00'));
  assert.deepEqual(canRevert([a,b],a.id),{ok:false,reason:'나중 변경을 먼저 되돌리세요'});
  assert.deepEqual(canRevert([a,b],b.id),{ok:true});
  const r=change('revert',null,null,{targetId:b.id});
  assert.deepEqual(canRevert([a,b,r],a.id),{ok:true});
  assert.equal(canRevert([a,b,r],b.id).ok,false);
});
test('같은 날 두 방문 중 하나만 바꾸면 다른 방문은 그대로다',()=>{
  const late={...plan,start:'14:00',end:'15:00'};
  const {visits}=effectivePlan([plan,late],[time()]);
  assert.equal(visits[0].start,'11:00');
  assert.deepEqual(visits[1],late);
});
test('두 번 바꾼 뒤 첫 변경 되돌리기는 막히고, 둘째를 되돌리면 풀린다',()=>{
  const a=time(),b=change('time',v('11:00','12:00'),v('13:00','14:00'));
  assert.deepEqual(canRevert([a,b],a.id),{ok:false,reason:'나중 변경을 먼저 되돌리세요'});
  const r=change('revert',null,null,{targetId:b.id});
  assert.deepEqual(canRevert([a,b,r],a.id),{ok:true});
});
test('새 판에 바꾼 방문이 없어도 변경은 적용하고 visit-missing 경고',()=>{
  const a=time();
  const {visits,warnings}=effectivePlan([],[a]);
  assert.deepEqual(warnings,[{changeId:a.id,kind:'visit-missing'}]);
  assert.equal(visits.length,1);
  assert.equal(visits[0].start,'11:00');
  assert.equal(visits[0].changeId,a.id);
  assert.equal(visits[0].original.start,'09:00');
});
const B={...plan,start:'11:00',end:'12:00'};
test('validateChange: 같은 날 같은 시간으로 옮기면 막아 canRevert 오차단이 생기지 않는다',()=>{
  const {visits}=effectivePlan([plan,B],[]);
  assert.deepEqual(validateChange(visits,time()),{ok:false,reason:'같은 날 같은 시간 방문이 이미 있어요'});
  assert.equal(validateChange(visits,change('add',null,v('11:00','12:00'))).ok,false);
  assert.deepEqual(validateChange(visits,change('time',v('09:00','10:00'),v('13:00','14:00'))),{ok:true});
  assert.deepEqual(validateChange(visits,change('substitute',v('11:00','12:00'),v('11:00','12:00','대체'))),{ok:true});
  assert.equal(validateChange(visits,change('cancel',v('15:00','16:00'),null)).ok,false);
  assert.equal(validateChange([plan,{...plan}],change('cancel',v('09:00','10:00'),null)).ok,false);
});
test('새 판 다른 시간 방문 하나: 변경이 그 방문을 대신한다',()=>{
  const a=time(),moved={...plan,start:'15:00',end:'16:00'};
  const {visits,warnings}=effectivePlan([moved],[a]);
  assert.deepEqual(warnings,[{changeId:a.id,kind:'calendar-differs'}]);
  assert.equal(visits.length,1);
  assert.equal(visits[0].start,'11:00');
  assert.equal(visits[0].original.start,'15:00');
  const c=change('cancel',v('09:00','10:00'),null);
  const cancelled=effectivePlan([moved],[c]);
  assert.equal(cancelled.visits.length,1);
  assert.equal(cancelled.visits[0].cancelled,true);
  assert.deepEqual(cancelled.warnings,[{changeId:c.id,kind:'calendar-differs'}]);
});
test('새 판 다른 방문이 둘 이상이거나 다른 변경 대상이면 visit-missing으로 더한다',()=>{
  const a=time();
  const two=effectivePlan([{...plan,start:'15:00',end:'16:00'},{...plan,start:'17:00',end:'18:00'}],[a]);
  assert.deepEqual(two.warnings,[{changeId:a.id,kind:'visit-missing'}]);
  assert.equal(two.visits.length,3);
  assert.deepEqual(two.visits.map(x=>x.start),['15:00','17:00','11:00']);
  const other=change('cancel',v('15:00','16:00'),null);
  const claimed=effectivePlan([{...plan,start:'15:00',end:'16:00'}],[a,other]);
  assert.deepEqual(claimed.warnings,[{changeId:a.id,kind:'visit-missing'}]);
  assert.equal(claimed.visits.length,2);
  assert.equal(claimed.visits[0].cancelled,true);
  assert.equal(claimed.visits[1].start,'11:00');
  const none=effectivePlan([],[change('cancel',v('09:00','10:00'),null)]);
  assert.equal(none.visits.length,0);
});
test('canRevert: 취소한 시간에 다른 방문이 들어오면 취소 되돌리기를 막고, 그 이동을 되돌리면 풀린다',()=>{
  const c=change('cancel',v('09:00','10:00'),null);
  const m=change('time',v('11:00','12:00'),v('09:00','10:00'));
  assert.deepEqual(canRevert([c,m],c.id),{ok:false,reason:'그 시간에 다른 방문이 들어와 있어 되돌릴 수 없어요'});
  const r=change('revert',null,null,{targetId:m.id});
  assert.deepEqual(canRevert([c,m,r],c.id),{ok:true});
});
