import test from 'node:test';
import assert from 'node:assert/strict';
import {dayTotals,applyDayAdjust,dayEvidence,adjustTone} from '../shared/payroll-days.mjs';

const adj=(hours)=>({hours,reason:'가명 사유',by:'u',at:'2026-10-01T00:00:00.000Z'});
const dayAdjust={a:{'2026-10-01':adj(3),'2026-10-02':adj(2.5)}};

test('dayTotals sums adjusted days only',()=>{
  assert.equal(dayTotals(dayAdjust,'a'),5.5);
  assert.equal(dayTotals(dayAdjust,'b'),0);
  assert.equal(dayTotals(undefined,'a'),0);
});
test('applyDayAdjust recomputes only rows with adjustments',()=>{
  const rows=[{id:'a',hours:99},{id:'b',hours:12}];
  const out=applyDayAdjust(rows,dayAdjust);
  assert.deepEqual(out.map(r=>r.hours),[5.5,12]);
  assert.equal(out[1],rows[1]);
  assert.equal(rows[0].hours,99);
});
test('applyDayAdjust counts transfer hours on days without an adjustment',()=>{
  const base={a:{'2026-10-01':1,'2026-10-03':2,'2026-10-04':1.5}};
  assert.equal(applyDayAdjust([{id:'a',hours:null}],dayAdjust,base)[0].hours,3+2.5+2+1.5);
});
test('dayEvidence totals minutes and lists visits',()=>{
  const ev={a:{'2026-10-01':[{minutes:90},{minutes:60,flag:'x'}]}};
  assert.deepEqual(dayEvidence(ev,'a','2026-10-01').transferMinutes,150);
  assert.equal(dayEvidence(ev,'a','2026-10-01').visits.length,2);
  assert.deepEqual(dayEvidence(ev,'a','2026-10-02'),{transferMinutes:0,visits:[]});
  assert.equal(dayEvidence(undefined,'a','x').transferMinutes,0);
});
test('adjustTone warns when transfer differs from paid',()=>{
  assert.equal(adjustTone(3,3),'done');
  assert.equal(adjustTone(3,2.5),'warn');
  assert.equal(adjustTone(0,2),'warn');
  assert.equal(adjustTone(3,null),'done');
  assert.equal(adjustTone(0,null),null);
});
