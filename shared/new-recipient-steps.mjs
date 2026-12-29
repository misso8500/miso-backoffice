export const newRecipientSteps=[{id:'call',label:'첫 전화'},{id:'application',label:'신청서'},{id:'survey',label:'실사'},{id:'gradeWait',label:'판정 대기',wait:true},{id:'grade',label:'판정'},{id:'contract',label:'계약 준비'},{id:'tagWait',label:'태그 수령',wait:true},{id:'bundle',label:'파일 묶음'},{id:'firstVisit',label:'첫 방문'}];
const T=(id,step,label,filed,file,extra={})=>({id,step,label,filed,file,...extra});
export const newRecipientTasks=[
 T('contact','call','연락처·필요 서비스 받기',false,null,{auto:'contact'}),
 T('fax','application','장기요양신청서 팩스',true,'application',{auto:'fax'}),
 T('customerId','application','고객 신분증',false,'customerIdentity'),
 T('agentId','application','대리인 신분증',false,'agentIdentity'),
 T('surveyNotice','survey','실사 안내 문자 보냄',false,null),
 T('surveyDate','survey','실사일',false,null,{date:true}),
 T('gradeReceived','grade','등급·인정번호·유효기간 받음',false,null,{auto:'grade'}),
 T('certificate','grade','장기요양인정서',true,'certificate'),
 T('carePlanUse','grade','개인별장기요양이용계획서',true,'carePlanUse'),
 T('recruit','grade','요양보호사 구인 시작',false,null),
 T('contract','contract','장기요양급여 계약서',true,'contract'),
 T('privacyConsent','contract','개인정보 수집·이용 동의서',true,'privacyConsent'),
 T('notice','contract','급여계약 통보(포털)',false,null),
 T('tagApply','contract','RFID 태그 신청(포털)',false,null),
 T('assessment','contract','욕구사정·초기 평가지',true,'assessment'),
 T('servicePlan','contract','급여제공계획서',true,'servicePlan',{auto:'plan'}),
 T('calendar','contract','첫 달 서비스 달력',false,null,{auto:'calendar'}),
 T('matching','contract','요양보호사 매칭',false,null,{auto:'assignee'}),
 T('bundlePrint','bundle','목차 2부 인쇄·철함',true,null),
 T('signTag','firstVisit','서명·간인 받음, 태그 부착',true,null)];
export const holdReasons={ungraded:'등급외',dropped:'중도 포기',consultOnly:'상담만'};
const messages={ungraded:name=>`${name}님, 지난번 장기요양 등급 판정 결과가 아쉬웠습니다. 상태가 달라지셨다면 언제든 다시 신청을 도와드리겠습니다. 편하실 때 연락 주세요.`,dropped:name=>`${name}님, 안녕하세요. 지난번 진행하던 장기요양 서비스 이용은 어떻게 되셨는지 안부 여쭙니다. 다시 진행하시려면 신청부터 도와드리겠습니다.`,consultOnly:name=>`${name}님, 안녕하세요. 지난 상담 이후 장기요양 서비스 이용을 다시 생각해 보셨는지 연락드렸습니다. 재신청을 원하시면 말씀해 주세요.`};
export const reapplyMessage=(reason,name)=>(messages[reason]||messages.consultOnly)(name);
const seoulDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
// 시각이 붙은 값은 서울 날짜로 바꾼다(UTC 자르기는 밤 9시 이후 하루가 밀린다).
const ymd=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}/.test(v))return null;if(v.length===10)return v;const t=new Date(v);return Number.isNaN(t.getTime())?v.slice(0,10):seoulDate.format(t);};
const maxDate=list=>list.map(ymd).filter(Boolean).sort().at(-1)||null;
const dayNumber=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)/86400000;};
const waitSteps={gradeWait:{prev:'survey',next:'grade'},tagWait:{prev:'contract',next:'bundle'}};
export function newRecipientProgress(checklist,evidence,today){
 const rec=evidence.recipient,autoOn={contact:Boolean(evidence.created),fax:Boolean(evidence.faxedAt),grade:Boolean(rec?.grade),plan:Boolean(rec?.plan),calendar:Boolean(rec?.calendar),assignee:Boolean(rec?.assignee)};
 const cells={},missing=[],touched={};
 for(const t of newRecipientTasks){
  const e=checklist?.[t.id]||{},na=Boolean(e.na)||(t.id==='agentId'&&!evidence.hasAgent);
  const legacy=Boolean(e.legacy),manual=legacy||(t.date?Boolean(e.date):Boolean(e.doneAt)),done=t.auto&&autoOn[t.auto]?'auto':manual?'manual':null;
  const filed=t.filed?legacy||Boolean(e.filedAt):null,file=t.file?legacy||Boolean(evidence.files?.[t.file]):null;
  cells[t.id]={done,filed,file,na,legacy};
  if(Boolean(e.na)||done||filed||file)touched[t.step]=true;
  if(na)continue;
  if(!done)missing.push({taskId:t.id,field:'done'});
  else{if(t.filed&&!filed)missing.push({taskId:t.id,field:'filed'});if(t.file&&!file)missing.push({taskId:t.id,field:'file'});}
 }
 const incomplete=step=>missing.some(m=>newRecipientTasks.find(t=>t.id===m.taskId).step===step);
 const complete=!newRecipientSteps.some(s=>!s.wait&&incomplete(s.id));
 let step='firstVisit';
 if(!complete)for(const s of newRecipientSteps){
  if(s.wait){if(!touched[waitSteps[s.id].next]){step=s.id;break;}continue;}
  if(incomplete(s.id)){step=s.id;break;}
 }
 let waitStart=null,waitDays=null;
 if(newRecipientSteps.find(s=>s.id===step).wait){
  const own=id=>checklist?.[id]||{},inStep=name=>newRecipientTasks.filter(t=>t.step===name&&!cells[t.id].na);
  if(step==='gradeWait')waitStart=ymd(own('surveyDate').date)||maxDate(inStep('survey').map(t=>own(t.id).doneAt))||ymd(evidence.legacyWaitingAt);
  else waitStart=ymd(own('tagApply').doneAt)||maxDate(inStep('contract').flatMap(t=>[own(t.id).doneAt,own(t.id).filedAt]));
  if(waitStart&&waitStart<=today)waitDays=dayNumber(today)-dayNumber(waitStart);
 }
 return {step,waitStart,waitDays,missing,cells,complete};
}
export function legacyStageToState(stage,stageReason){
 const mark=(checklist,steps)=>{for(const t of newRecipientTasks)if(steps.includes(t.step)){checklist[t.id]={legacy:true};}return checklist;};
 if(stage==='consulting')return {checklist:mark({},['call'])};
 if(stage==='visit_planned')return {checklist:mark({},['call','application'])};
 if(stage==='waiting')return {checklist:mark({},['call','application','survey'])};
 if(stage==='deferred')return {checklist:mark({},['call']),hold:{reason:'consultOnly',note:stageReason,recontactDate:'',result:''}};
 if(stage==='lost')return {checklist:{},closed:'lost'};
 if(stage==='contracted')return {checklist:{},closed:'converted'};
 return {checklist:{}};
}
