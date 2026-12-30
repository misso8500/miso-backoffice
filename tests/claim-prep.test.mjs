import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';
import {compareCalendar} from '../shared/calendar-comparison.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';

// Fictional people only. 가: one unresolved anomaly; 나: one anomaly closed with a reason; 다: transfers only, no calendar.
async function setup(t,numberA='L0000000001'){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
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
