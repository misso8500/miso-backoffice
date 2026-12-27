import test from 'node:test';
import assert from 'node:assert/strict';
import {recipientLabels} from '../shared/recipient-labels.mjs';

test('동명이인만 출생연도로 구분하고 원본 별칭은 표시하지 않는다',()=>{
  const people=[{id:'r1',name:'가 명',birthDate:'1940-01-01',operationalName:'기존 메모'},
    {id:'r2',name:'가명',birth_date:'1941-02-03'},{id:'r3',name:'다른 이름'}];
  assert.deepEqual([...recipientLabels(people)],[['r1','1940'],['r2','1941']]);
  assert.equal(people[0].operationalName,'기존 메모');
});
test('출생연도 중복과 미등록은 명부 순서에 무관한 구분번호로 구별한다',()=>{
  const people=['a','b','c','d'].map((id,i)=>({id,name:'가명',birthDate:i<2?'1940-01-02':''}));
  const result=recipientLabels(people);
  assert.equal(new Set(result.values()).size,4);
  assert.match(result.get('a'),/^1940 · 구분 \d+$/);
  assert.match(result.get('c'),/^구분 \d+$/);
  assert.deepEqual(recipientLabels(people.reverse()),result);
});
