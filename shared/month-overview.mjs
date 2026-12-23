// Match the saved ledger, independent of automatically prepared rows in the editor.
const compact=value=>value.replace(/\s/g,'');
export function missingPayroll(payroll) {
  const lines=payroll.status==='draft'?payroll.rows.filter(r=>r.fixed||r.hours>0):payroll.snapshot?.lines??[];
  const names=new Set(lines.map(l=>compact(l.workerName)));
  return worker=>!names.has(compact(worker));
}
export function missingPairs(visits,payroll) {
  const missing=missingPayroll(payroll);
  return new Set(visits.filter(v=>missing(v.worker)).map(v=>JSON.stringify([v.number,compact(v.name),compact(v.worker)]))).size;
}
export function reviewFilter(entry,filter) {
  if(filter==='전체')return true;
  if(filter==='확인 필요')return entry.open;
  if(filter==='자료 범위 미확인')return !entry.orphan&&entry.item.flags.includes(filter);
  if(filter==='미해결 전송 누락')return entry.open&&!entry.orphan&&entry.item.flags.includes('전송기록 없음');
  if(filter==='수기 처리 중')return entry.open&&!entry.orphan&&entry.history.at(-1)?.reason==='수기 제공기록';
  if(filter==='수기 제공기록')return entry.history.at(-1)?.reason==='수기 제공기록';
  return entry.status===filter||entry.item.flags.includes(filter);
}
