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

function apply(target,c) {
  if(!target.original)target.original=plain(target);
  target.changeId=c.id;
  if(c.kind==='cancel')target.cancelled=true;
  else if(c.kind==='time'){target.start=c.after.start;target.end=c.after.end;}
  else if(c.kind==='substitute'){
    target.worker=name(c.after.worker);
    if(c.after.worker?.id)target.workerId=c.after.worker.id;
  }
}

// planVisits: the current effective plan. Rejects ambiguous targets and same-time collisions.
export function validateChange(planVisits,change) {
  if(change.kind==='revert')return {ok:true};
  const day=planVisits.filter(v=>v.date===change.date&&!v.cancelled);
  let target;
  if(change.kind!=='add') {
    const hits=day.filter(v=>sameTime(v,change.before));
    if(hits.length!==1)return {ok:false,reason:'바꿀 방문을 하나로 찾을 수 없어요'};
    target=hits[0];
  }
  if(change.after&&day.some(v=>v!==target&&v.start===change.after.start&&v.end===change.after.end))
    return {ok:false,reason:'같은 날 같은 시간 방문이 이미 있어요'};
  return {ok:true};
}

export function effectivePlan(calendarVisits,changes) {
  const visits=calendarVisits.map(v=>({...v}));
  const warnings=[];
  const active=activeChanges(changes);
  for(const c of active) {
    if(c.kind==='add') {
      const found=visits.find(v=>!v.cancelled&&!v.changeId&&matchesAfter(v,c.after));
      if(found){warnings.push({changeId:c.id,kind:'applied-in-calendar'});continue;}
      visits.push(entry(c.after,{kind:'방문',changeId:c.id,origin:c.id}));
      continue;
    }
    const target=visits.find(v=>!v.cancelled&&sameTime(v,c.before));
    if(!target) {
      // The change wins over a new calendar version. A single unclaimed visit that day is taken as the same visit.
      const claimed=active.filter(o=>o!==c&&o.date===c.date&&o.before);
      const unmatched=visits.filter(v=>v.date===c.date&&!v.changeId&&!v.cancelled&&!claimed.some(o=>sameTime(v,o.before)));
      if(c.after&&unmatched.some(v=>matchesAfter(v,c.after)))warnings.push({changeId:c.id,kind:'applied-in-calendar'});
      else if(unmatched.length===1) {
        warnings.push({changeId:c.id,kind:'calendar-differs'});
        apply(unmatched[0],c);
      }
      else {
        warnings.push({changeId:c.id,kind:'visit-missing'});
        // origin은 나중 변경이 덮지 않는 처음 기록 id(이미지에서 같은 방문을 짝짓는 데 쓴다). 시간 변경은 after에 요원이 없어 before에서 잇는다.
        if(c.after)visits.push(entry(c.after.worker===undefined&&c.before?.worker!==undefined?{...c.after,worker:c.before.worker}:c.after,{kind:'방문',changeId:c.id,origin:c.id,original:entry(c.before)}));
      }
      continue;
    }
    if(!target.changeId&&c.kind==='substitute'&&matchesAfter(target,c.after)) {
      warnings.push({changeId:c.id,kind:'applied-in-calendar'});continue;
    }
    apply(target,c);
  }
  return {visits,warnings};
}

export function canRevert(changes,id) {
  const active=activeChanges(changes);
  const change=active.find(c=>c.id===id);
  if(!change)return {ok:false,reason:'되돌릴 수 없는 변경입니다'};
  const later=active.filter(c=>order(c,change)>0&&c.date===change.date);
  const blocked=later.some(c=>change.after?sameTime(c.before,change.after):sameTime(c.before,change.before));
  if(blocked)return {ok:false,reason:'나중 변경을 먼저 되돌리세요'};
  if(change.kind==='cancel'&&later.some(c=>sameTime(c.after,change.before)))
    return {ok:false,reason:'그 시간에 다른 방문이 들어와 있어 되돌릴 수 없어요'};
  return {ok:true};
}
