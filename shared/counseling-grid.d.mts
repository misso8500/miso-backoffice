import type {CounselingEmployeeContract,CounselingWorker} from './staff-counseling.mjs';
export type CounselingGridCell={tone:'done'|'late'|'warn';recordId?:string;date?:string;counselorName?:string;hasContent?:boolean;contractId:string;defaultDate:string};
export type CounselingGridRecord={id:string;employeeContractId:string;date:string;counselorName?:string;hasContent?:boolean;archived?:boolean};
export type CounselingGridRow={workerId:string;name:string;birthDate:string;jobTitle:string};
export function counselingContract(row:Record<string,unknown>):CounselingEmployeeContract;
export function groupedWorkers(rows:Record<string,unknown>[]):CounselingWorker[];
export function quarterRange(year:number,q:number):{start:string;end:string};
export function counselingGrid(input:{workers:CounselingWorker[];records:CounselingGridRecord[];year:number;today:string}):{rows:CounselingGridRow[];cells:Record<string,Record<'1'|'2'|'3'|'4',CounselingGridCell|null>>;remaining:(q:number)=>{workerId:string;name:string}[]};
