import {pendingFlags,okFlags,correctedFlag} from './calendar-comparison.mjs';

const CHECK=['수급자 확인','연결 확인','미사용 기록 있음','달력 미등록'];
const RESOLVED=['예외 처리 완료','재점검 정상'];
const PROGRESS=['처리 중','변경 후 재확인'];

// Priority: wait > miss/tag > miss/end > edit > fixed > ok.
// fixed = 롱텀에서 전송수정된 건(수정 전송). correctedAt은 수정일 표시용.
export function visitResult(entry) {
  const all=entry.item.flags;
  const resolved=RESOLVED.includes(entry.status);
  const progress=PROGRESS.includes(entry.status);
  const correctedAt=all.includes(correctedFlag)?entry.item.actual?.correctedAt:undefined;
  const base=correctedAt?{resolved,progress,correctedAt}:{resolved,progress};
  const flags=all.filter(f=>f!==correctedFlag);
  if(!flags.length)return {kind:'fixed',...base};
  if(flags.some(f=>pendingFlags.includes(f)))return {kind:'wait',...base};
  if(flags.includes('전송기록 없음'))return {kind:'miss',miss:'tag',...base};
  if(flags.includes('종료미전송'))return {kind:'miss',miss:'end',...base};
  if(flags.some(f=>!okFlags.includes(f))) {
    const result={kind:'edit',...base};
    if(flags.some(f=>CHECK.includes(f)))result.check=true;
    return result;
  }
  return {kind:'ok',...base};
}

export function recipientSummary(cases) {
  const out={planDays:0,ok:0,fixed:0,edit:0,miss:0,open:0,cancel:0};
  const days=new Set();
  for(const entry of cases) {
    if(entry.item.plan)days.add(entry.item.date);
    const {kind}=visitResult(entry);
    // 기록된 취소는 정상 전송으로 세지 않고 따로 센다.
    if(entry.item.plan?.cancelled)out.cancel++;
    else if(kind!=='wait')out[kind]++;
    if(entry.open)out.open++;
  }
  out.planDays=days.size;
  return out;
}

const SEVERITY={ok:0,fixed:1,wait:2,edit:3,miss:4};

export function dayCells(cases) {
  const byDate=new Map();
  for(const entry of cases) {
    if(!byDate.has(entry.item.date))byDate.set(entry.item.date,[]);
    byDate.get(entry.item.date).push(entry);
  }
  const cells=new Map();
  for(const [date,visits] of byDate) {
    let tone='ok',resolvedProblem=false;
    for(const entry of visits) {
      const {kind,resolved}=visitResult(entry);
      if(resolved&&(kind==='edit'||kind==='miss')) {resolvedProblem=true;continue;}
      if(SEVERITY[kind]>SEVERITY[tone])tone=kind;
    }
    if(tone==='ok'&&resolvedProblem)tone='resolved';
    cells.set(date,{tone,visits,extra:visits.length-1});
  }
  return cells;
}

export function casesByRecipient(cases) {
  const map=new Map();
  for(const entry of cases) {
    const key=entry.item.number;
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(entry);
  }
  return map;
}
