import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import ExcelJS from 'exceljs';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
import {reconcileLine,reconcileMonth} from '../shared/payroll-reconcile.mjs';
import {defaultPayrollSettings,defaultWorkerProfile} from '../shared/payroll-rules.mjs';
import {JAN,ledger,deductions,endRow} from './payroll-history-fixture.mjs';
// 가명 합성 데이터만 사용한다.

// 2026 기본 설정(최저시급 10320, 연차 633)으로 맞춘 60시간·시급 13000 근로자: 앱 계산과 같은 값.
const exact={values:{'번호':1,'성명':'가명 대조','주민번호':new Date(Date.UTC(1971,0,2)),'구분':'방문요양','근무시간':60,'기본급':619200,'서비스\n수급자':'수급자갑','계약\n시급':13000,
  '주휴수당|시간':3,'주휴수당|금액':122820,'연차수당':37980,'지급총액':780000,'비과세\n제외\n(4대보험\n신고금액)':780000,
  ...deductions([0,0,37050,28040,3680,7020]),'공제액':75790,'본인\n부담금':0,'실지급액':704210,'퇴직금':65000,'고용\n(회사)':8970,'산재\n(회사)':0}};
// 시간이 없는 월급 근로자: 입력값 없음
const noHours={values:{'번호':2,'성명':'가명 월급','주민번호':new Date(Date.UTC(1980,1,2)),'구분':'사회복지사','기본급':2000000,'지급총액':2000000,
  '비과세\n제외\n(4대보험\n신고금액)':2000000,...deductions([0,0,0,0,0,0]),'공제액':0,'본인\n부담금':0,'실지급액':2000000}};
const xlsx=async rows=>{const w=new ExcelJS.Workbook();ledger(w,'2026년 1월',JAN,rows);return Buffer.from(await w.xlsx.writeBuffer()).toString('base64');};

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

for(const mode of ['sqlite','postgres-adapter']){
  test(`${mode}: imported month reconciles to zero, changed value warns, no birth in response, read-only`,async()=>{
    const {db,store,current}=setup(mode);
    const changed={values:{...exact.values,'번호':3,'성명':'가명 바뀜','주민번호':new Date(Date.UTC(1972,0,2)),'연차수당':40000,'지급총액':782020,
      '비과세\n제외\n(4대보험\n신고금액)':782020}};
    await store.importPayrollHistory({file:await xlsx([exact,noHours,changed,endRow(3562020,0)]),filename:'a.xlsx',apply:true,acknowledged:true,upTo:'2026-12'},current);
    const before=db.prepare('SELECT month,version,payload FROM payroll_months').all();
    const r=await store.payrollReconcile('2026');
    assert.deepEqual(db.prepare('SELECT month,version,payload FROM payroll_months').all(),before);
    assert.equal(r.months.length,1);
    const m=r.months[0];assert.equal(m.month,'2026-01');
    const [a,b,c]=m.people;
    assert.equal(a.workerName,'가명 대조');assert.equal(a.noInput,false);
    for(const cell of a.cells)assert.equal(cell.diff,cell.key==='deductions.incomeTax'?null:0,cell.key);
    assert.equal(b.noInput,true);
    assert.equal(b.cells.find(x=>x.key==='items.base').computed,null);
    assert.equal(b.cells.find(x=>x.key==='net').diff,0);
    assert.equal(c.cells.find(x=>x.key==='items.annualLeave').diff,37980-40000);
    assert.ok(m.mismatches>0);
    assert.equal(m.totals.find(x=>x.key==='items.base').computed,null);
    assert.equal(m.totals.find(x=>x.key==='gross').imported,3562020);
    const text=JSON.stringify(r);
    assert.ok(!/1971|1980-02|workerKey|birth/.test(text));
    await assert.rejects(store.payrollReconcile('20x6'),{status:400});
    assert.deepEqual((await store.payrollReconcile('2025')).months,[]);
  });
}

test('income tax is reconciled only with a worker profile and tax table',()=>{
  const s={...defaultPayrollSettings(2026),taxTable:[{from:770,to:790,amounts:[1000,500]}]};
  const line={workerKey:'k',workerName:'가명',hours:60,wage:13000,items:{base:619200,weeklyHoliday:122820,weeklyHolidayHours:3,annualLeave:37980},
    gross:780000,taxable:780000,deductions:{incomeTax:1000,localTax:100,pension:0,health:0,care:0,employment:0},deductionTotal:1100,copay:0,net:778900,severance:65000,employer:{employment:8970}};
  assert.equal(reconcileLine(line,s).cells.find(c=>c.key==='deductions.incomeTax').computed,null);
  const p={...defaultWorkerProfile(),dependents:2};
  const cell=reconcileLine(line,s,p).cells.find(c=>c.key==='deductions.incomeTax');
  assert.equal(cell.computed,500);assert.equal(cell.diff,-500);
  const month=reconcileMonth([line],s,{k:p});
  assert.equal(month.totals.find(c=>c.key==='net').imported,778900);
});

test('floor10 is not thrown off by floating-point error',async()=>{
  const {floor10}=await import('../shared/payroll-rules.mjs');
  assert.equal(floor10(780000*0.009),7020);assert.equal(floor10(7019.9),7010);assert.equal(floor10(-15),-20);
});

test('weekly holiday pay is not reconciled when imported rows had different wages',()=>{
  const s=defaultPayrollSettings(2026);
  const line={workerKey:'k',workerName:'가명',hours:60,wage:13000,wageMixed:true,items:{base:619200,weeklyHoliday:1,weeklyHolidayHours:3,annualLeave:37980},
    gross:657181,taxable:657181,deductions:{},deductionTotal:0,copay:0,net:657180,severance:0,employer:{}};
  const r=reconcileLine(line,s);
  assert.equal(r.cells.find(c=>c.key==='items.weeklyHoliday').computed,null);
  assert.equal(r.cells.find(c=>c.key==='items.base').diff,0);
});
