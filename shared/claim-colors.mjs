import {CLAIM_FLAGS} from './calendar-comparison.mjs';
import {visitResult} from './rfid-compare-view.mjs';
// 청구 규칙 달(2026-12~)의 방문 분류. RFID 확인 화면(src/lib/rfid-claim-view.ts)과 청구 밑작업(server/claim-prep.mjs·인쇄)이 같이 쓴다.
export const DIRECT_FLAG='직접 입력';
export const isDirect=entry=>entry.orphan&&entry.item.flags.includes(DIRECT_FLAG);

/** 그날 패널에서 이 방문에 보일 처리 영역. */
export function claimBox(entry){
  const r=visitResult(entry);
  if(r.kind==='wait')return 'wait';
  if(r.kind==='miss'&&r.miss==='tag'&&!entry.orphan)return 'claim';
  // 일정에 없던 전송도 태그미전송·시작미전송 중 골라 청구 시간과 사유를 남긴다(2026-12-31 QA, '계획 외 전송' 이름은 쓰지 않는다).
  if(entry.item.flags.includes(CLAIM_FLAGS.outside)&&!entry.orphan)return 'claim';
  if(r.kind==='edit')return 'edit';
  if(entry.item.flags.includes(CLAIM_FLAGS.twice))return 'twice';
  if(r.kind==='miss')return 'end';
  if(r.kind==='reason')return 'reason';
  if(r.kind==='fixed')return 'auto';
  if(r.kind==='dup')return 'dup';
  return 'ok';
}

/**
 * 달력 색(2026-12-31 시안): 빨강 = 태그·시작미전송(청구 시간 직접 입력)·계획 외 전송, 주황 = 종료미전송·전송수정(과 롱텀에서 고칠 시간 차이),
 * 보라 = 그 밖의 사유 필요(210분 이상·시간 초과·1일 2회·계획 외). 할 일이 없는 방문은 null.
 */
/** 하나로 확정에서 뺀 전송(지금도 유효한 기록). */
export const isExcluded=entry=>!entry.open&&!!entry.history?.at(-1)?.excluded;
export function claimColor(entry){
  if(isExcluded(entry))return null;
  if(isDirect(entry))return 'red';
  const box=claimBox(entry),r=visitResult(entry);
  // 계획 외 전송(일정에 없던 서비스)도 미전송처럼 빨강(2026-12-31 QA).
  if(box==='claim'||entry.item.flags.includes(CLAIM_FLAGS.outside))return 'red';
  // 수급자 확인·연결 확인 같은 자료 문제는 전송수정할 일이 아니라 색을 두지 않는다.
  if(box==='edit'&&r.check)return null;
  if(box==='end'||box==='edit'||box==='auto'||r.correctedAt)return 'orange';
  if(box==='twice'||box==='reason')return 'purple';
  return null;
}
/** 칸 오른쪽 위 스티커: need = 롱텀에서 전송수정해야 함(시간 차이 등·롱텀 종료 비어 있음), done = 롱텀에서 전송수정됨. */
export function fixSticker(entry){
  if(isExcluded(entry))return null;
  if(entry.open&&((claimBox(entry)==='edit'&&!visitResult(entry).check)||entry.item.flags.includes(CLAIM_FLAGS.endBlank)))return 'need';
  return visitResult(entry).correctedAt?'done':null;
}

const mins=hhmm=>Number(hhmm.slice(0,2))*60+Number(hhmm.slice(3,5));
/** 미만전송: 전송 총시간이 계획보다 짧다(서비스 시간을 못 채움). */
export function isShort(item){
  if(!item.plan||!item.actual)return false;
  const planned=mins(item.plan.end)-mins(item.plan.start);
  const real=item.actual.minutes??(item.actual.end?(Date.parse(item.actual.end.replace(' ','T')+'Z')-Date.parse(item.actual.start.replace(' ','T')+'Z'))/60000:null);
  return real!==null&&real<planned;
}
/** 첫 사유 플래그 이름(칩 글자). */
export function reasonLabel(entry){
  const flags=entry.item.flags;
  return [CLAIM_FLAGS.endMissing,CLAIM_FLAGS.long,CLAIM_FLAGS.over,CLAIM_FLAGS.twice,CLAIM_FLAGS.outside].find(f=>flags.includes(f))??'사유 필요';
}
/** 색 칩 글자. 달력 칸(short)은 스티커(! · ✓)가 전송수정을 말해 주므로 짧게, 목록은 길게 쓴다. */
export function claimLabel(entry,color,short){
  const box=claimBox(entry),r=visitResult(entry),open=entry.open;
  if(color==='red')return open?'미전송':entry.history.at(-1)?.claim?.kind??(isDirect(entry)?'직접 입력':'미전송');
  if(box==='end')return !short&&entry.item.flags.includes(CLAIM_FLAGS.endBlank)?'종료미전송 · 롱텀 입력 필요':'종료미전송';
  if(box==='edit'){
    const fix=!open&&entry.history.at(-1)?.fix;
    if(fix)return `수기 수정 ${fix.start}–${fix.end}`;
    let f=entry.item.flags.find(x=>!['정상','수정 전송','요원 다름','중복 전송'].includes(x))??'일정 수정';
    if(f==='시간 차이'&&isShort(entry.item))f='미만전송';
    return open&&!short?`${f} · 전송수정 필요`:f;
  }
  if(box==='auto')return open?short?'사유 필요':'전송수정 · 사유 필요':'전송수정';
  const label=reasonLabel(entry);
  return r.correctedAt&&!short?`${label} · 전송수정`:label;
}
