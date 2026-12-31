import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ExcelJS from 'exceljs';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
import {parseCopayWorkbook} from '../server/copay-import.mjs';

async function fixture(month='2026년 09월'){
  const w=new ExcelJS.Workbook();
  for(const [i,merged] of [true,false].entries()){
    const s=w.addWorksheet(`Page ${i+1}`);s.getCell('A1').value=`${month} 급여사용액 및 본인부담금 종합 현황`;
    s.addRow(['','수급자','등급','본인부담율',...(merged?['']:[]),'월한도액','사용액','본인부담금','초과/비급여','합계','금월납부총액','납부일자']);
    if(merged)s.mergeCells('D2:E2');
    s.addRow([i+1,i===0?'연결 수급자':'외부 수급자','4','15.0%',...(merged?['']:[]),1409700,506400,75960,'',75960]);
  }
  return Buffer.from(await w.xlsx.writeBuffer());
}
function setup(){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,long_term_care_number TEXT,operational_name TEXT,birth_date TEXT);');
  db.prepare('INSERT INTO recipients(id,name,long_term_care_number,operational_name) VALUES(?,?,?,?)').run('r1','연결 수급자','LTC-001','연결 수급자/4/함평');
  return {db,store:createSqliteWorkStore(db,()=>true),current:{me:{id:'actor'}}};
}
test('merged and unmerged sheets preserve amount columns',async()=>{
  const d=await parseCopayWorkbook(await fixture(),'test.xlsx');assert.equal(d.rows.length,2);assert.equal(d.rows[1].limit,1409700);assert.equal(d.rows[1].copay,75960);assert.equal(d.sums.copay,151920);
});
test('preview is readonly; import, atomic ledger save, conflicts, reviews and reimport preservation',async()=>{
  const {db,store,current}=setup();try{
    const upload={file:(await fixture()).toString('base64'),filename:'test.xlsx'};
    const preview=await store.importCopay(upload,current);assert.equal(preview.unmatched,1);assert.equal(preview.rows[0].recipientId,'r1');assert.equal((await store.copayMonth('2026-09')).rows.length,0);
    let d=await store.importCopay({...upload,apply:true,acknowledged:true,version:0},current);assert.equal(d.version,1);assert.equal(d.rows[0].code,'LTC-001');
    assert.deepEqual((await store.payrollCopays('2026-09')).rows,
      d.rows.filter(r=>r.recipientId).map(({recipientId,copay})=>({recipientId,copay})));
    const change={id:1,payment:{date:'2026-10-23',amount:75960,payer:'보호자',bank:true,item:''},familyCare:true,deductionNote:'가족요양 정산 공제'};
    await assert.rejects(store.saveCopay('2026-09',{version:1,changes:[change,{...change,id:2,payment:{...change.payment,date:'2026-02-30'}}]},current),e=>e.status===400);
    assert.equal((await store.copayMonth('2026-09')).rows[0].payment,null,'failed batch rolls back all rows');
    d=await store.saveCopay('2026-09',{version:1,changes:[change]},current);assert.equal(d.version,2);assert.equal(d.rows[0].payment.amount,75960);
    await assert.rejects(store.saveCopay('2026-09',{version:1,changes:[change]},current),e=>e.status===409);
    d=await store.saveCopay('2026-09',{version:2,review:{id:1,type:'receipt'}},current);assert.equal(d.rows[0].receiptReviewed,true);
    d=await store.importCopay({...upload,apply:true,acknowledged:true,version:3},current);assert.equal(d.version,4);assert.equal(d.rows[0].payment.payer,'보호자');assert.equal(d.rows[0].familyCare,true);assert.equal(d.rows[0].receiptReviewed,false);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM copay_events').get().n,4);
    assert.equal((await store.copayMonth('2026-10')).rows.length,0,'monthly data is isolated');
    d=await store.saveCopay('2026-09',{version:4,changes:[{...change,payment:null}]},current);assert.equal(d.rows[0].payment,null);assert.equal(d.rows[0].familyCare,true);
  }finally{db.close();}
});
test('invalid files and unacknowledged commits are rejected; multiple links are accepted',async()=>{
  const {db,store,current}=setup();try{
    await assert.rejects(parseCopayWorkbook(Buffer.from('invalid'),'bad.xlsx'),e=>e.status===400);
    const upload={file:(await fixture()).toString('base64'),filename:'test.xlsx'};
    await assert.rejects(store.importCopay({...upload,apply:true,version:0},current),e=>e.status===400);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM copay_months').get().n,0);
    const body={...upload,links:{1:'r1',2:'r1'},apply:true,acknowledged:true,version:0};
    const saved=await store.importCopay(body,current);
    assert.deepEqual(saved.rows.map(r=>r.recipientId),['r1','r1']);
    assert.deepEqual((await store.payrollCopays('2026-09')).rows,[{recipientId:'r1',copay:151920}]);
    const change={id:1,payment:{date:'2026-09-30',amount:75960,payer:'보호자',bank:true,item:''},familyCare:true,deductionNote:'공제'};
    await store.saveCopay('2026-09',{version:1,changes:[change]},current);
    assert.deepEqual((await store.importCopay(upload,current)).rows.map(r=>r.recipientId),['r1','r1']);
    const again=await store.importCopay({...body,version:2},current);
    assert.deepEqual(again.rows.map(r=>[r.payment?.amount,r.familyCare]),[[75960,true],[undefined,false]]);
    const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(upload.file,'base64'));book.creator='다시 저장';
    const resaved=await store.importCopay({...body,file:Buffer.from(await book.xlsx.writeBuffer()).toString('base64'),version:3},current);
    assert.deepEqual(resaved.rows.map(r=>r.payment?.amount),[75960,undefined]);
  }finally{db.close();}
});

