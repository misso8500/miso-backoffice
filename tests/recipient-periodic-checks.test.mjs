import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createPeriodicCheckStore} from '../server/recipient-periodic-checks.mjs';
import {handleWorkTasks} from '../server/work-tasks.mjs';

const current={me:{id:'u1'}};
function setup(t,mode='sqlite'){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,care_grade TEXT,service_start_date TEXT,service_end_date TEXT);
    CREATE TABLE recipient_service_months(month TEXT PRIMARY KEY,recipient_ids TEXT,version INTEGER,updated_by TEXT,updated_at TEXT);
    CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY,deleted_at TEXT);`);
  const schema=readFileSync(new URL('../server/work-task-schema.sql',import.meta.url),'utf8');
  db.exec(schema.slice(schema.indexOf('-- 수급자 정기 평가 현황')));
  db.exec(`INSERT INTO recipients VALUES('r-kim','김미소','3등급','2025-01-01','2027-12-31'),('r-lee','이미래','2등급','2025-05-01','2027-04-30'),('r-new','박새봄','4등급','2026-08-10','2028-08-09');
    INSERT INTO recipient_service_months VALUES('2026-02','["r-kim"]',1,'u1','x'),('2026-05','["r-lee","r-kim"]',1,'u1','x'),('2026-08','["r-new","r-kim"]',1,'u1','x'),('2025-12','["r-lee"]',1,'u1','x');`);
  let pending=Promise.resolve();
  const transaction=fn=>{const result=pending.then(async()=>{db.exec('BEGIN IMMEDIATE');try{const q=async(sql,values=[])=>{const params=[];const rows=db.prepare(sql.replace(/ FOR UPDATE/g,'').replace(/\$(\d+)/g,(_,n)=>{params.push(values[Number(n)-1]);return '?';})).all(...params);return {rows};};if(mode==='postgres-adapter')q.forUpdate=' FOR UPDATE';const value=await fn(q);db.exec('COMMIT');return value;}catch(error){db.exec('ROLLBACK');throw error;}});pending=result.catch(()=>{});return result;};
  return {db,store:createPeriodicCheckStore(transaction)};
}

for(const mode of ['sqlite','postgres-adapter']){
  test(`${mode}: half targets are the recipients selected in any month of the half`,async t=>{
    const {store}=setup(t,mode);
    const first=await store.periodicChecks(2026,1);
    assert.deepEqual(first.rows.map(r=>[r.name,r.months]),[['김미소',['2026-02','2026-05']],['이미래',['2026-05']]]);
    assert.deepEqual(first.rows[0].record,{version:0,items:{}});
    assert.deepEqual(first.meeting,{version:0,meetingDate:'',appliedDate:''});
    const second=await store.periodicChecks(2026,2);
    assert.deepEqual(second.rows.map(r=>[r.name,r.serviceStartDate]),[['김미소','2025-01-01'],['박새봄','2026-08-10']]);
  });
  test(`${mode}: deleted recipients are not evaluation targets`,async t=>{
    const {db,store}=setup(t,mode);
    db.exec("INSERT INTO recipient_deletions VALUES('r-lee','2026-09-01')");
    assert.deepEqual((await store.periodicChecks(2026,1)).rows.map(r=>r.name),['김미소']);
  });
  test(`${mode}: check dates save together, the yearly item shows in both halves, a conflict saves nothing`,async t=>{
    const {store}=setup(t,mode);
    const saved=await store.savePeriodicCheckRecords(2026,{changes:[{recipientId:'r-kim',version:0,items:{needs:{date:'2026-03-02'},'fall:1':{date:'2026-03-02'}}},{recipientId:'r-lee',version:0,items:{'sore:1':{na:true,reason:'입원'}}}]},current);
    assert.deepEqual(saved.saved.map(s=>[s.recipientId,s.record.version]),[['r-kim',1],['r-lee',1]]);
    const second=await store.periodicChecks(2026,2);
    assert.deepEqual(second.rows.find(r=>r.recipientId==='r-kim').record.items.needs,{date:'2026-03-02'});
    await assert.rejects(store.savePeriodicCheckRecords(2026,{changes:[{recipientId:'r-lee',version:1,items:{'fall:1':{date:'2026-04-01'}}},{recipientId:'r-kim',version:0,items:{'fall:1':null}}]},current),{status:409});
    const first=await store.periodicChecks(2026,1);
    assert.equal(first.rows.find(r=>r.recipientId==='r-lee').record.items['fall:1'],undefined,'nothing saved on conflict');
    assert.deepEqual(first.rows.find(r=>r.recipientId==='r-kim').record.items['fall:1'],{date:'2026-03-02'});
    await store.savePeriodicCheckRecords(2026,{changes:[{recipientId:'r-kim',version:1,items:{'fall:1':null}}]},current);
    assert.equal((await store.periodicChecks(2026,1)).rows.find(r=>r.recipientId==='r-kim').record.items['fall:1'],undefined,'null removes the check');
  });
  test(`${mode}: invalid check input is rejected`,async t=>{
    const {store}=setup(t,mode);
    const bad=items=>store.savePeriodicCheckRecords(2026,{changes:[{recipientId:'r-kim',version:0,items}]},current);
    await assert.rejects(bad({'fall:1':{date:'2026-07-02'}}),{status:400});
    await assert.rejects(bad({needs:{date:'2025-12-31'}}),{status:400});
    await assert.rejects(bad({needs:{date:'2026-02-30'}}),{status:400});
    await assert.rejects(bad({'walk:1':{date:'2026-03-02'}}),{status:400});
    await assert.rejects(bad({needs:{na:true,reason:'가'.repeat(101)}}),{status:400});
    await assert.rejects(store.savePeriodicCheckRecords(2026,{changes:[{recipientId:'bad id!',version:0,items:{}}]},current),{status:400});
    await assert.rejects(store.periodicChecks(2026,3),{status:400});
  });
  test(`${mode}: case meeting per half with a 30-day apply window`,async t=>{
    const {store}=setup(t,mode);
    await assert.rejects(store.savePeriodicMeeting(2026,1,{version:0,meetingDate:'2026-05-12',appliedDate:'2026-06-12'},current),{status:400});
    await assert.rejects(store.savePeriodicMeeting(2026,1,{version:0,meetingDate:'',appliedDate:'2026-05-20'},current),{status:400});
    await assert.rejects(store.savePeriodicMeeting(2026,1,{version:0,meetingDate:'2026-07-01',appliedDate:''},current),{status:400});
    const meeting=await store.savePeriodicMeeting(2026,1,{version:0,meetingDate:'2026-05-12',appliedDate:'2026-06-11'},current);
    assert.deepEqual(meeting,{version:1,meetingDate:'2026-05-12',appliedDate:'2026-06-11'});
    assert.deepEqual((await store.periodicChecks(2026,1)).meeting,meeting);
    await assert.rejects(store.savePeriodicMeeting(2026,1,{version:0,meetingDate:'2026-05-13',appliedDate:''},current),{status:409});
  });
}
test('periodic check API needs login and routes year/half',async t=>{
  const {store}=setup(t);const before=process.env.AUTH_ALLOWED_EMAILS;process.env.AUTH_ALLOWED_EMAILS='actor@example.com';t.after(()=>{if(before===undefined)delete process.env.AUTH_ALLOWED_EMAILS;else process.env.AUTH_ALLOWED_EMAILS=before;});
  const actor={id:'actor',email:'actor@example.com'},api={...store,members:async()=>current};
  async function call(path,method='GET',body,user=actor){const req=Readable.from(body?[JSON.stringify(body)]:[]);req.url='/api/work/periodic-checks/'+path;req.method=method;let result;assert(await handleWorkTasks(req,{writeHead(){},end(){}},(_r,status,value)=>{result={status,value};},api,user));return result;}
  assert.equal((await call('2026/1','GET',undefined,null)).status,401);
  const got=await call('2026/1');assert.equal(got.status,200);assert.equal(got.value.rows.length,2);
  assert.equal((await call('2026/records','PUT',{changes:[{recipientId:'r-kim',version:0,items:{needs:{date:'2026-03-02'}}}]})).status,200);
  assert.equal((await call('2026/1/meeting','PUT',{version:0,meetingDate:'2026-05-12',appliedDate:''})).status,200);
  assert.equal((await call('2026/1','DELETE')).status,405);
});
test('periodic check tables restrict direct PostgreSQL client access',()=>{
  const schema=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8');
  for(const table of ['recipient_periodic_checks','recipient_periodic_meetings']){assert(schema.includes(`CREATE TABLE IF NOT EXISTS ${table}`));assert(schema.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));assert(schema.includes(`REVOKE ALL ON TABLE ${table} FROM anon, authenticated`));}
});
