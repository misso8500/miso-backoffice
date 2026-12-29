import type {ScheduleEntry} from './service-calendar.mjs';
export type Visit={date:string;start:string;end:string;worker?:{id?:string;name:string}};
export type ChangeKind='time'|'cancel'|'add'|'substitute'|'revert';
export type Change={id:string;month:string;recipientId:string;date:string;kind:ChangeKind;before:Visit|null;after:Visit|null;targetId?:string;reason:string;actorId:string;actorName?:string;createdAt:string};
export type PlanVisit=ScheduleEntry&{workerId?:string;changeId?:string;original?:{date:string;start:string;end:string;worker?:string};cancelled?:boolean};
export type PlanWarning={changeId:string;kind:'calendar-differs'|'visit-missing'|'applied-in-calendar'};
export function activeChanges(changes:Change[]):Change[];
export function effectivePlan(calendarVisits:ScheduleEntry[],changes:Change[]):{visits:PlanVisit[];warnings:PlanWarning[]};
export function canRevert(changes:Change[],id:string):{ok:boolean;reason?:string};
