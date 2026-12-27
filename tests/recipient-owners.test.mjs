import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendOwner,ownerDecision} from '../server/recipient-owners.mjs';

test('방문 완료는 계획보다 우선하며 동률과 근거 부족은 추천하지 않는다',()=>{
  const a={id:'a',kind:'방문'},b={id:'b',kind:'방문'},plan={id:'b',kind:'계획'};
  assert.equal(recommendOwner([]),'');
  assert.equal(recommendOwner([plan]),'b');
  assert.equal(recommendOwner([a,plan,plan]),'a');
  assert.equal(recommendOwner([a,a,b]),'a');
  assert.equal(recommendOwner([a,b,plan]),'');
  assert.equal(recommendOwner([plan,{...plan,id:'a'}]),'');
});

test('추천 근거는 방문 우선, 계획 대체, 동률과 자료 부족을 구분한다',()=>{
  const a={id:'a',kind:'방문'},b={id:'b',kind:'방문'},plan={id:'b',kind:'계획'};
  assert.match(ownerDecision([a,a,b,plan]).explanation,/방문 완료 3회 중 2회/);
  assert.match(ownerDecision([plan]).explanation,/계획 1회 중 1회/);
  assert.match(ownerDecision([a,b,plan]).explanation,/1회로 같습니다/);
  assert.match(ownerDecision([]).explanation,/없습니다/);
});
