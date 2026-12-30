export type Transfer = {
  number:string; name:string; worker:string; service:string; kind:string;
  minutes:number|null; start:string; end:string|null; active:boolean;
  /** 전송수정일 "YYYY-MM-DD HH:MM". 있으면 서비스제공 시각은 수정 후 값이다. */
  correctedAt?:string;
  /** 어느 엑셀에서 왔는지. 저장용이며 합친 결과에는 없다. */
  source?:'worker'|'realtime';
  /** 요양요원전송내역에 짝이 없는 실시간전송내용 행. */
  outside?:true;
};
export function normalizeTransfers(input:unknown,month:string):Transfer[];
export function mergeSources(worker:Transfer[]|null,realtime:Transfer[]|null):Transfer[];
export function compareTransfers(previous:Transfer[],incoming:Transfer[]):{
  added:Transfer[]; replacements:Transfer[]; removed:Transfer[]; retained:Transfer[]; same:number; merged:Transfer[];
};
