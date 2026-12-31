import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';
import {evidence,reasons,legacyReasons,reviewCases} from '../shared/calendar-exceptions.mjs';
import {compareCalendar} from '../shared/calendar-comparison.mjs';

// Fictional people only. 가: 12-01 계획만(전송기록 없음), 12-02·12-03 하루 두 번 방문.
const month='2026-12',number='L0000000001',name='가';
async function setup(t,{plans:morePlans=[],rows:moreRows=[]}={}){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT,is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',reduction_type TEXT DEFAULT '일반',resident_number TEXT);");
  db.exec(`INSERT INTO recipients(id,name,operational_name,birth_date,service_start_date,service_end_date,enabled,long_term_care_number,resident_number) VALUES('a','${name}','','','2000-01-01','2999-12-31',1,'${number}','');`);
  db.exec("CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  db.exec("INSERT INTO employment_contracts VALUES('w1','직원1','1970-01-01','요양보호사',1,0,'2026-01-01','2027-12-31','{}'),('w2','퇴사자','1970-01-01','요양보호사',0,0,'2026-01-01','2026-06-30','{}');");
  const store=createSqliteWorkStore(db,()=>true),current={me:{id:'tester',name:'복지사'}};
  const plan=(date,start,end)=>({date,start,end,worker:'직원1',kind:'방문요양'});
  db.prepare('INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at) VALUES(?,?,1,?,?,?)').run(month,'a',JSON.stringify([
    plan('2026-12-01','09:00','10:00'),
    plan('2026-12-02','09:00','10:00'),plan('2026-12-02','14:00','15:00'),
    plan('2026-12-03','09:00','10:00'),plan('2026-12-03','14:00','15:00'),...morePlans.map(p=>plan(...p))]),'tester','now');
  const tx=(date,from,to)=>({number,name,worker:'직원1',kind:'자동전송',service:'방문요양',minutes:60,start:`${date} ${from}:00`,end:`${date} ${to}:00`,active:true});
  await store.saveTransfers(month,{version:0,rows:[tx('2026-12-02','09:00','10:00'),tx('2026-12-02','14:00','15:00'),tx('2026-12-03','09:00','10:00'),tx('2026-12-03','14:00','15:00'),...moreRows.map(([date,from,to,extra])=>({...tx(date,from,to),...extra}))]},current);
  await store.confirmTransferCoverage(month,{version:1,previous:'',through:'2026-12-29T23:59'},current);
  const people=(await store.rfidMonth(month)).rows;
  const report=compareCalendar(people,(await store.transferMonth(month)).rows,'2026-12-30T12:00','2026-12-29T23:59',{claimRules:true});
  const find=(date,start)=>report.find(r=>r.date===date&&r.plan?.start===start);
  return {db,store,current,report,find};
}
const base=item=>({version:1,previous:0,signature:evidence(item),orphan:false,note:'',done:true});
const claim={kind:'태그미전송',start:'09:00',end:'10:00',workerId:'w1'};

test('미전송 방문에 청구 입력을 남기면 명부 이름으로 저장되고 급여 근거가 된다',async t=>{
  const {store,current,find}=await setup(t);
  const missing=find('2026-12-01','09:00'),twice=find('2026-12-02','09:00');
  assert.ok(missing.flags.includes('전송기록 없음'));
  assert.ok(twice.flags.includes('1일 2회'));
  await assert.rejects(store.saveCalendarReview(month,{...base(twice),reason:'태그 미전송',claim},current),{status:400,message:'청구 입력은 미전송 방문에만 남길 수 있습니다.'});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 미전송',claim:{...claim,workerId:'w2'}},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 미전송',claim:{...claim,workerId:'nobody'}},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 미전송',claim:{...claim,start:'10:00',end:'10:00'}},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 미전송',claim:{...claim,kind:'종료미전송'}},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'기타',claim},current),{status:400});
  // 2026-11 이전 달은 청구 입력을 받지 않는다.
  await assert.rejects(store.saveCalendarReview('2026-11',{...base(missing),reason:'태그 미전송',claim},current),{status:400});
  const events=await store.saveCalendarReview(month,{...base(missing),reason:'병원 동행',claim},current);
  assert.deepEqual(events.at(-1).claim,{kind:'태그미전송',start:'09:00',end:'10:00',worker:{id:'w1',name:'직원1'}});
  const {records}=await store.payrollAudit(month,null,true);
  const row=records.find(r=>r.date==='2026-12-01');
  assert.deepEqual([row.flag,row.worker,row.minutes],['수기·미전송 확인','직원1',60]);
  const audit=await store.payrollAudit(month,null);
  assert.ok(audit.visits.some(v=>v.date==='2026-12-01'&&v.worker==='직원1'&&v.minutes===60));
});