for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: copay identity links use live operational names and preserve financial records`,async()=>{
  const {db,current}=setup();
  try{
    db.exec(readFileSync(new URL('../server/copay-schema.sql',import.meta.url),'utf8'));
    const bridge={async connect(){return {async query(sql,params=[]){
      if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[]};}
      const values=[],converted=sql.replace(/ FOR UPDATE$/,'').replace(/\$(\d+)/g,(_,n)=>{values.push(params[Number(n)-1]);return '?';});
      const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};
    },release(){}};}};
    const store=mode==='sqlite'?createSqliteWorkStore(db,()=>true):createPostgresWorkStore(bridge,()=>true);
    const upload={file:(await fixture()).toString('base64'),filename:'test.xlsx'};
    let data=await store.importCopay({...upload,apply:true,acknowledged:true,version:0},current);
    assert.equal(data.rows[0].recipientLink.identityLabel,'');
    assert.equal(data.rows[1].recipientLink.status,'unregistered');
    db.prepare('UPDATE recipients SET operational_name=? WHERE id=?').run('새 업무식별명','r1');
    assert.equal((await store.copayMonth('2026-09')).rows[0].recipientLink.identityLabel,'');
    const change={id:2,payment:{date:'2026-09-30',amount:75960,payer:'보호자',bank:true,item:''},familyCare:false,deductionNote:''};
    data=await store.saveCopay('2026-09',{version:1,changes:[change]},current);

    db.prepare('INSERT INTO recipients(id,name,long_term_care_number,operational_name) VALUES(?,?,?,?)').run('new','외부 수급자','LTC-NEW','');
    assert.equal((await store.copayMonth('2026-09')).rows[1].recipientLink.status,'unlinked');
    await assert.rejects(store.saveCopay('2026-09',{version:1,link:{id:2,recipientId:'new'}},current),{status:409});
    data=await store.saveCopay('2026-09',{version:2,link:{id:2,recipientId:'new'}},current);
    assert.equal(data.rows[1].recipientId,'new');assert.equal(data.rows[1].recipientLink.status,'linked');
    assert.equal(data.rows[1].recipientLink.identityLabel,'');assert.deepEqual(data.rows[1].payment,change.payment);
    assert.equal(data.rows[1].copay,75960);assert.equal(data.rows[1].grade,'4');assert.equal(data.rows[1].code,'LTC-NEW');
    assert.equal(db.prepare("SELECT kind FROM copay_events WHERE version=3").get().kind,'recipient_linked');
    await assert.rejects(store.saveCopay('2026-09',{version:3,link:{id:2,recipientId:'r1'}},current),{status:409});
    await assert.rejects(store.saveCopay('2026-09',{version:3,link:{id:2,recipientId:'missing'}},current),{status:400});
    await assert.rejects(store.saveCopay('2026-09',{version:3,link:{id:99,recipientId:'new'}},current),{status:400});
    assert.equal((await store.copayMonth('2026-09')).version,3);
    data=await store.importCopay({...upload,apply:true,acknowledged:true,version:3},current);
    assert.equal(data.rows[1].recipientId,'new');assert.deepEqual(data.rows[1].payment,change.payment);
    db.prepare('UPDATE recipients SET operational_name=? WHERE id=?').run('외부 수급자/4/오전','new');
    assert.equal((await store.copayMonth('2026-09')).rows[1].recipientLink.identityLabel,'');
    db.prepare('INSERT INTO recipient_deletions(recipient_id,deleted_at) VALUES(?,?)').run('new',new Date().toISOString());
    const archived=(await store.copayMonth('2026-09')).rows[1];
    assert.equal(archived.recipientLink.status,'deleted');assert.deepEqual(archived.payment,change.payment);
    assert.equal(archived.copay,75960);
  }finally{db.close();}
});
// The user's source workbook stays local and is never copied into a test fixture.
const source=process.env.MISO_COPAY_TEST_WORKBOOK;
test('local reference workbook reads both sheets without shifted columns',{skip:!source},async()=>{
  assert.match(source,/^[^/\\]+\.xlsx$/i);
  const d=await parseCopayWorkbook(readFileSync(`tmp/${source}`),source);assert.equal(d.rows.length,50);assert.equal(d.sums.copay,4111330);assert.equal(d.rows.at(-1).limit,1208900);assert.equal(d.rows.at(-1).usage,658320);assert(d.warnings.length>0);
});
test('carryover compares with the previous calendar month and never returns payments',async()=>{
  const {db,store,current}=setup();try{
    const apply=async(label,v)=>store.importCopay({file:(await fixture(label)).toString('base64'),filename:'t.xlsx',apply:true,acknowledged:true,version:v},current);
    let none=await store.copayCarryover('2027-01');assert.equal(none.previousMonth,'2026-12');assert.equal(none.hasPrevious,false);
    await apply('2026년 12월',0);
    await store.saveCopay('2026-12',{version:1,changes:[{id:1,payment:{date:'2027-01-05',amount:75960,payer:'보호자',bank:true,item:''},familyCare:false,deductionNote:''}]},current);
    await apply('2027년 01월',0);
    const d=await store.copayCarryover('2027-01');
    assert.equal(d.hasPrevious,true);assert.deepEqual(d.changes,[]);
    assert.doesNotMatch(JSON.stringify(d),/payment|payer|보호자/);
    await assert.rejects(store.copayCarryover('2027-13'),e=>e.status===400);
  }finally{db.close();}
});

test('동명이인 직접 선택과 등급 변경 행의 수납 보존, 순서 변경, 누락 보호',async t=>{
  const {db,store,current}=setup();t.after(()=>db.close());
  db.exec("UPDATE recipients SET birth_date='1940-01-01'; INSERT INTO recipients(id,name,long_term_care_number,birth_date) VALUES('r2','연결 수급자','L0000000022','1950-03-01')");
  const upload=async grades=>{
    const w=new ExcelJS.Workbook(),s=w.addWorksheet('청구');
    s.addRow(['2026년 09월 급여사용액 및 본인부담금 종합 현황']);
    s.addRow(['','수급자','등급','본인부담율','월한도액','사용액','본인부담금','초과/비급여','합계']);
    grades.forEach((grade,i)=>s.addRow([i+1,'연결 수급자',grade,'15.0%',1409700,500000,75000,'',75000]));
    return {filename:'test.xlsx',file:Buffer.from(await w.xlsx.writeBuffer()).toString('base64')};
  };
  const input=await upload(['4','3']);
  const preview=await store.importCopay(input,current);
  assert.equal(preview.unmatched,2);
  assert.deepEqual(preview.recipients.map(p=>p.birthYear),['1940','1950']);
  assert.equal(preview.recipients[1].careSuffix,'0022');
  const opts={apply:true,acknowledged:true,links:{1:'r1',2:null}};
  await store.importCopay({...input,...opts,version:0},current);
  const saved=await store.saveCopay('2026-09',{version:1,link:{id:2,recipientId:'r1'}},current);
  assert.deepEqual(saved.rows.map(r=>r.recipientId),['r1','r1']);
  const payment={amount:75000,date:'2026-09-30',payer:'보호자',item:'',bank:true};
  await store.saveCopay('2026-09',{version:2,changes:[{id:1,payment,familyCare:false,deductionNote:''}]},current);
  opts.links[2]='r1';
  const reversed=await store.importCopay({...await upload(['3','4']),...opts,version:3},current);
  assert.deepEqual(reversed.rows.map(r=>r.payment),[null,payment]);
  await assert.rejects(store.importCopay({...await upload(['3']),...opts,version:4},current),{status:409});
  assert.equal((await store.copayMonth('2026-09')).version,4);
});
