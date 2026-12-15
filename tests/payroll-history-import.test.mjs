import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import ExcelJS from 'exceljs';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
import {parsePayrollLedgerWorkbook} from '../server/payroll-history-import.mjs';
import {JAN,OCT,ledger,col,DEDUCT,deductions,janRow,endRow,fixture} from './payroll-history-fixture.mjs';
// 가명 합성 데이터만 사용한다. 실제 급여대장(tmp/)은 열지도 복사하지도 않는다.
const keyOf=(name,birth)=>JSON.stringify([name.normalize('NFC').replace(/\s/g,''),birth]);

test('columns are mapped by header name across layouts',async()=>{
  const d=await parsePayrollLedgerWorkbook(await fixture());
  const jan=d.months.find(m=>m.month==='2026-01').lines[0];
  assert.equal(jan.nonTaxable,200000);assert.equal(jan.items.meal,200000);assert.equal(jan.taxable,756000);
  assert.equal(jan.workerKey,keyOf('가명 병','1975-05-05'));assert.equal(jan.birth,'1975-05-05');
  const oct=d.months.find(m=>m.month==='2026-10');
  const a=oct.lines.find(l=>l.workerName==='가명갑');
  assert.equal(a.items.education,40000);assert.equal(a.items.laborDay,0);assert.equal(a.birth,'1970-01-01');
  assert.equal(a.items.weeklyHolidayHours,2.5);assert.equal(a.items.weeklyHoliday,100000);
  assert.deepEqual(a.issues,[]);assert.deepEqual(a.overridden,[]);assert.deepEqual(a.computed,{});
  assert.equal(oct.sheet,'2026년 10월');
  assert.ok(d.skipped.includes('(참조) 근로자개인정보'));
});

test('merged names combine rows and totals rows are skipped',async()=>{
  const oct=(await parsePayrollLedgerWorkbook(await fixture())).months.find(m=>m.month==='2026-10');
  assert.equal(oct.lines.length,2);
  const b=oct.lines.find(l=>l.workerName==='가명을');
  assert.equal(b.gross,720000);assert.equal(b.items.base,500000);assert.equal(b.hours,50);
  assert.deepEqual(b.recipients,['수급자병','수급자정']);assert.equal(b.care,'가족요양/방문요양');
  assert.equal(b.birth,'1980-02-02');
  assert.deepEqual(oct.totals,{gross:1390000,net:1115040,count:2});assert.deepEqual(oct.sourceTotals,{gross:1390000,net:1115040});
  assert.deepEqual(oct.difference,{gross:0,net:0});
});

test('January layout: blank continuation rows join the worker above and the 계 row ends the table',async()=>{
  const d=await parsePayrollLedgerWorkbook(await fixture());
  const jan=d.months.find(m=>m.month==='2026-01');
  assert.equal(jan.lines.length,2);
  const b=jan.lines.find(l=>l.workerName==='가명 정');
  assert.equal(b.gross,600000);assert.equal(b.items.base,500000);assert.equal(b.items.weeklyHoliday,100000);assert.equal(b.hours,50);
  assert.deepEqual(b.recipients,['수급자무','수급자기']);
  assert.deepEqual(jan.totals,{gross:1556000,net:1454470,count:2});assert.deepEqual(jan.sourceTotals,{gross:1556000,net:1454470});
  assert.ok(!d.warnings.some(w=>/지급 항목 합/.test(w)));
});