test('사유 목록의 새 값과 예전 값을 모두 받는다',async t=>{
  const {store,current,find}=await setup(t);
  const twice=find('2026-12-02','09:00');
  let previous=0;
  for(const reason of ['병원 동행',...legacyReasons]) {
    assert.ok([...reasons,...legacyReasons].includes(reason));
    const events=await store.saveCalendarReview(month,{...base(twice),previous,reason,note:'메모'},current);
    assert.equal(events.at(-1).reason,reason);
    previous=events.at(-1).seq;
  }
});

test('sameDay는 그날 1일 2회 열린 방문을 한 번에 닫고 다른 날은 그대로 둔다',async t=>{
  const {store,current,find,report}=await setup(t);
  await assert.rejects(store.saveCalendarReview(month,{...base(find('2026-12-01','09:00')),reason:'일정 변경',sameDay:true},current),{status:400});
  const events=await store.saveCalendarReview(month,{...base(find('2026-12-02','09:00')),reason:'일정 변경',sameDay:true},current);
  assert.deepEqual(events.map(e=>e.seq),[1,2]);
  assert.deepEqual(events.map(e=>e.item.plan.start).sort(),['09:00','14:00']);
  assert.ok(events.every(e=>e.item.date==='2026-12-02'&&e.reason==='일정 변경'));
  const cases=reviewCases(report,events,{claimRules:true});
  const status=(date,start)=>cases.find(c=>c.item.date===date&&c.item.plan?.start===start).status;
  assert.deepEqual([status('2026-12-02','09:00'),status('2026-12-02','14:00'),status('2026-12-03','09:00')],['예외 처리 완료','예외 처리 완료','미처리']);
});

test('직접 입력은 수급자 명단에서 이름을 찾고 같은 요청은 한 번만 저장하며 취소할 수 있다',async t=>{
  const {store,current}=await setup(t);
  const requestId='00000000-0000-4000-8000-000000000001';
  const body={number:'L-00000 00001',date:'2026-12-05',claim,reason:'수기 제공기록',note:'종이 기록지',requestId};
  await assert.rejects(store.saveDirectEntry(month,{...body,number:'L9999999999'},current),{status:404,message:'수급자를 찾을 수 없습니다.'});
  await assert.rejects(store.saveDirectEntry(month,{...body,date:'2027-01-05'},current),{status:400});
  await assert.rejects(store.saveDirectEntry(month,{...body,requestId:'x'},current),{status:400});
  await assert.rejects(store.saveDirectEntry(month,{...body,claim:{...claim,workerId:'w2'}},current),{status:400});
  await assert.rejects(store.saveDirectEntry('2026-11',{...body,date:'2026-11-05'},current),{status:400});
  const events=await store.saveDirectEntry(month,body,current);
  assert.equal(events.length,1);
  const [event]=events;
  assert.deepEqual(event.item,{number,name,date:'2026-12-05',plan:null,actual:null,flags:['직접 입력']});
  assert.deepEqual([event.orphan,event.direct,event.done,event.requestId,event.id,event.seq],[true,true,true,requestId,1,1]);
  assert.deepEqual(event.claim.worker,{id:'w1',name:'직원1'});
  assert.equal((await store.saveDirectEntry(month,body,current)).length,1);
  await assert.rejects(store.saveDirectEntry(month,{...body,note:'다른 내용'},current),{status:409,message:'이 요청은 이미 다른 내용으로 처리되었습니다.'});
  let {records}=await store.payrollAudit(month,null,true);
  const row=records.find(r=>r.date==='2026-12-05');
  assert.deepEqual([row.flag,row.worker,row.minutes,row.number,row.name],['수기·미전송 확인','직원1',60,number,name]);
  assert.ok((await store.payrollAudit(month,null)).visits.some(v=>v.date==='2026-12-05'&&v.minutes===60));
  await assert.rejects(store.cancelDirectEntry(month,{id:1,previous:0},current),{status:409});
  await assert.rejects(store.cancelDirectEntry(month,{id:99,previous:1},current),{status:404});
  const cancelled=await store.cancelDirectEntry(month,{id:1,previous:1},current);
  assert.deepEqual([cancelled.length,cancelled.at(-1).seq,cancelled.at(-1).id,cancelled.at(-1).cancelled],[2,2,1,true]);
  ({records}=await store.payrollAudit(month,null,true));
  assert.equal(records.filter(r=>r.date==='2026-12-05').length,0);
});

