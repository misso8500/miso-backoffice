import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createScheduleChangeStore,monthChanges,withChanges} from '../server/schedule-changes.mjs';
const read=name=>readFileSync(new URL('../server/'+name,import.meta.url),'utf8');
const sql=read('postgres/schema.sql'),table=name=>sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
const actor={me:{id:'actor'},assignees:[{id:'actor',name:'작성자'},{id:'w2',name:'김요양'}]};
const month='2026-12',recipient='r1',visitA={date:'2026-12-07',start:'09:00',end:'12:00',worker:'박요양',kind:'방문'};
function setup(t,mode){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(table('recipients').replace(/\r?\n\);$/,",is_draft INTEGER NOT NULL DEFAULT 0,medical_history TEXT NOT NULL DEFAULT '',contract_schedule TEXT NOT NULL DEFAULT '');")+table('recipient_service_calendars')+"CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY);CREATE TABLE work_members(id TEXT PRIMARY KEY,name TEXT);INSERT INTO work_members VALUES('actor','작성자');"+"CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT);INSERT INTO employment_contracts VALUES('w2','김요양','','요양보호사',1,0,'',''),('w3','이퇴사','','요양보호사',0,0,'',''),('w4','박초안','','요양보호사',1,1,'','');CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);"+read('schedule-changes-schema.sql'));
 db.prepare("INSERT INTO recipients(id,name,birth_date,long_term_care_number,care_grade,phone,address,representative_name,representative_relation,representative_phone,service_start_date,service_end_date,contract_registered_date,contract_expired_date,created_at,updated_at) VALUES('r1','홍길동','','L1','','','','','','','2026-01-01','2026-12-31','','','t','t')").run();
 db.prepare("INSERT INTO recipient_service_calendars VALUES(?,?,?,?,?,?)").run(month,recipient,1,JSON.stringify([visitA,{...visitA,date:'2026-12-08'}]),'actor','t');
 const seen=[];const q=async(text,args=[])=>{seen.push(text);const values=[],converted=text.replace(/ FOR UPDATE/g,'').replace(/\$(\d+)/g,(_,n)=>{values.push(args[n-1]);return '?';});const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};};if(mode!=='sqlite')q.forUpdate=' FOR UPDATE';
 const transaction=async fn=>{db.exec('BEGIN');try{const v=await fn(q);db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}};
 return {db,seen,store:createScheduleChangeStore(transaction)};
}
const cancel=(extra={})=>({month,recipientId:recipient,date:'2026-12-07',kind:'cancel',before:{date:'2026-12-07',start:'09:00',end:'12:00'},after:null,reason:'입원',requestId:randomUUID(),...extra});
const move=(extra={})=>cancel({kind:'time',after:{date:'2026-12-07',start:'13:00',end:'16:00'},...extra});
test('postgres 잠금 SQL: 외부 조인에는 FOR UPDATE가 없고 수급자 행만 잠근다',async t=>{
 const {store,seen}=setup(t,'postgres-adapter');await store.addScheduleChange(cancel(),actor);
 assert.ok(!seen.some(x=>/FOR UPDATE/.test(x)&&/JOIN/i.test(x)));
 assert.ok(seen.some(x=>/FROM recipients WHERE id=\$1.*FOR UPDATE/s.test(x)));
 assert.ok(!seen.some(x=>/schedule_changes/.test(x)&&/FOR UPDATE/.test(x)));
});
for(const mode of ['sqlite','postgres-adapter']){
 test(`${mode}: 저장 왕복과 작성자 이름`,async t=>{
  const {store}=setup(t,mode);const {change}=await store.addScheduleChange(move(),actor);
  assert.equal(change.actorName,'작성자');assert.equal(change.kind,'time');assert.ok(change.createdAt);assert.equal(change.after.start,'13:00');
  const {changes}=await store.scheduleChanges(month,recipient);assert.deepEqual(changes,[change]);
  assert.deepEqual((await store.scheduleChanges(month,'other')).changes,[]);
 });
 test(`${mode}: 사유 없음 400, 월 밖 날짜 400, 시간 순서 400, 없는 직원 400`,async t=>{
  const {store}=setup(t,mode);
  await assert.rejects(store.addScheduleChange(cancel({reason:' '}),actor),{status:400});
  await assert.rejects(store.addScheduleChange(cancel({date:'2027-01-07',before:{date:'2027-01-07',start:'09:00',end:'12:00'}}),actor),{status:400});
  await assert.rejects(store.addScheduleChange(move({after:{date:'2026-12-07',start:'16:00',end:'13:00'}}),actor),{status:400});
  await assert.rejects(store.addScheduleChange(cancel({kind:'substitute',after:{date:'2026-12-07',start:'09:00',end:'12:00',worker:{id:'nobody',name:'x'}}}),actor),{status:400});
  for(const id of ['w3','w4','actor'])await assert.rejects(store.addScheduleChange(cancel({kind:'substitute',after:{date:'2026-12-07',start:'09:00',end:'12:00',worker:{id,name:'x'}}}),actor),{status:400},'퇴사·초안·사무 직원은 대체할 수 없다');
  const ok=await store.addScheduleChange(cancel({kind:'substitute',after:{date:'2026-12-07',start:'09:00',end:'12:00',worker:{id:'w2',name:'무시'}}}),actor);
  assert.equal(ok.change.after.worker.name,'김요양');
  await assert.rejects(store.addScheduleChange(cancel({before:{date:'2026-12-07',start:'10:00',end:'11:00'}}),actor),{status:400});
 });
 test(`${mode}: 같은 requestId는 한 번만 저장된다`,async t=>{
  const {store}=setup(t,mode),body=cancel();
  const first=await store.addScheduleChange(body,actor),second=await store.addScheduleChange(body,actor);
  assert.deepEqual(second,first);assert.equal((await store.scheduleChanges(month,recipient)).changes.length,1);
  await assert.rejects(store.addScheduleChange({...body,date:'2026-12-08',before:{date:'2026-12-08',start:'09:00',end:'12:00'}},actor),{status:409});
  await assert.rejects(store.addScheduleChange({...body,reason:'다른 사유'},actor),{status:409});
 });
 test(`${mode}: 되돌리기는 사유 없이 가능하고 막힌 되돌리기는 409`,async t=>{
  const {store}=setup(t,mode);
  const first=(await store.addScheduleChange(move(),actor)).change;
  const second=(await store.addScheduleChange(move({before:{date:'2026-12-07',start:'13:00',end:'16:00'},after:{date:'2026-12-07',start:'14:00',end:'17:00'}}),actor)).change;
  const rev=id=>({month,recipientId:recipient,date:'2026-12-07',kind:'revert',targetId:id,reason:'',requestId:randomUUID()});
  await assert.rejects(store.addScheduleChange(rev(first.id),actor),{status:409});
  const done=await store.addScheduleChange(rev(second.id),actor);assert.equal(done.change.kind,'revert');assert.equal(done.change.targetId,second.id);
  await store.addScheduleChange(rev(first.id),actor);
  await assert.rejects(store.addScheduleChange(rev(first.id),actor),{status:409});
  await assert.rejects(store.addScheduleChange(rev('missing'),actor),{status:409});
 });
 test(`${mode}: 수정·삭제 경로가 없다`,async t=>{
  const {store}=setup(t,mode);assert.deepEqual(Object.keys(store).sort(),['addScheduleChange','addScheduleChangeShare','scheduleChanges']);
  const routes=readFileSync(new URL('../server/work-tasks.mjs',import.meta.url),'utf8');
  const block=routes.match(/path==='\/api\/work\/schedule-changes'\) \{[\s\S]*?\n    \}/)[0];
  assert.ok(!/PUT|PATCH|DELETE/.test(block));
  const shareBlock=routes.match(/path==='\/api\/work\/schedule-change-shares'\) \{[\s\S]*?\n    \}/)[0];
  assert.ok(!/PUT|PATCH|DELETE/.test(shareBlock));
 });
 test(`${mode}: 카톡 이미지 보냄 기록은 추가만, 같은 requestId는 한 번만, 남의 변경 id는 400`,async t=>{
  const {store}=setup(t,mode);
  const a=(await store.addScheduleChange(move(),actor)).change;
  const body={month,recipientId:recipient,changeIds:[a.id],requestId:randomUUID()};
  const first=await store.addScheduleChangeShare(body,actor),again=await store.addScheduleChangeShare(body,actor);
  assert.deepEqual(again,first);assert.deepEqual(first.share.changeIds,[a.id]);assert.equal(first.share.actorName,'작성자');
  const {shares}=await store.scheduleChanges(month,recipient);assert.deepEqual(shares,[first.share]);
  await assert.rejects(store.addScheduleChangeShare({...body,changeIds:['nope']},actor),{status:409});
  await assert.rejects(store.addScheduleChangeShare({...body,changeIds:['nope'],requestId:randomUUID()},actor),{status:400});
  await assert.rejects(store.addScheduleChangeShare({...body,changeIds:[],requestId:randomUUID()},actor),{status:400});
  await assert.rejects(store.addScheduleChangeShare({...body,recipientId:'other',requestId:randomUUID()},actor),{status:404});
  assert.deepEqual((await store.scheduleChanges(month,'other')).shares,[]);
 });
 test(`${mode}: 수급자를 빼면 그 달 전체 변경과 보냄 기록을 한 번에 준다`,async t=>{
  const {store}=setup(t,mode);
  const a=(await store.addScheduleChange(move(),actor)).change;
  const {share}=await store.addScheduleChangeShare({month,recipientId:recipient,changeIds:[a.id],requestId:randomUUID()},actor);
  const all=await store.scheduleChanges(month);
  assert.deepEqual(all.changes,[a]);assert.deepEqual(all.shares,[share]);assert.equal(all.shares[0].recipientId,recipient);
  assert.deepEqual(await store.scheduleChanges('2026-11'),{changes:[],shares:[]});
  await assert.rejects(store.scheduleChanges('2026-13'),{status:400});
 });
}

test('서버 대조용: 그 달 변경 기록을 수급자별로 묶어 계획에 합친다',async t=>{
 const {store,db}=setup(t,'sqlite');await store.addScheduleChange(move(),actor);
 const q=async(text,args=[])=>{const values=[],c=text.replace(/\$(\d+)/g,(_,n)=>{values.push(args[n-1]);return '?';});return {rows:db.prepare(c).all(...values)};};
 const changes=await monthChanges(q,month);
 assert.deepEqual([...changes.keys()],[recipient]);
 const [row,other]=withChanges([{id:recipient,schedule:[visitA]},{id:'r2',schedule:[visitA]}],changes);
 assert.equal(row.schedule[0].start,'13:00');assert.equal(row.schedule[0].original.start,'09:00');
 assert.equal(other.schedule[0].start,'09:00');
});