test('source totals come only from the 계 row: mismatch and missing row are reported',async()=>{
  const w=new ExcelJS.Workbook();
  ledger(w,'2026년 1월',JAN,[janRow,endRow(999000,882970)]);
  ledger(w,'2026년 2월',JAN,[janRow]);
  const d=await parsePayrollLedgerWorkbook(Buffer.from(await w.xlsx.writeBuffer()));
  const [jan,feb]=d.months;
  assert.deepEqual(jan.sourceTotals,{gross:999000,net:882970});assert.equal(jan.totals.gross,956000);
  assert.deepEqual(jan.difference,{gross:-43000,net:0});
  assert.ok(d.warnings.some(x=>/2026년 1월: 원본 '계' 행/.test(x)));
  assert.equal(feb.sourceTotals,null);assert.equal(feb.difference,null);
  assert.ok(d.warnings.some(x=>/2026년 2월: 시트의 '계' 행을 찾지 못해/.test(x)));
  assert.equal(d.warnings.length,2);
  assert.ok(!d.warnings.some(x=>/\d{6}-?\d{7}/.test(x)));
});

test('imported amounts equal source cells to the won',async()=>{
  const d=await parsePayrollLedgerWorkbook(await fixture());
  const oct=d.months.find(m=>m.month==='2026-10');
  const a=oct.lines.find(l=>l.workerName==='가명갑'),b=oct.lines.find(l=>l.workerName==='가명을');
  assert.deepEqual([a.gross,a.deductionTotal,a.net],[670000,64720,605280]);
  assert.deepEqual([b.gross,b.deductionTotal,b.copay,b.net],[720000,60240,150000,509760]);
  assert.deepEqual(b.deductions,{incomeTax:0,localTax:0,pension:29450,health:22290,care:2920,employment:5580});
  const jan=d.months.find(m=>m.month==='2026-01').lines[0];
  assert.deepEqual([jan.gross,jan.deductionTotal,jan.net,jan.severance,jan.employer.employment],[956000,73030,882970,63000,8690]);
  assert.deepEqual(d.warnings,[]);
});

test('tax table and corrections are read',async()=>{
  const d=await parsePayrollLedgerWorkbook(await fixture());
  assert.equal(d.taxTable.length,2);
  assert.deepEqual(d.taxTable[0],{from:770,to:775,amounts:[1000,500,0,0,0,0,0,0,0,0,0]});
  assert.equal(d.corrections.length,1);
  assert.deepEqual(d.corrections[0],{month:'2026-04',workerName:'가명갑',birth:'1970-01-01',before:{gross:670000,net:605280},after:{gross:700000,net:635030},paid:29750});
  assert.ok(!d.months.some(m=>/착오분/.test(m.sheet)));
});