test('중복 전송은 급여 근거와 제공 방문에 넣지 않는다',async t=>{
  // 12-04: 계획 하나에 같은 직원 전송 두 줄(10분 뒤 다시 찍음) → 둘째는 중복 전송.
  const {store,report}=await setup(t,{plans:[['2026-12-04','09:00','10:00']],rows:[['2026-12-04','09:00','10:00'],['2026-12-04','09:10','10:00',{minutes:50}]]});
  assert.deepEqual(report.filter(r=>r.date==='2026-12-04').map(r=>r.flags),[['정상'],['중복 전송']]);
  const {records}=await store.payrollAudit(month,null,true);
  assert.deepEqual(records.filter(r=>r.date==='2026-12-04').map(r=>r.minutes),[60]);
  const {visits}=await store.payrollAudit(month,null);
  assert.deepEqual(visits.filter(v=>v.date==='2026-12-04').map(v=>v.minutes),[60]);
});

test('청구 입력과 시간이 겹치는 계획 외 전송은 급여 근거에서 뺀다',async t=>{
  // 12-01 계획은 전송기록 없음, 실시간에만 다른 직원 전송(09:05–10:00)이 있다.
  const {store,current,report,find}=await setup(t,{rows:[['2026-12-01','09:05','10:00',{worker:'대체',outside:true,minutes:55}],['2026-12-01','15:00','16:00',{worker:'대체',outside:true}]]});
  assert.deepEqual(report.filter(r=>r.date==='2026-12-01').map(r=>r.flags),[['전송기록 없음'],['계획 외 전송','1일 2회'],['계획 외 전송','1일 2회']]);
  let {records}=await store.payrollAudit(month,null,true);
  assert.equal(records.filter(r=>r.date==='2026-12-01'&&r.worker==='대체').length,2);
  await store.saveCalendarReview(month,{...base(find('2026-12-01','09:00')),reason:'태그 미전송',claim:{...claim,kind:'시작미전송',start:'09:05'}},current);
  ({records}=await store.payrollAudit(month,null,true));
  assert.deepEqual(records.filter(r=>r.date==='2026-12-01').map(r=>[r.worker,r.minutes,r.flag]),[['직원1',55,'수기·미전송 확인'],['대체',60,'계획 외 전송 · 1일 2회']]);
  const {visits}=await store.payrollAudit(month,null);
  assert.deepEqual(visits.filter(v=>v.date==='2026-12-01').map(v=>[v.worker,v.minutes]),[['직원1',55],['대체',60]]);
});

