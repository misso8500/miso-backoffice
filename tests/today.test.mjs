import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasBalance,visitCompleted} from '../src/lib/today.ts';

test('미수는 저장된 수납액이 청구액에 미달한 경우만 포함한다',()=>{
  assert.equal(hasBalance({sourceTotal:0,copay:100}),false);
  assert.equal(hasBalance({copay:100,extra:20,payment:{amount:100}}),true);
  assert.equal(hasBalance({sourceTotal:100}),true);
  assert.equal(hasBalance({sourceTotal:100,payment:{amount:100}}),false);
  assert.equal(hasBalance({sourceTotal:100,payment:{amount:110}}),false);
});

test('라운딩 남은 대상은 방문 기록, 업무 완료, 실제 방문일을 모두 확인한다',()=>{
  assert.equal(visitCompleted({rounding:{status:'visited'}}),true);
  assert.equal(visitCompleted({task:{status:'done'}}),true);
  assert.equal(visitCompleted({visitedDates:['2026-01-01']}),true);
  assert.equal(visitCompleted({task:{status:'pending',onHold:true},visitedDates:[]}),false);
});
