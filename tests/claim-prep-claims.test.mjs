import test from 'node:test';
import assert from 'node:assert/strict';
import {claimPrepFrom} from '../server/claim-prep.mjs';

// 2026-12부터: 급여청구 직접 입력(claims)·사유 기록(reasonLog)·자동 포함(autoIncluded)·사유 미기록(missingReasons). 지어낸 사람만 쓴다.
const M='2026-12';
const plan=(start,end,o={})=>({start,end,worker:'가상요원',...o});
const act=(date,start,end,o={})=>({start:`${date} ${start}:00`,end:end?`${date} ${end}:00`:'',minutes:60,worker:'가상요원',active:true,...o});
const ev=(o={})=>({seq:1,reason:'병원 동행',note:'',done:true,actor:'담당자',at:'2026-12-22T01:00:00.000Z',...o});
const it=(date,o={})=>({number:'L0000000001',name:'가상하나',date,plan:plan('09:00','12:00'),actual:act(date,'09:00','12:00'),flags:[],...o});
const kase=(item,history=[],o={})=>({item,history,open:false,orphan:false,...o});
const direct=(date,claim,o={})=>kase(it(date,{plan:null,actual:null,flags:['직접 입력']}),[ev({claim,direct:true,reason:'병원 동행',...o})],{orphan:true});
const people=[{id:'a',name:'가상하나',careNumber:'L0000000001',schedule:[{date:'2026-12-11',start:'09:00',end:'12:00',worker:'가상요원'}]}];
const cases=[
  kase(it('2026-12-01')),
  // 태그 미전송 기입: 계획은 있고 전송이 없다.
  kase(it('2026-12-03',{actual:null,flags:['전송기록 없음']}),[ev({claim:{kind:'태그미전송',start:'09:00',end:'12:00',worker:{id:'w1',name:'가상요원'}},reason:'태그 미전송',note:'카드 두고 옴'})]),
  // 수정 전송만: 자동 포함. 저장된 corrected| 메모가 있으면 note.
  kase(it('2026-12-04',{actual:act('2026-12-04','09:02','11:58',{correctedAt:'2026-12-05 10:00:00'}),flags:['수정 전송']})),
  // 210분 이상 + 수정 전송: 사유 기록(자동 포함 아님).
  kase(it('2026-12-09',{actual:act('2026-12-09','08:55','12:40',{correctedAt:'2026-12-10 10:00:00'}),flags:['210분 이상','수정 전송']}),[ev({reason:'병원 동행',note:'내과 검진'})]),
  // 종료미전송, 사유 없음 → 미기록.
  kase(it('2026-12-16',{actual:act('2026-12-16','09:01',''),flags:['종료미전송','종료 입력 필요']}),[],{open:true}),
  // 중복 전송(안내만): 어디에도 넣지 않는다.
  kase(it('2026-12-17',{plan:null,flags:['중복 전송']})),
  direct('2026-12-27',{kind:'시작미전송',start:'10:00',end:'12:00',worker:{id:'w1',name:'가상요원'}}),
];
const manager={version:1,fileName:'m.xlsx',updatedAt:'',rows:[{manager:'가상관리자',name:'가상하나',number:'L0000000001',worker:'가상요원',service:'요양',minutes:20,date:'2026-12-11',start:'08:50',end:'09:10'}]};

