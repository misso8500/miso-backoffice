import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createProspectStore} from '../server/prospects.mjs';
import {migrateProspectSecrets} from '../server/prospect-secrets.mjs';
import {blankApplication} from '../shared/care-application.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const env={PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64')},actor={me:{id:'actor'},assignees:[]};
const sql=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8'),table=name=>sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
const schema=table('recipients').replace(/\r?\n\);$/,",is_draft INTEGER NOT NULL DEFAULT 0,medical_history TEXT NOT NULL DEFAULT '');")+'CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);'+['recipient_plans','recipient_service_calendars','employment_contract_recipient_assignments'].map(table).join('\n');
function setup(t,mode='sqlite',storeEnv=env){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(schema+"CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY);CREATE TABLE work_members(id TEXT PRIMARY KEY,name TEXT);INSERT INTO work_members VALUES('actor','작성자');"+readFileSync(new URL('../server/prospects-schema.sql',import.meta.url),'utf8'));
 const q=async(sql,args=[])=>{const values=[],text=sql.replace(/ FOR UPDATE/g,'').replace(/\$(\d+)/g,(_,n)=>{values.push(args[n-1]);return '?';});const rows=db.prepare(text).all(...values);return {rows,rowCount:rows.length};};if(mode!=='sqlite')q.forUpdate=' FOR UPDATE';
 const transaction=async fn=>{db.exec('BEGIN');try{const value=await fn(q);db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}};
 const addRecipient=(id,extra={})=>{const r={id,name:'홍길동',birth_date:'',long_term_care_number:'L'+id,care_grade:'3등급',phone:'',address:'',representative_name:'',representative_relation:'',representative_phone:'',service_start_date:'',service_end_date:'',contract_registered_date:'',contract_expired_date:'',created_at:'t0',updated_at:'t0',...extra},keys=Object.keys(r);db.prepare(`INSERT INTO recipients(${keys}) VALUES(${keys.map(()=>'?')})`).run(...Object.values(r));};
 return {db,q,transaction,addRecipient,store:createProspectStore(transaction,{env:storeEnv}),raw:()=>JSON.stringify([db.prepare('SELECT * FROM work_prospects').all(),db.prepare('SELECT * FROM work_prospect_events').all()])};
}
const input=(extra={})=>({name:'홍길동',phone:'010-1111-2222',contactName:'홍보호',contactRelation:'자녀',contactPhone:'010-3333-4444',address:'가상시 1',registeredAddress:'가상시 1',residentRegistrationNumber:'400101-1000001',contactResidentRegistrationNumber:'700202-2000002',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0,requestId:randomUUID(),application:{...blankApplication(),agent:'other',agentName:'김대리',agentResidentNumber:'600303-1000003',infectious:'no',mental:'yes',date:'2026-12-28'},...extra});
const again=(saved,extra={})=>({...saved.prospect,requestId:randomUUID(),...extra});

