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

import {doneText,dismissable,dutyLabel} from '../src/lib/today.ts';
test('진행표 완료 칸 문구: 완료일, 남은 일수, N일 지남', () => {
  assert.equal(doneText({due:'2026-12-31',doneAt:'2026-12-20T03:00:00Z'},'2026-12-28'),'12/20 완료');
  assert.equal(doneText({due:'2026-12-31',doneAt:null},'2026-12-28'),'3일 남음');
  assert.equal(doneText({due:'2026-12-28',doneAt:null},'2026-12-28'),'오늘까지');
  assert.equal(doneText({due:'2026-12-22',doneAt:null},'2026-12-28'),'6일 지남');
});
test('사유 달고 닫기는 기한 지난 포스트잇과 서비스 변동에만', () => {
  const base={id:'1',title:'t',tone:'todo',mine:false,target:'memoSort'};
  assert.equal(dismissable({...base,kind:'memo',due:'2026-12-27'},'2026-12-28'),true);
  assert.equal(dismissable({...base,kind:'memo',due:'2026-12-28'},'2026-12-28'),false);
  assert.equal(dismissable({...base,kind:'memo',due:null},'2026-12-28'),false);
  assert.equal(dismissable({...base,kind:'service',due:null},'2026-12-28'),true);
  assert.equal(dismissable({...base,kind:'duty',due:'2026-12-01'},'2026-12-28'),false);
});
test('event 업무는 "입사보고 · 가나다"로 쓴다', () => {
  assert.equal(dutyLabel({title:'입사보고',ref:'가나다',kind:'event'}),'입사보고 · 가나다');
  assert.equal(dutyLabel({title:'급여계산',kind:'monthly'}),'급여계산');
});
