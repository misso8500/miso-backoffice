import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCalendar,needsReview} from '../src/lib/calendar-comparison.ts';

const plan={date:'2026-11-01',worker:'담당',start:'09:00',end:'10:00',kind:'방문'};
const late={...plan,start:'14:00',end:'15:00'};
const row={name:'예시',number:'L0000000001',kind:'자동전송',start:'2026-11-01 09:00:00',end:'2026-11-01 10:00:00',minutes:60,worker:'담당',active:true,service:'방문요양'};
const noon='2026-11-01T12:00';
const report=(plans,rows,through=noon,now=noon)=>compareCalendar([{name:row.name,careNumber:row.number,schedule:plans}],rows,now,through);

test('같은 날짜의 두 방문은 파일 순서와 무관하게 한 번씩 연결한다',()=>{
  const later={...row,start:'2026-11-01 13:59:59',end:'2026-11-01 15:01:01'};
  const result=report([late,plan],[later,row],noon,'2026-11-01T17:00');
  assert.deepEqual(result.map(item=>item.actual),[row,later]);
  assert.equal(result[1].startDelta,-1);assert.equal(result[1].endDelta,61);
  assert.ok(!result.some(needsReview));
});
test('시작·종료 30분 경계와 대체 제공자는 독립 판정한다',()=>{
  const atLimit={...row,start:'2026-11-01 08:30:00',end:'2026-11-01 10:30:00'};
  assert.deepEqual(report([plan],[atLimit])[0].flags,['정상']);
  assert.deepEqual(report([plan],[{...atLimit,worker:'대체',end:'2026-11-01 10:30:01'}])[0].flags,['시간 차이','제공자 변경']);
  assert.deepEqual(report([plan],[{...row,kind:'전송수정',end:null}])[0].flags,['종료미전송']);
});
test('미사용·미래·진행·기준 시각 이후·자료 없음은 서로 구별한다',()=>{
  const unused=[{...row,active:false}];
  assert.deepEqual(report([plan,late],unused).map(r=>r.flags),[['전송기록 없음','미사용 기록 있음'],['예정']]);
  assert.deepEqual(report([plan],unused,'')[0].flags,['자료 범위 미확인']);
  assert.deepEqual(report([plan],unused,'2026-11-01T09:59')[0].flags,['자료 범위 미확인']);
  assert.deepEqual(report([plan],unused,noon,'2026-11-01T09:30')[0].flags,['진행 중']);
  assert.deepEqual(report([plan],[])[0].flags,['전송자료 없음']);
});
test('달력 미등록과 계획 외 제공을 구별하고 이름 불일치 자료를 섞지 않는다',()=>{
  assert.deepEqual(report([],[row])[0].flags,['달력 미등록']);
  assert.deepEqual(report([{...plan,date:'2026-11-02'}],[row])[0].flags,['계획 외 제공']);
  assert.ok(report([plan],[{...row,name:'다른 사람'}]).every(r=>!(r.plan&&r.actual)));
});
test('시간상 두 후보가 동률일 때 임의로 연결하지 않는다',()=>{
  const result=report([plan],[row,{...row,worker:'다른 직원'}]);
  assert.equal(result.length,3);
  assert.ok(result.every(r=>r.flags.includes('연결 확인')));
});

import {reviewCases} from '../shared/calendar-exceptions.mjs';

test('사유 기록과 예외 완료는 구분하며 정정하면 현재 자료로 다시 판정한다',()=>{
  const original=report([plan],[{...row,end:null}]);
  const event={id:1,seq:1,item:original[0],orphan:false,done:false};
  assert.equal(reviewCases(original,[event])[0].status,'처리 중');
  const closed={...event,seq:2,done:true};
  assert.equal(reviewCases(original,[event,closed])[0].open,false);
  const changed=report([plan],[{...row,worker:'대체'}]);
  assert.equal(reviewCases(changed,[event,closed])[0].status,'변경 후 재확인');
  const resolved=reviewCases(report([plan],[row]),[event])[0];
  assert.equal(resolved.status,'재점검 정상');assert.equal(resolved.open,false);
  assert.equal(reviewCases(original,[event,closed,{...event,seq:3}])[0].open,true);
});

test('같은 날 다른 방문으로 처리 완료를 옮기지 않고, 이전 기록과 연결되지 않으면 재확인한다',()=>{
  const event={id:1,seq:1,item:report([plan],[{...row,end:null}])[0],orphan:false,done:true};
  const current=report([late],[{...row,start:'2026-11-01 14:02:00',end:null}]);
  const cases=reviewCases(current,[event]);
  assert.deepEqual(cases.map(c=>c.status),['미처리','기록 변경 확인']);
  assert.ok(cases.every(c=>c.open));
  const closed={...event,seq:2,orphan:true};
  assert.equal(reviewCases(current,[event,closed])[1].open,false);
});

