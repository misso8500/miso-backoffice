import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPayroll} from '../src/lib/payroll-audit.ts';
import {claimRows} from '../shared/claim-rows.mjs';

const month='2026-11';
const visit={number:'L1234567890',name:'가명',worker:'직원',date:month+'-01',minutes:60,flag:''};
const claim={...visit,count:1};
const contract={workerName:visit.worker,workerBirthDate:'1980-01-01',contractStartDate:visit.date,contractEndDate:visit.date,enabled:false};
const person={id:'r',longTermCareNumber:visit.number,name:visit.name,enabled:false};
const line={workerName:visit.worker,birth:contract.workerBirthDate,workerKey:'w',gross:100,net:90,recipients:[visit.name]};
const row={workerKey:'w',recipientId:'r',hours:1,visits:1};
function audit(visits=[visit],claims=[claim],rows=[row],lines=[line],contracts=[contract]){
  return auditPayroll({visits,claims,version:Number(!!claims.length)},rows,lines,contracts,[person]);
}
test('월중 퇴사자와 종료 수급자의 하루 근무도 대조한다',()=>{
  const [pair]=audit();
  assert.equal(pair.days,1);
  assert.equal(pair.payroll,'대장 일치');
  assert.equal(pair.check,false);
  assert.equal(audit([visit,{...visit,worker:'대체'}]).length,2);
});
test('자료 없음, 같은 날 복수 방문, 다른 날 청구를 구분한다',()=>{
  assert.equal(audit([visit],[])[0].claim,'자료 없음');
  assert.equal(audit([visit,visit])[0].claim,'횟수 차이');
  assert.equal(audit([visit],[{...claim,minutes:90}])[0].claim,'시간 차이');
  const [pair]=audit([visit],[{...claim,date:month+'-02'}]);
  assert.deepEqual(pair.details.map(d=>d.status),['청구 미대조','제공 근거 확인']);
  assert.equal(audit([], [claim])[0].days,0);
});
test('자료가 부족하면 대장 일치로 처리하지 않는다',()=>{
  assert.equal(audit([visit],[],[],[])[0].payroll,'대장 미등재');
  assert.equal(audit([visit],[claim],[])[0].payroll,'대장 등재 · 상세 확인');
  assert.equal(audit([visit],[claim],[row],[line,line])[0].payroll,'동명이인 확인');
  assert.equal(audit([{...visit,minutes:null}])[0].check,true);
  assert.equal(audit([{...visit,flag:'수기 초안 확인'}])[0].check,true);
  assert.equal(audit([visit],[claim],[{...row,hours:0}])[0].check,true);
});
test('청구 양식 검증과 중복 방지',()=>{
  assert.equal(claimRows(month,[{...claim,number:'l123-4567890'}])[0].number,visit.number);
  for(const invalid of [[],[claim,claim],[{...claim,count:0}],[{...claim,date:'2026-11-31'}],[{...claim,date:'2026-10-01'}]])
    assert.throws(()=>claimRows(month,invalid));
});
