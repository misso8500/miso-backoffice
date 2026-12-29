import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createProspectStore} from '../server/prospects.mjs';
import {newRecipientTasks} from '../shared/new-recipient-steps.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {blankSchedule} from '../shared/bundle-forms.mjs';
const env={PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64')},actor={me:{id:'actor'},assignees:[]};
const sql=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8'),table=name=>sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
const schema=table('recipients').replace(/\r?\n\);$/,",is_draft INTEGER NOT NULL DEFAULT 0,medical_history TEXT NOT NULL DEFAULT '',contract_schedule TEXT NOT NULL DEFAULT '');")+['recipient_plans','recipient_service_calendars','employment_contract_recipient_assignments'].map(table).join('\n')+"CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT NOT NULL DEFAULT '',contract_start_date TEXT NOT NULL DEFAULT '',contract_end_date TEXT,enabled INTEGER NOT NULL DEFAULT 1,is_draft INTEGER NOT NULL DEFAULT 0);";
const folder='prospect_folder_12345',fileId=kind=>`file_${kind}_12345`;
const fileKinds=[...new Set(newRecipientTasks.map(t=>t.file).filter(Boolean)),'guardianIdentity'];
function setup(t,mode='sqlite'){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(schema+"CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY);CREATE TABLE work_members(id TEXT PRIMARY KEY,name TEXT);INSERT INTO work_members VALUES('actor','작성자');"+readFileSync(new URL('../server/prospects-schema.sql',import.meta.url),'utf8'));
 const q=async(text,args=[])=>{const values=[],converted=text.replace(/ FOR UPDATE/g,'').replace(/\$(\d+)/g,(_,n)=>{values.push(args[n-1]);return '?';});const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};};if(mode!=='sqlite')q.forUpdate=' FOR UPDATE';
 const transaction=async fn=>{db.exec('BEGIN');try{const value=await fn(q);db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}};
 const addRecipient=(id,extra={})=>{const r={id,name:'홍길동',birth_date:'',long_term_care_number:'L'+id,care_grade:'',phone:'',address:'',representative_name:'',representative_relation:'',representative_phone:'',service_start_date:'2026-01-01',service_end_date:'2026-12-31',contract_registered_date:'',contract_expired_date:'',created_at:'t0',updated_at:'t0',...extra},keys=Object.keys(r);db.prepare(`INSERT INTO recipients(${keys}) VALUES(${keys.map(()=>'?')})`).run(...Object.values(r));};
 const reader=()=>({tree:async()=>({folderName:'상담',files:fileKinds.map(kind=>({id:fileId(kind),name:kind+'.pdf',mimeType:'application/pdf'}))})});
 return {db,q,addRecipient,store:createProspectStore(transaction,{env,reader})};
}
const input=(extra={})=>({name:'홍길동',phone:'010-1111-2222',contactName:'',contactRelation:'',contactPhone:'',address:'',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0,requestId:randomUUID(),...extra});
const set=(store,saved,taskId,field,value=true,extra={})=>store.setProspectTask(saved.prospect.id,{taskId,field,value,version:saved.prospect.version,requestId:randomUUID(),...extra},actor);
const modes=['sqlite','postgres-adapter'];
// 연결 수급자를 붙인다(R8b-1 연결 요청 대신 payload를 직접 고친다).
const link=(db,id,recipientId)=>{const row=db.prepare('SELECT payload FROM work_prospects WHERE id=?').get(id);db.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.payload),linkedRecipientId:recipientId,linkedRecipientName:'홍길동'}),id);};

