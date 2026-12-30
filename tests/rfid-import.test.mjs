import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {parseTransfers} from '../src/lib/rfid-import.ts';
import {normalizeTransfers,compareTransfers} from '../shared/rfid-import.mjs';

test('월 전체 전송내용은 미사용과 종료 누락을 보존하고 전화번호를 저장하지 않는다',async()=>{
  const book=new ExcelJS.Workbook(), sheet=book.addWorksheet('전체');
  sheet.addRow(['구분','수급자성명','인정번호','요양요원','핸드폰번호','급여종류','총시간','시작시간','종료시간','사용여부']);
  const row=['전송수정','테스트','L1234567890','직원','01012345678','방문요양','60','2026-11-01 09:00:00','','사용'];
  sheet.addRow(row);sheet.addRow(row);
  sheet.addRow([...row.slice(0,9),'미사용']);
  const file=await book.xlsx.writeBuffer();
  const {rows,duplicates}=await parseTransfers(file,'2026-11');
  assert.equal(duplicates,1);assert.equal(rows.length,2);
  assert.equal(rows[0].end,null);assert.equal(rows[1].active,false);
  assert(!JSON.stringify(rows).includes('01012345678'));
  await assert.rejects(parseTransfers(file,'2026-12'),/조회 월/);
  assert.throws(()=>normalizeTransfers([{...rows[0],start:'2026-11-31 12:00:00'}],'2026-11'),/2행/);
  const other={...rows[0],start:'2026-11-02 09:00:00'};
  assert.equal(compareTransfers(rows,[other]).merged.length,3);
});

// replaceRecipientTransfers: fictional people only.
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';
function replaceSetup(t){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT,is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',caregiver_requirements TEXT DEFAULT '',address TEXT DEFAULT '',resident_number TEXT);");
  db.exec("INSERT INTO recipients(id,name,operational_name,birth_date,enabled,long_term_care_number,caregiver_requirements,resident_number) VALUES('a','가상가','',  '1941-03-02',1,'L0000000001','여성 선호','410302-2999999');");
  db.exec("CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  const store=createSqliteWorkStore(db,()=>true);
  return {db,store,current:{me:{id:'actor'}}};
}
const tr=(number,date,worker='직원')=>({number,name:'가상'+number.slice(-1),worker,kind:'자동전송',service:'방문요양',minutes:60,start:`${date} 09:00:00`,end:`${date} 10:00:00`,active:true});
const L1='L0000000001',L2='L0000000002';

test('replace one recipient keeps others',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,rows:[tr(L1,'2026-12-02'),tr(L1,'2026-12-03'),tr(L2,'2026-12-02')]},current);
  const result=await store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-05')],version:1,fileName:'가상.xlsx'},current);
  assert.equal(result.version,2);assert.equal(result.rows.length,2);
  assert.deepEqual(result.replaced,{number:L1,before:2,after:1});
  assert.equal(result.rows.filter(r=>r.number===L2).length,1);
  const month=await store.transferMonth('2026-12');
  assert.equal(month.replacements[0].fileName,'가상.xlsx');
  assert.equal(month.replacements[0].before,2);assert.equal(month.replacements[0].number,L1);
  const empty=await store.replaceRecipientTransfers('2026-12',{number:L1,rows:[],version:2,fileName:'빈.xlsx'},current);
  assert.deepEqual(empty.rows.map(r=>r.number),[L2]);
});
test('replace rejects other numbers, stale version',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,rows:[tr(L1,'2026-12-02'),tr(L2,'2026-12-02')]},current);
  await assert.rejects(store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-05'),tr(L2,'2026-12-05')],version:1,fileName:'a.xlsx'},current),e=>e.status===400);
  await assert.rejects(store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-05')],version:0,fileName:'a.xlsx'},current),e=>e.status===409);
  const month=await store.transferMonth('2026-12');
  assert.equal(month.version,1);assert.equal(month.rows.length,2);assert.equal(month.replacements.length,0);
});
test('replace back to earlier state succeeds',async t=>{
  const {store,current}=replaceSetup(t);
  const orig=[tr(L1,'2026-12-02'),tr(L1,'2026-12-03')];
  await store.saveTransfers('2026-12',{version:0,rows:[...orig,tr(L2,'2026-12-02')]},current);
  await store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-09')],version:1,fileName:'틀림.xlsx'},current);
  const back=await store.replaceRecipientTransfers('2026-12',{number:L1,rows:orig,version:2,fileName:'원본.xlsx'},current);
  assert.equal(back.version,3);
  assert.deepEqual(back.rows.filter(r=>r.number===L1),orig);
});
test('replace with identical rows is a no-op',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,rows:[tr(L1,'2026-12-02'),tr(L2,'2026-12-02')]},current);
  const r=await store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-02')],version:1,fileName:'같음.xlsx'},current);
  assert.equal(r.version,1);assert.equal(r.replaced.before,r.replaced.after);
  assert.equal((await store.transferMonth('2026-12')).replacements.length,0);
});

