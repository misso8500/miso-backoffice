import test from 'node:test';
import assert from 'node:assert/strict';
import {contractState,mainCaregiver,areaOf} from '../src/lib/person-card.ts';

test('contractState: active, ending within 30 days, ended, no period', () => {
  assert.deepEqual(contractState('2026-01-01','2027-06-30','2026-12-28'),{tone:'done',label:'계약 중'});
  assert.deepEqual(contractState('2026-01-01','2027-01-20','2026-12-28'),{tone:'warn',label:'종료 임박 01-20'});
  assert.deepEqual(contractState('2026-01-01','2026-12-01','2026-12-28'),{tone:'late',label:'계약 종료'});
  assert.deepEqual(contractState('','','2026-12-28'),{tone:'todo',label:'계약기간 없음'});
});
test('mainCaregiver prefers the worker with most transfers, then the calendar', () => {
  assert.equal(mainCaregiver([{worker:'가'},{worker:'나'},{worker:'나'}],[{worker:'다'}]),'나');
  assert.equal(mainCaregiver([],[{worker:'다'},{worker:'다'},{worker:'라'}]),'다');
  assert.equal(mainCaregiver([],[]),'');
});
test('areaOf maps old tab names and accepts new area names', () => {
  assert.equal(areaOf('basic'),'visit');
  assert.equal(areaOf('plan'),'contract');
  assert.equal(areaOf('documents'),'contract');
  assert.equal(areaOf('months'),'history');
  assert.equal(areaOf('admin'),'admin');
  assert.equal(areaOf('recruit'),'recruit');
  assert.equal(areaOf(undefined),'visit');
});
