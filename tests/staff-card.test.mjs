import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStaffCard,sameBirth} from '../server/staff-card.mjs';

// Fictional people. 김요양(1966-03-01) has two contracts; another 김요양(1970-07-07) must never mix in.
const profile={id:'p1',name:'김요양',birth:'1966-03-01',phone:'010-0000-1111',status:'재직',reporting:'완료',reportingDate:'2026-01-03',
  documents:[{id:'d1',type:'health',year:'2026',url:'x',pages:1}]};
const base={profile,contractIds:['c1','c2'],today:'2026-12-28',
  training:{year:'2026',items:[{id:'abuse',name:'노인학대 예방'},{id:'privacy',name:'개인정보'}],workers:[
    {key:'profile:p1',name:'김요양',birthDate:'1966-03-01',required:{abuse:true,privacy:true},record:{items:{abuse:{date:'2026-03-02',method:'online'}}}},
    {key:'contract:c9',name:'김요양',birthDate:'1970-07-07',required:{abuse:true,privacy:true},record:{items:{}}}]},
  counseling:[{employeeContractId:'c2',date:'2026-05-10',quarter:2,counselorName:'담당',archived:false},{employeeContractId:'c2',date:'2025-11-01',quarter:4,counselorName:'담당',archived:false},{employeeContractId:'c9',date:'2026-06-01',quarter:2,counselorName:'담당',archived:false}],
  services:[{recipientId:'r1',payload:[{workerId:'c1'}]},{recipientId:'r2',payload:[{workerId:'staff:p1'}]},{recipientId:'r3',payload:[{workerId:'c9'}]}],
  recipientNames:{r1:'가수급',r2:'나수급',r3:'다수급'},
  payroll:[{month:'2026-11',status:'confirmed',snapshot:{lines:[{workerName:'김요양',birth:'660301',net:1500000},{workerName:'김요양',birth:'700707',net:9}]},corrections:[{workerName:'김요양',workerKey:'x'}]},
    {month:'2026-12',status:'draft',snapshot:null,corrections:[]}],
  duties:[{duty:'insuranceAcq',ref:'김요양',done_at:'2026-01-02T00:00:00Z'}]};

test('training: missing items are counted only for this person', () => {
  const c=buildStaffCard(base);
  assert.deepEqual(c.training.missing,['개인정보']);
  assert.equal(c.summary.trainingMissing,1);
  assert.deepEqual(c.training.done,[{item:'노인학대 예방',date:'2026-03-02'}]);
  assert.equal(c.summary.trainingDue,'2026-12-31');
});
test('counseling: this year only, by contract ids', () => {
  const c=buildStaffCard(base);
  assert.deepEqual(c.counseling.thisYear,[{date:'2026-05-10',quarter:2,counselorName:'담당'}]);
  assert.equal(c.counseling.latest,'2026-05-10');
});
test('recipients this month come from contract ids and staff:profile', () => {
  assert.deepEqual(buildStaffCard(base).recipients,['가수급','나수급']);
});
test('payroll: confirmed/imported months only, matched by name and birth', () => {
  const c=buildStaffCard(base);
  assert.deepEqual(c.payroll,[{month:'2026-11',net:1500000,corrections:1}]);
});
test('health check this year is done; an older one is missing; none is unknown', () => {
  assert.equal(buildStaffCard(base).summary.healthCheck,'done');
  assert.equal(buildStaffCard({...base,profile:{...profile,documents:[{id:'d',type:'health',year:'2025'}]}}).summary.healthCheck,'missing');
  assert.equal(buildStaffCard({...base,profile:{...profile,documents:[]}}).summary.healthCheck,'unknown');
  assert.equal(buildStaffCard(base).qualifications.healthCheckYear,'2026');
});
test('insurance: acq done → done; no checks → none', () => {
  assert.equal(buildStaffCard(base).summary.insurance,'done');
  assert.deepEqual(buildStaffCard(base).insurance,{acq:'2026-01-02',loss:null});
  assert.equal(buildStaffCard({...base,duties:[]}).summary.insurance,'none');
});
test('a person with no data at all still gets a card', () => {
  const c=buildStaffCard({profile:{id:'p2',name:'새직원',birth:'',phone:'',status:'',documents:[]},contractIds:[],today:'2026-12-28',training:{year:'2026',items:[],workers:[]},counseling:[],services:[],recipientNames:{},payroll:[],duties:[]});
  assert.equal(c.summary.trainingMissing,0);assert.deepEqual(c.recipients,[]);assert.deepEqual(c.payroll,[]);assert.equal(c.counseling.latest,null);
});
test('the card never carries birth dates or resident numbers', () => {
  assert.doesNotMatch(JSON.stringify(buildStaffCard(base)),/1966|660301|700707/);
});
test('sameBirth compares YYMMDD regardless of format', () => {
  assert.equal(sameBirth('1966-03-01','660301'),true);
  assert.equal(sameBirth('1966-03-01','1970-07-07'),false);
  assert.equal(sameBirth('',''),false);
});
test('corrections are counted by the matched line workerKey, not by name', () => {
  const payroll=[{month:'2026-11',status:'confirmed',snapshot:{lines:[{workerKey:'k-me',workerName:'김요양',birth:'660301',net:100},{workerKey:'k-other',workerName:'김요양',birth:'700707',net:9}]},
    corrections:[{workerKey:'k-other',workerName:'김요양'},{workerKey:'k-me',workerName:'김요양'},{workerKey:'k-other',workerName:'김요양'}]}];
  assert.deepEqual(buildStaffCard({...base,payroll}).payroll,[{month:'2026-11',net:100,corrections:1}]);
});
test('payroll uses the resolved identity when the profile has no birth date', () => {
  const c=buildStaffCard({...base,profile:{...profile,birth:''},identity:{name:'김요양',birth:'1966-03-01'}});
  assert.equal(c.payroll.length,1);
});
test('duty dates that are not strings do not break the card', () => {
  const c=buildStaffCard({...base,duties:[{duty:'insuranceAcq',ref:'김요양',done_at:new Date('2026-01-02T00:00:00Z')}]});
  assert.equal(c.insurance.acq,'2026-01-02');
});
