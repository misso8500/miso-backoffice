import type {Transfer} from './rfid-import.mjs';
import type {ScheduleEntry} from './service-calendar.mjs';

type PlanEntry=ScheduleEntry&{cancelled?:boolean;original?:{date:string;start:string;end:string;worker?:string;workerId?:string};changeId?:string;workerId?:string};
type Person={name:string;careNumber?:string;schedule?:PlanEntry[]};
export type Comparison={
  number:string;name:string;date:string;plan?:ScheduleEntry;actual?:Transfer;
  flags:string[];startDelta?:number;endDelta?:number;
};
export const pendingFlags:string[];
export const okFlags:string[];
export const correctedFlag:string;
export function needsReview(item:Comparison):boolean;
export function compareCalendar(people:Person[],rows:Transfer[],now:string,through:string):Comparison[];
