import type {Transfer} from './rfid-import.mjs';
import type {ScheduleEntry} from './service-calendar.mjs';

type PlanEntry=ScheduleEntry&{cancelled?:boolean;original?:{date:string;start:string;end:string;worker?:string;workerId?:string};changeId?:string;workerId?:string};
type Person={name:string;careNumber?:string;schedule?:PlanEntry[]};
export type Comparison={
  number:string;name:string;date:string;plan?:ScheduleEntry;actual?:Transfer;
  flags:string[];startDelta?:number;endDelta?:number;
  /** 전송 없는 계획 근처에 한 번만 찍힌 태그 시각(HH:MM). 시작미전송 단서. */ tagOnly?:string;
  /** 짝지은 전송 끝 근처에 따로 찍힌 태그 시각(HH:MM). */ endTag?:string;
};
export const pendingFlags:string[];
export const okFlags:string[];
export const correctedFlag:string;
export function isShort(item:Comparison):boolean;
export function needsReview(item:Comparison):boolean;
export const CLAIM_FLAGS:{endMissing:'종료미전송';endBlank:'종료 입력 필요';long:'210분 이상';twice:'1일 2회';outside:'계획 외 전송';dup:'중복 전송';over:'서비스 시간 초과'};
export function claimRulesFor(month:string):boolean;
export type CompareOptions={claimRules?:boolean};
export function latestTransferTime(rows:{start:string;end?:string|null}[]):string;
export function compareCalendar(people:Person[],rows:Transfer[],now:string,through:string,options?:CompareOptions):Comparison[];
