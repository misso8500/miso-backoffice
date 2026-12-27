export type ManualRecord={
  birth:string;grade:string;institution:string;code:string;worker:string;
  start:string;end:string;total:string;notes:string[];tasks:boolean[];times:string[];changes:string[];counts:string[];
};
export const tasks:[string,number][];
export const times:[string,number][];
export const changes:[string,number][];
export const counts:[string,number][];
export function validateRecord(value:ManualRecord):string;
