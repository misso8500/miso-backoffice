import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteWorkStore,createPostgresWorkStore} from '../server/work-task-stores.mjs';
import {defaultPayrollSettings,defaultWorkerProfile} from '../shared/payroll-rules.mjs';

// 가명 합성 데이터만 사용한다.
const terms=(t={})=>({wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0,...t});
const row=(r={})=>({id:'a',workerKey:'가명A|1970-01-01',workerName:'가명A',birth:'1970-01-01',contractId:'c1',recipientId:'r1',recipientName:'수급자갑',care:'방문요양',
  fixed:false,hours:54,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms:terms(),...r});
const insured={...defaultWorkerProfile(),insured:{pension:true,health:true,employment:true}};

const profile=(store,current,key='가명A|1970-01-01',p=insured)=>store.savePayrollProfile(key,{version:0,profile:p},current);

function setup(mode){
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
  return {db,store,current:{me:{id:'actor'}}};
}

for(const mode of ['sqlite','postgres-adapter']){
  test(`${mode}: legacy payload is preserved and month opens as draft`,async()=>{
    const {db,store,current}=setup(mode);try{
      db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-10',3,JSON.stringify({entries:[],workRows:[{id:'w'}],reviews:[]}),'old','2026-10-31T00:00:00.000Z');
      let d=await store.payrollMonth('2026-10');
      assert.equal(d.status,'draft');assert.equal(d.version,3);assert.deepEqual(d.rows,[]);assert.equal(d.legacy.workRows[0].id,'w');
      d=await store.savePayrollMonth('2026-10',{version:3,rows:[row()],overrides:{}},current);
      assert.equal(d.version,4);assert.equal(d.rows.length,1);assert.equal(d.legacy.workRows[0].id,'w');
      const {workerKey,recipientId,care,hours}=d.rows[0];
      assert.deepEqual(await store.payrollPreviousHours('2026-10'),{rows:[{workerKey,recipientId,care,hours}]});
      await assert.rejects(store.savePayrollMonth('2026-10',{version:4,rows:[row(),row({id:'b',contractId:'missing',recipientId:'r2'})],overrides:{}},current),{status:400});
      assert.equal((await store.payrollMonth('2026-10')).version,4);
      d=await store.payrollMonth('2026-10');assert.equal(d.legacy.workRows[0].id,'w');assert.equal(d.rows[0].hours,54);
      db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-09',1,JSON.stringify([{contractId:'c1'}]),'old','2026-09-30T00:00:00.000Z');
      d=await store.payrollMonth('2026-09');assert.equal(d.status,'draft');assert.equal(d.legacy[0].contractId,'c1');
      d=await store.payrollMonth('2026-08');assert.equal(d.version,0);assert.equal(d.status,'draft');assert.equal(d.legacy,null);assert.equal(d.snapshot,null);
      // 명세서의 기관명: 본인부담금 화면의 기관 공통정보(가장 최근 달)
      assert.deepEqual(d.institution,{name:''});
      db.prepare('INSERT INTO copay_months VALUES(?,?,?,?,?)').run('2026-10',1,JSON.stringify({meta:{provider:'가명재가센터'},rows:[]}),'a','2026-11-01T00:00:00.000Z');
      assert.deepEqual((await store.payrollMonth('2026-08')).institution,{name:'가명재가센터'});
    }finally{db.close();}
  });

  test(`${mode}: confirm recomputes on the server and locks the month`,async()=>{
    const {db,store,current}=setup(mode);try{
      await store.savePayrollSettings(2026,{version:0,settings:defaultPayrollSettings(2026)},current);
      await store.savePayrollProfile('가명A|1970-01-01',{version:0,profile:insured},current);
      let d=await store.savePayrollMonth('2026-11',{version:0,rows:[row()],overrides:{}},current);
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      assert.equal(d.status,'confirmed');assert.equal(d.snapshot.lines[0].net,633810);assert.equal(d.snapshot.settings.year,2026);
      assert.equal(d.snapshot.confirmedBy,'actor');assert.ok(d.snapshot.confirmedAt);
      assert.deepEqual(d.snapshot.profiles,{'가명A|1970-01-01':insured});assert.deepEqual(d.snapshot.copays,{});
      await assert.rejects(store.savePayrollMonth('2026-11',{version:d.version,rows:[row({hours:60})],overrides:{}},current),e=>e.status===409);
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===409);
      const s=await store.payrollSettings(2026);
      await store.savePayrollSettings(2026,{version:s.version,settings:{...s.settings,pension:0.05}},current);
      assert.equal((await store.payrollSettings(2026)).settings.pension,0.05);
      d=await store.payrollMonth('2026-11');
      assert.equal(d.snapshot.lines[0].deductions.pension,33340);assert.equal(d.snapshot.settings.pension,0.0475);
    }finally{db.close();}
  });

  test(`${mode}: rows saved without vehicleMonthly get 0, given values are kept`,async()=>{
    const {db,store,current}=setup(mode);try{
      const old=terms();delete old.vehicleMonthly;
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row({terms:old}),row({id:'b',recipientId:'r2',terms:terms({vehicleMonthly:200000})})],overrides:{}},current);
      assert.deepEqual(d.rows.map(r=>r.terms.vehicleMonthly),[0,200000]);
      await assert.rejects(store.savePayrollMonth('2026-11',{version:d.version,rows:[row({terms:terms({vehicleMonthly:-1})})],overrides:{}},current),e=>e.status===400);
    }finally{db.close();}
  });

  test(`${mode}: day adjustments are validated, stored with actor, and locked with the month`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);
      const day=(hours,reason='가명 사유')=>({hours,reason});
      const save=(version,dayAdjust,rows=[row()])=>store.savePayrollMonth('2026-11',{version,rows,overrides:{},dayAdjust},current);
      let d=await save(0,{a:{'2026-11-03':day(2.5),'2026-11-04':day(3)}},[row({hours:5.5})]);
      assert.equal(d.dayAdjust.a['2026-11-03'].hours,2.5);assert.equal(d.dayAdjust.a['2026-11-03'].by,'actor');assert.ok(d.dayAdjust.a['2026-11-03'].at);
      const first=d.dayAdjust.a['2026-11-03'];
      d=await save(d.version,{a:{'2026-11-03':{...day(2.5),by:'forged',at:'x'},'2026-11-04':day(2)}},[row({hours:4.5})]);
      assert.deepEqual(d.dayAdjust.a['2026-11-03'],first);assert.equal(d.dayAdjust.a['2026-11-04'].hours,2);
      for(const bad of [{a:{'2026-11-03':day(2,'')}},{a:{'2026-11-03':day(2,'  ')}},{a:{'2026-11-03':day(2,'가'.repeat(201))}},
        {a:{'2026-11-03':day(2.25)}},{a:{'2026-11-03':day(25)}},{a:{'2026-11-03':day(-1)}},{a:{'2026-10-03':day(2)}},{a:{'2026-11-31':day(2)}},{zz:{'2026-11-03':day(2)}}])
        await assert.rejects(save(d.version,bad),e=>e.status===400);
      // 필드를 보내지 않으면 기존 조정이 남고, 행이 빠지면 그 행의 조정도 빠진다.
      d=await store.savePayrollMonth('2026-11',{version:d.version,rows:[row()],overrides:{}},current);
      assert.equal(Object.keys(d.dayAdjust.a).length,2);
      d=await store.savePayrollMonth('2026-11',{version:d.version,rows:[row({id:'b',recipientId:'r2'})],overrides:{}},current);
      assert.deepEqual(d.dayAdjust,{});
      d=await save(d.version,{a:{'2026-11-03':day(3)}});
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      await assert.rejects(save(d.version,{a:{'2026-11-03':day(1)}}),e=>e.status===409);
      assert.equal((await store.payrollMonth('2026-11')).dayAdjust.a['2026-11-03'].hours,3);
      await store.savePayrollMonth('2026-12',{version:0,rows:[row()],overrides:{}},current);
      const raw=JSON.parse(db.prepare('SELECT payload FROM payroll_months WHERE month=?').get('2026-12').payload);
      db.prepare('UPDATE payroll_months SET payload=? WHERE month=?').run(JSON.stringify({...raw,status:'imported'}),'2026-12');
      await assert.rejects(store.savePayrollMonth('2026-12',{version:1,rows:[row()],overrides:{},dayAdjust:{a:{'2026-12-03':day(1)}}},current),e=>e.status===409);
    }finally{db.close();}
  });

  test(`${mode}: day adjustments must fit the month hours and keep the base`,async()=>{
    const {db,store,current}=setup(mode);try{
      const day=hours=>({hours,reason:'가명 사유'});
      const save=(version,rows,dayAdjust,dayAdjustBase)=>store.savePayrollMonth('2026-11',{version,rows,overrides:{},dayAdjust,dayAdjustBase},current);
      const adj={a:{'2026-11-03':day(3),'2026-11-04':day(2)}};
      await assert.rejects(save(0,[row({hours:4.5})],adj),e=>e.status===400&&/월 시간/.test(e.message));
      await assert.rejects(save(0,[row({hours:null})],adj),e=>e.status===400);
      await assert.rejects(save(0,[row({fixed:true,hours:null})],{a:{'2026-11-03':day(1)}}),e=>e.status===400);
      let d=await save(0,[row({hours:7})],adj,{a:2,zz:5});
      assert.deepEqual(d.dayAdjustBase,{a:2});
      d=await save(d.version,[row({hours:7})],adj);
      assert.deepEqual(d.dayAdjustBase,{a:2},'omitted base is kept');
      d=await save(d.version,[row({hours:7})],{},{a:2});
      assert.deepEqual(d.dayAdjustBase,{});
      await assert.rejects(save(d.version,[row({hours:7})],adj,{a:2.25}),e=>e.status===400);
    }finally{db.close();}
  });

  test(`${mode}: confirm is refused while any line has issues`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);await profile(store,current,'가명B|1980-02-02');
      let d=await store.savePayrollMonth('2026-11',{version:0,rows:[row(),row({id:'b',workerKey:'가명B|1980-02-02',workerName:'가명B',terms:null})],overrides:{}},current);
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===400&&/확인 필요 1명/.test(e.message));
      d=await store.payrollMonth('2026-11');assert.equal(d.status,'draft');assert.equal(d.snapshot,null);assert.deepEqual(d.history,[]);
      const empty=await store.savePayrollMonth('2026-12',{version:0,rows:[],overrides:{}},current);
      await assert.rejects(store.confirmPayrollMonth('2026-12',{version:empty.version},current),e=>e.status===400);
    }finally{db.close();}
  });

  test(`${mode}: copay of the same service month is deducted for family rows`,async()=>{
    const {db,store,current}=setup(mode);try{
      db.prepare('INSERT INTO copay_months VALUES(?,?,?,?,?)').run('2026-11',1,JSON.stringify({rows:[{recipientId:'r2',copay:100000},{recipientId:'r2',copay:58650},{recipientId:null,copay:9999}]}),'a','2026-12-01T00:00:00.000Z');
      db.prepare('INSERT INTO copay_months VALUES(?,?,?,?,?)').run('2026-10',1,JSON.stringify({rows:[{recipientId:'r2',copay:111110}]}),'a','2026-11-01T00:00:00.000Z');
      await profile(store,current,'가명A|1970-01-01',defaultWorkerProfile());
      let d=await store.savePayrollMonth('2026-11',{version:0,rows:[row({recipientId:'r2',care:'가족요양'})],overrides:{}},current);
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      assert.equal(d.snapshot.lines[0].copay,158650);assert.deepEqual(d.snapshot.copays,{r2:158650});
    }finally{db.close();}
  });

  test(`${mode}: reopen needs a reason and records history`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);
      let d=await store.savePayrollMonth('2026-11',{version:0,rows:[row()],overrides:{}},current);
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      const confirmed=d.snapshot;
      await assert.rejects(store.reopenPayrollMonth('2026-11',{version:d.version,reason:'  '},current),e=>e.status===400);
      await assert.rejects(store.reopenPayrollMonth('2026-11',{version:d.version,reason:'가'.repeat(501)},current),e=>e.status===400);
      d=await store.reopenPayrollMonth('2026-11',{version:d.version,reason:'시간 정정'},current);
      assert.equal(d.status,'draft');assert.equal(d.snapshot,null);
      assert.deepEqual(d.history.map(h=>h.action),['confirm','reopen']);assert.equal(d.history[1].reason,'시간 정정');assert.equal(d.history[1].by,'actor');
      assert.deepEqual(d.history[1].previousSnapshot,confirmed);
      await assert.rejects(store.reopenPayrollMonth('2026-11',{version:d.version,reason:'다시'},current),e=>e.status===409);
      d=await store.savePayrollMonth('2026-11',{version:d.version,rows:[row({hours:60})],overrides:{}},current);
      assert.equal(d.rows[0].hours,60);assert.equal(d.history.length,2);
    }finally{db.close();}
  });

  test(`${mode}: settings and profiles use versions`,async()=>{
    const {db,store,current}=setup(mode);try{
      let s=await store.payrollSettings(2027);assert.equal(s.version,0);assert.deepEqual(s.settings,defaultPayrollSettings(2027));
      s=await store.savePayrollSettings(2027,{version:0,settings:s.settings},current);assert.equal(s.version,1);
      await assert.rejects(store.savePayrollSettings(2027,{version:0,settings:s.settings},current),e=>e.status===409);
      await assert.rejects(store.savePayrollSettings(2027,{version:1,settings:{...s.settings,pension:1.5}},current),e=>e.status===400);
      await assert.rejects(store.savePayrollSettings(2027,{version:1,settings:{...s.settings,minimumWage:10320.5}},current),e=>e.status===400);
      await assert.rejects(store.savePayrollSettings(2027,{version:1,settings:{...s.settings,taxTable:[{from:800,to:790,amounts:[1]}]}},current),e=>e.status===400);
      await assert.rejects(store.savePayrollSettings(2027,{version:1,settings:{...s.settings,taxTable:[{from:800,to:810,amounts:[1]},{from:770,to:780,amounts:[1]}]}},current),e=>e.status===400);
      s=await store.savePayrollSettings(2027,{version:1,settings:{...s.settings,taxTable:[{from:770,to:780,amounts:[1000,0]},{from:780,to:790,amounts:[1100,0]}]}},current);
      assert.equal(s.version,2);assert.equal(s.settings.taxTable.length,2);
      let p=await store.savePayrollProfile('가명A|1970-01-01',{version:0,profile:insured},current);assert.equal(p.version,1);
      await assert.rejects(store.savePayrollProfile('가명A|1970-01-01',{version:0,profile:insured},current),e=>e.status===409);
      await assert.rejects(store.savePayrollProfile('가명A|1970-01-01',{version:1,profile:{...insured,dependents:-1}},current),e=>e.status===400);
      p=await store.savePayrollProfile('가명A|1970-01-01',{version:1,profile:{...insured,dependents:2,severe:{r1:10000}}},current);
      const all=await store.payrollProfiles();
      assert.equal(all.profiles['가명A|1970-01-01'].version,2);assert.equal(all.profiles['가명A|1970-01-01'].profile.dependents,2);
    }finally{db.close();}
  });

  test(`${mode}: duplicate worker/recipient/care rows and bad hours are rejected`,async()=>{
    const {db,store,current}=setup(mode);try{
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row()],overrides:{}},current);
      for(const rows of [[row(),row({id:'b'})],[row({hours:10.3})],[row({hours:745})],[row({hours:-1})],[row({holidayHours:0.25})],[row({vehicleTrips:-1})],[row({contractId:'missing'})],[row(),row()]]){
        await assert.rejects(store.savePayrollMonth('2026-11',{version:d.version,rows,overrides:{}},current),e=>e.status===400);
      }
      await assert.rejects(store.savePayrollMonth('2026-11',{version:d.version,rows:[row()],overrides:{'가명A|1970-01-01':{'items.unknown':1}}},current),e=>e.status===400);
      await assert.rejects(store.savePayrollMonth('2026-11',{version:0,rows:[row()],overrides:{}},current),e=>e.status===409);
      assert.equal((await store.payrollMonth('2026-11')).rows.length,1);
      const ok=await store.savePayrollMonth('2026-11',{version:d.version,rows:[row({hours:null,fixed:true}),row({id:'b',care:'가족요양'})],overrides:{'가명A|1970-01-01':{'deductions.pension':0}}},current);
      assert.equal(ok.rows.length,2);assert.equal(ok.overrides['가명A|1970-01-01']['deductions.pension'],0);
    }finally{db.close();}
  });

  test(`${mode}: imported months cannot be reopened`,async()=>{
    const {db,store,current}=setup(mode);try{
      const snapshot={settings:defaultPayrollSettings(2026),lines:[{workerKey:'가명A|1970-01-01',net:500000}],confirmedAt:'2026-11-10T00:00:00.000Z',confirmedBy:'import'};
      db.prepare('INSERT INTO payroll_months VALUES(?,?,?,?,?)').run('2026-10',1,JSON.stringify({schema:2,status:'imported',rows:[],overrides:{},snapshot,corrections:[],history:[{at:'2026-11-10T00:00:00.000Z',by:'actor',action:'import'}],legacy:null}),'actor','2026-11-10T00:00:00.000Z');
      await assert.rejects(store.reopenPayrollMonth('2026-10',{version:1,reason:'정정'},current),e=>e.status===409&&e.message==='가져온 지난 급여는 확정 해제할 수 없습니다.');
      const d=await store.payrollMonth('2026-10');assert.equal(d.status,'imported');assert.deepEqual(d.snapshot,snapshot);
    }finally{db.close();}
  });

  test(`${mode}: confirm needs a saved profile for every worker`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row(),row({id:'b',workerKey:'가명B|1980-02-02',workerName:'가명B'})],overrides:{}},current);
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===400&&e.message.includes('근로자 급여 정보 미입력 1명'));
      assert.equal((await store.payrollMonth('2026-11')).status,'draft');
    }finally{db.close();}
  });

  test(`${mode}: a family recipient linked to two workers blocks confirm`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);await profile(store,current,'가명B|1980-02-02');
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row({recipientId:'r2',care:'가족요양'}),row({id:'b',workerKey:'가명B|1980-02-02',workerName:'가명B',recipientId:'r2',care:'가족요양'})],overrides:{}},current);
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===400&&e.message.includes('확인 필요')&&e.message.includes('1명'));
      assert.equal((await store.payrollMonth('2026-11')).status,'draft');
    }finally{db.close();}
  });

  test(`${mode}: profile key is trimmed like row workerKey`,async()=>{
    const {db,store,current}=setup(mode);try{
      await store.savePayrollProfile('  가명A|1970-01-01  ',{version:0,profile:insured},current);
      assert.deepEqual(Object.keys((await store.payrollProfiles()).profiles),['가명A|1970-01-01']);
      await assert.rejects(store.savePayrollProfile('가명A|1970-01-01',{version:0,profile:insured},current),e=>e.status===409);
      await assert.rejects(store.savePayrollProfile('   ',{version:0,profile:insured},current),e=>e.status===400);
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row({workerKey:' 가명A|1970-01-01 '})],overrides:{}},current);
      assert.equal((await store.confirmPayrollMonth('2026-11',{version:d.version},current)).snapshot.lines[0].net,633810);
    }finally{db.close();}
  });

  test(`${mode}: family recipient without a copay row in that month blocks confirm`,async()=>{
    const {db,store,current}=setup(mode);try{
      await profile(store,current);
      let d=await store.savePayrollMonth('2026-11',{version:0,rows:[row({recipientId:'r2',care:'가족요양'})],overrides:{}},current);
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===400&&e.message.includes('확인 필요 1명'));
      // 연결되지 않은 본인부담금 행(recipientId 없음)은 키가 되지 않는다.
      db.prepare('INSERT INTO copay_months VALUES(?,?,?,?,?)').run('2026-11',1,JSON.stringify({rows:[{recipientId:null,copay:5000}]}),'a','2026-12-01T00:00:00.000Z');
      await assert.rejects(store.confirmPayrollMonth('2026-11',{version:d.version},current),e=>e.status===400&&e.message.includes('확인 필요 1명'));
      assert.equal((await store.payrollMonth('2026-11')).status,'draft');
      db.prepare('UPDATE copay_months SET payload=? WHERE month=?').run(JSON.stringify({rows:[{recipientId:'r2',copay:0}]}),'2026-11');
      d=await store.confirmPayrollMonth('2026-11',{version:d.version},current);
      assert.equal(d.status,'confirmed');assert.deepEqual(d.snapshot.copays,{r2:0});
    }finally{db.close();}
  });

  test(`${mode}: saving rows does not read resident registration numbers`,async()=>{
    const {db,store,current}=setup(mode);try{
      db.exec('ALTER TABLE employment_contracts DROP COLUMN resident_registration_number');
      const d=await store.savePayrollMonth('2026-11',{version:0,rows:[row()],overrides:{}},current);
      assert.equal(d.rows.length,1);
    }finally{db.close();}
  });
}
