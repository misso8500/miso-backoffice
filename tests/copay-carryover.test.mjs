import test from 'node:test';
import assert from 'node:assert/strict';
import {carryover,copayIdentity} from '../shared/copay-carryover.mjs';

const row=(o)=>({name:'가나다',grade:'3',rate:'15.0%',usage:500000,copay:75000,extra:null,recipientId:'r1',...o});

test('same recipient with a different copay is changed with before/after', () => {
  const [c]=carryover([row({copay:120000})],[row({copay:98000})]);
  assert.equal(c.kind,'changed');
  assert.deepEqual(c.fields,[{field:'copay',before:120000,after:98000}]);
});
test('missing last month is new; missing this month is gone', () => {
  assert.deepEqual(carryover([],[row()]).map(c=>c.kind),['new']);
  assert.deepEqual(carryover([row()],[]).map(c=>c.kind),['gone']);
});
test('without a recipient link, same name but different grade is a different person', () => {
  const kinds=carryover([row({recipientId:null,grade:'3'})],[row({recipientId:null,grade:'4'})]).map(c=>c.kind).sort();
  assert.deepEqual(kinds,['gone','new']);
});
test('unlinked rows match by name ignoring spaces plus grade', () => {
  assert.equal(copayIdentity({name:'가 나다',grade:'3'}),copayIdentity({name:'가나다',grade:'3'}));
});
test('nothing changed gives an empty list', () => {
  assert.deepEqual(carryover([row()],[row()]),[]);
});
test('order: changed by largest copay difference, then new, then gone', () => {
  const prev=[row({recipientId:'a',copay:100}),row({recipientId:'b',copay:100}),row({recipientId:'g'})];
  const cur=[row({recipientId:'a',copay:110}),row({recipientId:'b',copay:500}),row({recipientId:'n'})];
  assert.deepEqual(carryover(prev,cur).map(c=>c.key),['id:b','id:a','id:n','id:g']);
});
test('grade, rate, usage and extra changes are reported too', () => {
  const [c]=carryover([row()],[row({grade:'2',rate:'9.0%',usage:1,extra:5})]);
  assert.deepEqual(c.fields.map(f=>f.field),['grade','rate','usage','extra']);
});
test('a row linked this month but unlinked last month is still the same person', () => {
  const [c,...rest]=carryover([row({recipientId:null,copay:120000})],[row({recipientId:'r1',copay:98000})]);
  assert.equal(rest.length,0);
  assert.equal(c.kind,'changed');
  assert.deepEqual(c.fields,[{field:'copay',before:120000,after:98000}]);
});
test('a link removed this month still matches last month by name and grade', () => {
  assert.deepEqual(carryover([row({recipientId:'r1'})],[row({recipientId:null})]),[]);
});

test('갱신·등급 변경 행은 수급자별 합계로 한 번만 비교한다',()=>{
  const rows=[row({grade:'3',copay:30000,usage:200000}),row({grade:'4',copay:45000,usage:300000})];
  assert.deepEqual(carryover(rows,rows.slice().reverse()),[]);
  assert.deepEqual(carryover([row()],rows).map(c=>c.fields),[[{field:'grade',before:'3',after:'3 / 4'}]]);
});
