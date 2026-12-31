import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';
import {compareCalendar} from '../shared/calendar-comparison.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';

// Fictional people only. 가: one unresolved anomaly; 나: one anomaly closed with a reason; 다: transfers only, no calendar.
let lastDb;
async function setup(t,numberA='L0000000001'){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());lastDb=db;
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT,is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',reduction_type TEXT DEFAULT '일반',resident_number TEXT);");
  db.exec(`INSERT INTO recipients(id,name,operational_name,birth_date,service_start_date,service_end_date,enabled,long_term_care_number,resident_number) VALUES('a','가','','1940-01-01','2000-01-01','2999-12-31',1,'${numberA}','400101-2999999'),('b','나','','','2000-01-01','2999-12-31',1,'L0000000002',''),('c','다','','','2000-01-01','2999-12-31',1,'L0000000003','');`);
  db.exec("CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  const store=createSqliteWorkStore(db,()=>true),current={me:{id:'tester'}};
  const cal=(id,entries)=>db.prepare('INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at) VALUES(?,?,1,?,?,?)').run('2000-02',id,JSON.stringify(entries),'tester','now');
  cal('a',[{date:'2000-02-01',start:'09:00',end:'10:00',worker:'직원1',kind:'방문요양'},{date:'2000-02-02',start:'09:00',end:'10:00',worker:'직원1',kind:'방문요양'}]);
  cal('b',[{date:'2000-02-03',start:'09:00',end:'10:00',worker:'직원2',kind:'방문요양'}]);
  const t1=(number,name,date,worker)=>({number,name,worker,kind:'자동전송',service:'방문요양',minutes:60,start:`${date} 09:00:00`,end:`${date} 10:00:00`,active:true});
  // 가 2/2 and 나 2/3 have no transfer → anomalies. 다 has a transfer but no calendar.
  const rows=[t1('L0000000001','가','2000-02-01','직원1'),t1('L0000000003','다','2000-02-04','직원3')];
  await store.saveTransfers('2000-02',{version:0,rows},current);
  await store.confirmTransferCoverage('2000-02',{version:1,previous:'',through:'2000-02-29T23:59'},current);
  const people=(await store.rfidMonth('2000-02')).rows;
  const report=compareCalendar(people,(await store.transferMonth('2000-02')).rows,'2000-03-01T12:00','2000-02-29T23:59');
  const caseB=report.find(r=>r.name==='나'&&r.date==='2000-02-03');
  assert.ok(caseB,'fixture: 나 has an anomaly');
  await store.saveCalendarReview('2000-02',{version:1,previous:0,signature:evidence(caseB),orphan:false,reason:'수기 제공기록',note:'종이 기록지',done:true},current);
  return store;
}

test('claimPrep groups days per recipient, marks open and reasoned anomalies, and sorts open first',async t=>{
  const store=await setup(t);
  const d=await store.claimPrep('2000-02');
  // 다's transfer has no plan, so it is also unresolved and sorts with 가 before 나.
  assert.deepEqual(d.recipients.map(r=>r.name),['가','다','나']);
  const [a,c,b]=d.recipients;
  assert.equal(a.open,1);assert.equal(a.days.find(x=>x.date==='2000-02-02').mark,'open');
  assert.equal(a.days.find(x=>x.date==='2000-02-01').mark,null);
  assert.equal(b.open,0);assert.equal(b.reasoned,1);
  const day=b.days.find(x=>x.date==='2000-02-03');assert.equal(day.mark,'reason');assert.match(day.reason,/수기 제공기록 · 종이 기록지/);
  assert.equal(c.hasCalendar,false);assert.ok(c.days.some(x=>x.actual&&x.plan===null));
  assert.equal(a.careNumber,'L0000000001');
});
test('claimPrep never returns birth dates or resident numbers',async t=>{
  const store=await setup(t);
  const text=JSON.stringify(await store.claimPrep('2000-02'));
  assert.doesNotMatch(text,/400101|1940-01-01|resident|birth/);
});
test('claimPrep rejects a malformed month',async t=>{
  const store=await setup(t);
  await assert.rejects(store.claimPrep('2000-13'),e=>e.status===400);
});

