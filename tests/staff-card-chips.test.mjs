import test from 'node:test';
import assert from 'node:assert/strict';
import {staffChips} from '../src/lib/staff-card.ts';

const s=(o={})=>({phone:'010',status:'재직',trainingMissing:0,trainingDue:'2026-12-31',healthCheck:'done',insurance:'done',...o});
const view=c=>c.map(x=>`${x.tone}:${x.label}`);
test('all good: status, training done, health done, no insurance chip', () => {
  assert.deepEqual(view(staffChips(s())),['todo:재직','done:교육 이수','done:건강검진 제출']);
});
test('missing training is late with a count', () => {
  assert.ok(view(staffChips(s({trainingMissing:2}))).includes('late:교육 미이수 2'));
});
test('health missing is warn; unknown has no chip', () => {
  assert.ok(view(staffChips(s({healthCheck:'missing'}))).includes('warn:건강검진 미제출'));
  assert.ok(!view(staffChips(s({healthCheck:'unknown'}))).some(x=>x.includes('건강검진')));
});
test('no training data for the year shows no training chip; no status shows 재직 상태 없음', () => {
  const v=view(staffChips(s({trainingDue:null,status:''})));
  assert.ok(!v.some(x=>x.includes('교육')));
  assert.ok(v.includes('warn:재직 상태 없음'));
});
