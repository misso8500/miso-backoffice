import {isShort,needsReview,okFlags,pendingFlags,correctedFlag,CLAIM_FLAGS} from './calendar-comparison.mjs';

// 미전송·전송수정에 흔한 사유(2026-12-31 사용자). 태그 오류는 오류 지정일(공시 날짜)을 함께 받는다.
export const TAG_ERROR='태그 오류';
export const missFixReasons=['서비스하느라 깜빡함','일정 착오하여 전송함','기기 오류로 전송되지 않음',TAG_ERROR];
export const reasons=['병원 동행','외출 동행','장보기 동행','일정 변경','대체 근무','태그 미전송','수기 제공기록','전산 정정','입원·일시중지','서비스 취소',...missFixReasons,'기타'];
// 하루에 전송이 여럿일 때 하나로 확정하고 나머지에 남기는 사유(화면 목록에는 없다. '하나로 확정'으로만 남긴다).
export const UNUSED_REASON='미사용 처리';
export function isUnused(entry) {
  const last=entry.history.at(-1);
  return !entry.open && !!last?.excluded && !last.cancelled && last.reason===UNUSED_REASON;
}
export const EXCLUDE_REASON='다른 전송으로 확정';
/** 미전송·종료미전송·전송수정 사유 칸: 새 네 가지를 맨 위에. */
export const missFixReasonOrder=[...missFixReasons,...reasons.filter(r=>!missFixReasons.includes(r))];
/** 오류 지정일을 받지 않는 칸(직접 입력 창·청구 밑작업·예전 달)에서 쓰는 목록. */
export const plainReasons=reasons.filter(r=>r!==TAG_ERROR);
const dot=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8,10))}`;
/** 보여 줄 사유 글자: 태그 오류는 오류 지정일을 붙인다. */
export const reasonText=event=>event?.reason?event.reason+(event.reason===TAG_ERROR&&event.errorDate?` (오류 지정일 ${dot(event.errorDate)})`:''):'';
export const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
// 예전에만 쓰던 사유. 남은 기록을 읽고 다시 저장할 수 있게 검사에서 받아 준다(지금은 모두 새 목록에 있다).
export const legacyReasons=[];
// 정상 전송·전송수정·중복 전송 방문에 덧붙이는 사유(2026-12~). 급여 근거를 바꾸는 사유(취소·입원·미전송·수기)는 받지 않는다.
export const noteReasons=['병원 동행','외출 동행','장보기 동행','일정 변경','대체 근무','전산 정정','기타'];
// 사유가 필요한 플래그: 전송수정·안내용·대기 플래그는 뺀다.
export const reasonFlags=item=>item.flags.filter(flag=>!okFlags.includes(flag)&&flag!==correctedFlag&&!pendingFlags.includes(flag));
// 청구 규칙(2026-12~): 전송수정도 왜 고쳤는지 사유를 남겨야 끝난다(나중에 소명할 기록).
export const claimReasonFlags=item=>item.flags.includes(correctedFlag)?[...reasonFlags(item),correctedFlag]:reasonFlags(item);
const DIRECT='직접 입력';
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
// 청구 규칙(2026-12~): 방문은 계획 시간과 전송 시작 분으로 찾는다.
// 롱텀에서 종료를 채우거나 전송을 고쳐 다시 올려도(계획으로), 달력을 고쳐 다시 올려도(전송 시작으로) 같은 방문으로 이어진다.
function claimAnchors(item) {
  const out=[];
  if(item.plan)out.push(canonical([item.number,item.date,item.plan.start,item.plan.end,item.plan.changeId??'']));
  if(item.actual)out.push(canonical([item.number,item.date,item.actual.start.slice(0,16)]));
  return out;
}

export function reviewCases(report,events,options={}) {
  const claimRules=!!options.claimRules;
  const anchorsOf=claimRules?claimAnchors:anchors;
  const cases=report.map(item=>({item,history:[],orphan:false}));
  const byAnchor=new Map();
  for(const entry of cases)for(const key of anchorsOf(entry.item))
    byAnchor.set(key,byAnchor.has(key)?null:entry);
  const histories=new Map();
  for(const event of events) {
    if(!histories.has(event.id))histories.set(event.id,[]);
    histories.get(event.id).push(event);
  }
  const proposed=new Map(),counts=new Map();
  for(const history of histories.values()) {
    const keys=anchorsOf(history.at(-1).item);
    // 청구 규칙: 계획으로 먼저 찾고, 계획이 바뀌어 못 찾을 때만 전송 시작으로 찾는다.
    const first=claimRules?keys.find(k=>byAnchor.has(k)):undefined;
    const candidates=new Set((claimRules?first===undefined?[]:[first]:keys).map(k=>byAnchor.get(k)).filter(Boolean));
    if(candidates.size===1) {
      const [target]=candidates;
      proposed.set(history,target);
      counts.set(target,(counts.get(target)??0)+1);
    }
  }
  for(const history of histories.values()) {
    const target=proposed.get(history);
    if(target&&counts.get(target)===1)target.history=history;
    // 취소한 기록이 짝을 못 찾으면(직접 입력 취소 포함) 보이지 않는다.
    else if(history.at(-1).cancelled)continue;
    else cases.push({item:history.at(-1).item,history,orphan:true});
  }
  // 하나로 확정으로 뺀 전송이 있는 날: 1일 2회가 붙은 방문 중 남은 것이 하나뿐이면 1일 2회를 지운다.
  if(claimRules){
    const live=entry=>{const last=entry.history.at(-1);return !(last&&!last.cancelled&&last.excluded);};
    const key=entry=>entry.item.number+'|'+entry.item.date;
    const droppedDays=new Set(cases.filter(e=>!live(e)).map(key));
    const twiceLeft=new Map();
    for(const e of cases)if(droppedDays.has(key(e))&&live(e)&&e.item.flags.includes(CLAIM_FLAGS.twice))twiceLeft.set(key(e),(twiceLeft.get(key(e))??0)+1);
    for(const e of cases){
      if(!droppedDays.has(key(e))||!e.item.flags.includes(CLAIM_FLAGS.twice)||(twiceLeft.get(key(e))??0)>=2)continue;
      const flags=e.item.flags.filter(f=>f!==CLAIM_FLAGS.twice);
      e.item={...e.item,flags:flags.length?flags:['정상']};
    }
  }
  return cases.map(entry=>{
    const {item,history,orphan}=entry;
    // 사유를 취소하면(cancelled 이벤트) 처음 기록하기 전과 같이 판정한다. 이력은 그대로 남는다.
    const last=history.at(-1)?.cancelled?undefined:history.at(-1);
    const same=last && last.orphan===orphan && evidence(last.item)===evidence(item);
    let status;
    if(orphan&&claimRules&&item.flags.includes(DIRECT))status=last.done?'예외 처리 완료':'처리 중';
    else if(orphan)status=last.done&&same?'예외 처리 완료':'기록 변경 확인';
    else if(item.flags.some(flag=>pendingFlags.includes(flag)))status='대기';
    else if(!(claimRules?claimReasonFlags(item).length>0:needsReview(item)))status=last?'재점검 정상':'정상';
    else if(!last)status='미처리';
    else if(claimRules) {
      // 전송 시각·총시간·전송수정일이 바뀌어도, 사유가 필요한 플래그가 새로 생기지 않으면 남긴 사유가 그대로 간다.
      // 사유를 남긴 방문을 롱텀에서 고쳐 다시 올리면(전송수정이 새로 붙음) 그 사유로 전송수정도 설명된 것으로 본다.
      const before=last.orphan?[]:claimReasonFlags(last.item);
      const reasoned=!!last.reason;
      const now=claimReasonFlags(item).filter(flag=>!(flag===correctedFlag&&reasoned));
      // 종료 보완 후 처음 확인된 미만전송은 기존 시작 시각 차이 사유로 닫지 않는다.
      const newShort=!last.excluded && now.includes('시간 차이') && isShort(item) && !isShort(last.item);
      status=newShort||!now.every(flag=>before.includes(flag))?'변경 후 재확인':last.done?'예외 처리 완료':'처리 중';
    }
    else if(!same)status='변경 후 재확인';
    else status=last.done?'예외 처리 완료':'처리 중';
    const open=['미처리','처리 중','변경 후 재확인','기록 변경 확인'].includes(status);
    return {...entry,status,open};
  });
}
