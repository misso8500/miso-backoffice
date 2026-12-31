export type ScheduleEntry={date:string;start:string;end:string;worker:string;kind:string};
export type Calendar={name:string;number:string;entries:ScheduleEntry[]};
export type CalendarPerson={id:string;name:string;number:string;previous:boolean};
export function normalizeNumber(value:string):string;
export function normalizeName(value:string):string;
export function stripNameTags(value:string):string;
export function calendarPerson(people:CalendarPerson[],calendar:Calendar):CalendarPerson;
export function normalizeSchedule(input:unknown,month:string):ScheduleEntry[];