function setup(mode){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,long_term_care_number TEXT,operational_name TEXT);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,is_draft INTEGER,resident_registration_number TEXT,contract_start_date TEXT,contract_end_date TEXT);`);
  const sqlite=createSqliteWorkStore(db,()=>true);
  const bridge={async connect(){return {async query(sql,params=[]){
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[]};}
    const values=[],converted=sql.replace(/ FOR UPDATE$/,'').replace(/\$(\d+)/g,(_,n)=>{values.push(params[Number(n)-1]);return '?';});
    const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};
  },release(){}};}};
  const store=mode==='sqlite'?sqlite:createPostgresWorkStore(bridge,()=>true);
  return {db,store,current:{me:{id:'actor'}}};
}

for(const mode of ['sqlite','postgres-adapter'])test(`${mode}: preview writes nothing; apply imports up to October and skips confirmed months`,async()=>{
  const {db,store,current}=setup(mode);try{
    const upload={file:(await fixture()).toString('base64'),filename:'급여대장 모음.xlsx'};
    const preview=await store.importPayrollHistory(upload,current);
    assert.equal(preview.months.length,5);assert.equal(preview.months.find(m=>m.month==='2026-10').totals.count,2);assert.deepEqual(preview.months.find(m=>m.month==='2026-10').difference,{gross:0,net:0});
    assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_months').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_settings').get().n,0);
    await assert.rejects(store.importPayrollHistory({...upload,apply:true,upTo:'2026-10'},current),e=>e.status===400);
    await assert.rejects(store.importPayrollHistory({...upload,apply:true,acknowledged:true,upTo:'2026-13'},current),e=>e.status===400);
    db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-03',2,JSON.stringify({schema:2,status:'confirmed',rows:[],overrides:{},snapshot:{lines:[]},corrections:[],history:[],legacy:null}),'a','2026-04-01T00:00:00.000Z');
    db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-01',1,JSON.stringify({entries:[],workRows:[{id:'old'}],reviews:[]}),'a','2026-02-01T00:00:00.000Z');
    const r=await store.importPayrollHistory({...upload,apply:true,acknowledged:true,upTo:'2026-10'},current);
    assert.deepEqual(r.imported,['2026-01','2026-04','2026-10']);
    assert.deepEqual(r.skipped.map(s=>s.month),['2026-03','2026-11']);
    assert.ok(r.skipped.every(s=>s.reason));
    const oct=await store.payrollMonth('2026-10');
    assert.equal(oct.status,'imported');assert.equal(oct.snapshot.lines.length,2);assert.deepEqual(oct.rows,[]);
    assert.deepEqual(oct.snapshot.profiles,{});assert.deepEqual(oct.snapshot.copays,{});assert.equal(oct.snapshot.confirmedBy,'actor');
    assert.equal(oct.snapshot.settings.year,2026);assert.equal(oct.snapshot.settings.taxTable.length,2);
    assert.equal(oct.history.at(-1).action,'import');
    const jan=await store.payrollMonth('2026-01');
    assert.equal(jan.status,'imported');assert.equal(jan.legacy.workRows[0].id,'old');assert.equal(jan.snapshot.lines[0].gross,956000);
    const apr=await store.payrollMonth('2026-04');
    assert.equal(apr.corrections.length,1);assert.equal(apr.corrections[0].paid,29750);
    assert.equal((await store.payrollMonth('2026-03')).status,'confirmed');
    assert.equal((await store.payrollMonth('2026-11')).version,0);
    assert.equal((await store.payrollSettings(2026)).settings.taxTable.length,2);
    await assert.rejects(store.reopenPayrollMonth('2026-10',{version:oct.version,reason:'시험'},current),e=>e.status===409);
    const again=await store.importPayrollHistory({...upload,apply:true,acknowledged:true,upTo:'2026-10'},current);
    assert.deepEqual(again.imported,[]);
    assert.deepEqual(again.skipped.map(s=>s.month),['2026-01','2026-03','2026-04','2026-10','2026-11']);
    assert.deepEqual(again.correctionsSkipped.map(c=>c.month),['2026-04']);
    assert.equal((await store.payrollMonth('2026-04')).corrections.length,1);
  }finally{db.close();}
});

test('existing tax table is not replaced',async()=>{
  const {db,store,current}=setup('sqlite');try{
    const s=(await store.payrollSettings(2026)).settings;
    await store.savePayrollSettings(2026,{version:0,settings:{...s,taxTable:[{from:1,to:2,amounts:[5]}]}},current);
    await store.importPayrollHistory({file:(await fixture()).toString('base64'),filename:'a.xlsx',apply:true,acknowledged:true,upTo:'2026-10'},current);
    assert.deepEqual((await store.payrollSettings(2026)).settings.taxTable,[{from:1,to:2,amounts:[5]}]);
    await assert.rejects(store.importPayrollHistory({file:'!!',filename:'a.xlsx'},current),e=>e.status===400);
  }finally{db.close();}
});

// 실제 배치: 여러 행 근로자도 번호(A)는 행마다 이어지고, 성명(B)·지급총액·공제·실지급 칸이 행 범위로 병합된다.
const ITEM_HEADERS=['기본급','주휴수당|금액','연차수당'];
function mergedSheet(w){
  const s=ledger(w,'2026년 5월',OCT,[
    {values:{'번호':1,'성명':'가명 하나','주민번호':new Date(Date.UTC(1971,0,1)),'구분':'방문요양','근무시간':30,'기본급':300000,'주휴수당|금액':60000,'연차수당':10000,
      '지급총액':{formula:'SUM(F10:F11,J10:R11)',result:600000},'비과세\n제외\n(4대보험\n신고금액)':600000,...deductions([0,0,28500,0,0,0]),'공제액':28500,'본인\n부담금':0,'실지급액':571500,'퇴직금':50000,'고용\n(회사)':6900}},
    {values:{'번호':2,'주민번호':new Date(Date.UTC(1971,0,1)),'구분':'방문요양','근무시간':20,'기본급':200000,'주휴수당|금액':30000}},
    {values:{'번호':3,'성명':'가명 둘','주민번호':{richText:[{text:'700101-'},{text:'2000000'}]},'구분':'방문요양','근무시간':10,'기본급':100000,'주휴수당|금액':20000,
      '지급총액':{formula:'SUM(F12:F14,J12:R14)',result:360000},'공제액':0,'본인\n부담금':0,'실지급액':{formula:'S12-AA12',result:360000}}},
    {values:{'번호':4,'주민번호':new Date(Date.UTC(1970,0,1)),'근무시간':10,'기본급':100000,'주휴수당|금액':20000}},
    {values:{'번호':5,'주민번호':new Date(Date.UTC(1970,0,1)),'근무시간':10,'기본급':100000,'주휴수당|금액':20000}},
    endRow(960000,931500)
  ]);
  const merge=(k,from,to)=>s.mergeCells(`${col(OCT,k)}${from}:${col(OCT,k)}${to}`);
  for(const k of ['성명','지급총액','비과세\n제외\n(4대보험\n신고금액)',...DEDUCT,'공제액','본인\n부담금','실지급액','퇴직금','고용\n(회사)']){merge(k,10,11);merge(k,12,14);}
  return s;
}
const PAY=['base','weeklyHoliday','annualLeave','holiday','laborDay','longevity','severe','education','vehicle','meal','otherNonTaxable'];
test('merged name cells join numbered rows; merged totals are read once from the master row',async()=>{
  const w=new ExcelJS.Workbook();mergedSheet(w);
  const d=await parsePayrollLedgerWorkbook(Buffer.from(await w.xlsx.writeBuffer()));
  const m=d.months[0];
  assert.equal(m.lines.length,2);
  for(const l of m.lines)assert.equal(PAY.reduce((a,k)=>a+l.items[k],0),l.gross,l.workerName);
  const [a,b]=m.lines;
  assert.deepEqual([a.workerName,a.gross,a.items.base,a.hours,a.deductionTotal,a.net,a.severance,a.employer.employment],['가명 하나',600000,500000,50,28500,571500,50000,6900]);
  assert.deepEqual([b.workerName,b.gross,b.items.base,b.items.weeklyHoliday,b.hours,b.net,b.birth],['가명 둘',360000,300000,60000,30,360000,'1970-01-01']);
  assert.deepEqual(m.difference,{gross:0,net:0});
  assert.deepEqual(d.warnings,[]);
});

test('birth dates are read from numbers, serials, formulas, rich text and text',async()=>{
  const w=new ExcelJS.Workbook();
  const births=[700101,25569,{formula:'DATE(1970,1,1)',result:new Date(Date.UTC(1970,0,1))},{richText:[{text:'700101'}]},'1970.01.01','700101-2******'];
  ledger(w,'2026년 6월',OCT,[...births.map((b,i)=>({values:{'번호':i+1,'성명':`가명${i}`,'주민번호':b,'기본급':1000,'지급총액':1000,'실지급액':1000}})),endRow(6000,6000)]);
  const d=await parsePayrollLedgerWorkbook(Buffer.from(await w.xlsx.writeBuffer()));
  assert.deepEqual(d.months[0].lines.map(l=>l.birth),births.map(()=>'1970-01-01'));
  assert.deepEqual(d.warnings,[]);
});