// 출처별 저장: fictional people only.
const trEnd=(number,date,end)=>({...tr(number,date),end});
test('worker 올림 → realtime 올림은 짝 없는 실시간 행을 계획 외로 붙인다',async t=>{
  const {store,current}=replaceSetup(t);
  const a=await store.saveTransfers('2026-12',{version:0,source:'worker',fileName:'w.xlsx',rows:[tr(L1,'2026-12-02')]},current);
  assert.equal(a.version,1);
  const b=await store.saveTransfers('2026-12',{version:1,source:'realtime',fileName:'r.xlsx',rows:[tr(L1,'2026-12-02'),tr(L2,'2026-12-03')]},current);
  assert.equal(b.version,2);assert.equal(b.rows.length,2);
  assert.equal(b.rows.filter(r=>r.outside).length,1);assert.equal(b.rows.find(r=>r.outside).number,L2);
  assert(b.rows.every(r=>!('source' in r)));
  const month=await store.transferMonth('2026-12');
  assert.equal(month.sources.worker.fileName,'w.xlsx');assert.equal(month.sources.worker.count,1);
  assert.equal(month.sources.realtime.count,2);
});
test('realtime만 다시 올리면 worker 지난 원본으로 합친다',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,source:'worker',rows:[tr(L1,'2026-12-02')]},current);
  await store.saveTransfers('2026-12',{version:1,source:'realtime',rows:[tr(L2,'2026-12-03')]},current);
  const c=await store.saveTransfers('2026-12',{version:2,source:'realtime',rows:[tr(L2,'2026-12-04')]},current);
  assert.equal(c.version,3);
  assert.deepEqual(c.rows.map(r=>r.start.slice(0,10)),['2026-12-02','2026-12-04']);
  assert.equal(c.rows[0].outside,undefined);assert.equal(c.rows[1].outside,true);
});
test('worker만 다시 올리면 종료가 채워지고 계획 외 행은 유지된다',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,source:'worker',rows:[{...tr(L1,'2026-12-02'),end:null}]},current);
  await store.saveTransfers('2026-12',{version:1,source:'realtime',rows:[tr(L2,'2026-12-03')]},current);
  const c=await store.saveTransfers('2026-12',{version:2,source:'worker',rows:[trEnd(L1,'2026-12-02','2026-12-02 10:30:00')]},current);
  assert.equal(c.rows.find(r=>r.number===L1).end,'2026-12-02 10:30:00');
  assert.equal(c.rows.find(r=>r.number===L2).outside,true);
  const same=await store.saveTransfers('2026-12',{version:3,source:'worker',rows:[trEnd(L1,'2026-12-02','2026-12-02 10:30:00')]},current);
  assert.equal(same.version,3);
});
test('출처 저장은 버전 충돌 409, 수급자별 다시 올리기 덮임을 알린다',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,source:'worker',rows:[tr(L1,'2026-12-02')]},current);
  await assert.rejects(store.saveTransfers('2026-12',{version:0,source:'realtime',rows:[tr(L2,'2026-12-03')]},current),e=>e.status===409);
  await store.replaceRecipientTransfers('2026-12',{number:L1,rows:[tr(L1,'2026-12-05')],version:1,fileName:'x.xlsx'},current);
  const r=await store.saveTransfers('2026-12',{version:2,source:'realtime',rows:[tr(L2,'2026-12-03')]},current);
  assert.equal(r.replacedRecipientsDropped,1);
  assert.deepEqual(r.rows.map(x=>x.number),[L1,L2]);
  assert.equal(r.rows[0].start.slice(0,10),'2026-12-02');
});
test('옛 방식 등록 뒤 같은 자료를 realtime으로 올려도 원본이 기록되어 worker 합치기에 쓰인다',async t=>{
  const {store,current}=replaceSetup(t);
  await store.saveTransfers('2026-12',{version:0,rows:[tr(L1,'2026-12-02'),tr(L2,'2026-12-03')]},current);
  const same=await store.saveTransfers('2026-12',{version:1,source:'realtime',fileName:'r.xlsx',rows:[tr(L1,'2026-12-02'),tr(L2,'2026-12-03')]},current);
  assert.equal(same.version,1);assert.equal(same.sources.realtime.count,2);assert.equal(same.replacedRecipientsDropped,0);
  const w=await store.saveTransfers('2026-12',{version:1,source:'worker',rows:[tr(L1,'2026-12-02')]},current);
  assert.equal(w.rows.length,2);
  assert.equal(w.rows.find(r=>r.number===L2).outside,true);
  const again=await store.saveTransfers('2026-12',{version:2,source:'worker',rows:[tr(L1,'2026-12-02')]},current);
  assert.equal(again.version,2);assert.equal(again.replacedRecipientsDropped,0);
});
