import type {ReviewCase} from './calendar-exceptions.mjs';
type Payroll={status:string;rows:{workerName:string;fixed:boolean;hours:number|null}[];snapshot:{lines:{workerName:string}[]}|null};
export function missingPayroll(payroll:Payroll):(worker:string)=>boolean;
export function missingPairs(visits:{name:string;number:string;worker:string}[],payroll:Payroll):number;
export function reviewFilter(entry:ReviewCase,filter:string):boolean;
