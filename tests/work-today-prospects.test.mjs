import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createProspectStore} from '../server/prospects.mjs';
import {prospectTodos} from '../server/work-today.mjs';
import {legacyStageToState,newRecipientTasks} from '../shared/new-recipient-steps.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const env={PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64')},actor={me:{id:'actor'},assignees:[]};
const sql=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8'),table=name=>sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
const schema=table('recipients').replace(/\r?\n\);$/,",is_draft INTEGER NOT NULL DEFAULT 0,medical_history TEXT NOT NULL DEFAULT '');")+['recipient_plans','recipient_service_calendars','employment_contract_recipient_assignments'].map(table).join('\n')+'CREATE TABLE employment_contracts(id TEXT PRIMARY KEY);';
function setup(t,mode='sqlite'){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(schema+"CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY);CREATE TABLE work_members(id TEXT PRIMARY KEY,name TEXT);INSERT INTO work_members VALUES('actor','작성자');"+readFileSync(new URL('../server/prospects-schema.sql',import.meta.url),'utf8'));
 const q=async(text,args=[])=>{const values=[],converted=text.replace(/ FOR UPDATE/g,'').replace(/\$(\d+)/g,(_,n)=>{values.push(args[n-1]);return '?';});const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};};if(mode!=='sqlite')q.forUpdate=' FOR UPDATE';
 const transaction=async fn=>{db.exec('BEGIN');try{const value=await fn(q);db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}};
 const patch=(id,fn)=>{const row=db.prepare('SELECT payload FROM work_prospects WHERE id=?').get(id);db.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(JSON.stringify(fn(JSON.parse(row.payload))),id);};
 return {db,q,patch,store:createProspectStore(transaction,{env,reader:()=>({})})};
}
const input=(extra={})=>({name:'홍길동',phone:'010-1111-2222',contactName:'',contactRelation:'',contactPhone:'',address:'',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0,requestId:randomUUID(),...extra});
const today='2026-12-29';
for(const mode of ['sqlite','postgres-adapter']){
test(`${mode}: 열린 고객은 한 줄로 남은 개수와 함께 오른다`,async t=>{
 const {store,q}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor),id=saved.prospect.id;
 const todos=await prospectTodos(q,today);
 assert.equal(todos.length,1);
 assert.deepEqual(todos[0],{kind:'prospect',id:'prospect:'+id,title:`홍길동 신청서 · 남은 ${saved.prospect.progress.missing.length}`,due:null,tone:'warn',mine:false,target:'prospects',ref:id});
});
test(`${mode}: 대기 단계 고객은 오르지 않는다`,async t=>{
 const {store,q,patch}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
 patch(saved.prospect.id,p=>({...p,checklist:legacyStageToState('waiting','').checklist}));
 assert.equal((await store.prospect(saved.prospect.id)).prospect.progress.step,'gradeWait');
 assert.deepEqual(await prospectTodos(q,today),[]);
});
test(`${mode}: 보류 고객은 다시 연락할 날부터 오른다`,async t=>{
 const {store,q}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
 await store.holdProspect(saved.prospect.id,{reason:'dropped',note:'',recontactDate:'2027-01-05',version:saved.prospect.version,requestId:randomUUID()},actor);
 assert.deepEqual(await prospectTodos(q,'2027-01-04'),[]);
 const on=await prospectTodos(q,'2027-01-05');assert.equal(on.length,1);
 assert.deepEqual([on[0].title,on[0].due,on[0].tone,on[0].target,on[0].ref],['홍길동 재신청 안내','2027-01-05','warn','prospects',saved.prospect.id]);
 assert.equal((await prospectTodos(q,'2027-01-06'))[0].tone,'late');
});
test(`${mode}: 재연락일 없는 보류는 오르지 않는다`,async t=>{
 const {store,q}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor);
 await store.holdProspect(saved.prospect.id,{reason:'dropped',note:'',recontactDate:'',version:saved.prospect.version,requestId:randomUUID()},actor);
 assert.deepEqual(await prospectTodos(q,today),[]);
});
test(`${mode}: 보관·종결·전환 고객은 오르지 않는다`,async t=>{
 const {store,q,patch}=setup(t,mode);
 const a=await store.saveProspect(null,input({archived:true}),actor),b=await store.saveProspect(null,input(),actor),c=await store.saveProspect(null,input(),actor);
 patch(b.prospect.id,p=>({...p,stage:'lost'}));patch(c.prospect.id,p=>({...p,stage:'contracted'}));
 assert.ok(a.prospect.archived);
 assert.deepEqual(await prospectTodos(q,today),[]);
});
test(`${mode}: 연결된 완료 고객은 수급자 카드 발급으로 오른다`,async t=>{
 const {store,q,patch}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor),id=saved.prospect.id;
 patch(id,p=>({...p,linkedRecipientId:'r1',checklist:Object.fromEntries(newRecipientTasks.map(k=>[k.id,{legacy:true}]))}));
 assert.equal((await prospectTodos(q,today))[0].title,'홍길동 수급자 카드 발급');
});
test(`${mode}: 다 채워졌지만 전환 전인 고객은 카드 발급이 오른다`,async t=>{
 const {store,q,patch}=setup(t,mode);const saved=await store.saveProspect(null,input(),actor),id=saved.prospect.id;
 patch(id,p=>({...p,checklist:Object.fromEntries(newRecipientTasks.map(k=>[k.id,{legacy:true}]))}));
 assert.equal((await store.prospect(id)).prospect.progress.complete,true);
 assert.deepEqual(await prospectTodos(q,today),[{kind:'prospect',id:'prospect:'+id,title:'홍길동 수급자 연결 후 카드 발급',due:null,tone:'warn',mine:false,target:'prospects',ref:id}]);
});
}
