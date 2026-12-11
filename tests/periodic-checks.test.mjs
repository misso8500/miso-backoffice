import test from 'node:test';
import assert from 'node:assert/strict';
import {periodicItems,halfRange,itemKey,itemDeadline,cellStatus} from '../src/lib/periodic-checks.ts';

const item=id=>periodicItems.find(i=>i.id===id);

test('items, half ranges and storage keys follow the 2026 evaluation cycles', () => {
  assert.deepEqual(periodicItems.map(i=>[i.id,i.cycle]),[['needs','year'],['fall','half'],['sore','half'],['cognitive','half'],['result','half']]);
  assert.deepEqual(halfRange(2026,1),{start:'2026-01-01',end:'2026-06-30'});
  assert.deepEqual(halfRange(2026,2),{start:'2026-07-01',end:'2026-12-31'});
  assert.equal(itemKey('needs',2),'needs');
  assert.equal(itemKey('fall',1),'fall:1');
});
test('new recipients are due by their service start date, except the result evaluation', () => {
  assert.equal(itemDeadline(item('needs'),2026,2,'2026-08-10'),'2026-08-10');
  assert.equal(itemDeadline(item('cognitive'),2026,2,'2026-08-10'),'2026-08-10');
  assert.equal(itemDeadline(item('result'),2026,2,'2026-08-10'),'2026-12-31');
  assert.equal(itemDeadline(item('fall'),2026,1,'2025-03-01'),'2026-06-30');
  assert.equal(itemDeadline(item('needs'),2026,1,'2025-03-01'),'2026-12-31');
  assert.equal(itemDeadline(item('needs'),2026,1,''),'2026-12-31');
});
test('cell status: done, not applicable, overdue, due soon and due later', () => {
  assert.deepEqual(cellStatus({date:'2026-03-02'},'2026-06-30','2026-07-10'),{kind:'done',text:'03.02'});
  assert.deepEqual(cellStatus({na:true,reason:'입원'},'2026-06-30','2026-07-10'),{kind:'na',text:'해당 없음'});
  assert.deepEqual(cellStatus(null,'2026-06-30','2026-07-01'),{kind:'overdue',text:'미실시'});
  assert.deepEqual(cellStatus(null,'2026-06-30','2026-06-05'),{kind:'soon',text:'임박 06.30'});
  assert.deepEqual(cellStatus(null,'2026-06-30','2026-06-30'),{kind:'soon',text:'임박 06.30'});
  assert.deepEqual(cellStatus(null,'2026-06-30','2026-04-01'),{kind:'due',text:'06.30까지'});
});