test('a care number stored with spaces or hyphens stays one recipient', async t => {
  // Same person, number typed with a hyphen and a space in the roster.
  const store=await setup(t,'L-00000 00001');
  const d=await store.claimPrep('2000-02');
  const a=d.recipients.filter(r=>r.name==='가');
  assert.equal(a.length,1);assert.equal(a[0].hasCalendar,true);assert.equal(a[0].open,1);
});

// 관리자 방문: 가 2/1 09:00–10:00 직원1. Fictional manager visits only.
const mv=(o={})=>({manager:'관리자',name:'가',number:'L0000000001',worker:'직원1',service:'요양',minutes:20,date:'2000-02-01',start:'09:10',end:'09:30',...o});
test('manager visits are stored per month, judged against the calendar, and missing recipients listed',async t=>{
  const store=await setup(t);const current={me:{id:'tester'}};
  let d=await store.claimPrep('2000-02');
  assert.equal(d.manager,null);
  d=await store.saveManagerVisits('2000-02',{version:0,fileName:'관리자.xlsx',rows:[mv(),mv({date:'2000-02-02',start:'08:30',end:'08:50'}),mv({date:'2000-02-02',start:'09:10',end:'09:20',worker:'직원9'})]},current);
  assert.equal(d.manager.version,1);assert.equal(d.manager.fileName,'관리자.xlsx');
  assert.deepEqual(d.manager.counts,{total:3,ok:1,open:2,reasoned:0});
  const a=d.recipients.find(r=>r.name==='가');
  assert.deepEqual(a.manager.map(v=>v.result),['ok','outside','worker']);
  assert.equal(a.managerOpen,2);
  // 나 has a calendar and no manager visit; 다 has no calendar.
  assert.deepEqual(d.missingManager.map(m=>m.name),['나']);
  assert.equal(d.recipients.find(r=>r.name==='나').managerMissing,true);
  // A stale version is refused; a bad row is refused with its line.
  await assert.rejects(store.saveManagerVisits('2000-02',{version:0,rows:[mv()]},current),e=>e.status===409);
  await assert.rejects(store.saveManagerVisits('2000-02',{version:1,rows:[mv({number:'bad'})]},current),e=>e.status===400&&/2행/.test(e.message));
  assert.doesNotMatch(JSON.stringify(d),/010-/);
});

test('a manager reason marks the visit reasoned, can be cleared, and only open items take notes',async t=>{
  const store=await setup(t);const current={me:{id:'tester'}};
  let d=await store.saveManagerVisits('2000-02',{version:0,rows:[mv(),mv({date:'2000-02-02',start:'08:30',end:'08:50'})]},current);
  const bad=d.recipients.find(r=>r.name==='가').manager.find(v=>v.result==='outside');
  const ok=d.recipients.find(r=>r.name==='가').manager.find(v=>v.result==='ok');
  d=await store.saveClaimNote('2000-02',{key:bad.noteKey,reason:'롱텀에서 수정함',note:'시간 정정'},current);
  let v=d.recipients.find(r=>r.name==='가').manager.find(x=>x.key===bad.key);
  assert.equal(v.mark,'reason');assert.equal(v.reason,'롱텀에서 수정함');assert.equal(v.note,'시간 정정');
  d=await store.saveClaimNote('2000-02',{key:bad.noteKey,reason:'',note:''},current);
  v=d.recipients.find(r=>r.name==='가').manager.find(x=>x.key===bad.key);
  assert.equal(v.mark,'open');
  await assert.rejects(store.saveClaimNote('2000-02',{key:ok.noteKey,reason:'기타',note:'x'},current),e=>e.status===409);
  await assert.rejects(store.saveClaimNote('2000-02',{key:bad.noteKey,reason:'기타',note:' '},current),e=>e.status===400);
  await assert.rejects(store.saveClaimNote('2000-02',{key:'other|x',reason:'기타',note:'x'},current),e=>e.status===400);
});

