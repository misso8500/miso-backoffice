import {normalizeName} from '../shared/service-calendar.mjs';
import {reasons} from '../shared/calendar-exceptions.mjs';

export function dashboardMonths(end) {
  const [year,month]=end.split('-').map(Number);
  return Array.from({length:6},(_,i)=>new Date(Date.UTC(year,month-6+i,1)).toISOString().slice(0,7));
}

export function summarizeMonth(month,batch,cases,claims,metric=null) {
  const current=cases.filter(c=>!c.orphan);
  const plans=current.filter(c=>c.item.plan);
  const checked=plans.filter(c=>c.item.actual||c.item.flags.includes('전송기록 없음'));
  const visits=current.filter(c=>c.item.actual);
  const days=new Map();
  for(const {item} of visits) {
    const worker=normalizeName(item.actual.worker);
    if(!worker)continue;
    if(!days.has(worker))days.set(worker,new Set());
    days.get(worker).add(item.date);
  }
  const known=visits.filter(c=>c.item.actual.end&&c.item.actual.minutes>0);
  const done=current.filter(c=>c.status==='예외 처리 완료');
  const countByReason=Object.fromEntries(reasons.map(reason=>[
    reason,done.filter(c=>c.history.at(-1)?.reason===reason).length
  ]));
  const recipients=rows=>new Set(rows.map(c=>c.item.number)).size;
  const summary={
    month,through:batch.through,
    planned:plans.length||null,scheduledPeople:recipients(plans)||null,
    visits:batch.version?visits.length:null,
    recipients:batch.version?recipients(visits):null,
    workers:batch.version?days.size:null,
    singleDay:batch.version?[...days.values()].filter(d=>d.size===1).length:null,
    minutes:batch.version&&known.length===visits.length?known.reduce((n,c)=>n+c.item.actual.minutes,0):null,
    incomplete:batch.version?visits.length-known.length:null,
    missing:batch.version&&batch.through&&checked.length?checked.filter(c=>c.item.flags.includes('전송기록 없음')).length:null,
    open:cases.length||batch.version?cases.filter(c=>c.open).length:null,
    reasons:cases.length||batch.version?countByReason:null,
    claims:claims?.reduce((n,c)=>n+c.count,0)??null,
    claimMinutes:claims?.every(c=>c.minutes!=null)?claims.reduce((n,c)=>n+c.minutes,0):null
  };
  if(metric===null)return summary;
  const reason=reasons.includes(metric);
  if(!reason&&!Object.hasOwn(summary,metric))return null;
  const value=reason?summary.reasons?.[metric]??null:summary[metric];
  const result=rows=>({month,metric,value,rows});
  const person=r=>[r.name,r.number?.slice(-4)].filter(Boolean).join(' · ');
  if(metric==='claims'||metric==='claimMinutes'){
    return result((claims??[]).map(r=>[r.date,person(r),r.worker,r.count+'회',r.minutes==null?'시간 미확인':r.minutes+'분']));
  }
  if(metric==='workers'||metric==='singleDay'){
    return result([...days].filter(([,dates])=>metric==='workers'||dates.size===1)
      .map(([name,dates])=>[name,dates.size+'일',[...dates].sort().join(', ')]));
  }
  if(metric==='recipients'||metric==='scheduledPeople'){
    const groups=new Map();
    for(const {item} of metric==='recipients'?visits:plans){
      const group=groups.get(item.number)??{label:person(item),count:0};
      group.count++;
      groups.set(item.number,group);
    }
    return result([...groups.values()].map(g=>[g.label,g.count+'건']));
  }
  let entries;
  switch(metric){
    case 'planned':entries=plans;break;
    case 'visits':case 'minutes':entries=visits;break;
    case 'incomplete':entries=visits.filter(c=>!c.item.actual.end||!(c.item.actual.minutes>0));break;
    case 'missing':entries=checked.filter(c=>c.item.flags.includes('전송기록 없음'));break;
    case 'open':entries=cases.filter(c=>c.open);break;
    default:
      if(!reason)return null;
      entries=done.filter(c=>c.history.at(-1)?.reason===metric);
  }
  return result(entries.map(({item,status,orphan})=>{
    const record=metric==='planned'?item.plan:item.actual??item.plan;
    return [item.date,person(item),record?.worker,record?.start,record?.end,
      item.actual&&metric!=='planned'?(item.actual.end&&item.actual.minutes>0?item.actual.minutes+'분':'시간 미확인'):'',
      ...item.flags,orphan?'원본 변경':status].filter(Boolean);
  }));
}