test('달력이 정정돼도 동일 전송을 찾고 자료 기준이 없으면 미전송을 해결로 확정하지 않는다',()=>{
  const before=report([late],[row])[0];
  const event={id:1,seq:1,item:before,orphan:false,done:false};
  assert.equal(reviewCases(report([plan],[row]),[event])[0].status,'재점검 정상');
  const unused=[{...row,active:false}];
  const missing={...event,item:report([plan],unused)[0]};
  assert.equal(reviewCases(report([plan],unused,''),[missing])[0].status,'대기');
});
test('5등급 인지활동형처럼 달력에 요원이 여럿 적힌 방문은 그중 한 명의 전송이면 제공자 변경이 아니다',()=>{
  // 롱텀 달력 칸 '[가족/요원A,관리자B] 05:30~07:30': 요양보호사와 프로그램관리자가 함께 적히고 태그는 요양보호사만 한다.
  const shared={...plan,worker:'담당, 관리자'};
  assert.deepEqual(report([shared],[row])[0].flags,['정상']);
  assert.deepEqual(report([shared],[{...row,worker:'대체'}])[0].flags,['제공자 변경']);
});

import * as comparison from '../src/lib/calendar-comparison.ts';
const claimRulesFor=month=>comparison.claimRulesFor(month),CLAIM_FLAGS=comparison.CLAIM_FLAGS;
const claim=(plans,rows,through=noon,now=noon)=>compareCalendar([{name:row.name,careNumber:row.number,schedule:plans}],rows,now,through,{claimRules:true});
const evening='2026-11-01T20:00';

