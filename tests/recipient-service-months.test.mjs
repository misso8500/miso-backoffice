import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: monthly service recipients are isolated, atomic and version protected`,async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,is_draft INTEGER,care_grade TEXT DEFAULT ''); INSERT INTO recipients(id,name,operational_name,service_start_date,service_end_date,enabled,is_draft) VALUES('a','A','','2026-01-01','2026-12-31',1,0),('b','B','','','',0,1);`);
 const bridge={async connect(){return {async query(sql,params=[]){if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[]}}
   // PostgreSQL rejects extra bind values. The SQLite translation otherwise drops them.
   const expected=Math.max(0,...Array.from(sql.matchAll(/\$(\d+)/g),match=>Number(match[1])));
   assert.equal(params.length,expected,sql);
   const values=[];const converted=sql.replace(/ FOR UPDATE$/,'').replace(/\$(\d+)/g,(_,n)=>{values.push(params[Number(n)-1]);return '?'});const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length}},release(){}}}};
 if(mode==='postgres-adapter')db.exec(readFileSync(new URL('../server/work-task-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/work-journal-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/care-settings-schema.sql',import.meta.url),'utf8'));
 const store=mode==='sqlite'?createSqliteWorkStore(db,()=>true):createPostgresWorkStore(bridge,()=>true);
 const current=await store.members({id:'u',email:'a@example.com',name:'A'},['a@example.com']);
 const blank=await store.recipientServiceMonth('2026-10');assert.equal(blank.version,0);assert.equal(blank.rows.length,2);assert.ok(blank.rows.every(r=>!r.checked));
 const saved=await store.saveRecipientServiceMonth('2026-10',{version:0,recipientIds:['a','a']},current);assert.equal(saved.version,1);assert.deepEqual(saved.rows.filter(r=>r.checked).map(r=>r.id),['a']);
 assert.ok((await store.recipientServiceMonth('2026-11')).rows.every(r=>!r.checked));
 await assert.rejects(store.saveRecipientServiceMonth('2026-10',{version:0,recipientIds:['b']},current),{status:409});
 assert.deepEqual((await store.recipientServiceMonth('2026-10')).rows.filter(r=>r.checked).map(r=>r.id),['a']);
 await assert.rejects(store.saveRecipientServiceMonth('2026-11',{version:0,recipientIds:['missing']},current),{status:400});
 assert.equal((await store.recipientServiceMonth('2026-11')).version,0);
 const cleared=await store.saveRecipientServiceMonth('2026-10',{version:1,recipientIds:[]},current);assert.ok(cleared.rows.every(r=>!r.checked));assert.equal(cleared.version,2);
 assert.equal(db.prepare("SELECT enabled FROM recipients WHERE id='a'").get().enabled,1);
 assert.throws(()=>store.recipientServiceMonth('2026-13'),{status:400});
 const assignee=current.assignees.find(a=>a.id==='staff-park-jungyu').id;
 const initial={version:0,taskVersion:null,status:'coordinating',date:'',assigneeId:''};
 const planned=await store.saveServiceRounding('2026-10','a',initial,current);assert.equal(planned.rounding.version,1);assert.equal(planned.task,null);
 const dated=await store.saveServiceRounding('2026-10','a',{...planned.rounding,date:'2026-10-01',assigneeId:assignee},current);
 await assert.rejects(async()=>store.saveServiceRounding('2026-10','a',{...dated.rounding,status:'visited'},current),{status:400});
 const complete=await store.saveServiceRounding('2026-10','a',{...dated.rounding,status:'visited',confirmComplete:true},current);
 assert.equal(complete.task.status,'done');assert.equal((await store.day('2026-10-01','all',current)).executions.length,1);
 const revised=await store.saveServiceRounding('2026-10','a',{...complete.rounding,date:'2026-10-02'},current);assert.equal(revised.task.id,complete.task.id);
 assert.equal(db.prepare('SELECT count(*) AS n FROM work_visit_tasks').get().n,1);assert.equal(db.prepare('SELECT count(*) AS n FROM work_executions').get().n,1);
 const reopened=await store.saveServiceRounding('2026-10','a',{...revised.rounding,status:'paperwork'},current);assert.equal(reopened.task.status,'open');assert.equal(db.prepare('SELECT status FROM work_executions').get().status,'voided');
 const again=await store.saveServiceRounding('2026-10','a',{...reopened.rounding,status:'visited',confirmComplete:true},current);assert.equal(again.task.id,complete.task.id);assert.equal(db.prepare('SELECT count(*) AS n FROM work_executions').get().n,1);
 const listed=await store.recipientServiceMonth('2026-10');assert.equal(listed.rows.find(r=>r.id==='a').rounding.status,'visited');assert.ok(listed.assignees.every(a=>a.id.startsWith('staff-')));
 await assert.rejects(async()=>store.saveServiceRounding('2026-10','a',{...again.rounding,taskVersion:0,status:'paperwork'},current),{status:409});
 await assert.rejects(async()=>store.saveServiceRounding('2026-10','b',{...initial,date:'2026-10-33'},current),{status:400});
 await assert.rejects(async()=>store.saveServiceRounding('2026-10','b',{...initial,assigneeId:current.assignees[0].id},current),{status:400});
 const other=await store.saveServiceRounding('2026-10','b',{...initial,date:'2026-10-01',assigneeId:assignee},current);
 // Rounding edits from several rows (and the month's selection) are saved in one request and one transaction.
 const batch=await store.saveServiceMonthChanges('2026-11',{version:0,roundings:[{recipientId:'a',...initial},{recipientId:'b',...initial,date:'2026-11-03',assigneeId:assignee}]},current);
 assert.equal(batch.version,0,'rounding-only saves leave the month selection alone');
 const batchA=batch.rows.find(r=>r.id==='a').rounding,batchB=batch.rows.find(r=>r.id==='b').rounding;
 assert.deepEqual([batchA.status,batchA.version,batchB.date,batchB.version,Boolean(batchB.taskId)],['coordinating',1,'2026-11-03',1,true]);
 const tasksBefore=db.prepare('SELECT count(*) AS n FROM work_tasks').get().n;
 await assert.rejects(async()=>store.saveServiceMonthChanges('2026-11',{version:0,roundings:[{recipientId:'a',...batchA,status:'paperwork'},{recipientId:'b',...batchB,version:0,date:'2026-11-04'}]},current),{status:409});
 const afterConflict=await store.recipientServiceMonth('2026-11');
 assert.equal(afterConflict.rows.find(r=>r.id==='a').rounding.status,'coordinating','a conflict on one row rolls back every row');
 assert.equal(db.prepare('SELECT count(*) AS n FROM work_tasks').get().n,tasksBefore);
 await assert.rejects(async()=>store.saveServiceMonthChanges('2026-11',{version:0,roundings:[{recipientId:'b',...batchB,status:'visited'}]},current),{status:400},'visit completion keeps its own confirm step');
 for(const body of [{version:0},{version:0,roundings:'x'},{version:0,roundings:[{recipientId:'a',...batchA},{recipientId:'a',...batchA}]}])await assert.rejects(async()=>store.saveServiceMonthChanges('2026-11',body,current),{status:400});
 const combined=await store.saveServiceMonthChanges('2026-11',{version:0,recipientIds:['a'],roundings:[{recipientId:'a',...batchA,status:'paperwork'}]},current);
 assert.equal(combined.version,1);assert.equal(combined.rows.find(r=>r.id==='a').checked,true);assert.equal(combined.rows.find(r=>r.id==='a').rounding.status,'paperwork');
 await assert.rejects(async()=>store.saveServiceMonthChanges('2026-11',{version:0,recipientIds:['a','b'],roundings:[{recipientId:'a',...combined.rows.find(r=>r.id==='a').rounding,status:'coordinating'}]},current),{status:409});
 assert.equal((await store.recipientServiceMonth('2026-11')).rows.find(r=>r.id==='a').rounding.status,'paperwork','a stale selection also rolls back the rounding edits');
 db.exec("CREATE TRIGGER fail_rounding BEFORE UPDATE ON recipient_service_rounding BEGIN SELECT RAISE(ABORT,'rollback check'); END;");
 await assert.rejects(async()=>store.saveServiceRounding('2026-10','b',{...other.rounding,status:'visited',confirmComplete:true},current),/rollback check/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM work_visit_tasks').get().n,3,'two from October, one from the November batch');assert.equal(db.prepare('SELECT count(*) AS n FROM work_executions').get().n,1);
 db.exec("ALTER TABLE recipients ADD COLUMN long_term_care_number TEXT;UPDATE recipients SET long_term_care_number=CASE WHEN id='a' THEN 'L1234567890' ELSE 'L1234567891' END;");
 const directory=await store.calendarDirectory('2026-12');
 assert.equal(directory.find(person=>person.id==='a').previous,true);
 const entry={date:'2026-12-02',start:'08:00',end:'09:00',worker:'요양',kind:'가족'};
 const files=directory.map(p=>({...p,recipientId:p.id,entries:[entry]}));
 const upload=(version,calendars)=>store.importCalendars('2026-12',{version,calendars},current);
 const first=await upload(0,files);
 assert.equal(first.version,1);
 assert.ok(first.rows.every(r=>r.checked&&r.schedule.length===1));
 assert.equal((await upload(1,files)).version,1);
 const replacement={...files[0],entries:[{...entry,end:'09:30'}]};
 await assert.rejects(upload(1,[replacement]),{status:409});
 await assert.rejects(upload(1,[{...replacement,replace:true},{...files[1],name:'다른사람'}]),{status:400});
 assert.equal((await store.recipientServiceMonth('2026-12')).version,1);
 const second=await upload(1,[{...replacement,replace:true}]);
 assert.deepEqual(second.rows.map(r=>r.schedule[0].end),['09:30','09:00']);
 await assert.rejects(upload(1,files),{status:409});
 assert.equal(db.prepare('SELECT count(*) n FROM recipient_service_calendars').get().n,3);

});
for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: worker matching shares the monthly transaction, validates links and preserves history`,async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(`CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,is_draft INTEGER,care_grade TEXT DEFAULT '');INSERT INTO recipients(id,name,operational_name,service_start_date,service_end_date,enabled,is_draft) VALUES('a','수급 A','','','',1,0),('b','수급 B','','','',1,0);CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT DEFAULT '',contract_end_date TEXT DEFAULT '');INSERT INTO employment_contracts(id,worker_name,worker_birth_date,job_title,enabled,is_draft) VALUES('worker-a','요양 A','1970-01-01','요양보호사',1,0),('worker-b','요양 B','1980-02-02','요양보호사',0,1);`);
 const bridge={async connect(){return {async query(sql,params=[]){if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[]}}
   // PostgreSQL rejects extra bind values. The SQLite translation otherwise drops them.
   const expected=Math.max(0,...Array.from(sql.matchAll(/\$(\d+)/g),match=>Number(match[1])));
   assert.equal(params.length,expected,sql);
   const values=[];const converted=sql.replace(/ FOR UPDATE$/,'').replace(/\$(\d+)/g,(_,n)=>{values.push(params[Number(n)-1]);return '?'});const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length}},release(){}}}};
 if(mode==='postgres-adapter')db.exec(readFileSync(new URL('../server/work-task-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/work-journal-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/care-settings-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/staff-directory-schema.sql',import.meta.url),'utf8'));
 const store=mode==='sqlite'?createSqliteWorkStore(db,()=>true):createPostgresWorkStore(bridge,()=>true),current=await store.members({id:'u',email:'a@example.com',name:'A'},['a@example.com']);
 const choices=await store.serviceWorkers();assert.equal(choices.workers.length,2);assert.equal(choices.workers[1].enabled,false);assert(!Object.hasOwn(choices.workers[0],'residentRegistrationNumber'));
 const workers=[{workerId:'worker-a',serviceType:'가족'},{workerId:'worker-b',serviceType:'방문'}];
 const first=await store.saveServiceMonthChanges('2026-11',{version:0,roundings:[],recipientIds:['a'],workerAssignments:[{recipientId:'a',workers}]},current);
 assert.equal(first.version,1);assert.equal(first.rows.find(r=>r.id==='a').workers.length,2);assert.equal(first.rows.find(r=>r.id==='a').workers[0].workerName,'요양 A');assert.deepEqual((await store.recipientServiceMonth('2026-12')).rows.find(r=>r.id==='a').workers,[]);
 for(const month of ['2025-12','2027-01']){
   await store.saveServiceMonthChanges(month,{version:0,roundings:[],recipientIds:['a'],workerAssignments:[{recipientId:'a',workers:[workers[1]]}]},current);
   const persisted=(await store.recipientServiceMonth(month)).rows.find(r=>r.id==='a');
   assert.equal(persisted.checked,true);
   assert.deepEqual(persisted.workers.map(worker=>worker.workerId),['worker-b']);
 }
 const bad=assignment=>store.saveRecipientServiceMonth('2026-11',{version:1,recipientIds:['a','b'],workerAssignments:assignment},current);
 await assert.rejects(bad([{recipientId:'a',workers:[{workerId:'missing',serviceType:'방문'}]}]),{status:400});
 await assert.rejects(bad([{recipientId:'a',workers:[{workerId:'worker-a',serviceType:'unknown'}]}]),{status:400});
 await assert.rejects(bad([{recipientId:'a',workers:[workers[0],workers[0]]}]),{status:400});
 await assert.rejects(store.saveRecipientServiceMonth('2026-11',{version:1,recipientIds:['a'],workerAssignments:[{recipientId:'b',workers}]},current),{status:400});
 await assert.rejects(store.saveRecipientServiceMonth('2026-11',{version:0,recipientIds:['b'],workerAssignments:[{recipientId:'b',workers}]},current),{status:409});
 const unchanged=await store.recipientServiceMonth('2026-11');assert.equal(unchanged.version,1);assert.equal(unchanged.rows.find(r=>r.id==='b').checked,false);assert.equal(unchanged.rows.find(r=>r.id==='a').workers.length,2);
 // Fail after writing one recipient: both links and roster must roll back.
 db.exec("CREATE TRIGGER fail_worker BEFORE INSERT ON recipient_service_workers WHEN NEW.recipient_id='b' BEGIN SELECT RAISE(ABORT,'matching rollback'); END;");
 await assert.rejects(bad([{recipientId:'a',workers:[]},{recipientId:'b',workers}]),/matching rollback/);assert.equal((await store.recipientServiceMonth('2026-11')).rows.find(r=>r.id==='a').workers.length,2);assert.equal((await store.recipientServiceMonth('2026-11')).version,1);
 // Legacy roster-only clients and deselection keep the saved monthly links.
 const deselected=await store.saveRecipientServiceMonth('2026-11',{version:1,recipientIds:[]},current);assert.equal(deselected.rows.find(r=>r.id==='a').workers.length,2);
 const cleared=await store.saveRecipientServiceMonth('2026-11',{version:2,recipientIds:['a'],workerAssignments:[{recipientId:'a',workers:[]}]},current);assert.deepEqual(cleared.rows.find(r=>r.id==='a').workers,[]);
});
