const clean=value=>value.replace(/\s/g,'');

export function conditionType(contract,recipientId,days,confirmed=false) {
  const types=new Set();
  const all=contract?.workConditions?.conditions;
  if(!Array.isArray(all))return;
  for(const day of days) {
    const valid=all.filter(c=>c.recipientId===recipientId&&c.matchingStatus!=='pending'&&
      c.effectiveStartDate&&c.effectiveStartDate<=day&&day<=c.effectiveEndDate&&
      (c.matchingStatus==='active'||day<c.statusDate));
    if(!valid.length||confirmed&&(valid.length!==1||valid[0].documentStatus!=='confirmed'))return;
    for(const c of valid) {
      if(c.familyCare||['가족','가족요양'].includes(c.serviceType?.trim()))types.add('가족');
      else if(['방문','방문요양'].includes(c.serviceType?.trim()))types.add('방문');
      else return;
    }
  }
  return types.size===1?[...types][0]:undefined;
}

// A change in actual providers is evidence for review, never an instruction to end a link.
export function providerChange(pair,peers,previous) {
  if(!pair.employee||pair.issue)return '';
  const others=peers.filter(p=>p.employee&&!p.issue&&p.employee.id!==pair.employee.id);
  const first=pair.days[0];
  if(others.some(p=>p.employee.contractEndDate&&p.employee.contractEndDate<first&&
    p.days.at(-1)<first))return '교체 후보';
  if(pair.days.length===1&&others.some(p=>p.days.length>1))return '대체 후보';
  if(previous.has(pair.employee.id))return '전월 계속';
  return others.length?'복수 제공':'신규 연결';
}

export function assignmentDecision(pair,person,contract,removed) {
  const worker=pair.employee;
  if(pair.issue||!person||!worker)return {reason:pair.issue||'명부 확인'};
  const existing=person.workers.find(w=>w.workerId===worker.id);
  const type=conditionType(contract,person.id,pair.days,true);
  if(existing&&person.checked) {
    if(type&&type!==existing.serviceType)return {reason:'배정 구분 확인'};
    return {existing:true};
  }
  if(removed||existing)return {reason:'직접 해제한 배정'};
  if(!person.enabled||person.isDraft||person.servicePaused)return {reason:'수급자 상태 확인'};
  if(!worker.enabled||worker.profileOnly||!worker.contractStartDate||!worker.contractEndDate)return {reason:'근로계약 확인'};
  if(pair.incomplete)return {reason:'제공 기록 확인'};
  if(!type)return {reason:'확정 근무조건 확인'};
  if(pair.visits.some(v=>v.service==='가족요양'&&type!=='가족'))return {reason:'급여종류 확인'};
  if(pair.days.some(day=>!person.serviceStartDate||!person.serviceEndDate||
    day<person.serviceStartDate||day>person.serviceEndDate))return {reason:'이용계약 기간 확인'};
  for(const day of pair.days) {
    const plans=person.schedule.filter(item=>item.date===day);
    if(plans.length&&!plans.some(p=>clean(p.worker)===clean(pair.worker)&&p.kind===type))
      return {reason:'예정 제공자·구분 확인'};
  }
  return {type};
}
