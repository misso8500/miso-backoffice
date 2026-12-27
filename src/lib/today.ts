type Visit={rounding?:{status:string}|null;task?:{status:string}|null;visitedDates?:string[]};
export function visitCompleted(row:Visit){
  return row.rounding?.status==='visited'||row.task?.status==='done'||Boolean(row.visitedDates?.length);
}

type Bill={sourceTotal?:number|null;copay?:number;extra?:number;payment?:{amount:number}|null};
export function hasBalance(row:Bill){
  const due=row.sourceTotal??((row.copay??0)+(row.extra??0));
  return due>(row.payment?.amount??0);
}