test('claimPrep days carry the review handle used by RFID 확인',async t=>{
  const store=await setup(t);
  const d=await store.claimPrep('2000-02');
  const day=d.recipients.find(r=>r.name==='가').days.find(x=>x.date==='2000-02-02');
  assert.equal(typeof day.review.signature,'string');
  assert.equal(day.review.previous,0);assert.equal(day.review.open,true);
  assert.equal(day.plan.worker,'직원1');
});

// 롱텀 청구 전 입력: 지어낸 직원·근로자만 쓴다.
test('claimPrep adds the longterm boxes and saves 처리 checks only for items shown now',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT,is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',reduction_type TEXT DEFAULT '일반',resident_number TEXT);");
  db.exec("INSERT INTO recipients(id,name,operational_name,birth_date,service_start_date,service_end_date,enabled,long_term_care_number,resident_number) VALUES('a','가','','1940-01-01','2000-01-01','2999-12-31',1,'L0000000001','')");
  db.exec("CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  db.exec("INSERT INTO employment_contracts VALUES('c1','가상요원','1970-01-01','요양보호사',1,0,'1999-01-01','2000-02-15','{}'),('c3','가상신규','1980-01-01','요양보호사',0,0,'1999-01-01','2000-02-10','{}')"); // c3: 미사용 계약은 종료로 보지 않는다
  const store=createSqliteWorkStore(db,()=>true),current={me:{id:'tester'}};
  const workers=(month,list)=>{db.prepare("INSERT INTO recipient_service_months(month,recipient_ids,version,updated_by,updated_at) VALUES(?,?,1,'t','now')").run(month,'["a"]');
    db.prepare("INSERT INTO recipient_service_workers(month,recipient_id,payload,updated_by,updated_at) VALUES(?,'a',?,'t','now')").run(month,JSON.stringify(list));};
  workers('2000-01',[{workerId:'c1',workerName:'가상요원',birthDate:'1970-01-01',serviceType:'방문'}]);
  workers('2000-02',[{workerId:'c1',workerName:'가상요원',birthDate:'1970-01-01',serviceType:'방문'},{workerId:'c2',workerName:'가상신규',birthDate:'1980-01-01',serviceType:'방문'}]);
  const pay=(month,payload)=>db.prepare("INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES(?,1,?,'t','now')").run(month,JSON.stringify({schema:2,...payload}));
  pay('2000-02',{status:'draft',rows:[{workerKey:'k1',workerName:'가상요원',care:'방문',hours:40,fixed:false},{workerKey:'k1',workerName:'가상요원',care:'가족',hours:25,fixed:false}]});
  pay('2000-01',{status:'confirmed',rows:[],snapshot:{lines:[{workerKey:'k1',workerName:'가상요원',recipients:['가'],gross:1000,deductions:{pension:10,health:10,care:1,employment:5},employer:{employment:6,accident:2}}]}});
  let d=await store.claimPrep('2000-02');
  const lt=d.longterm;
  assert.deepEqual(lt.insurance.join.map(p=>p.name),['가상신규']);
  assert.deepEqual(lt.insurance.leave.map(p=>p.name),['가상요원']);
  assert.match(lt.insurance.leave[0].reason,/02\/15 근로계약 종료/);
  assert.equal(lt.over60.status,'none'); // 급여대장 65시간은 달력에 넣지 않는다.
  const visits=Array.from({length:20},(_,i)=>({date:'2000-02-'+String(i+1).padStart(2,'0'),start:'09:00',end:'12:00',worker:'가상요원',kind:'방문'}));
  db.prepare("INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at) VALUES('2000-02','a',1,?,'t','now')").run(JSON.stringify(visits));
  const hours=(await store.claimPrep('2000-02')).longterm.over60;
  assert.equal(hours.status,'calendar');
  assert.equal(hours.list[0].hours,60);
  const checked=await store.saveClaimCheck('2000-02',{key:'over60',done:true,doneOn:'2000-03-02'},current);
  assert.equal(checked.longterm.checks.over60.doneOn,'2000-03-02');
  assert.equal(lt.laborCost.month,'2000-01');
  assert.deepEqual(lt.laborCost.groups.요양보호사,{count:1,gross:1000,employer:29});
  assert.deepEqual(lt.attendance.people,[]);
  const key='insurance|join|'+lt.insurance.join[0].key;
  d=await store.saveClaimCheck('2000-02',{key,done:true,doneOn:'2000-03-02',note:' 가입 '},current);
  assert.equal(d.longterm.checks[key].doneOn,'2000-03-02');assert.equal(d.longterm.checks[key].note,'가입');
  d=await store.saveClaimCheck('2000-02',{key,done:false},current);
  assert.equal(d.longterm.checks[key],undefined);
  await assert.rejects(store.saveClaimCheck('2000-02',{key:'insurance|join|없는사람',done:true,doneOn:'2000-03-02'},current),e=>e.status===409);
  await assert.rejects(store.saveClaimCheck('2000-02',{key:'laborCost',done:true,doneOn:'3월'},current),e=>e.status===400);
  await assert.rejects(store.saveClaimCheck('2000-02',{key:'laborCost',done:true,doneOn:'2000-02-30'},current),e=>e.status===400);
});

