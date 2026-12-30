import type {ReviewCase,ClaimEntry} from './calendar-exceptions.mjs';
export type VisitResult={kind:'ok'|'fixed'|'edit'|'miss'|'wait'|'reason'|'dup';correctedAt?:string;claim?:ClaimEntry;miss?:'tag'|'end';check?:boolean;resolved:boolean;progress:boolean};
export type RecipientSummary={planDays:number;ok:number;fixed:number;edit:number;miss:number;open:number;cancel:number;dup:number;reason:number};
export type DayTone='ok'|'fixed'|'edit'|'miss'|'resolved'|'wait'|'reason';
export type DayCell={tone:DayTone;visits:ReviewCase[];extra:number};
export function visitResult(entry:ReviewCase):VisitResult;
export function recipientSummary(cases:ReviewCase[]):RecipientSummary;
export function dayCells(cases:ReviewCase[]):Map<string,DayCell>;
export function casesByRecipient(cases:ReviewCase[]):Map<number,ReviewCase[]>;