for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: 주민번호와 질환 여부는 고객·이력 어디에도 평문으로 남지 않는다`,async t=>{
 const {store,raw,db}=setup(t,mode),body=input();let saved=await store.saveProspect(null,body,actor);
 assert.equal(saved.prospect.residentRegistrationNumber,'400101-1000001');assert.equal(saved.prospect.application.agentResidentNumber,'600303-1000003');assert.equal(saved.prospect.application.mental,'yes');assert(!('secure' in saved.prospect));
 for(const secret of ['1000001','2000002','1000003','"mental":"yes"'])assert(!raw().includes(secret),secret);
 const listed=(await store.prospects(actor)).prospects[0];assert.equal(listed.residentRegistrationNumber,'');assert.equal(listed.application.agentResidentNumber,'');assert.equal(listed.application.mental,'');assert(!('secure' in listed));
 assert.equal(saved.events[0].value.residentRegistrationNumber,'400101-*******');
 assert.equal((await store.saveProspect(null,body,actor)).prospect.version,1);await assert.rejects(store.saveProspect(null,{...body,residentRegistrationNumber:'400101-1999999'},actor),{status:409});
 saved=await store.addProspectActivity(saved.prospect.id,{requestId:randomUUID(),version:1,kind:'application_sent',date:recurrenceToday(),content:'팩스 발송',completeFollowUp:false},actor);
 assert.equal(saved.prospect.contactResidentRegistrationNumber,'700202-2000002');assert.equal(saved.prospect.lastContactDate,'');
 const stored=db.prepare('SELECT payload FROM work_prospects').get().payload,other=await store.saveProspect(null,input({name:'다른 고객'}),actor);
 db.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(stored,other.prospect.id);await assert.rejects(store.prospect(other.prospect.id),{status:500});
});
test('키가 없거나 틀리면 주민번호를 저장하지도 덮어쓰지도 않는다',async t=>{
 const {store,transaction,raw,db}=setup(t),none=createProspectStore(transaction,{env:{}}),wrong=createProspectStore(transaction,{env:{PROSPECT_IDENTITY_KEY:Buffer.alloc(32,8).toString('base64')}});
 await assert.rejects(none.saveProspect(null,input(),actor),{status:503});assert.equal(db.prepare('SELECT count(*) n FROM work_prospects').get().n,0);
 const plain=await none.saveProspect(null,input({residentRegistrationNumber:'',contactResidentRegistrationNumber:'',application:null}),actor);assert.equal(plain.prospect.name,'홍길동');
 const saved=await store.saveProspect(null,input(),actor),before=raw();
 for(const broken of [none,wrong]){await assert.rejects(broken.prospect(saved.prospect.id));await assert.rejects(broken.saveProspect(saved.prospect.id,again(saved,{residentRegistrationNumber:''}),actor));}
 assert.equal(raw(),before);assert.equal((await none.prospects(actor)).prospects.length,2);
});
test('예전 평문은 읽히고, 전환은 건수 확인 뒤 한 번만 바꾼다',async t=>{
 const {store,transaction,raw,db}=setup(t),saved=await store.saveProspect(null,input(),actor),id=saved.prospect.id;
 const {version,createdAt,updatedAt,id:_,...legacy}=saved.prospect;db.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(JSON.stringify(legacy),id);
 db.prepare('UPDATE work_prospect_events SET payload=?').run(JSON.stringify({recordVersion:1,date:'2026-01-01',before:null,value:legacy}));
 assert.equal((await store.prospect(id)).prospect.residentRegistrationNumber,'400101-1000001');assert.equal((await store.prospect(id)).events[0].value.residentRegistrationNumber,'400101-*******');
 const none=createProspectStore(transaction,{env:{}}),kept=await none.saveProspect(id,again(await store.prospect(id),{phone:'010-5555-6666'}),actor);assert.equal(kept.prospect.residentRegistrationNumber,'400101-1000001');
 await assert.rejects(none.saveProspect(id,again(kept,{residentRegistrationNumber:'400101-1000009'}),actor),{status:503});
 const run=apply=>transaction(q=>migrateProspectSecrets(q,{env,apply})),before=raw();
 assert.deepEqual(await run(false),{prospects:1,events:1});assert.equal(raw(),before);
 assert.deepEqual(await run(true),{prospects:1,events:1});assert(!raw().includes('1000001'));assert.deepEqual(await run(true),{prospects:0,events:0});
 assert.equal((await store.prospect(id)).prospect.application.mental,'yes');await assert.rejects(transaction(q=>migrateProspectSecrets(q,{env:{},apply:true})),{status:503});
});
for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: 기존 수급자를 찾아 연결하고 고른 항목만 옮긴다`,async t=>{
 const {store,addRecipient,db}=setup(t,mode);addRecipient('same',{birth_date:'1940-01-01',phone:'010-9999-9999'});addRecipient('namesake',{birth_date:'1950-05-05'});addRecipient('gone',{birth_date:'1940-01-01'});addRecipient('else',{name:'김다름'});db.exec("INSERT INTO recipient_deletions VALUES('gone')");
 let saved=await store.saveProspect(null,input(),actor);const id=saved.prospect.id,found=await store.prospectRecipients(id,'');
 assert.deepEqual(found.recipients.map(r=>[r.id,r.strong]),[['same',true],['namesake',false]]);assert.deepEqual((await store.prospectRecipients(id,'김다')).recipients.map(r=>r.id),['else']);
 const link={action:'link',recipientId:'same',recipientUpdatedAt:'t0',fields:['address','representativeName'],version:1,requestId:randomUUID()};
 await assert.rejects(store.connectProspectRecipient(id,{...link,recipientUpdatedAt:'old'},actor),{status:409});await assert.rejects(store.connectProspectRecipient(id,{...link,fields:['name']},actor),{status:400});await assert.rejects(store.connectProspectRecipient(id,{...link,recipientId:'gone'},actor),{status:404});
 saved=await store.connectProspectRecipient(id,link,actor);assert.equal(saved.prospect.linkedRecipientId,'same');assert.equal(saved.prospect.residentRegistrationNumber,'400101-1000001');assert.equal(saved.events[0].kind,'recipient_linked');
 const row=db.prepare("SELECT * FROM recipients WHERE id='same'").get();assert.equal(row.address,'가상시 1');assert.equal(row.representative_name,'홍보호');assert.equal(row.phone,'010-9999-9999');assert.notEqual(row.updated_at,'t0');
 assert.equal((await store.connectProspectRecipient(id,link,actor)).prospect.version,2);
 saved=await store.saveProspect(id,again(saved,{stage:'consulting',linkedRecipientId:'else'}),actor);assert.equal(saved.prospect.linkedRecipientId,'same');
 const second=await store.saveProspect(null,input({requestId:randomUUID()}),actor);await assert.rejects(store.connectProspectRecipient(second.prospect.id,{...link,fields:[],requestId:randomUUID()},actor),{status:409});
 assert.equal((await store.prospectRecipients(second.prospect.id,'')).recipients[0].linkedProspectName,'홍길동');
 saved=await store.connectProspectRecipient(id,{action:'unlink',version:saved.prospect.version,requestId:randomUUID()},actor);assert.equal(saved.prospect.linkedRecipientId,'');assert.equal(db.prepare("SELECT count(*) n FROM recipients").get().n,4);
});
test('새 수급자는 작성 중 상태로 만들고, 같은 사람이 있으면 확인을 받는다',async t=>{
 const {store,addRecipient,db}=setup(t);let saved=await store.saveProspect(null,input(),actor);const id=saved.prospect.id,create=()=>({action:'create',recipientId:randomUUID(),version:saved.prospect.version,requestId:randomUUID()});
 addRecipient('same',{birth_date:'1940-01-01'});await assert.rejects(store.connectProspectRecipient(id,create(),actor),{status:409});assert.equal(db.prepare('SELECT count(*) n FROM recipients').get().n,1);
 const body={...create(),confirmDuplicate:true};saved=await store.connectProspectRecipient(id,body,actor);
 const row=db.prepare('SELECT * FROM recipients WHERE id=?').get(body.recipientId);assert.equal(row.is_draft,1);assert.equal(row.birth_date,'1940-01-01');assert.equal(row.representative_phone,'010-3333-4444');assert.equal(row.long_term_care_number,'__draft__:'+body.recipientId);assert(!JSON.stringify(row).includes('1000001'));
 assert.equal((await store.connectProspectRecipient(id,body,actor)).prospect.version,2);assert.equal(db.prepare('SELECT count(*) n FROM recipients').get().n,2);
 await assert.rejects(store.saveProspect(id,again(saved,{stage:'contracted'}),actor),{status:400});
 db.prepare("UPDATE recipients SET is_draft=0,service_start_date='2026-01-01',service_end_date='2026-12-31' WHERE id=?").run(body.recipientId);
 {const row=db.prepare('SELECT payload FROM work_prospects WHERE id=?').get(id);db.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.payload),stage:'contracted'}),id);}saved=await store.prospect(id);assert.equal(saved.prospect.linkedRecipientId,body.recipientId);
 await assert.rejects(store.connectProspectRecipient(id,{action:'unlink',version:saved.prospect.version,requestId:randomUUID()},actor),{status:400});
});
