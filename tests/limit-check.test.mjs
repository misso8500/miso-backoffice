import test from 'node:test';
import assert from 'node:assert/strict';
import {planAmount,limitStatus,isVisitCare} from '../shared/limit-check.mjs';
import {resolveRates} from '../shared/care-rates.mjs';

const days=(n,start='09:00',end='12:00',kind='방문')=>Array.from({length:n},(_,i)=>({date:`2026-03-${String(i+1).padStart(2,'0')}`,start,end,worker:'김',kind}));
const r26=resolveRates(2026),r27=resolveRates(2027);

test('2026 3등급 180분 22회는 1,254,440원으로 한도 이하다',()=>{
  const s=limitStatus({grade:'3등급',entries:days(22),year:2026,rates:r26});
  assert.equal(s.amount,1254440);assert.equal(s.limit,1528200);assert.equal(s.over,false);
  assert.ok(s.notes.includes('가산 제외 추정치'));
});
test('한도 경계: 26회는 이하, 27회는 초과',()=>{
  // 57,020×26=1,482,520 ≤ 1,528,200 ; ×27=1,539,540 > 한도
  assert.equal(limitStatus({grade:'3등급',entries:days(26),year:2026,rates:r26}).over,false);
  assert.equal(limitStatus({grade:'3등급',entries:days(27),year:2026,rates:r26}).over,true);
  const exact={...r26,limits:{...r26.limits,'3등급':57020*23}};
  assert.equal(limitStatus({grade:'3등급',entries:days(23),year:2026,rates:exact}).over,false);
});
test('구간은 이하 중 가장 큰 구간, 30분 미만은 제외',()=>{
  const p=planAmount([...days(1,'09:00','12:20'),...days(1,'09:00','09:29'),...days(1,'09:00','14:00')].map((e,i)=>({...e,date:`2026-03-0${i+1}`})),r26);
  assert.deepEqual(p,{amount:57020+70080,visits:2,under30:1,invalid:0,family:0,unknownBands:[]});
  const s=limitStatus({grade:'1등급',entries:days(1,'09:00','09:20'),year:2026,rates:r26});
  assert.ok(s.notes.includes('30분 미만 1회 제외'));assert.equal(s.amount,0);
});
test('방문요양이 아닌 항목은 빼고 빈 구분은 방문요양으로 본다',()=>{
  assert.equal(isVisitCare('방문'),true);assert.equal(isVisitCare('방문요양'),true);assert.equal(isVisitCare(''),true);
  assert.equal(isVisitCare('가족'),true);assert.equal(isVisitCare('방문목욕'),false);assert.equal(isVisitCare('방문간호'),false);
  assert.deepEqual(planAmount(days(3,'09:00','12:00','가족'),r26),{amount:57020*3,visits:3,under30:0,invalid:0,family:3,unknownBands:[]});
});
test('등급 없음은 막지 않고 한도 확인 불가로 표시',()=>{
  const s=limitStatus({grade:'',entries:days(30),year:2026,rates:r26});
  assert.equal(s.limit,null);assert.equal(s.over,null);assert.equal(s.ratio,null);
  assert.ok(s.notes.includes('등급 미등록 · 한도 확인 불가'));
});
test('2027 미확인 구간은 금액을 확정하지 않는다',()=>{
  const s=limitStatus({grade:'3등급',entries:days(5,'09:00','10:00'),year:2027,rates:r27});
  assert.equal(s.amount,null);assert.equal(s.over,null);assert.ok(s.notes.includes('2027 수가표 확인 필요'));
  assert.deepEqual(planAmount(days(5,'09:00','10:00'),r27).unknownBands,[60]);
  const ok=limitStatus({grade:'3등급',entries:days(2),year:2027,rates:r27});
  assert.equal(ok.amount,59190*2);assert.ok(ok.notes.includes('2027 수가표 확인 필요'));
});

test('잘못된 시간은 따로 표시하고 가족요양은 같은 구간 수가로 더한다',()=>{
  const s=limitStatus({grade:'3등급',entries:[...days(1,'12:00','09:00'),...days(1,'aa','09:00').map(e=>({...e,date:'2026-03-02'})),...days(1,'09:00','24:00').map(e=>({...e,date:'2026-03-03'})),...days(1,'09:60','12:00').map(e=>({...e,date:'2026-03-04'})),...days(2,'09:00','12:00','가족').map((e,i)=>({...e,date:`2026-03-1${i}`}))],year:2026,rates:r26});
  assert.ok(s.notes.includes('시간 확인 필요 4회'));assert.ok(s.notes.includes('가족요양 2회 포함'));
  assert.ok(!s.notes.some(n=>n.startsWith('30분 미만')));assert.equal(s.amount,57020*2);
});
test('미확인 구간이 있어도 아는 부분만으로 넘으면 초과, 최소 금액을 보인다',async()=>{
  const {limitChip}=await import('../src/lib/limit-chip.ts');
  const entries=[...days(27),...days(1,'09:00','10:00').map(e=>({...e,date:'2026-03-28'}))];
  const s=limitStatus({grade:'3등급',entries,year:2027,rates:r27});
  assert.equal(s.over,true);assert.equal(s.amount,null);assert.equal(s.partialAmount,59190*27);
  const chip=limitChip(s);
  assert.equal(chip.tone,'late');assert.equal(chip.label,'한도 초과 예상');assert.match(chip.title,/최소 1,598,130원/);
});
test('칩 tone과 문구',async()=>{
  const {limitChip}=await import('../src/lib/limit-chip.ts');
  const of=(n,grade='3등급')=>limitChip(limitStatus({grade,entries:days(n),year:2026,rates:r26}));
  assert.deepEqual([of(27).tone,of(27).label],['late','한도 초과 예상']);
  assert.deepEqual([of(25).tone,of(25).label],['warn','한도 93%']);
  assert.equal(of(10),null);
  assert.deepEqual([of(10,'').tone,of(10,'').label],['warn','한도 확인 필요']);
  assert.match(of(10,'').title,/등급 미등록/);
});