test('서비스 취소 사유는 청구 입력 없이 미전송 방문을 닫고 급여 근거가 없다',async t=>{
  const {store,current,find}=await setup(t);
  await store.saveCalendarReview(month,{...base(find('2026-12-01','09:00')),reason:'서비스 취소'},current);
  const {records}=await store.payrollAudit(month,null,true);
  assert.equal(records.filter(r=>r.date==='2026-12-01').length,0);
  const prep=await store.claimPrep(month);
  const r=prep.recipients[0];
  assert.equal(r.claims.length,0);
  assert.deepEqual(r.reasonLog.filter(x=>x.date==='2026-12-01').map(x=>[x.flags,x.reason]),[[['전송기록 없음'],'서비스 취소']]);
});

test('sameDay는 사유 플래그가 1일 2회·210분 이상뿐인 방문만 함께 닫는다',async t=>{
  // 12-03 14:00 방문은 다른 직원이 찍어 제공자 변경도 붙는다 → 함께 닫지 않는다.
  const {store,current,find,report}=await setup(t,{plans:[['2026-12-05','09:00','10:00'],['2026-12-05','14:00','15:00']],rows:[['2026-12-05','09:00','10:00'],['2026-12-05','14:00','15:00',{worker:'대체'}]]});
  assert.deepEqual(find('2026-12-05','14:00').flags,['제공자 변경','1일 2회']);
  const events=await store.saveCalendarReview(month,{...base(find('2026-12-05','09:00')),reason:'일정 변경',sameDay:true},current);
  assert.deepEqual(events.map(e=>e.item.plan.start),['09:00']);
  const cases=reviewCases(report,events,{claimRules:true});
  assert.equal(cases.find(c=>c.item.date==='2026-12-05'&&c.item.plan?.start==='14:00').open,true);
});

test('직접 입력의 없는 날짜는 400이다',async t=>{
  const {store,current}=await setup(t);
  const body={number,date:'2026-12-32',claim,reason:'수기 제공기록',note:'',requestId:'00000000-0000-4000-8000-000000000002'};
  await assert.rejects(store.saveDirectEntry(month,body,current),{status:400,message:'조회 월 안의 날짜를 확인해 주세요.'});
});

test('정상 전송 방문에도 참고 사유를 남기고 청구 밑작업 사유 기록에 나온다',async t=>{
  const {store,current}=await setup(t,{plans:[['2026-12-04','09:00','10:00']],rows:[['2026-12-04','09:00','10:00']]});
  const people=(await store.rfidMonth(month)).rows;
  const report=compareCalendar(people,(await store.transferMonth(month)).rows,'2026-12-30T12:00','2026-12-29T23:59',{claimRules:true});
  const ok=report.find(r=>r.date==='2026-12-04');
  assert.deepEqual(ok.flags,['정상']);
  // 급여 근거를 바꾸는 사유와 청구 입력은 받지 않는다.
  await assert.rejects(store.saveCalendarReview(month,{...base(ok),reason:'서비스 취소'},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(ok),reason:'병원 동행',done:false},current),{status:400});
  const events=await store.saveCalendarReview(month,{...base(ok),reason:'병원 동행',note:'내과'},current);
  const cases=reviewCases(report,events,{claimRules:true});
  const entry=cases.find(c=>c.item.date==='2026-12-04');
  assert.deepEqual([entry.status,entry.open],['재점검 정상',false]);
  // 고쳐 남길 수 있다.
  await store.saveCalendarReview(month,{...base(ok),previous:events.at(-1).seq,reason:'외출 동행'},current);
  const {records}=await store.payrollAudit(month,null,true);
  assert.deepEqual(records.filter(r=>r.date==='2026-12-04').map(r=>[r.minutes,r.flag]),[[60,'']]);
  const r=(await store.claimPrep(month)).recipients[0];
  assert.deepEqual(r.reasonLog.filter(x=>x.date==='2026-12-04').map(x=>[x.flags,x.reason,x.actor]),[[['정상 전송'],'외출 동행','복지사']]);
  assert.equal(r.missingReasons,r.reasonLog.filter(x=>!x.reason).length);
  const day=r.days.find(d=>d.date==='2026-12-04');
  assert.deepEqual([day.mark,day.reason,day.noteOnly],['reason','외출 동행',true]);
});