test('claimRules months list claims, reason log, auto-included visits and missing reasons in date order', async () => {
  const {noteKey}=await import('../server/claim-prep.mjs');
  const n=new Map([[noteKey.corrected(cases[2].item),{reason:'롱텀에서 수정함',note:'시간 정정'}]]);
  const d=claimPrepFrom(M,people,cases,{through:'',version:1},{manager,notes:n});
  const [r]=d.recipients;
  assert.deepEqual(r.claims,[
    {date:'2026-12-03',kind:'태그미전송',start:'09:00',end:'12:00',worker:'가상요원',reason:'태그 미전송',note:'카드 두고 옴',direct:false},
    {date:'2026-12-27',kind:'시작미전송',start:'10:00',end:'12:00',worker:'가상요원',reason:'병원 동행',note:'',direct:true},
  ]);
  assert.deepEqual(r.reasonLog,[
    {date:'2026-12-09',flags:['210분 이상','수정 전송'],time:'08:55–12:40',reason:'병원 동행',note:'내과 검진',actor:'담당자',at:'2026-12-22T01:00:00.000Z'},
    {date:'2026-12-11',flags:['관리자 방문 · 달력 시간 밖'],time:'08:50–09:10 · 가상관리자',reason:'',note:'',actor:'',at:''},
    {date:'2026-12-16',flags:['종료미전송','종료 입력 필요'],time:'09:01–(롱텀 입력 필요)',reason:'',note:'',actor:'',at:''},
  ]);
  // 전송수정이 있는 방문은 모두 자동 포함에 든다. 사유가 필요한 플래그가 함께 있으면 사유 기록에도 남는다.
  assert.deepEqual(r.autoIncluded,[{date:'2026-12-04',time:'09:02–11:58',correctedAt:'2026-12-05 10:00:00',note:'롱텀에서 수정함 · 시간 정정'},
    {date:'2026-12-09',time:'08:55–12:40',correctedAt:'2026-12-10 10:00:00'}]);
  assert.equal(r.missingReasons,2);
  // 직접 입력은 달력 칸(days)에 넣지 않고 claims에만 둔다.
  assert.equal(r.days.some(x=>x.date==='2026-12-27'),false);
  assert.equal(r.days.some(x=>x.date==='2026-12-03'),true);
});
test('a saved manager reason fills the reason log row and is not missing', () => {
  const key='manager|'+['L0000000001','2026-12-11','08:50','09:10','가상요원'].join('|');
  const d=claimPrepFrom(M,people,[],{through:'',version:1},{manager,notes:new Map([[key,{reason:'달력 수정함',note:'메모',updatedBy:'u1',updatedByName:'가상담당자',updatedAt:'2026-12-23T00:00:00Z'}]])});
  const [r]=d.recipients;
  assert.equal(r.reasonLog[0].actor,'가상담당자');
  assert.equal(r.reasonLog[0].reason,'달력 수정함');assert.equal(r.reasonLog[0].note,'메모');assert.equal(r.reasonLog[0].at,'2026-12-23T00:00:00Z');
  assert.equal(r.missingReasons,0);
});
test('a recipient with only a direct entry still appears', () => {
  const d=claimPrepFrom(M,[],[direct('2026-12-27',{kind:'시작미전송',start:'10:00',end:'12:00',worker:{id:'w1',name:'가상요원'}})],{through:'',version:1});
  assert.equal(d.recipients.length,1);assert.equal(d.recipients[0].claims.length,1);assert.deepEqual(d.recipients[0].days,[]);
});
test('earlier months keep the old output and leave the new fields empty', () => {
  const old=cases.map(c=>({...c,item:{...c.item,date:c.item.date.replace('2026-12','2000-02')}}));
  const d=claimPrepFrom('2000-02',[],old,{through:'',version:1},{});
  const [r]=d.recipients;
  assert.deepEqual([r.claims,r.reasonLog,r.autoIncluded,r.missingReasons],[[],[],[],0]);
  const {claims,reasonLog,autoIncluded,missingReasons,...rest}=r;
  assert.deepEqual(Object.keys(rest).sort(),['changes','corrected','careNumber','days','hasCalendar','key','manager','managerMissing','managerOpen','managerReasoned','name','open','reasoned'].sort());
  // 예전 달: 직접 입력처럼 사유가 있는 짝 없는 기록도 달력 칸에 그대로 남는다.
  assert.deepEqual(r.days.map(x=>[x.date,x.mark]),[['2000-02-01',null],['2000-02-03','reason'],['2000-02-04',null],['2000-02-09','reason'],['2000-02-16','open'],['2000-02-17',null],['2000-02-27','reason']]);
  assert.deepEqual([r.open,r.reasoned,r.corrected],[1,3,2]);
});
test('a direct-entry-only recipient sorts with those needing a look, before clean ones', () => {
  const clean=kase({...it('2026-12-01'),number:'L0000000002',name:'가나다'});
  const d=claimPrepFrom(M,[],[clean,direct('2026-12-27',{kind:'시작미전송',start:'10:00',end:'12:00',worker:{id:'w1',name:'가상요원'}})],{through:'',version:1});
  assert.deepEqual(d.recipients.map(r=>r.name),['가상하나','가나다']);
});

test('closed 전송기록 없음 without a claim is a missing reason row, except 서비스 취소·입원·일시중지', () => {
  const miss=(date,reason)=>kase(it(date,{actual:null,flags:['전송기록 없음']}),[ev({reason,note:'메모'})]);
  const d=claimPrepFrom(M,people,[miss('2026-12-05','병원 동행'),miss('2026-12-06','서비스 취소'),miss('2026-12-07','입원·일시중지')],{through:'',version:1});
  const [r]=d.recipients;
  assert.deepEqual(r.reasonLog.map(x=>[x.date,x.flags,x.reason]),[['2026-12-05',['청구 시간 미기입'],''],['2026-12-06',['전송기록 없음'],'서비스 취소'],['2026-12-07',['전송기록 없음'],'입원·일시중지']]);
  assert.equal(r.missingReasons,1);
  // 예전 달은 그대로.
  const old=claimPrepFrom('2026-11',people,[miss('2026-11-05','병원 동행')],{through:'',version:1});
  assert.deepEqual(old.recipients[0].reasonLog,[]);
});
test('종료미전송이 붙은 수정 전송은 자동 포함에 넣지 않는다', () => {
  const fixed=kase(it('2026-12-08',{actual:act('2026-12-08','09:00','12:00',{correctedAt:'2026-12-09 10:00:00'}),flags:['수정 전송','종료미전송']}),[ev({reason:'태그 미전송'})]);
  const [r]=claimPrepFrom(M,people,[fixed],{through:'',version:1}).recipients;
  assert.deepEqual(r.autoIncluded,[]);
  assert.deepEqual(r.reasonLog.map(x=>x.flags),[['수정 전송','종료미전송']]);
});