test('청구 규칙은 2026-12부터 켠다',()=>{
  assert.equal(claimRulesFor('2026-11'),false);
  assert.equal(claimRulesFor('2026-12'),true);
  assert.equal(claimRulesFor('2027-01'),true);
  assert.deepEqual(CLAIM_FLAGS,{endMissing:'종료미전송',endBlank:'종료 입력 필요',long:'210분 이상',twice:'1일 2회',outside:'계획 외 전송',dup:'중복 전송',over:'서비스 시간 초과'});
});
test('종료미전송 구분은 종료 시각이 채워져 있어도, 수정 전송이 있어도 종료미전송으로 남긴다',()=>{
  const filled={...row,kind:'종료미전송',correctedAt:'2026-11-02 10:00'};
  const items=claim([plan],[filled]);
  assert.deepEqual(items[0].flags,['수정 전송','종료미전송']);
  assert.ok(needsReview(items[0]));
  assert.deepEqual(claim([plan],[{...row,kind:'종료미전송',end:null,minutes:null}])[0].flags,['종료미전송','총시간 확인','종료 입력 필요']);
});
test('전송수정과 210분 이상은 함께 붙는다',()=>{
  const long={...plan,end:'12:30'};
  const fixed={...row,kind:'전송수정',correctedAt:'2026-11-02 10:00',end:'2026-11-01 12:30:00',minutes:210};
  assert.deepEqual(claim([long],[fixed])[0].flags,['수정 전송','210분 이상']);
  assert.deepEqual(claim([long],[{...fixed,minutes:null}])[0].flags,['수정 전송','총시간 확인','210분 이상']);
  assert.deepEqual(claim([long],[{...fixed,minutes:209}])[0].flags,['수정 전송','시간 차이']);
  assert.deepEqual(claim([{...plan,end:'12:30'}],[{...row,end:'2026-11-01 12:30:00',minutes:210}])[0].flags,['210분 이상']);
});
test('계획보다 30분 이상 길게 서비스하면 서비스 시간 초과, 29분까지는 그대로',()=>{
  const at=(end,minutes)=>claim([plan],[{...row,end:'2026-11-01 '+end+':00',minutes}])[0].flags;
  assert.deepEqual(at('10:29',89),['정상']);
  assert.deepEqual(at('10:30',90),['서비스 시간 초과']);
  assert.ok(needsReview(claim([plan],[{...row,end:'2026-11-01 10:30:00',minutes:90}])[0]));
  // 총시간이 없으면 시작·종료로 잰다. 일찍 시작해 늘어난 것도 센다.
  assert.deepEqual(claim([plan],[{...row,start:'2026-11-01 08:40:00',end:'2026-11-01 10:10:00',minutes:null}])[0].flags,['총시간 확인','서비스 시간 초과']);
  // 종료가 없으면 길이를 모른다.
  assert.ok(!claim([plan],[{...row,kind:'종료미전송',end:null,minutes:null}])[0].flags.includes('서비스 시간 초과'));
  // 예전 달 규칙에는 붙이지 않는다.
  assert.deepEqual(compareCalendar([{name:row.name,careNumber:row.number,schedule:[plan]}],[{...row,end:'2026-11-01 10:30:00',minutes:90}],noon,noon)[0].flags,['정상']);
});
test('같은 날 같은 급여의 사용 전송 두 건은 두 방문 모두 1일 2회, 급여가 다르면 아니다',()=>{
  const later={...row,start:'2026-11-01 14:00:00',end:'2026-11-01 15:00:00'};
  assert.deepEqual(claim([plan,late],[row,later],evening,evening).map(r=>r.flags),[['1일 2회'],['1일 2회']]);
  assert.deepEqual(claim([plan,late],[row,{...later,service:'방문목욕'}],evening,evening).map(r=>r.flags),[['정상'],['정상']]);
  assert.deepEqual(claim([plan,late],[row,{...later,active:false}],evening,evening).map(r=>r.flags),[['정상'],['전송기록 없음','미사용 기록 있음']]);
});
test('실시간에만 있는 행은 계획과 짝짓지 않고 계획 외 전송으로 낸다',()=>{
  const used={...row,worker:'다른 직원',outside:true};
  const items=claim([plan],[used]);
  assert.deepEqual(items.map(r=>[r.plan?.start,r.actual?.worker,r.flags]),[['09:00',undefined,['전송기록 없음']],[undefined,'다른 직원',['계획 외 전송']]]);
  const unused=claim([plan],[{...used,active:false}]);
  assert.deepEqual(unused.map(r=>r.flags),[['전송기록 없음'],['계획 외 전송']]);
  assert.ok(unused.every(r=>!(r.plan&&r.actual)));
});
test('같은 요원의 실시간 중복 행은 중복 전송이며 1일 2회로 세지 않는다',()=>{
  const dup={...row,start:'2026-11-01 09:01:00',outside:true};
  const items=claim([plan],[row,dup]);
  assert.deepEqual(items.map(r=>r.flags),[['정상'],['중복 전송']]);
  assert.ok(!items.some(needsReview));
  const other=claim([plan],[row,{...dup,worker:'다른 직원'}]);
  assert.deepEqual(other.map(r=>r.flags),[['1일 2회'],['계획 외 전송','1일 2회']]);
  // 요원전송내역에 두 줄로 남은 같은 요원의 전송도 계획보다 많으면 중복 전송이다.
  assert.deepEqual(claim([plan],[row,{...row,start:'2026-11-01 09:40:00',end:'2026-11-01 10:20:00'}]).map(r=>r.flags),[['정상'],['중복 전송']]);
});
test('중복 전송은 짝지은 방문과 시간이 겹치거나 시작·종료가 30분 안일 때만이다',()=>{
  const far={...row,start:'2026-11-01 13:00:00',end:'2026-11-01 14:00:00',outside:true};
  // 같은 요원이 4시간 뒤 다시 찍은 실시간 행은 계획 외 전송(사유를 묻는다).
  assert.deepEqual(claim([plan],[row,far],evening,evening).map(r=>r.flags),[['1일 2회'],['계획 외 전송','1일 2회']]);
  // 시작 10분 뒤 다시 찍은 행은 중복 전송.
  assert.deepEqual(claim([plan],[row,{...far,start:'2026-11-01 09:10:00',end:null}]).map(r=>r.flags),[['정상'],['중복 전송']]);
  // 종료 20분 뒤 시작한 짧은 행(겹치지 않음, 시작이 종료와 30분 안)도 중복 전송.
  assert.deepEqual(claim([plan],[row,{...far,start:'2026-11-01 10:20:00',end:'2026-11-01 10:25:00'}]).map(r=>r.flags),[['정상'],['중복 전송']]);
  // 요원전송내역에 남는 행도 같다: 멀면 지금처럼 계획 외 제공.
  assert.deepEqual(claim([plan],[row,{...far,outside:undefined}],evening,evening).map(r=>r.flags),[['1일 2회'],['계획 외 제공','1일 2회']]);
});
test('청구 규칙을 끄면 결과는 지금과 같다',()=>{
  const rows=[row,{...row,kind:'종료미전송',start:'2026-11-01 14:00:00',end:'2026-11-01 18:00:00',minutes:240},{...row,start:'2026-11-01 09:01:00',outside:true},{...row,worker:'다른 직원',outside:true,active:false}];
  const plans=[plan,{...late,end:'18:00'}];
  const off=compareCalendar([{name:row.name,careNumber:row.number,schedule:plans}],rows,evening,evening);
  assert.deepEqual(compareCalendar([{name:row.name,careNumber:row.number,schedule:plans}],rows,evening,evening,{claimRules:false}),off);
  assert.notDeepEqual(compareCalendar([{name:row.name,careNumber:row.number,schedule:plans}],rows,evening,evening,{claimRules:true}),off);
  assert.deepEqual(off.map(r=>r.flags),[['정상'],['계획 외 제공'],['종료미전송']]);
});