test('corrected transmissions take no reason in claim months; earlier months keep checking the key',async t=>{
  const store=await setup(t);const current={me:{id:'tester'}};
  await assert.rejects(store.saveClaimNote('2026-12',{key:'corrected|x',reason:'롱텀에서 수정함',note:''},current),e=>e.status===400&&e.message==='전송수정은 자동 포함되어 사유를 받지 않습니다.');
  await assert.rejects(store.saveClaimNote('2000-02',{key:'corrected|x',reason:'롱텀에서 수정함',note:''},current),e=>e.status===409);
});

test('in claim months a saved manager reason shows who wrote it in the reason log',async t=>{
  const store=await setup(t);const current={me:{id:'tester'}};
  lastDb.prepare('INSERT INTO work_members(id,email,name,created_at) VALUES(?,?,?,?)').run('tester','t@example.com','가상담당자','2026-01-01');
  // 2026-12 달력은 없어서 관리자 방문은 '그날 달력 없음'이 된다.
  let d=await store.saveManagerVisits('2026-12',{version:0,rows:[mv({date:'2026-12-02'})]},current);
  let row=d.recipients.find(r=>r.name==='가').reasonLog[0];
  assert.equal(row.reason,'');assert.equal(row.actor,'');
  const key=d.recipients.find(r=>r.name==='가').manager[0].noteKey;
  d=await store.saveClaimNote('2026-12',{key,reason:'달력 수정함',note:''},current);
  row=d.recipients.find(r=>r.name==='가').reasonLog[0];
  assert.equal(row.reason,'달력 수정함');assert.equal(row.actor,'가상담당자');
  assert.equal(d.recipients.find(r=>r.name==='가').missingReasons,0);
});

test('서비스 관리 라운딩은 월별 최신 관리자 전송을 고유 인정번호로만 연결한다',async t=>{
  const store=await setup(t),current={me:{id:'tester'}};
  assert.equal((await store.managerRounding('2000-02')).registered,false);
  await store.saveManagerVisits('2000-02',{version:0,rows:[mv()]},current);
  await store.saveManagerVisits('2000-02',{version:1,rows:[mv({date:'2000-02-04'}),mv({date:'2000-02-02'}),mv({number:'L9999999999'})]},current);
  const result=await store.managerRounding('2000-02');
  assert.deepEqual(result.visits.map(v=>[v.recipientId,v.date]),[['a','2000-02-02'],['a','2000-02-04']]);
  assert.equal(result.unmatched,1);
  assert.equal((await store.managerRounding('2000-03')).registered,false);
  lastDb.exec("UPDATE recipients SET long_term_care_number='L0000000001' WHERE id='b'");
  const ambiguous=await store.managerRounding('2000-02');
  assert.deepEqual(ambiguous.visits,[]);
  assert.deepEqual(ambiguous.unverified.sort(),['a','b']);
});
