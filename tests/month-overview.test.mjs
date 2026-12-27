import test from 'node:test';
import assert from 'node:assert/strict';
import {missingPairs,reviewFilter} from '../shared/month-overview.mjs';
import {unlinked} from '../shared/transfer-pairs.mjs';

test('미해결 전송 누락과 수기 처리 중은 겹칠 수 있고 완료되면 제외한다',()=>{
  const entry={open:true,item:{flags:['전송기록 없음']},history:[{reason:'수기 제공기록'}]};
  for(const filter of ['미해결 전송 누락','수기 처리 중']){
    assert.ok(reviewFilter(entry,filter));
    assert.equal(reviewFilter({...entry,open:false},filter),false);
    assert.equal(reviewFilter({...entry,orphan:true},filter),false);
  }
  assert.equal(reviewFilter({...entry,item:{flags:['자료 범위 미확인']}},'미해결 전송 누락'),false);
});
test('저장된 근무시간, 고정급과 확정 대장을 확인하고 중복 방문은 한 조합으로 센다',()=>{
  const visit={number:'1',name:'가명',worker:'근 로자'};
  const visits=[visit,visit,{...visit,number:'2'}];
  const draft={status:'draft',rows:[{workerName:'근로자',hours:0}]};
  assert.equal(missingPairs(visits,draft),2);
  draft.rows[0].fixed=true;
  assert.equal(missingPairs(visits,draft),0);
  assert.equal(missingPairs(visits,{status:'confirmed',snapshot:{lines:[{workerName:'근로자'}]}}),0);
});
test('같은 달에 추가로 근무한 대체 인원도 배정 확인에 남는다',()=>{
  const pair={recipientId:'p',employee:{id:'w'}};
  const assignments={p:[{workerId:'w'}]};
  assert.equal(unlinked(pair,assignments),false);
  assert.equal(unlinked({...pair,employee:{id:'w2'}},assignments),true);
});

test('조회 범위 밖 목록은 현재 일정만 포함하고 이전 처리 이력은 제외한다',()=>{
  const entry={open:false,item:{flags:['자료 범위 미확인']}};
  assert.ok(reviewFilter(entry,'자료 범위 미확인'));
  assert.equal(reviewFilter({...entry,orphan:true},'자료 범위 미확인'),false);
  assert.equal(reviewFilter(entry,'미해결 전송 누락'),false);
});
