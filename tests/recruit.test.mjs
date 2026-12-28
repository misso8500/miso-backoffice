import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';

// Fictional people only.
function setup(t){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT,is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',caregiver_requirements TEXT DEFAULT '',address TEXT DEFAULT '',resident_number TEXT);");
  db.exec("INSERT INTO recipients(id,name,operational_name,birth_date,enabled,long_term_care_number,caregiver_requirements,resident_number) VALUES('a','가상가','',  '1941-03-02',1,'L0000000001','여성 선호','410302-2999999');");
  db.exec("CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  const store=createSqliteWorkStore(db,()=>true);
  return {db,store,current:{me:{id:'actor'}}};
}
const cal=(db,month,entries)=>db.prepare('INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at) VALUES(?,?,1,?,?,?)').run(month,'a',JSON.stringify(entries),'actor','now');
const visit=(date,start='09:00',end='12:00')=>({date,start,end,worker:'직원1',kind:'방문요양'});

test('first read gives defaults from the requirements memo and this month calendar',async t=>{
  const {db,store}=setup(t);
  cal(db,'2026-12',[visit('2026-12-01'),visit('2026-12-02'),visit('2026-12-03'),visit('2026-12-04'),visit('2026-12-05'),visit('2026-12-07','14:00','15:00')]);
  const d=await store.recruit('a','2026-12-28');
  assert.equal(d.version,0);
  assert.equal(d.defaults.requirements,'여성 선호');
  assert.equal(d.defaults.hours,'09:00–12:00');
  assert.match(d.defaults.days,/화|수|목|금|토/);
  assert.deepEqual(d.history,[]);assert.equal(d.hired,null);
});
test('save checks the version; a stale save is 409',async t=>{
  const {store,current}=setup(t);
  const profile={days:'월~금',hours:'09:00–12:00',wage:12500,transport:'',requirements:'',contact:'',note:''};
  const saved=await store.saveRecruit('a',{version:0,profile},current);
  assert.equal(saved.version,1);assert.equal(saved.profile.wage,12500);
  await assert.rejects(store.saveRecruit('a',{version:0,profile},current),e=>e.status===409);
  await assert.rejects(store.saveRecruit('a',{version:1,profile:{...profile,wage:-1}},current),e=>e.status===400);
});
test('copies on the same day keep one line per site; another day adds a line',async t=>{
  const {store,current}=setup(t);
  await store.recruitCopy('a',{site:'goyong24'},current,'2026-12-10T01:00:00Z');
  await store.recruitCopy('a',{site:'goyong24'},current,'2026-12-10T02:00:00Z');
  await store.recruitCopy('a',{site:'daangn'},current,'2026-12-10T02:00:00Z');
  await store.recruitCopy('a',{site:'goyong24'},current,'2026-12-11T02:00:00Z');
  const d=await store.recruit('a','2026-12-28');
  assert.deepEqual(d.history.map(h=>`${h.site}:${h.day}`).sort(),['daangn:2026-12-10','goyong24:2026-12-10','goyong24:2026-12-11']);
  await assert.rejects(store.recruitCopy('a',{site:'x'},current),e=>e.status===400);
});
test('a new worker in saved transfers after the first copy marks it hired',async t=>{
  const {store,current}=setup(t);
  const tr=(date,worker)=>({number:'L0000000001',name:'가상가',worker,kind:'자동전송',service:'방문요양',minutes:60,start:`${date} 09:00:00`,end:`${date} 10:00:00`,active:true});
  await store.saveTransfers('2026-12',{version:0,rows:[tr('2026-12-02','기존'),tr('2026-12-20','신규')]},current);
  await store.recruitCopy('a',{site:'daangn'},current,'2026-12-10T02:00:00Z');
  assert.deepEqual((await store.recruit('a','2026-12-28')).hired,{worker:'신규',firstDate:'2026-12-20'});
});
test('responses never include resident or birth numbers; unknown recipient is 404',async t=>{
  const {store}=setup(t);
  const text=JSON.stringify(await store.recruit('a','2026-12-28'));
  assert.doesNotMatch(text,/410302|1941-03-02/);
  await assert.rejects(store.recruit('zz','2026-12-28'),e=>e.status===404);
});
test('personRelated returns open memos and tasks with the same name',async t=>{
  const {db,store}=setup(t);
  db.exec("INSERT INTO work_members(id,email,name,created_at) VALUES('m1','m@example.com','작성자','2026-01-01')");
  db.prepare("INSERT INTO work_quick_memos(id,title,related_name,author_id,author_name,created_at) VALUES(?,?,?,?,?,?)").run('q1','약 바뀜','가상가','m1','작성자','2026-12-01');
  db.prepare("INSERT INTO work_quick_memos(id,title,related_name,author_id,author_name,created_at,closed_at) VALUES(?,?,?,?,?,?,?)").run('q2','닫힘','가상가','m1','작성자','2026-12-01','2026-12-02');
  db.prepare("INSERT INTO work_quick_memos(id,title,related_name,author_id,author_name,created_at) VALUES(?,?,?,?,?,?)").run('q3','다른 사람','가상나','m1','작성자','2026-12-01');
  const d=await store.personRelated('가상가');
  assert.deepEqual(d.memos.map(m=>m.title),['약 바뀜']);
  assert.ok(Array.isArray(d.tasks));
  await assert.rejects(store.personRelated(''),e=>e.status===400);
});
test('personRelated also lists payroll requests that are not applied yet',async t=>{
  const {db,store}=setup(t);
  const ins=db.prepare("INSERT INTO payroll_requests(id,month,worker_key,worker_name,item,amount,note,source_memo_id,status,requested_by,requested_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,1)");
  ins.run('r1','2026-12','k','가상가','차량동행',10000,'',null,'requested','u','2026-12-01');
  ins.run('r2','2026-12','k','가상가','수당',null,'',null,'applied','u','2026-12-02');
  ins.run('r3','2026-12','k2','가상나','수당',null,'',null,'requested','u','2026-12-02');
  const d=await store.personRelated('가상가');
  assert.deepEqual(d.requests.map(r=>[r.item,r.month,r.amount]),[['차량동행','2026-12',10000]]);
});
