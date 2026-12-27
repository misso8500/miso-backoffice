export type Transfer = {
  number:string; name:string; worker:string; service:string; kind:string;
  minutes:number|null; start:string; end:string|null; active:boolean;
};
export function normalizeTransfers(input:unknown,month:string):Transfer[];
export function compareTransfers(previous:Transfer[],incoming:Transfer[]):{
  added:Transfer[]; replacements:Transfer[]; removed:Transfer[]; retained:Transfer[]; same:number; merged:Transfer[];
};
