import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
import {defaultPayrollSettings,defaultWorkerProfile} from '../shared/payroll-rules.mjs';
import {correctionOrder,isAdjustCorrection} from '../src/lib/payroll.ts';
import {correctionSlipData,correctionSlipFileName} from '../src/lib/payroll-slip.ts';

// 가명 합성 데이터만 사용한다.
const A='가명A|1970-01-01',B='가명B|1980-01-01';
const legacy={month:'2026-10',workerName:'가명A',birth:'1970-01-01',before:{gross:1,net:100},after:{gross:2,net:200},paid:100};
function setup(mode,status='confirmed'){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,long_term_care_number TEXT,operational_name TEXT);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,is_draft INTEGER,resident_registration_number TEXT,contract_start_date TEXT,contract_end_date TEXT);`);
  db.prepare('INSERT INTO employment_contracts VALUES(?,?,?,?,?)').run('c1',0,'','2026-01-01',null);
  const sqlite=createSqliteWorkStore(db,()=>true);
  const bridge={async connect(){return {async query(sql,params=[]){
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[]};}
    const values=[],converted=sql.replace(/ FOR UPDATE$/,'').replace(/\$(\d+)/g,(_,n)=>{values.push(params[Number(n)-1]);return '?';});
    const rows=db.prepare(converted).all(...values);return {rows,rowCount:rows.length};
  },release(){}};}};
  const store=mode==='sqlite'?sqlite:createPostgresWorkStore(bridge,()=>true);
  const snapshot={settings:defaultPayrollSettings(2026),lines:[{workerKey:A,workerName:'가명A',net:500000},{workerKey:B,workerName:'가명B',net:300000}],confirmedAt:'2026-11-10T00:00:00.000Z',confirmedBy:'x'};
  const rows=[{id:'a',workerKey:A}];
  db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-10',1,JSON.stringify({schema:2,status,rows,overrides:{},snapshot,corrections:[legacy],history:[],legacy:null}),'x','2026-11-10T00:00:00.000Z');
  return {db,store,snapshot,rows,current:{me:{id:'actor'}}};
}

for(const mode of ['sqlite','postgres-adapter']){
  test(`${mode}: corrections append without touching snapshot or rows`,async()=>{
    const {db,store,snapshot,rows,current}=setup(mode);try{
      let d=await store.addPayrollCorrection('2026-10',{version:1,workerKey:A,corrected:520000,reason:'시간 누락',evidence:'메모'},current);
      assert.equal(d.version,2);assert.deepEqual(d.snapshot,snapshot);assert.deepEqual(d.rows,rows);assert.equal(d.status,'confirmed');
      assert.deepEqual(d.corrections[0],legacy);
      const c=d.corrections[1];
      assert.equal(c.kind,'adjust');assert.equal(c.original,500000);assert.equal(c.diff,20000);assert.equal(c.direction,'pay');
      assert.equal(c.status,'requested');assert.equal(c.transferDate,null);assert.equal(c.workerName,'가명A');assert.equal(c.by,'actor');
      d=await store.addPayrollCorrection('2026-10',{version:2,workerKey:B,corrected:290000,reason:'과지급'},current);
      await assert.rejects(store.addPayrollCorrection('2026-10',{version:3,workerKey:A,original:500000,corrected:510000,reason:'x'},current),e=>e.status===400&&e.message==='원래 금액이 최신 지급액과 다릅니다.');
      d=await store.addPayrollCorrection('2026-10',{version:3,workerKey:A,original:520000,corrected:510000,reason:'재정정'},current);
      assert.equal(d.corrections[3].original,520000);assert.equal(d.corrections[3].direction,'recover');assert.equal(d.corrections[3].diff,10000);
      assert.deepEqual(d.corrections.map(x=>isAdjustCorrection(x)?correctionOrder(d.corrections,x.id):0),[0,1,1,2]);
      // 버전 충돌
      await assert.rejects(store.addPayrollCorrection('2026-10',{version:1,workerKey:A,corrected:1,reason:'x'},current),{status:409});
      await assert.rejects(store.addPayrollCorrection('2026-10',{version:4,workerKey:A,corrected:510000,reason:'x'},current),{status:400});
      await assert.rejects(store.addPayrollCorrection('2026-10',{version:4,workerKey:'없음',corrected:1,reason:'x'},current),{status:400});
      await assert.rejects(store.addPayrollCorrection('2026-10',{version:4,workerKey:A,corrected:1,reason:''},current),{status:400});
      // 상태는 앞으로만
      const id=d.corrections[1].id;
      await assert.rejects(store.updatePayrollCorrection('2026-10',id,{version:4,status:'checked'},current),{status:409});
      await assert.rejects(store.updatePayrollCorrection('2026-10',id,{version:4,status:'done',transferDate:'2026-02-30'},current),{status:400});
      for(const bad of ['2026-13-01','2026-00-10','2026-01-32'])await assert.rejects(store.updatePayrollCorrection('2026-10',id,{version:4,status:'done',transferDate:bad},current),{status:400});
      d=await store.updatePayrollCorrection('2026-10',id,{version:4,status:'done',transferDate:'2026-12-01'},current);
      assert.equal(d.corrections[1].status,'done');assert.equal(d.corrections[1].transferDate,'2026-12-01');
      await assert.rejects(store.updatePayrollCorrection('2026-10',id,{version:5,status:'done'},current),{status:409});
      await assert.rejects(store.updatePayrollCorrection('2026-10',id,{version:4,status:'checked'},current),{status:409});
      d=await store.updatePayrollCorrection('2026-10',id,{version:5,status:'checked'},current);
      assert.equal(d.corrections[1].status,'checked');assert.deepEqual(d.snapshot,snapshot);assert.deepEqual(d.corrections[0],legacy);
      await assert.rejects(store.updatePayrollCorrection('2026-10','nope',{version:6,status:'done'},current),{status:404});
    }finally{db.close();}
  });

  test(`${mode}: reopen waits for corrections; reopen and confirm keep them`,async()=>{
    const {db,store,current}=setup(mode);try{
      const insured={...defaultWorkerProfile(),insured:{pension:true,health:true,employment:true}};
      await store.savePayrollSettings(2026,{version:0,settings:defaultPayrollSettings(2026)},current);
      await store.savePayrollProfile(A,{version:0,profile:insured},current);
      const terms={wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0};
      let d=await store.savePayrollMonth('2026-11',{version:0,overrides:{},rows:[{id:'a',workerKey:A,workerName:'가명A',birth:'1970-01-01',contractId:'c1',recipientId:'r1',recipientName:'수급자갑',care:'방문요양',
        fixed:false,hours:54,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms}]},current);
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      // 가져온 착오분이 붙어 있던 달처럼 만든다.
      const raw=JSON.parse(db.prepare('SELECT payload FROM payroll_months WHERE month=?').get('2026-11').payload);
      db.prepare('UPDATE payroll_months SET payload=? WHERE month=?').run(JSON.stringify({...raw,corrections:[legacy]}),'2026-11');
      d=await store.addPayrollCorrection('2026-11',{version:d.version,workerKey:A,corrected:1,reason:'x'},current);
      await assert.rejects(store.reopenPayrollMonth('2026-11',{version:d.version,reason:'다시'},current),e=>e.status===409&&e.message==='정정 처리 중인 건이 있습니다.');
      const id=d.corrections[1].id;
      d=await store.updatePayrollCorrection('2026-11',id,{version:d.version,status:'done'},current);
      d=await store.updatePayrollCorrection('2026-11',id,{version:d.version,status:'checked'},current);
      const kept=d.corrections;
      d=await store.reopenPayrollMonth('2026-11',{version:d.version,reason:'다시'},current);assert.deepEqual(d.corrections,kept);
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      assert.equal(d.status,'confirmed');assert.deepEqual(d.corrections,kept);assert.deepEqual(d.corrections[0],legacy);
    }finally{db.close();}
  });

  test(`${mode}: corrections only on confirmed or imported months`,async()=>{
    let {db,store,current}=setup(mode,'draft');
    try{await assert.rejects(store.addPayrollCorrection('2026-10',{version:1,workerKey:A,corrected:1,reason:'x'},current),{status:409});}finally{db.close();}
    ({db,store,current}=setup(mode,'imported'));
    try{const d=await store.addPayrollCorrection('2026-10',{version:1,workerKey:A,corrected:1,reason:'x'},current);assert.equal(d.status,'imported');assert.equal(d.corrections.length,2);}finally{db.close();}
  });
}

test('correction slip title, file name and tax note',()=>{
  assert.equal(correctionSlipFileName('2026-10','가명A',2),'2026-10_가명A_급여정정_2차.png');
  const data=correctionSlipData('2026-10',2,{original:500000,corrected:480000,diff:20000,direction:'recover',reason:'과지급',evidence:''},{workerName:'가명A',hours:10},'2026-11-25','가명센터');
  assert.equal(data.title,'2026년 10월분 급여 정정 2차');assert.equal(data.net,20000);assert.equal(data.correction.netLabel,'반환액');
  assert.deepEqual(data.pay,[['정정 전',500000],['정정 후',480000],['차액',-20000]]);assert.match(data.notes,/세금 정산 기준 확인 필요/);
  assert.equal(data.worker.name,'가명A');
});
