import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendOwner} from '../server/recipient-owners.mjs';

test('방문 완료는 계획보다 우선하며 동률과 근거 부족은 추천하지 않는다',()=>{
  const a={id:'a',kind:'방문'},b={id:'b',kind:'방문'},plan={id:'b',kind:'계획'};
  assert.equal(recommendOwner([]),'');
  assert.equal(recommendOwner([plan]),'b');
  assert.equal(recommendOwner([a,plan,plan]),'a');
  assert.equal(recommendOwner([a,a,b]),'a');
  assert.equal(recommendOwner([a,b,plan]),'');
  assert.equal(recommendOwner([plan,{...plan,id:'a'}]),'');
});
