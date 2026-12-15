import test from 'node:test'; import assert from 'node:assert/strict';
import {defaultPayrollSettings,floor10,incomeTax,payRow,workerLedger,defaultWorkerProfile} from '../shared/payroll-rules.mjs';
const s=defaultPayrollSettings(2026);
const terms=(t={})=>({wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0,...t});
const row=(r={})=>({id:'a',workerKey:'k',workerName:'가명',birth:'1970-01-01',contractId:'c',recipientId:'r1',recipientName:'수급자',care:'방문',fixed:false,hours:54,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms:terms(),...r});
const insured={...defaultWorkerProfile(),insured:{pension:true,health:true,employment:true}};

test('hourly row splits contract total into base, annual leave, weekly holiday',()=>{
  const p=payRow(row(),defaultWorkerProfile(),s);
  assert.deepEqual([p.base,p.annualLeave,p.weeklyHoliday,p.weeklyHolidayHours],[557280,34182,110538,2.7]);
});
test('half hours round per item but contract total stays exact',()=>{
  const p=payRow(row({hours:38.5,terms:terms({wage:14000})}),defaultWorkerProfile(),s);
  assert.equal(p.base+p.annualLeave+p.weeklyHoliday,539000);
});
test('monthly contract uses base hours and includes taxable extra',()=>{
  const p=payRow(row({fixed:true,hours:null,terms:terms({wage:2156880,taxableExtra:200000})}),defaultWorkerProfile(),s);
  assert.deepEqual([p.base,p.annualLeave,p.weeklyHoliday],[1651200,101280,604400]);
});
test('holiday and labor day hours add premiums only',()=>{
  const p=payRow(row({hours:62,holidayHours:4,laborDayHours:2}),defaultWorkerProfile(),s);
  assert.equal(p.holiday,20640); assert.equal(p.laborDay,20640);
  assert.equal(p.base+p.annualLeave+p.weeklyHoliday,806000);
});
test('non-taxable prorated when not full attendance',()=>{
  const p=payRow(row({fullAttendance:false,expectedVisits:20,visits:17,terms:terms({meal:30000,travel:20000})}),defaultWorkerProfile(),s);
  assert.equal(p.meal,25500); assert.equal(p.otherNonTaxable,17000);
});
test('severe and longevity follow worker profile',()=>{
  const prof={...defaultWorkerProfile(),longevity:true,severe:{r1:10000}};
  const p=payRow(row({visits:15,longevityRatio:1}),prof,s);
  assert.equal(p.severe,150000); assert.equal(p.longevity,50000);
});
test('worker ledger: 2026 rates, floor10 per deduction, severance',()=>{
  const l=workerLedger([row()],insured,s,{},{});
  assert.deepEqual(l.deductions,{incomeTax:0,localTax:0,pension:33340,health:25230,care:3310,employment:6310});
  assert.equal(l.net,633810); assert.equal(l.severance,0);
  assert.equal(workerLedger([row({hours:62})],insured,s,{},{}).severance,floor10(806000/12));
});
test('income tax uses taxable pay, not gross',()=>{
  const table=[{from:2400,to:2410,amounts:[37840,24410]},{from:2760,to:2770,amounts:[54240,37840]}];
  assert.equal(incomeTax(2406880,2,table),24410); assert.equal(incomeTax(5000000,1,table),null); assert.equal(incomeTax(700000,1,table),0);
  const l=workerLedger([row({fixed:true,hours:null,terms:terms({wage:2406880,meal:360000})})],{...insured,dependents:2},{...s,taxTable:table},{},{});
  assert.equal(l.taxable,2406880); assert.equal(l.deductions.incomeTax,24410); assert.equal(l.deductions.localTax,2440);
});
test('multi-recipient worker: one deduction set, copay only for family rows',()=>{
  const l=workerLedger([row(),row({id:'b',recipientId:'r2',care:'가족',hours:46.5,terms:terms({wage:20000})})],insured,s,{r1:9999,r2:158650},{});
  assert.equal(l.gross,702000+930000); assert.equal(l.copay,158650); assert.equal(l.recipients.length,2);
});
test('missing terms and missing hours become issues',()=>{
  assert.deepEqual(workerLedger([row({terms:null})],insured,s,{},{}).issues,['계약 확인 필요']);
  assert.deepEqual(workerLedger([row({hours:null})],insured,s,{},{}).issues,['근무시간 미입력']);
});
test('overrides replace values and are listed',()=>{
  const l=workerLedger([row()],insured,s,{},{'deductions.pension':121790});
  assert.equal(l.deductions.pension,121790); assert.deepEqual(l.overridden,['deductions.pension']); assert.equal(l.computed['deductions.pension'],33340);
  assert.equal(workerLedger([row()],{...insured,fixedDeductions:{pension:121790}},s,{},{}).deductions.pension,121790);
});