test('남긴 사유·청구 입력을 취소하면 처음 기록하기 전 상태로 돌아가고 취소 기록이 남는다',async t=>{
  const {store,current,find}=await setup(t,{plans:[['2026-12-04','09:00','10:00']],rows:[['2026-12-04','09:00','10:00']]});
  const ok=find('2026-12-04','09:00'),missing=find('2026-12-01','09:00');
  let events=await store.saveCalendarReview(month,{...base(ok),reason:'병원 동행'},current);
  events=await store.saveCalendarReview(month,{...base(missing),reason:'태그 미전송',claim},current);
  const noteEv=events.find(e=>e.item.date==='2026-12-04'),missEv=events.find(e=>e.item.date==='2026-12-01');
  // 참고 사유 취소 → 정상, 청구 밑작업 사유 기록에서 빠진다.
  events=await store.cancelCalendarReview(month,{id:noteEv.id,previous:noteEv.seq},current);
  assert.deepEqual([events.at(-1).cancelled,events.at(-1).reason,events.at(-1).actor],[true,'','복지사']);
  // 같은 기록을 두 번 취소하면 409.
  await assert.rejects(store.cancelCalendarReview(month,{id:noteEv.id,previous:noteEv.seq},current),{status:409});
  // 청구 입력 취소 → 다시 미처리, 청구 표와 급여 근거의 청구 시간이 빠진다.
  events=await store.cancelCalendarReview(month,{id:missEv.id,previous:missEv.seq},current);
  const r=(await store.claimPrep(month)).recipients[0];
  assert.equal(r.reasonLog.some(x=>x.date==='2026-12-04'),false);
  assert.equal(r.claims.length,0);
  assert.equal(r.days.find(d=>d.date==='2026-12-01').mark,'open');
  const {records}=await store.payrollAudit(month,null,true);
  assert.notEqual(records.find(x=>x.date==='2026-12-01')?.flag,'수기·미전송 확인');
  // 취소한 뒤 다시 사유를 남길 수 있다(이전 이력은 이어진다).
  const people=(await store.rfidMonth(month)).rows;
  const report=compareCalendar(people,(await store.transferMonth(month)).rows,'2026-12-30T12:00','2026-12-29T23:59',{claimRules:true});
  const entry=reviewCases(report,events,{claimRules:true}).find(c=>c.item.date==='2026-12-04');
  assert.deepEqual([entry.status,entry.open,entry.history.length],['정상',false,2]);
  events=await store.saveCalendarReview(month,{...base(ok),previous:entry.history.at(-1).seq,reason:'외출 동행'},current);
  assert.equal(events.at(-1).id,noteEv.id);
  // 없는 기록은 404.
  await assert.rejects(store.cancelCalendarReview(month,{id:999,previous:1},current),{status:404});
});

test('새 사유 네 가지와 태그 오류의 오류 지정일',async t=>{
  const {store,current,find}=await setup(t);
  const missing=find('2026-12-01','09:00');
  for(const r of ['서비스하느라 깜빡함','일정 착오하여 전송함','기기 오류로 전송되지 않음','태그 오류'])assert.ok(reasons.includes(r),r);
  // 태그 오류는 오류 지정일이 있어야 하고, 다른 사유에는 붙일 수 없다.
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 오류',claim},current),{status:400,message:'태그 오류는 오류 지정일을 함께 적어 주세요.'});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'태그 오류',errorDate:'2026-12-32',claim},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(missing),reason:'서비스하느라 깜빡함',errorDate:'2026-12-01',claim},current),{status:400});
  const events=await store.saveCalendarReview(month,{...base(missing),reason:'태그 오류',errorDate:'2026-12-01',note:'공단 공지',claim},current);
  assert.equal(events.at(-1).errorDate,'2026-12-01');
  const r=(await store.claimPrep(month)).recipients[0];
  assert.equal(r.claims[0].reason,'태그 오류 (오류 지정일 12/1)');
  assert.equal(r.days.find(d=>d.date==='2026-12-01').reason,'태그 오류 (오류 지정일 12/1) · 공단 공지');
  // 직접 입력 창에는 오류 지정일 칸이 없으므로 태그 오류를 받지 않는다.
  await assert.rejects(store.saveDirectEntry(month,{requestId:crypto.randomUUID(),number,date:'2026-12-20',claim:{...claim,start:'09:00',end:'10:00'},reason:'태그 오류',note:''},current),{status:400});
});

