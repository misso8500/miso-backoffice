const clean = (text) => text.replace(/\s/g,'');
function indexBy(items,key) {
  const result=new Map();
  for(const item of items) {
    const k=key(item);
    const group=result.get(k) ?? [];
    group.push(item);
    result.set(k,group);
  }
  return result;
}

export function transferPairs(rows,people,workers) {
  const recipients=indexBy(people,p=>clean(p.longTermCareNumber||'').replace(/-/g,'').toUpperCase());
  const staff=indexBy(workers,w=>clean(w.name));
  const pairs=new Map();
  for(const visit of rows) {
    if(!visit.active) continue;
    const day=visit.start.slice(0,10);
    const persons=recipients.get(visit.number) ?? [];
    const person=persons.length===1 && clean(persons[0].name)===clean(visit.name) ? persons[0] : undefined;
    const candidates=(staff.get(clean(visit.worker)) ?? []).filter(w=>
      (!w.contractStartDate||w.contractStartDate<=day) && (!w.contractEndDate||day<=w.contractEndDate));
    const employee=candidates.length===1 ? candidates[0] : undefined;
    const issue=!person?'수급자 확인':!candidates.length?'직원·계약기간 확인':!employee?'동명이인·계약 확인':
      employee.jobTitle&&!employee.jobTitle.includes('요양보호사')?'직원 정보 확인':
      !['방문요양','가족요양'].includes(visit.service)?'급여종류 확인':'';
    const key=JSON.stringify([visit.number,clean(visit.name),clean(visit.worker),employee?.id,issue]);
    let pair=pairs.get(key);
    if(!pair) {
      pair={key,name:visit.name,number:visit.number,worker:visit.worker,recipientId:person?.id,employee,
        visits:[],days:[],minutes:0,incomplete:0,issue};
      pairs.set(key,pair);
    }
    pair.visits.push(visit);
    if(!pair.days.includes(day)) pair.days.push(day);
    if(!visit.end || !visit.minutes) pair.incomplete++;
    else pair.minutes+=visit.minutes;
  }
  return [...pairs.values()];
}

export function unlinked(pair,assignments) {
  return !!pair.issue || !pair.employee || !pair.recipientId ||
    !assignments[pair.recipientId]?.some(w=>w.workerId===pair.employee.id);
}
