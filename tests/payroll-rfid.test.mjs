import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeHours} from '../src/lib/payroll-rfid.ts';
import {workerKeyOf} from '../src/lib/payroll.ts';
import {hourEvidence} from '../server/calendar-exceptions.mjs';

const month='2026-10',date=month+'-05',number='L1234567890';
const visit={number,name:'가명',worker:'근무자',date,minutes:90,care:'방문',service:'방문요양',flag:''};
const person={id:'p',longTermCareNumber:number,name:visit.name,enabled:false};
const contract={id:'c',workerName:visit.worker,workerBirthDate:'1970-01-01',contractStartDate:date,contractEndDate:date,enabled:false};
const row={id:'r',recipientId:'p',contractId:'c',workerKey:workerKeyOf(visit.worker,contract.workerBirthDate),terms:{},care:'방문',hours:null,visits:null};
function preview(records=[visit],rows=[row],contracts=[contract]) {
  return proposeHours(month,{rfidVersion:1,through:'',records},rows,contracts,[person])[0];
}
test('종료 수급자와 퇴사자도 계약 내 하루 복수 방문을 합산하고 기존 입력과 비교한다',()=>{
  const p=preview([visit,{...visit,minutes:60}]);
  assert.deepEqual([p.days.length,p.hours,p.visits,p.status],[1,2.5,2,'빈칸']);
  assert.equal(preview([visit],[{...row,hours:0}]).status,'기존 값 차이');
  assert.equal(preview([visit],[{...row,hours:1.5,visits:2}]).status,'기존 값 차이');
  assert.equal(preview([visit],[{...row,hours:1.5,visits:1}]).status,'일치');
});
test('동명이인과 불완전한 근거는 일부 시간만 채우거나 반올림하지 않는다',()=>{
  for(const result of [
    preview([visit],[row],[contract,{...contract,id:'d'}]),
    preview([visit,{...visit,minutes:null,flag:'전송기록 없음'}]),
    preview([{...visit,minutes:89}]),preview([{...visit,care:'가족'}]),
    preview([{...visit,date:month+'-06'}]),preview([visit],[{...row,fixed:true}]),
    preview([visit],[row,{...row,id:'r2'}]),preview([{...visit,name:'다른 이름'}])
  ])assert.equal(result.status,'확인 필요');
});
test('정상과 확인된 대체 근무는 사용하고 미전송, 수기 및 취소 실적은 보류한다',()=>{
  const actual={...visit,end:date+' 11:00:00'};
  const item={number,name:visit.name,date,plan:{worker:visit.worker,kind:'방문'},actual,flags:['정상']};
  const entry={item,history:[],status:'정상',open:false,orphan:false};
  const resolved=reason=>({...entry,status:'예외 처리 완료',history:[{reason}]});
  assert.equal(preview(hourEvidence([entry,resolved('대체 근무')])).hours,3);
  for(const problem of [resolved('수기 제공기록'),resolved('서비스 취소'),
    {...entry,open:true,item:{...item,actual:null,flags:['전송기록 없음']}},
    {...entry,item:{...item,actual:{...actual,end:null}}}])
    assert.equal(preview(hourEvidence([entry,problem])).status,'확인 필요');
  assert.equal(hourEvidence([{...resolved('서비스 취소'),item:{...item,actual:null}}]).length,0);
});
test('청구 입력이 있는 방문은 사유와 상관없이 수기·미전송 확인 줄로 남는다',()=>{
  const claim={kind:'태그미전송',start:'09:00',end:'10:30',worker:{id:'w',name:'청구 요원'}};
  const item={number,name:visit.name,date,plan:{worker:'계획 요원',kind:'방문'},actual:null,flags:['전송기록 없음']};
  const [row]=hourEvidence([{item,history:[{reason:'병원 동행',claim,done:true}],status:'예외 처리 완료',open:false,orphan:false}]);
  assert.deepEqual([row.flag,row.worker,row.minutes,row.care,row.service],['수기·미전송 확인','청구 요원',90,'방문','']);
  const direct={number,name:visit.name,date,plan:null,actual:null,flags:['직접 입력']};
  const [orphan]=hourEvidence([{item:direct,history:[{reason:'수기 제공기록',claim,done:true,direct:true}],status:'예외 처리 완료',open:false,orphan:true}]);
  assert.deepEqual([orphan.flag,orphan.worker,orphan.minutes],['수기·미전송 확인','청구 요원',90]);
  assert.equal(hourEvidence([{item:direct,history:[{claim,done:true,direct:true,cancelled:true}],status:'예외 처리 완료',open:false,orphan:true}]).length,0);
});

test('중복 전송과 청구 입력과 겹치는 계획 외 전송은 급여 근거에서 뺀다',()=>{
  const actual={start:date+' 09:10:00',end:date+' 10:00:00',minutes:50,worker:'근무자',service:'방문요양'};
  const kase=(item,history=[],o={})=>({item:{number,name:visit.name,date,plan:null,actual:null,flags:[],...item},history,status:'미처리',open:true,orphan:false,...o});
  assert.equal(hourEvidence([kase({actual,flags:['중복 전송']},[],{status:'정상',open:false})]).length,0);
  const claim={kind:'시작미전송',start:'09:10',end:'10:00',worker:{id:'w',name:'근무자'}};
  const missing=kase({plan:{start:'09:00',end:'10:00',kind:'방문',worker:'근무자'},flags:['전송기록 없음']},[{reason:'태그 미전송',claim,done:true}],{status:'예외 처리 완료',open:false});
  const outside=kase({actual,flags:['계획 외 전송']});
  assert.deepEqual(hourEvidence([missing,outside]).map(r=>r.flag),['수기·미전송 확인']);
  // 다른 날짜·겹치지 않는 시간·취소된 직접 입력이면 남긴다.
  assert.equal(hourEvidence([missing,kase({actual:{...actual,start:date+' 13:00:00',end:date+' 14:00:00'},flags:['계획 외 전송']})]).length,2);
  assert.equal(hourEvidence([{...missing,history:[{...missing.history[0],direct:true,cancelled:true}]},outside]).length,1);
});