test('하나로 확정: 고르지 않은 전송은 다른 전송으로 확정으로 닫히고 색·근무 근거에서 빠지며, 취소하면 돌아온다',async t=>{
  const {store,current}=await setup(t,{plans:[['2026-12-04','14:30','16:00']],rows:[['2026-12-04','14:34','16:06',{minutes:92}],['2026-12-04','06:06','07:00']]});
  const people=(await store.rfidMonth(month)).rows;
  const report=compareCalendar(people,(await store.transferMonth(month)).rows,'2026-12-30T12:00','2026-12-29T23:59',{claimRules:true});
  const day=report.filter(r=>r.date==='2026-12-04');
  const keep=day.find(r=>r.plan),extra=day.find(r=>!r.plan);
  assert.ok(extra&&extra.actual&&extra.flags.length);
  // 정해진 사유만, 메모 문자열, done=true, 청구 입력 없이.
  await assert.rejects(store.saveCalendarReview(month,{...base(extra),reason:'병원 동행',excluded:true},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(extra),reason:'다른 전송으로 확정',excluded:true,done:false},current),{status:400});
  let events=await store.saveCalendarReview(month,{...base(extra),reason:'다른 전송으로 확정',note:'14:34–16:06 전송으로 확정',excluded:true},current);
  assert.equal(events.at(-1).excluded,true);
  const {claimColor,isExcluded}=await import('../shared/claim-colors.mjs');
  const pick=(evs,planned)=>reviewCases(report,evs,{claimRules:true}).find(c=>c.item.date==='2026-12-04'&&!!c.item.plan===planned);
  const entry=pick(events,false);
  assert.deepEqual([entry.open,isExcluded(entry),claimColor(entry)],[false,true,null]);
  // 남긴 쪽은 그대로 정상.
  // 남긴 쪽은 1일 2회가 지워져 정상.
  const kept=pick(events,true);
  assert.deepEqual([kept.status,kept.item.flags],['정상',['정상']]);
  assert.ok(keep.flags.includes('1일 2회'));
  const {records}=await store.payrollAudit(month,null,true);
  assert.equal(records.filter(r=>r.date==='2026-12-04').length,1);
  const r=(await store.claimPrep(month)).recipients[0];
  assert.equal(r.days.filter(d=>d.date==='2026-12-04'&&d.color).length,0);
  // 청구 밑작업 달력·인쇄는 뺀 전송을 그리지 않는다.
  assert.deepEqual(r.days.filter(d=>d.date==='2026-12-04').map(d=>!!d.excluded).sort(),[false,true]);
  // 사유 취소로 되돌린다.
  const ex=events.at(-1);
  events=await store.cancelCalendarReview(month,{id:ex.id,previous:ex.seq},current);
  const back=pick(events,false);
  assert.deepEqual([back.open,isExcluded(back)],[true,false]);
});

