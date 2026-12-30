import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeManagerVisits,judgeManagerVisits,managerVisitKey,cleanManagerCell} from '../shared/manager-rfid.mjs';

// Fictional people only.
const v=(o={})=>({manager:'관리자1',name:'가',number:'L0000000001',worker:'직원1',service:'요양',minutes:22,date:'2000-02-01',start:'10:30',end:'10:52',...o});
const person=(o={})=>({id:'a',name:'가',careNumber:'L0000000001',schedule:[{date:'2000-02-01',start:'09:00',end:'12:00',worker:'직원1',kind:'방문요양'}],...o});

test('cleanManagerCell turns portal cells into plain values',()=>{
  assert.equal(cleanManagerCell('2000.02.01\n\n10:34','time'),'2000-02-01 10:34');
  assert.equal(cleanManagerCell('홍길동\n\n(5등급)','name'),'홍길동');
  assert.equal(cleanManagerCell('22분','minutes'),22);
  assert.equal(cleanManagerCell('bad','time'),null);
});

test('normalizeManagerVisits validates, dedupes, sorts and keeps only the stored fields',()=>{
  const rows=normalizeManagerVisits([v({start:'11:00',end:'11:20',phone:'010-0000-0000'}),v(),v()],'2000-02');
  assert.equal(rows.length,2);
  assert.equal(rows[0].start,'10:30');
  assert.deepEqual(Object.keys(rows[0]).sort(),['date','end','manager','minutes','name','number','service','start','worker']);
  assert.throws(()=>normalizeManagerVisits([v({date:'2000-03-01'})],'2000-02'),/조회 월/);
  assert.throws(()=>normalizeManagerVisits([v({number:'X1'})],'2000-02'),/2행/);
  assert.throws(()=>normalizeManagerVisits([v({end:'10:00'})],'2000-02'));
  assert.throws(()=>normalizeManagerVisits([],'2000-02'));
});

test('a visit fully inside a calendar slot of the same worker passes',()=>{
  const {visits}=judgeManagerVisits([v()],[person()],new Map());
  assert.equal(visits[0].result,'ok');
  assert.deepEqual(visits[0].plans,[{start:'09:00',end:'12:00',worker:'직원1'}]);
});

test('touching the slot edges still counts as inside',()=>{
  const {visits}=judgeManagerVisits([v({start:'09:00',end:'12:00'})],[person()],new Map());
  assert.equal(visits[0].result,'ok');
});

test('starting before or ending after the slot is outside the calendar',()=>{
  const {visits}=judgeManagerVisits([v({start:'08:50',end:'09:10'}),v({start:'11:50',end:'12:10'})],[person()],new Map());
  assert.deepEqual(visits.map(x=>x.result),['outside','outside']);
});

test('inside the time but a different caregiver is a worker mismatch',()=>{
  const {visits}=judgeManagerVisits([v({worker:'직원2'})],[person()],new Map());
  assert.equal(visits[0].result,'worker');
});

test('a slot listing several workers matches any one of them',()=>{
  const p=person({schedule:[{date:'2000-02-01',start:'09:00',end:'12:00',worker:'직원3,직원1',kind:'방문요양'}]});
  assert.equal(judgeManagerVisits([v()],[p],new Map()).visits[0].result,'ok');
});

test('no calendar slot that day is its own result, and unknown recipients too',()=>{
  const {visits}=judgeManagerVisits([v({date:'2000-02-02'}),v({number:'L0000000009',name:'모름'})],[person()],new Map());
  assert.deepEqual(visits.map(x=>x.result),['noCalendar','noCalendar']);
});

test('care numbers with hyphens or spaces still match, and the name is a fallback',()=>{
  assert.equal(judgeManagerVisits([v()],[person({careNumber:'L-00000 00001'})],new Map()).visits[0].result,'ok');
  assert.equal(judgeManagerVisits([v()],[person({careNumber:''})],new Map()).visits[0].result,'ok');
});

test('recipients with a calendar but no manager visit are listed as missing',()=>{
  const b=person({id:'b',name:'나',careNumber:'L0000000002'});
  const c=person({id:'c',name:'다',careNumber:'L0000000003',schedule:[]});
  const {missing}=judgeManagerVisits([v()],[person(),b,c],new Map());
  assert.deepEqual(missing,[{name:'나',careNumber:'L0000000002'}]);
});

test('a reason turns an open problem into reasoned, and counts follow',()=>{
  const bad=v({worker:'직원2'}),out=v({start:'08:00',end:'08:20'});
  const reasons=new Map([[managerVisitKey(bad),{reason:'롱텀에서 수정함',note:'요원 정정'}]]);
  const r=judgeManagerVisits([bad,out,v({start:'10:00',end:'10:20'})],[person()],reasons);
  const byKey=new Map(r.visits.map(x=>[x.key,x]));
  assert.equal(byKey.get(managerVisitKey(bad)).mark,'reason');
  assert.equal(byKey.get(managerVisitKey(bad)).reason,'롱텀에서 수정함');
  assert.equal(byKey.get(managerVisitKey(out)).mark,'open');
  assert.deepEqual(r.counts,{total:3,ok:1,open:1,reasoned:1});
  // Problems sort first, then by date and time.
  assert.equal(r.visits[0].mark,'open');
});

test('managerVisitKey is stable and ignores the manager name',()=>{
  assert.equal(managerVisitKey(v()),managerVisitKey(v({manager:'다른 사람'})));
  assert.notEqual(managerVisitKey(v()),managerVisitKey(v({start:'10:31'})));
});

// Same layout as the portal export (two header rows, line breaks in cells). Fictional values.
const H1=['NO','서비스\n관리자명','서비스관리자\n핸드폰번호','서비스관리자\n서명여부','전송\n구분','수급자명','인정번호','요양요원명','요양요원\n핸드폰번호','급여\n종류','총시간','서비스제공','서비스제공','사용여부','사용여부'];
const H2=[...H1.slice(0,11),'시작시간','종료시간','사용여부','사용여부'];
const R=(o={})=>{const r=['1','관리자1','010-0000-0000','Y','자동전송','가\n\n(5등급)','L0000000001','직원1','01000000000','요양','22분','2000.02.01\n\n10:34','2000.02.01\n\n10:56','사용','저장'];for(const [i,v] of Object.entries(o))r[i]=v;return r;};
test('managerRowsFromTable reads the portal layout and drops phone numbers',async()=>{
  const {managerRowsFromTable}=await import('../shared/manager-rfid.mjs');
  const rows=managerRowsFromTable([H1,H2,R(),R({13:'미사용'}),[]]);
  assert.deepEqual(rows,[{manager:'관리자1',name:'가',number:'L0000000001',worker:'직원1',service:'요양',minutes:22,date:'2000-02-01',start:'10:34',end:'10:56'}]);
  assert.doesNotMatch(JSON.stringify(rows),/010/);
  assert.throws(()=>managerRowsFromTable([['구분','수급자성명'],[]]),/서비스관리자/);
  assert.throws(()=>managerRowsFromTable([H1,H2,R({11:'?'})]),/3행/);
});
