import test from 'node:test';
import assert from 'node:assert/strict';
import {matchTransfers} from '../src/lib/rfid-matching.ts';
import {basicsMarkers} from '../shared/recipient-basics.mjs';

const person={id:'p',name:'수급자',longTermCareNumber:'L1234567890'};
const worker={id:'w',name:'직원',jobTitle:'요양보호사',enabled:true,isDraft:false};
const visit={number:person.longTermCareNumber,name:person.name,worker:worker.name,service:'방문요양',kind:'자동전송',
  start:'2026-11-01 08:00:00',end:'2026-11-01 09:00:00',minutes:60,active:true};
const second={...visit,start:'2026-11-01 10:00:00',end:'2026-11-01 11:00:00'};
const otherDay={...visit,start:'2026-11-20 08:00:00',end:'2026-11-20 09:00:00'};
const match=(records,workers=[worker],people=[person],contracts=[])=>matchTransfers(records,people,workers,contracts);

test('하루 두 번은 1일 2회, 종료 누락은 합산 제외, 미사용 제외',()=>{
  const [pair]=match([visit,second,{...otherDay,active:false}]);
  assert.equal(pair.visits.length,2);assert.equal(pair.days.length,1);assert.equal(pair.minutes,120);
  const [partial]=match([visit,{...otherDay,end:null}]);
  assert.equal(partial.incomplete,1);assert.equal(partial.minutes,60);
  assert.equal(partial.serviceType,undefined);
});
test('같은 주소라도 인정번호별로 구분하고 주말 대체자·퇴사자까지 보존',()=>{
  const next={...person,id:'b',longTermCareNumber:'L1234567891'};
  const result=match([visit,{...second,worker:'대체'},{...otherDay,number:next.longTermCareNumber}],
    [{...worker,enabled:false},{...worker,id:'s',name:'대체'}],[person,next]);
  assert.deepEqual(result.map(p=>[p.recipientId,p.employee.id]),[['p','w'],['p','s'],['b','w']]);
});
test('동명이인·이름 불일치·명부 누락은 임의 연결하지 않고 제공일로 계약 구분',()=>{
  const another={...worker,id:'new'};
  assert.equal(match([visit],[worker,another])[0].employee,undefined);
  assert.equal(match([visit],[])[0].recipientId,'p');
  assert.equal(match([{...visit,name:'다른이름'}])[0].recipientId,undefined);
  assert.equal(match([visit],[worker],[person,person])[0].recipientId,undefined);
  const split=match([visit,otherDay],[{...worker,contractEndDate:'2026-11-10'},{...another,contractStartDate:'2026-11-11'}]);
  assert.deepEqual(split.map(p=>p.employee.id),['w','new']);
});
test('유효한 근무조건으로만 가족·방문 구분을 결정',()=>{
  const condition={recipientId:'p',matchingStatus:'active',effectiveStartDate:'2026-11-01',effectiveEndDate:'2026-11-15',familyCare:true,serviceType:'방문요양'};
  const run=(records,conditions)=>match(records,[worker],[person],[{id:'w',workConditions:{conditions}}])[0].serviceType;
  assert.equal(run([visit],[condition]),'가족');
  assert.equal(run([visit,otherDay],[condition]),undefined);
  assert.equal(run([visit],[condition,{...condition,familyCare:false}]),undefined);
});

import {providerChange,assignmentDecision} from '../shared/rfid-assignment.mjs';

test('복수 근무와 하루 대체, 계약 종료 후 교체를 구분한다',()=>{
  const other={employee:{id:'a'},days:['2026-01-01','2026-01-02']};
  const pair={employee:{id:'b'},days:['2026-01-03']};
  const classify=()=>providerChange(pair,[other,pair],new Set());
  assert.equal(classify(),'대체 후보');
  pair.days.push('2026-01-04');
  assert.equal(classify(),'복수 제공');
  other.employee.contractEndDate='2026-01-02';
  assert.equal(classify(),'교체 후보');
});

test('달력 충돌, 중지, 불완전한 실적과 중복 근무조건은 자동 반영하지 않는다',()=>{
  const day='2026-01-01';
  const pair={employee:{id:'a',enabled:true,contractStartDate:day,contractEndDate:day},worker:'갑',days:[day],visits:[{service:'방문요양'}]};
  const person={id:'b',enabled:true,serviceStartDate:day,serviceEndDate:day,workers:[],schedule:[]};
  const condition={recipientId:'b',matchingStatus:'active',documentStatus:'confirmed',effectiveStartDate:day,effectiveEndDate:day,serviceType:'방문'};
  const conditions=[condition];
  const decide=(p={},v={})=>assignmentDecision({...pair,...v},{...person,...p},{workConditions:{conditions}},false);
  assert.equal(decide().type,'방문');
  assert.equal(decide({schedule:[{date:day,worker:'을',kind:'방문'}]}).reason,'예정 제공자·구분 확인');
  // 달력에 요원이 여럿 적힌 방문(5등급 인지활동형: 요양보호사+프로그램관리자)은 그중 한 명이면 된다.
  assert.equal(decide({schedule:[{date:day,worker:'갑,관리자',kind:'방문'}]}).type,'방문');
  assert.equal(decide({servicePaused:true}).reason,'수급자 상태 확인');
  assert.equal(decide({},{incomplete:1}).reason,'제공 기록 확인');
  assert.match(decide({schedule:[{date:day,worker:'을',kind:'방문'}]}).detail,/2026-01-01/);
  condition.documentStatus='draft';
  assert.match(decide().detail,/확정되지/);
  condition.documentStatus='confirmed';
  conditions.push({...condition});
  assert.match(decide().detail,/2026-01-01.*2건이 겹칩니다/);
  assert.equal(decide().reason,'확정 근무조건 확인');
});

test('기초정보가 비어도 매칭을 막지 않고 표시만 붙인다',()=>{
  const draft=match([visit],[{...worker,isDraft:true,jobTitle:''}]);
  assert.equal(draft[0].issue,'');assert.equal(draft[0].employee.id,'w');
  assert.equal(match([visit],[{...worker,jobTitle:'사회복지사'}])[0].issue,'직원 정보 확인');
  const day='2026-01-01';
  const pair={employee:{id:'a',enabled:true,contractStartDate:'',contractEndDate:''},worker:'갑',days:[day],visits:[{service:'방문요양'}]};
  const person={id:'b',enabled:true,isDraft:true,serviceStartDate:'',serviceEndDate:'',workers:[],schedule:[]};
  const conditions=[{recipientId:'b',matchingStatus:'active',documentStatus:'confirmed',effectiveStartDate:day,effectiveEndDate:day,serviceType:'방문'}];
  assert.equal(assignmentDecision(pair,person,{workConditions:{conditions}},false).type,'방문');
  assert.equal(assignmentDecision(pair,{...person,serviceStartDate:'2026-02-01',serviceEndDate:'2026-12-31'},{workConditions:{conditions}},false).reason,'이용계약 기간 확인');
  assert.equal(assignmentDecision(pair,{...person,servicePaused:true},{workConditions:{conditions}},false).reason,'수급자 상태 확인');
  assert.deepEqual(basicsMarkers({serviceStartDate:'',serviceEndDate:'',phone:'',representativePhone:''}),['계약기간 미등록','담당 미배정','연락처 없음']);
  assert.deepEqual(basicsMarkers({serviceStartDate:'2026-01-01',serviceEndDate:'2026-12-31',assignedBackofficeUserId:'u',phone:'',representativePhone:'010'}),[]);
});