test('items override cascades into taxable and deductions',()=>{
  const l=workerLedger([row()],insured,s,{},{'items.base':657280});
  assert.equal(l.items.base,657280); assert.equal(l.computed['items.base'],557280);
  assert.equal(l.gross,802000); assert.equal(l.taxable,802000);
  assert.equal(l.deductions.pension,floor10(802000*0.0475));
});
test('health override changes care unless care itself is overridden',()=>{
  const l=workerLedger([row()],insured,s,{},{'deductions.health':50000});
  assert.equal(l.deductions.care,floor10(50000*0.1314)); assert.equal(l.computed['deductions.health'],25230);
  const m=workerLedger([row()],insured,s,{},{'deductions.health':50000,'deductions.care':1000});
  assert.equal(m.deductions.care,1000);
  const c=workerLedger([row({recipientId:'r2',care:'가족'})],insured,s,{r2:1000},{'copay':500});
  assert.equal(c.copay,500); assert.equal(c.computed.copay,1000);
});
test('family copay counts each recipient once per worker',()=>{
  const l=workerLedger([row({recipientId:'r2',care:'가족'}),row({id:'b',recipientId:'r2',care:'가족',hours:10})],insured,s,{r2:158650},{});
  assert.equal(l.copay,158650);
});
test('fixed deductions are ignored for items the worker is not insured in',()=>{
  const l=workerLedger([row()],{...defaultWorkerProfile(),fixedDeductions:{pension:121790}},s,{},{});
  assert.equal(l.deductions.pension,0);
});
test('out-of-table income tax becomes an issue',()=>{
  const l=workerLedger([row({hours:100})],insured,s,{},{});
  assert.deepEqual(l.issues,['간이세액표 범위 밖']); assert.equal(l.deductions.incomeTax,0);
});
test('full attendance leaves non-taxable pay unprorated',()=>{
  const p=payRow(row({fullAttendance:true,expectedVisits:20,visits:17,terms:terms({meal:30000,travel:20000})}),defaultWorkerProfile(),s);
  assert.equal(p.meal,30000); assert.equal(p.otherNonTaxable,20000);
});
test('monthly vehicle allowance is paid as non-taxable vehicle pay',()=>{
  const p=payRow(row({fixed:true,hours:null,vehicleTrips:3,terms:terms({wage:2156880,vehicleMonthly:200000,vehiclePerVisit:1000})}),defaultWorkerProfile(),s);
  assert.equal(p.vehicle,203000);
  const l=workerLedger([row({fixed:true,hours:null,terms:terms({wage:2156880,vehicleMonthly:200000})})],defaultWorkerProfile(),s,{},{});
  assert.equal(l.items.vehicle,200000);
  assert.equal(l.nonTaxable,200000);
  assert.equal(l.taxable,l.gross-200000);
  const old=terms(); delete old.vehicleMonthly;
  assert.equal(payRow(row({terms:old}),defaultWorkerProfile(),s).vehicle,0);
});
test('fixed (monthly) rows count base hours in ledger hours',()=>{
  const l=workerLedger([row({fixed:true,hours:null,terms:terms({wage:2156880})})],insured,s,{},{});
  assert.equal(l.hours,160);
  assert.equal(workerLedger([row({fixed:true,hours:null,terms:terms({wage:2156880})}),row({id:'b',recipientId:'r2',hours:10.5})],insured,s,{},{}).hours,170.5);
});
test('family recipient without a copay entry is an issue unless copay is overridden',()=>{
  const fam=row({recipientId:'r2',care:'가족요양'});
  assert.ok(workerLedger([fam],insured,s,{},{}).issues.includes('본인부담금 없음'));
  assert.ok(workerLedger([fam],insured,s,undefined,{}).issues.includes('본인부담금 없음'));
  assert.ok(workerLedger([row({recipientId:null,care:'가족요양'})],insured,s,{},{}).issues.includes('본인부담금 없음'));
  assert.ok(!workerLedger([fam],insured,s,{r2:0},{}).issues.includes('본인부담금 없음'));
  assert.ok(!workerLedger([fam],insured,s,{},{copay:0}).issues.includes('본인부담금 없음'));
  assert.deepEqual(workerLedger([row()],insured,s,{},{}).issues,[]);
});
test('negative net pay is an issue',()=>{
  const l=workerLedger([row({recipientId:'r2',care:'가족요양'})],insured,s,{r2:900000},{});
  assert.ok(l.net<0); assert.ok(l.issues.includes('실지급액 음수'));
  assert.ok(!workerLedger([row()],insured,s,{},{}).issues.includes('실지급액 음수'));
});
