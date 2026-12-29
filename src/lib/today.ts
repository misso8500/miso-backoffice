import type {ViewId} from './navigation';
import type {StatusTone} from '../design/status';
type Visit={rounding?:{status:string}|null;task?:{status:string}|null;visitedDates?:string[]};
export function visitCompleted(row:Visit){
  return row.rounding?.status==='visited'||row.task?.status==='done'||Boolean(row.visitedDates?.length);
}

type Bill={sourceTotal?:number|null;copay?:number;extra?:number;payment?:{amount:number}|null};
export function hasBalance(row:Bill){
  const due=row.sourceTotal??((row.copay??0)+(row.extra??0));
  return due>(row.payment?.amount??0);
}


export type TodoItem={kind:'memo'|'service'|'duty'|'rfid'|'limit'|'basics'|'payroll'|'prospect';id:string;title:string;due:string|null;tone:StatusTone;mine:boolean;related?:string;ref?:string;target:ViewId};
export type DutyId='payroll'|'visits'|'insurance'|'copayDocs'|'monitoring'|'hireReport'|'staffCounsel'|'insuranceAcq'|'insuranceLoss'|'severance';
export type DutyRow={id:DutyId;title:string;due:string;kind:'monthly'|'half'|'quarter'|'event';ref?:string;month?:string;doneAt:string|null;source:'auto'|'manual'|null;tone:StatusTone};
export type TodayData={todo:TodoItem[];duties:DutyRow[];rfidUnchecked:number};

/** 자동 완료 근거(서버 autoSignals와 같은 신호). */
export const autoReason:Partial<Record<DutyId,string>>={
  payroll:'전월 급여대장이 확정되어 자동 완료',
  visits:'이번 달 라운딩 대상이 모두 방문 완료되어 자동 완료',
  copayDocs:'이번 달 명세서·수납 대장을 모두 확인해 자동 완료',
  monitoring:'반기 급여 모니터링 회의가 저장되어 자동 완료',
  staffCounsel:'분기 안 직원 상담일지가 저장되어 자동 완료',
};

export const dutyKey=(d:Pick<DutyRow,'id'|'ref'|'month'>)=>`${d.id}:${d.ref??''}${d.month?':'+d.month:''}`;
export const dutyLabel=(d:Pick<DutyRow,'title'|'ref'|'kind'>)=>d.kind==='event'&&d.ref?`${d.title} · ${d.ref}`:d.title;
const dayMs=(iso:string)=>Date.parse(iso.slice(0,10)+'T00:00:00Z');
/** 완료 칸 문구: 완료일, 남은 일수, 또는 N일 지남. */
export function doneText(d:Pick<DutyRow,'due'|'doneAt'>,today:string){
  if(d.doneAt)return d.doneAt.slice(5,10).replace('-','/')+' 완료';
  const left=Math.round((dayMs(d.due)-dayMs(today))/86400000);
  return left<0?`${-left}일 지남`:left===0?'오늘까지':`${left}일 남음`;
}
/** 사유를 달고 닫을 수 있는 줄: 기한 지난 포스트잇과 서비스 변동. */
export const dismissable=(t:TodoItem,today:string)=>t.kind==='service'||(t.kind==='memo'&&!!t.due&&t.due<today);

