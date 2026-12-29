export type Transfer = {
  number:string; name:string; worker:string; service:string; kind:string;
  minutes:number|null; start:string; end:string|null; active:boolean;
  /** 전송수정일 "YYYY-MM-DD HH:MM". 있으면 서비스제공 시각은 수정 후 값이다. */
  correctedAt?:string;
};
export function normalizeTransfers(input:unknown,month:string):Transfer[];
export function compareTransfers(previous:Transfer[],incoming:Transfer[]):{
  added:Transfer[]; replacements:Transfer[]; removed:Transfer[]; retained:Transfer[]; same:number; merged:Transfer[];
};
