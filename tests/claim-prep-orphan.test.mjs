import test from 'node:test';
import assert from 'node:assert/strict';
import {claimPrepFrom} from '../server/claim-prep.mjs';

const item={number:'L1',name:'가',date:'2000-02-03',plan:{start:'09:00',end:'10:00'},flags:['전송 없음']};
test('an orphan visit closed with a reason stays on the printout as ○', () => {
  const d=claimPrepFrom('2000-02',[],[{item,history:[{reason:'수기 제공기록',note:'',done:true}],open:false,orphan:true}],{through:'',version:1});
  assert.equal(d.recipients[0].days[0].mark,'reason');
  assert.equal(d.recipients[0].reasoned,1);
});
test('a closed case with a reason but no flags left is not marked and carries no reason text', () => {
  const d=claimPrepFrom('2000-02',[],[{item:{...item,flags:[]},history:[{reason:'일정 변경',note:'',done:true}],open:false,orphan:false}],{through:'',version:1});
  assert.equal(d.recipients[0].days[0].mark,null);
  assert.equal(d.recipients[0].days[0].reason,'');
});
