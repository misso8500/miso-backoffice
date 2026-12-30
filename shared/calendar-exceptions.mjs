import {needsReview,pendingFlags} from './calendar-comparison.mjs';

export const reasons=['서비스 취소','입원·일시중지','일정 변경','대체 근무','태그 미전송','수기 제공기록','전산 정정','기타'];
// The same plan or transfer can arrive with a different JSON field order.
function canonical(values) {
  return JSON.stringify(values,(_key,value)=>value && typeof value==='object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])) : value);
}
// item.plan can carry schedule-change fields (changeId, original, cancelled, workerId), so a recorded change alters this hash.
export const evidence=item=>canonical([item.number,item.name,item.date,item.plan,item.actual,item.flags]);

// Follow a corrected visit only when either its original plan or its actual
// record still identifies exactly one row. Never merge separate review histories.
function anchors(item) {
  return [item.plan,item.actual].flatMap((value,i)=>value?[canonical([item.number,item.name,item.date,i,value])]:[]);
}

export function reviewCases(report,events) {
  const cases=report.map(item=>({item,history:[],orphan:false}));
  const byAnchor=new Map();
  for(const entry of cases)for(const key of anchors(entry.item))
    byAnchor.set(key,byAnchor.has(key)?null:entry);
  const histories=new Map();
  for(const event of events) {
    if(!histories.has(event.id))histories.set(event.id,[]);
    histories.get(event.id).push(event);
  }
  const proposed=new Map(),counts=new Map();
  for(const history of histories.values()) {
    const candidates=new Set(anchors(history.at(-1).item).map(k=>byAnchor.get(k)).filter(Boolean));
    if(candidates.size===1) {
      const [target]=candidates;
      proposed.set(history,target);
      counts.set(target,(counts.get(target)??0)+1);
    }
  }
  for(const history of histories.values()) {
    const target=proposed.get(history);
    if(target&&counts.get(target)===1)target.history=history;
    else cases.push({item:history.at(-1).item,history,orphan:true});
  }
  return cases.map(entry=>{
    const {item,history,orphan}=entry;
    const last=history.at(-1);
    const same=last && last.orphan===orphan && evidence(last.item)===evidence(item);
    let status;
    if(orphan)status=last.done&&same?'예외 처리 완료':'기록 변경 확인';
    else if(item.flags.some(flag=>pendingFlags.includes(flag)))status='대기';
    else if(!needsReview(item))status=last?'재점검 정상':'정상';
    else if(!last)status='미처리';
    else if(!same)status='변경 후 재확인';
    else status=last.done?'예외 처리 완료':'처리 중';
    const open=['미처리','처리 중','변경 후 재확인','기록 변경 확인'].includes(status);
    return {...entry,status,open};
  });
}