test('수기 수정(미만전송): 고친 시각과 사유로 마감하고 청구 밑작업에 전송수정(수기)로 남는다',async t=>{
  const {store,current}=await setup(t,{plans:[['2026-12-04','09:00','12:00']],rows:[['2026-12-04','09:00','11:00',{minutes:120}]]});
  const people=(await store.rfidMonth(month)).rows;
  const report=compareCalendar(people,(await store.transferMonth(month)).rows,'2026-12-30T12:00','2026-12-29T23:59',{claimRules:true});
  const short=report.find(r=>r.date==='2026-12-04');
  assert.ok(short.flags.includes('시간 차이'));
  const {claimLabel,isShort}=await import('../shared/claim-colors.mjs');
  assert.equal(isShort(short),true);
  await assert.rejects(store.saveCalendarReview(month,{...base(short),reason:'전산 정정'},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(short),reason:'전산 정정',fix:{start:'12:00',end:'09:00'}},current),{status:400});
  await assert.rejects(store.saveCalendarReview(month,{...base(short),reason:'전산 정정',fix:{start:'09:00',end:'12:00'},claim:{kind:'태그미전송',start:'09:00',end:'12:00',workerId:'w1'}},current),{status:400});
  const events=await store.saveCalendarReview(month,{...base(short),reason:'전산 정정',note:'롱텀 수정',fix:{start:'09:00',end:'12:00'}},current);
  assert.deepEqual(events.at(-1).fix,{start:'09:00',end:'12:00'});
  const entry=reviewCases(report,events,{claimRules:true}).find(c=>c.item.date==='2026-12-04');
  assert.equal(entry.open,false);
  assert.equal(claimLabel(entry,'orange',true),'수기 수정 09:00–12:00');
  const open=reviewCases(report,[],{claimRules:true}).find(c=>c.item.date==='2026-12-04');
  assert.equal(claimLabel(open,'orange',true),'미만전송');
  const row=(await store.claimPrep(month)).recipients[0].reasonLog.find(x=>x.date==='2026-12-04');
  assert.deepEqual([row.flags,row.time,row.reason],[['전송수정(수기)'],'수기 수정 09:00–12:00 (전송 09:00–11:00)','전산 정정']);
});

test('단일 전송 미사용 처리 시 청구 일정과 근무 근거를 비우고 복원할 수 있다',async t=>{
  const date='2026-12-04';
  const {store,current,find}=await setup(t,{plans:[[date,'09:00','10:00']],rows:[[date,'09:00','10:00']]});
  const item=find(date,'09:00');
  const events=await store.saveCalendarReview(month,{...base(item),reason:'미사용 처리',excluded:true},current);
  const counts=async()=>[(await store.claimPrep(month)).recipients[0].days.filter(d=>d.date===date).length,
    (await store.payrollAudit(month,null,true)).records.filter(r=>r.date===date).length];
  assert.deepEqual(await counts(),[0,0]);
  const last=events.at(-1);
  await store.cancelCalendarReview(month,{id:last.id,previous:last.seq},current);
  assert.deepEqual(await counts(),[1,1]);
});

test('미사용 처리 취소 시 기존 전송 사유도 복원한다',async t=>{
  const date='2026-12-04';
  const {store,current,find}=await setup(t,{plans:[[date,'09:00','10:00']],rows:[[date,'09:00','10:00']]});
  const input=base(find(date,'09:00'));
  const saved=await store.saveCalendarReview(month,{...input,reason:'외출 동행'},current);
  const events=await store.saveCalendarReview(month,{...input,previous:saved.at(-1).seq,reason:'미사용 처리',excluded:true},current);
  const last=events.at(-1);
  await store.cancelCalendarReview(month,{id:last.id,previous:last.seq},current);
  assert.equal((await store.claimPrep(month)).recipients[0].days.find(d=>d.date===date).reason,'외출 동행');
});

test('자동전송도 1분 부족하면 미만전송으로 열리고 수기 수정 내역이 남는다',async t=>{
  const date='2026-12-04';
  const {store,current,find}=await setup(t,{plans:[[date,'09:00','11:00']],rows:[[date,'09:00','10:59',{minutes:119}]]});
  const item=find(date,'09:00');
  const log=async()=>(await store.claimPrep(month)).recipients[0].reasonLog.find(r=>r.date===date);
  assert.deepEqual(item.flags,['시간 차이']);
  assert.deepEqual((await log()).flags,['미만전송']);
  const fix={start:'09:01',end:'11:01'};
  const events=await store.saveCalendarReview(month,{...base(item),reason:'전산 정정',fix},current);
  const [entry]=reviewCases([item],events,{claimRules:true});
  assert.equal(entry.open,false);
  assert.deepEqual(entry.history.at(-1).fix,fix);
  assert.equal((await log()).time,'수기 수정 09:01–11:01 (전송 09:00–10:59)');
});