for(const mode of modes){
 test(`${mode}: 할 일 체크는 버전을 올리고 이력에 남는다`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input(),actor);
  assert.equal(saved.prospect.progress.cells.contact.done,'auto');
  saved=await set(store,saved,'fax','done');
  assert.equal(saved.prospect.version,2);assert.equal(saved.prospect.progress.cells.fax.done,'manual');assert.ok(saved.prospect.checklist.fax.doneAt);
  assert.equal(saved.events[0].kind,'task_changed');assert.deepEqual([saved.events[0].taskId,saved.events[0].field,saved.events[0].value],['fax','done',true]);
  saved=await set(store,saved,'surveyDate','date','2026-12-20');assert.equal(saved.prospect.checklist.surveyDate.date,'2026-12-20');
  saved=await set(store,saved,'agentId','na');assert.equal(saved.prospect.progress.cells.agentId.na,true);
  saved=await set(store,saved,'fax','done',false);assert.equal(saved.prospect.progress.cells.fax.done,null);
  await assert.rejects(set(store,saved,'nope','done'),{status:400});await assert.rejects(set(store,saved,'fax','date','2026-12-01'),{status:400});await assert.rejects(set(store,saved,'fax','done',true,{version:1}),{status:409});
 });
 test(`${mode}: 같은 requestId는 한 번만 적용된다`,async t=>{
  const {store}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor),body={taskId:'fax',field:'done',value:true,version:1,requestId:randomUUID()};
  const first=await store.setProspectTask(saved.prospect.id,body,actor),second=await store.setProspectTask(saved.prospect.id,body,actor);
  assert.equal(second.prospect.version,2);assert.equal(second.events.length,first.events.length);
  await assert.rejects(store.setProspectTask(saved.prospect.id,{...body,value:false},actor),{status:409});
 });
 test(`${mode}: 자동 ✓인 했음은 손으로 끌 수 없다`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input(),actor);
  await assert.rejects(set(store,saved,'contact','done',false),{status:409});
  saved=await store.addProspectActivity(saved.prospect.id,{requestId:randomUUID(),version:1,kind:'application_sent',date:recurrenceToday(),content:'팩스',completeFollowUp:false},actor);
  assert.equal(saved.prospect.progress.cells.fax.done,'auto');await assert.rejects(set(store,saved,'fax','done',false),{status:409});
  saved=await set(store,saved,'fax','filed');assert.equal(saved.prospect.progress.cells.fax.filed,true);
 });
 test(`${mode}: 기존 waiting 고객은 판정 대기로 보이고 아무것도 바꾸지 않은 저장 뒤에도 그대로다`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input(),actor);
  saved=await store.saveProspect(saved.prospect.id,{...saved.prospect,stage:'waiting',requestId:randomUUID()},actor);
  assert.equal(saved.prospect.stage,'intake');assert.equal(saved.prospect.progress.step,'gradeWait');assert.equal(saved.prospect.progress.waitStart,recurrenceToday());assert.equal(saved.prospect.checklist.surveyDate.legacy,true);
  const again=await store.saveProspect(saved.prospect.id,{...saved.prospect,requestId:randomUUID()},actor);
  assert.equal(again.prospect.progress.step,'gradeWait');assert.deepEqual(again.prospect.checklist,saved.prospect.checklist);
  const listed=(await store.prospects(actor)).prospects[0];assert.equal(listed.progress.step,'gradeWait');
 });
 test(`${mode}: 기존 deferred 사유는 보류 메모로 보존된다`,async t=>{
  const {store,db}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor),id=saved.prospect.id;
  const row=db.prepare('SELECT payload FROM work_prospects').get(),{checklist,hold,...legacy}=JSON.parse(row.payload);
  db.prepare('UPDATE work_prospects SET payload=?').run(JSON.stringify({...legacy,stage:'deferred',stageReason:'보호자와 재논의'}));
  const read=await store.prospect(id);
  assert.equal(read.prospect.stage,'deferred');assert.deepEqual(read.prospect.hold,{reason:'consultOnly',note:'보호자와 재논의',recontactDate:'',result:''});assert.equal(read.prospect.checklist.contact.legacy,true);
  const resaved=await store.saveProspect(id,{...read.prospect,requestId:randomUUID()},actor);assert.equal(resaved.prospect.hold.note,'보호자와 재논의');
  assert.equal(JSON.parse(db.prepare('SELECT payload FROM work_prospects').get().payload).hold.note,'보호자와 재논의');
 });
 test(`${mode}: 보류와 종결`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input(),actor);const id=saved.prospect.id;
  await assert.rejects(store.holdProspect(id,{reason:'bad',note:'',recontactDate:'',version:1,requestId:randomUUID()},actor),{status:400});
  saved=await store.holdProspect(id,{reason:'ungraded',note:'등급외 판정',recontactDate:'2027-03-01',version:1,requestId:randomUUID()},actor);
  assert.equal(saved.prospect.stage,'deferred');assert.deepEqual(saved.prospect.hold,{reason:'ungraded',note:'등급외 판정',recontactDate:'2027-03-01',result:''});assert.equal(saved.events[0].kind,'held');
  await assert.rejects(set(store,saved,'fax','done'),{status:409});
  saved=await store.resolveHold(id,{result:'다른 센터로',action:'close',version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(saved.prospect.stage,'lost');assert.equal(saved.prospect.hold.result,'다른 센터로');
  await assert.rejects(store.resolveHold(id,{result:'',action:'reapply',version:saved.prospect.version,requestId:randomUUID()},actor),{status:409});
 });
 test(`${mode}: 재신청은 ②~⑦ 체크와 파일 연결을 비우고 이전 상태를 이력에 남긴다`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input({driveFolderId:folder,documents:[{fileId:fileId('application'),kind:'application'},{fileId:fileId('guardianIdentity'),kind:'guardianIdentity'}]}),actor);const id=saved.prospect.id;
  assert.equal(saved.prospect.progress.cells.fax.file,true);
  saved=await set(store,saved,'fax','done');saved=await set(store,saved,'surveyNotice','done');saved=await set(store,saved,'recruit','na');
  saved=await store.holdProspect(id,{reason:'ungraded',note:'',recontactDate:'',version:saved.prospect.version,requestId:randomUUID()},actor);
  const before=saved.prospect;
  saved=await store.resolveHold(id,{result:'다시 신청',action:'reapply',version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(saved.prospect.stage,'intake');assert.equal(saved.prospect.hold,null);assert.deepEqual(Object.keys(saved.prospect.checklist),[]);
  assert.deepEqual(saved.prospect.documents.map(d=>d.kind),['guardianIdentity']);assert.equal(saved.prospect.progress.step,'application');
  assert.equal(saved.events[0].kind,'reapplied');assert.deepEqual(saved.events[0].before.checklist,before.checklist);assert.equal(saved.events[0].before.documents.length,2);
 });
 test(`${mode}: 연결 수급자가 없거나 삭제되면 자동 근거 없이 손 체크로 동작한다`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1',{care_grade:'3등급'});db.exec("INSERT INTO recipient_plans(id,recipient_id,revision,payload,change_reason,change_kind,author_name,created_at) VALUES('p1','r1',1,'{}','','new','a','t')");
  let saved=await store.saveProspect(null,input(),actor);assert.equal(saved.prospect.progress.cells.gradeReceived.done,null);
  link(db,saved.prospect.id,'r1');db.exec("INSERT INTO recipient_deletions VALUES('r1')");
  saved=await store.prospect(saved.prospect.id);assert.equal(saved.prospect.progress.cells.gradeReceived.done,null);assert.equal(saved.prospect.progress.cells.servicePlan.done,null);
  saved=await set(store,saved,'gradeReceived','done');assert.equal(saved.prospect.progress.cells.gradeReceived.done,'manual');
 });
 test(`${mode}: 연결 수급자의 계획서·달력이 있으면 해당 할 일이 auto`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1',{care_grade:'3등급'});addRecipient('r2');
  db.exec("INSERT INTO recipient_plans(id,recipient_id,revision,payload,change_reason,change_kind,author_name,created_at) VALUES('p1','r1',1,'{}','','new','a','t');INSERT INTO recipient_service_calendars VALUES('2027-01','r1',1,'{}','a','t');INSERT INTO employment_contracts(id) VALUES('c1');INSERT INTO employment_contract_recipient_assignments VALUES('c1','r1','t')");
  const a=await store.saveProspect(null,input(),actor),b=await store.saveProspect(null,input({name:'둘째'}),actor);link(db,a.prospect.id,'r1');link(db,b.prospect.id,'r2');
  const cells=(await store.prospect(a.prospect.id)).prospect.progress.cells;
  for(const id of ['gradeReceived','servicePlan','calendar','matching'])assert.equal(cells[id].done,'auto',id);
  const list=new Map((await store.prospects(actor)).prospects.map(p=>[p.id,p.progress.cells]));
  assert.equal(list.get(a.prospect.id).calendar.done,'auto');for(const id of ['gradeReceived','servicePlan','calendar','matching'])assert.equal(list.get(b.prospect.id)[id].done,null,id);
 });
 test(`${mode}: ⑦ 전에 전환하면 400, 끝나면 contracted`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1');
  let saved=await store.saveProspect(null,input({driveFolderId:folder,documents:fileKinds.map(kind=>({fileId:fileId(kind),kind}))}),actor);const id=saved.prospect.id;
  const convert=()=>store.convertProspect(id,{version:saved.prospect.version,requestId:randomUUID()},actor);
  await assert.rejects(convert(),{status:400});
  for(const task of newRecipientTasks){if(task.auto==='contact')continue;saved=await set(store,saved,task.id,task.date?'date':'done',task.date?'2026-12-01':true);if(task.filed)saved=await set(store,saved,task.id,'filed');}
  assert.equal(saved.prospect.progress.complete,true);await assert.rejects(convert(),{status:400});
  link(db,id,'r1');saved=await store.prospect(id);
  saved=await convert();assert.equal(saved.prospect.stage,'contracted');assert.equal(saved.prospect.issuedAt,recurrenceToday());assert.equal(saved.events[0].kind,'converted');
 });
 test(`${mode}: 목록 응답에도 progress가 붙고 주민번호는 여전히 비어 있다`,async t=>{
  const {store}=setup(t,mode);await store.saveProspect(null,input({residentRegistrationNumber:'400101-1000001'}),actor);
  const listed=(await store.prospects(actor)).prospects[0];assert.equal(listed.residentRegistrationNumber,'');assert.equal(listed.progress.step,'application');
 });
}
for(const mode of modes){
 test(`${mode}: 재신청 뒤에는 이전 팩스·대기·수급자 근거가 세지 않는다`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1',{care_grade:'3등급'});
  let saved=await store.saveProspect(null,input(),actor);const id=saved.prospect.id;
  saved=await store.addProspectActivity(id,{requestId:randomUUID(),version:saved.prospect.version,kind:'application_sent',date:recurrenceToday(),content:'팩스',completeFollowUp:false},actor);
  assert.equal(saved.prospect.progress.cells.fax.done,'auto');link(db,id,'r1');
  saved=await store.holdProspect(id,{reason:'ungraded',note:'',recontactDate:'',version:saved.prospect.version,requestId:randomUUID()},actor);
  await new Promise(r=>setTimeout(r,5));
  saved=await store.resolveHold(id,{result:'',action:'reapply',version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.notEqual(saved.prospect.progress.cells.fax.done,'auto');assert.equal(saved.prospect.progress.step,'application');assert.equal(saved.prospect.linkedRecipientId,'');
    assert.equal(saved.events[0].before.linkedRecipientId,'r1');assert.equal(saved.events[0].before.linkedRecipientName,'홍길동');
  const again=await store.saveProspect(id,{...saved.prospect,requestId:randomUUID()},actor);assert.equal(again.prospect.progress.cells.fax.done!=='auto',true);
  await new Promise(r=>setTimeout(r,5));
  saved=await store.addProspectActivity(id,{requestId:randomUUID(),version:again.prospect.version,kind:'application_sent',date:recurrenceToday(),content:'팩스',completeFollowUp:false},actor);
  assert.equal(saved.prospect.progress.cells.fax.done,'auto');
 });
 test(`${mode}: 재신청 전의 판정 대기 기록은 재신청 뒤 대기 시작일이 되지 않는다`,async t=>{
  const {store}=setup(t,mode);let saved=await store.saveProspect(null,input(),actor);const id=saved.prospect.id;
  saved=await store.saveProspect(id,{...saved.prospect,stage:'waiting',requestId:randomUUID()},actor);assert.equal(saved.prospect.progress.step,'gradeWait');assert.ok(saved.prospect.progress.waitStart);
  saved=await store.holdProspect(id,{reason:'ungraded',note:'',recontactDate:'',version:saved.prospect.version,requestId:randomUUID()},actor);
  await new Promise(r=>setTimeout(r,5));
  saved=await store.resolveHold(id,{result:'',action:'reapply',version:saved.prospect.version,requestId:randomUUID()},actor);
  for(const task of newRecipientTasks.filter(x=>['application','survey'].includes(x.step)&&x.auto!=='contact'))saved=await set(store,saved,task.id,'na');
  assert.equal(saved.prospect.progress.step,'gradeWait');assert.equal(saved.prospect.progress.waitStart,null);
 });
 test(`${mode}: 일반 저장은 계약·종결·보류로 옮기지 못한다`,async t=>{
  const {store}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
  for(const stage of ['contracted','lost','deferred'])await assert.rejects(store.saveProspect(saved.prospect.id,{...saved.prospect,stage,stageReason:'사유',linkedRecipientId:'r1',requestId:randomUUID()},actor),{status:400});
  let cur=saved;for(const stage of ['consulting','visit_planned']){cur=await store.saveProspect(saved.prospect.id,{...cur.prospect,stage,requestId:randomUUID()},actor);assert.equal(cur.prospect.stage,'intake');}
 });
}
test('신규 카드 API 경로는 각 저장 메서드로 간다',async t=>{
 const {Readable}=await import('node:stream'),{handleWorkTasks}=await import('../server/work-tasks.mjs');
 const before=process.env.AUTH_ALLOWED_EMAILS;process.env.AUTH_ALLOWED_EMAILS='api@example.com';t.after(()=>{if(before===undefined)delete process.env.AUTH_ALLOWED_EMAILS;else process.env.AUTH_ALLOWED_EMAILS=before;});
 const calls=[],store=new Proxy({},{get:(_,name)=>name==='members'?async()=>({me:{id:'u'},assignees:[]}):async(...args)=>{calls.push([name,args[0],args[1]]);return {ok:name};}});
 const call=async(path,method='POST')=>{const req=Readable.from([JSON.stringify({x:1})]);req.url='/api/work/prospects/p%201'+path;req.method=method;let result;await handleWorkTasks(req,{},(_r,status,value)=>{result={status,value};},store,{id:'u',email:'api@example.com',name:'a'});return result;};
 for(const [path,name] of [['/tasks','setProspectTask'],['/hold','holdProspect'],['/hold/resolve','resolveHold'],['/convert','convertProspect']]){const r=await call(path);assert.equal(r.status,200,path);assert.equal(r.value.ok,name);assert.deepEqual(calls.at(-1).slice(0,3),[name,'p 1',{x:1}]);}
 assert.equal((await call('/tasks','GET')).status,405);
});
for(const mode of modes){
test(`${mode}: 자동 ✓인 칸은 해당 없음도 못 건다`,async t=>{
 const {store}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
 await assert.rejects(set(store,saved,'contact','na'),{status:409});
});
test(`${mode}: 연결 수급자가 없으면 칸이 비어도 연결 안내가 먼저 나온다`,async t=>{
 const {store}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
 await assert.rejects(store.convertProspect(saved.prospect.id,{version:saved.prospect.version,requestId:randomUUID()},actor),{status:400,message:/연결 수급자/});
});
}

for(const mode of modes){
 test(`${mode}: 위임장은 고객 기록과 같은 경로로 저장되고 주민번호를 담지 않는다`,async t=>{
  const {db,store}=setup(t,mode),staff={me:{id:'actor'},assignees:[{id:'staff-shin-suyeon',name:'신수연'}]};
  let saved=await store.saveProspect(null,input({residentRegistrationNumber:'400101-1000001',address:'가상시 견본구 1'}),staff);const id=saved.prospect.id;
  assert.equal(saved.prospect.delegation,null);
  const delegation={staffId:'staff-shin-suyeon',staffName:'가짜',reason:'거동 불편',scopes:{certificate:true,carePlanUse:true,welfareEquipment:false},date:'2026-12-29',residentRegistrationNumber:'400101-1000001',staffBirthDate:'1990-01-02'};
  const body={...saved.prospect,address:'가상시 견본구 2',delegation,version:saved.prospect.version,requestId:randomUUID()};
  saved=await store.saveProspect(id,body,staff);
  assert.deepEqual(saved.prospect.delegation,{staffId:'staff-shin-suyeon',staffName:'신수연',reason:'거동 불편',scopes:{certificate:true,carePlanUse:true,welfareEquipment:false},date:'2026-12-29'});
  assert.equal(saved.prospect.address,'가상시 견본구 2');assert.equal(saved.prospect.version,2);
  const raw=JSON.stringify(db.prepare('SELECT payload FROM work_prospects').all())+JSON.stringify(db.prepare('SELECT payload FROM work_prospect_events').all());
  assert.ok(!raw.includes('1000001'));assert.ok(!raw.includes('1990-01-02'));
  await assert.rejects(store.saveProspect(id,{...saved.prospect,delegation:{...delegation,staffId:'nobody'},version:2,requestId:randomUUID()},staff),{status:400});
  await assert.rejects(store.saveProspect(id,{...saved.prospect,delegation:{...delegation,reason:'가'.repeat(201)},version:2,requestId:randomUUID()},staff),{status:400});
  await assert.rejects(store.saveProspect(id,{...saved.prospect,delegation,version:1,requestId:randomUUID()},staff),{status:409});
  saved=await store.saveProspect(id,{...saved.prospect,name:'홍길순',version:2,requestId:randomUUID()},staff);
  assert.equal(saved.prospect.delegation.reason,'거동 불편');
 });
}

// ---- R8b-3b: 요일별 이용시간 저장과 카드 발급 때 넘기기 ----
const mySchedule=()=>{const s=blankSchedule();s.rows[0].days.mon='09:00~12:00';s.rows[0].days.wed='09:00~12:00';s.rows[1].days.fri='14:00~16:00';s.note='메모';return s;};
const finishAndLink=async(store,db,saved,recipientId)=>{
 saved=await store.saveProspect(saved.prospect.id,{...saved.prospect,driveFolderId:folder,documents:fileKinds.map(kind=>({fileId:fileId(kind),kind})),version:saved.prospect.version,requestId:randomUUID()},actor);
 for(const task of newRecipientTasks){if(task.auto==='contact')continue;saved=await set(store,saved,task.id,task.date?'date':'done',task.date?'2026-12-01':true);if(task.filed)saved=await set(store,saved,task.id,'filed');}
 link(db,saved.prospect.id,recipientId);return store.prospect(saved.prospect.id);
};
for(const mode of modes){
 test(`${mode}: contractSchedule 저장 왕복`,async t=>{
  const {store}=setup(t,mode);
  let saved=await store.saveProspect(null,input(),actor);
  assert.deepEqual(saved.prospect.contractSchedule,blankSchedule());
  saved=await store.saveProspect(saved.prospect.id,{...saved.prospect,contractSchedule:{...mySchedule(),extra:'x',rows:[{label:'가짜',days:{...mySchedule().rows[0].days,mon:'가'.repeat(60)}},mySchedule().rows[1]]},version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(saved.prospect.contractSchedule.rows[0].label,'이용시간1');assert.equal(saved.prospect.contractSchedule.rows[0].days.mon.length,40);
  assert.equal(saved.prospect.contractSchedule.rows[1].days.fri,'14:00~16:00');assert.ok(!('extra' in saved.prospect.contractSchedule));
  const again=await store.saveProspect(saved.prospect.id,{...saved.prospect,name:'홍길순',version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(again.prospect.contractSchedule.rows[1].days.fri,'14:00~16:00');
  assert.equal((await store.prospect(saved.prospect.id)).prospect.contractSchedule.note,'메모');
 });
 test(`${mode}: 카드 발급 때 수급자 contract_schedule이 비어 있으면 넘긴다`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1');
  let saved=await store.saveProspect(null,input(),actor);
  saved=await store.saveProspect(saved.prospect.id,{...saved.prospect,contractSchedule:mySchedule(),version:saved.prospect.version,requestId:randomUUID()},actor);
  saved=await finishAndLink(store,db,saved,'r1');
  const done=await store.convertProspect(saved.prospect.id,{version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(done.prospect.stage,'contracted');assert.equal(done.notice,undefined);
  assert.deepEqual(JSON.parse(db.prepare("SELECT contract_schedule FROM recipients WHERE id='r1'").get().contract_schedule),mySchedule());
 });
 test(`${mode}: 수급자에 이용시간이 이미 있으면 덮지 않고 notice를 돌려준다`,async t=>{
  const {store,db,addRecipient}=setup(t,mode),existing=JSON.stringify({...blankSchedule(),note:'기존'});addRecipient('r1',{contract_schedule:existing});
  let saved=await store.saveProspect(null,input(),actor);
  saved=await store.saveProspect(saved.prospect.id,{...saved.prospect,contractSchedule:mySchedule(),version:saved.prospect.version,requestId:randomUUID()},actor);
  saved=await finishAndLink(store,db,saved,'r1');
  const done=await store.convertProspect(saved.prospect.id,{version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(done.prospect.stage,'contracted');assert.equal(done.notice,'수급자에 이용시간이 이미 있어 그대로 두었습니다');
  assert.equal(done.events[0].notice,'수급자에 이용시간이 이미 있어 그대로 두었습니다');
  assert.equal(db.prepare("SELECT contract_schedule FROM recipients WHERE id='r1'").get().contract_schedule,existing);
 });
 test(`${mode}: 고객 이용시간이 비어 있으면 수급자 칸을 건드리지 않는다`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1');
  let saved=await finishAndLink(store,db,await store.saveProspect(null,input(),actor),'r1');
  const done=await store.convertProspect(saved.prospect.id,{version:saved.prospect.version,requestId:randomUUID()},actor);
  assert.equal(done.notice,undefined);assert.equal(db.prepare("SELECT contract_schedule FROM recipients WHERE id='r1'").get().contract_schedule,'');
 });
}
for(const mode of modes){
 test(`${mode}: 담당 요양보호사는 지금 유효한 배정이 한 명일 때만 이름`,async t=>{
  const {store,db,addRecipient}=setup(t,mode);addRecipient('r1');
  const saved=await store.saveProspect(null,input(),actor);
  assert.equal((await store.prospect(saved.prospect.id)).prospect.caregiverName,null);
  link(db,saved.prospect.id,'r1');
  const name=async()=>(await store.prospect(saved.prospect.id)).prospect.caregiverName;
  assert.equal(await name(),null);
  db.exec("INSERT INTO employment_contracts(id,worker_name,contract_start_date) VALUES('c1','김보호','2020-01-01');INSERT INTO employment_contract_recipient_assignments VALUES('c1','r1','t')");
  assert.equal(await name(),'김보호');
  db.exec("INSERT INTO employment_contracts(id,worker_name,contract_start_date,contract_end_date) VALUES('c2','끝난사람','2020-01-01','2020-12-31');INSERT INTO employment_contracts(id,worker_name,contract_start_date,is_draft) VALUES('c3','초안','2020-01-01',1);INSERT INTO employment_contracts(id,worker_name,contract_start_date,enabled) VALUES('c4','중지','2020-01-01',0);INSERT INTO employment_contract_recipient_assignments VALUES('c2','r1','t'),('c3','r1','t'),('c4','r1','t')");
  assert.equal(await name(),'김보호');
  db.exec("INSERT INTO employment_contracts(id,worker_name,contract_start_date) VALUES('c5','이보호','2020-01-01');INSERT INTO employment_contract_recipient_assignments VALUES('c5','r1','t')");
  assert.equal(await name(),null);
 });
}
test('기존 DB에 열이 없어도 시작 시 추가된다(양쪽 DB 갱신 경로에 있다)',()=>{
 const pg=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8'),lite=readFileSync(new URL('../server/api.mjs',import.meta.url),'utf8');
 assert.match(pg,/ALTER TABLE recipients ADD COLUMN IF NOT EXISTS contract_schedule TEXT NOT NULL DEFAULT ''/);
 assert.match(lite,/ensureRecipientColumn\("contract_schedule", "TEXT NOT NULL DEFAULT ''"\)/);
 // SQLite 갱신문이 실제로 옛 테이블에 열을 더한다.
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE recipients(id TEXT)');db.exec("ALTER TABLE recipients ADD COLUMN contract_schedule TEXT NOT NULL DEFAULT ''");
 db.exec("INSERT INTO recipients(id) VALUES('a')");assert.equal(db.prepare('SELECT contract_schedule FROM recipients').get().contract_schedule,'');db.close();
});
