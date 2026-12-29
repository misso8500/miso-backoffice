// Merge recorded schedule changes into a calendar plan.
const name=(w)=>typeof w==='string'?w:w?.name??'';
const sameTime=(a,b)=>a&&b&&a.date===b.date&&a.start===b.start&&a.end===b.end;
const order=(a,b)=>a.createdAt.localeCompare(b.createdAt)||String(a.id).localeCompare(String(b.id));

export function activeChanges(changes) {
  const reverted=new Set(changes.filter(c=>c.kind==='revert').map(c=>c.targetId));
  return changes.filter(c=>c.kind!=='revert'&&!reverted.has(c.id)).sort(order);
}

// Plan entries keep the calendar shape (worker is a name string).
const entry=(visit,base={})=>{
  const out={...base,date:visit.date,start:visit.start,end:visit.end};
  if(visit.worker!==undefined)out.worker=name(visit.worker);
  if(typeof visit.worker==='object'&&visit.worker?.id)out.workerId=visit.worker.id;
  return out;
};
const plain=(v)=>({date:v.date,start:v.start,end:v.end,worker:v.worker});
const matchesAfter=(v,after)=>sameTime(v,after)&&(after.worker===undefined||name(v.worker)===name(after.worker));

export function effectivePlan(calendarVisits,changes) {
  const visits=calendarVisits.map(v=>({...v}));
  const warnings=[];
  for(const c of activeChanges(changes)) {
    if(c.kind==='add') {
      const found=visits.find(v=>!v.cancelled&&!v.changeId&&matchesAfter(v,c.after));
      if(found){warnings.push({changeId:c.id,kind:'applied-in-calendar'});continue;}
      visits.push(entry(c.after,{kind:'방문',changeId:c.id}));
      continue;
    }
    const target=visits.find(v=>!v.cancelled&&sameTime(v,c.before));
    if(!target) {
      const fresh=visits.filter(v=>v.date===c.date&&!v.changeId);
      if(c.after&&fresh.some(v=>matchesAfter(v,c.after)))warnings.push({changeId:c.id,kind:'applied-in-calendar'});
      else {
        warnings.push({changeId:c.id,kind:fresh.length?'calendar-differs':'visit-missing'});
        // The record wins over the new calendar: keep showing the changed visit.
        if(c.after)visits.push(entry(c.after,{kind:'방문',changeId:c.id,original:entry(c.before)}));
      }
      continue;
    }
    if(!target.changeId&&c.kind==='substitute'&&matchesAfter(target,c.after)) {
      warnings.push({changeId:c.id,kind:'applied-in-calendar'});continue;
    }
    if(!target.original)target.original=plain(target);
    target.changeId=c.id;
    if(c.kind==='cancel')target.cancelled=true;
    else if(c.kind==='time'){target.start=c.after.start;target.end=c.after.end;}
    else if(c.kind==='substitute'){
      target.worker=name(c.after.worker);
      if(c.after.worker?.id)target.workerId=c.after.worker.id;
    }
  }
  return {visits,warnings};
}

export function canRevert(changes,id) {
  const active=activeChanges(changes);
  const change=active.find(c=>c.id===id);
  if(!change)return {ok:false,reason:'되돌릴 수 없는 변경입니다'};
  const later=active.filter(c=>order(c,change)>0&&c.date===change.date);
  const blocked=later.some(c=>change.after?sameTime(c.before,change.after):sameTime(c.before,change.before));
  return blocked?{ok:false,reason:'나중 변경을 먼저 되돌리세요'}:{ok:true};
}
