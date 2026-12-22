import test from 'node:test';
import assert from 'node:assert/strict';
import {matchTransfers} from '../src/lib/rfid-matching.ts';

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
