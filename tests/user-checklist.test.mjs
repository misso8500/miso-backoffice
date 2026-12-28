import test from 'node:test';
import assert from 'node:assert/strict';
import { applyContent, parsePath, pathText, summarize, worstVerdict, stepsOf, verdictKey } from '../src/lib/user-checklist.ts';

const guide = { id: 'copay', group: '이번 달 방문요양', title: '본인부담금 종합현황', where: 'A', files: [{ name: 'f', path: null, shape: 's' }],
  steps: [{ id: 'prepare', checks: ['c'], obs: ['o'], shots: [{ label: 'l', image: 'shots/x.png', caption: 'cap' }] }] };

test('받는 경로는 › 로 나누고 비우면 확인 필요(null)', () => {
  assert.deepEqual(parsePath(' 롱텀케어 › *실전송내역 '), ['롱텀케어', '*실전송내역']);
  assert.equal(parsePath('  '), null);
  assert.equal(pathText(['a', '*b']), 'a › *b');
});

test('편집 내용은 기본값 위에 덮어쓰고 원본은 바꾸지 않는다', () => {
  const [g] = applyContent([guide], { copay: { where: 'B', files: [{ name: 'f', path: ['x'], shape: 's' }], steps: { prepare: { checks: ['n'], good: [], obs: [], captions: ['new'] } } } });
  assert.equal(g.where, 'B'); assert.deepEqual(g.files[0].path, ['x']); assert.deepEqual(g.steps[0].checks, ['n']); assert.equal(g.steps[0].shots[0].caption, 'new');
  assert.equal(guide.where, 'A'); assert.equal(guide.steps[0].shots[0].caption, 'cap');
});

test('모든 업무 끝에 권고 단계가 붙고 판정 키는 업무-단계', () => {
  assert.deepEqual(stepsOf(guide).map(s => s.id), ['prepare', 'recommend']);
  assert.equal(verdictKey('copay', 'prepare'), 'copay-prepare');
});

test('가장 나쁜 판정과 요약은 막힘·안내 필요만 모은다', () => {
  const state = { 'copay-prepare': { verdict: '통과' }, 'copay-recommend': { verdict: '안내 필요', note: '경로 설명' } };
  assert.equal(worstVerdict(guide, state), '안내 필요');
  assert.deepEqual(summarize([guide], state), [{ guideId: 'copay', label: '본인부담금 종합현황 › 근무자에게 권할 수 있는가', verdict: '안내 필요', note: '경로 설명' }]);
  assert.equal(worstVerdict(guide, {}), '');
});
