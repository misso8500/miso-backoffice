export const newRecipientSteps=[{id:'call',label:'첫 전화'},{id:'application',label:'신청서'},{id:'survey',label:'실사'},{id:'gradeWait',label:'판정 대기',wait:true},{id:'grade',label:'판정'},{id:'contract',label:'계약 준비'},{id:'tagWait',label:'태그 수령',wait:true},{id:'bundle',label:'파일 묶음'},{id:'firstVisit',label:'첫 방문'}];
const T=(id,step,label,filed,file,extra={})=>({id,step,label,filed,file,...extra});
const B=(id,label,source,extra={})=>({id,label,source,...extra});
const bundleBase={
 emergencyContact:B('emergencyContact','비상 연락망','paper'),
 emergencyGuide:B('emergencyGuide','응급상황 대응지침','hwp',{template:'emergency-guide.hwp',templateName:'응급상황 대응지침.hwp'}),
 contract:B('contract','계약서(개인정보동의서 포함)','hwp',{template:'contract.hwp',templateName:'재가급여계약서.hwp',kind:'contract'}),
 certificate:B('certificate','장기요양 인정서','drive',{kind:'certificate'}),
 carePlanUse:B('carePlanUse','개인별 장기요양 계획서','drive',{kind:'carePlanUse'}),
 welfareEquipment:B('welfareEquipment','복지용구 급여확인서','drive',{kind:'welfareEquipment'}),
 servicePlan:B('servicePlan','장기요양급여 제공계획서','drive',{kind:'servicePlan'}),
 locationConsent:B('locationConsent','장기요양요원 개인위치 동의서','hwp',{template:'location-consent.hwp',templateName:'장기요양요원 개인위치 동의서.hwp'}),
 careGuide11:B('careGuide11','수급자 급여 제공자료 11종(동의서 포함)','hwp',{template:'care-guide-11.hwp',templateName:'수급자 급여 제공자료 11종.hwp'}),
 educationConfirm:B('educationConfirm','수급자 교육 확인서','hwp',{template:'education-confirm.hwp',templateName:'수급자 교육 확인서.hwp'}),
 rfidConsent:B('rfidConsent','수급자 RFID 태그 정보 이용 동의서','hwp',{template:'rfid-consent.hwp',templateName:'RFID 태그정보 이용 동의서.hwp'}),
 calendar:B('calendar','월별 방문요양 제공달력','service',{monthly:true,view:'recipientServices'}),
 statement:B('statement','월별 급여비용 명세서','service',{monthly:true,view:'copay'}),
 recordCopy:B('recordCopy','제공기록지 사본(RFID)','paper',{monthly:true}),
 unprovidedRecord:B('unprovidedRecord','미제공기록지 – 원본 대조필','hwp',{monthly:true,template:'service-record.hwp',templateName:'급여제공기록지.hwp'}),
 statusChange:B('statusChange','상태변화','hwp',{monthly:true,template:'status-change.hwp',templateName:'상태변화 기록지.hwp'}),
 receipt:B('receipt','본인부담금 영수증','service',{monthly:true,view:'copay'}),
 needsAssessment:B('needsAssessment','욕구사정·CIST·낙상·욕창','hwp',{template:'needs-assessment.hwp',templateName:'욕구사정기록지·CIST.hwp',kind:'assessment'})};
const bundleOrder={
 r:['emergencyContact','emergencyGuide','contract','certificate','carePlanUse','welfareEquipment','servicePlan','locationConsent','careGuide11','educationConfirm','rfidConsent','calendar','statement','recordCopy','unprovidedRecord','statusChange','receipt'],
 c:['contract','certificate','carePlanUse','welfareEquipment','servicePlan','locationConsent','needsAssessment','calendar','recordCopy','unprovidedRecord','statusChange']};
const planCount={r:8,c:6};
// 수급자용(r) 17줄·센터용(c) 11줄. group은 목차 구분 머리(이용계획서 / 수급자 제공 자료)다.
export const bundleItems=['r','c'].flatMap(copy=>bundleOrder[copy].map((key,i)=>({...bundleBase[key],copy,group:i<planCount[copy]?'plan':'provided'})));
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
 T('welfareEquipment','grade','복지용구 급여확인서',true,'welfareEquipment'),
 T('recruit','grade','요양보호사 구인 시작',false,null),
 T('contract','contract','장기요양급여 계약서',true,'contract'),
 T('privacyConsent','contract','개인정보 수집·이용 동의서',true,'privacyConsent'),
 T('notice','contract','급여계약 통보(포털)',false,null),
 T('tagApply','contract','RFID 태그 신청(포털)',false,null),
 T('assessment','contract','욕구사정·초기 평가지',true,'assessment'),
 T('servicePlan','contract','급여제공계획서',true,'servicePlan',{auto:'plan'}),
 T('calendar','contract','첫 달 서비스 달력',false,null,{auto:'calendar'}),
 T('matching','contract','요양보호사 매칭',false,null,{auto:'assignee'}),
 ...bundleItems.map(b=>T('bundle.'+b.copy+'.'+b.id,'bundle',b.label,false,null,{monthly:Boolean(b.monthly)})),
 T('signTag','firstVisit','서명·간인 받음, 태그 부착',true,null)];
export const holdReasons={ungraded:'등급외',dropped:'중도 포기',consultOnly:'상담만'};
const messages={ungraded:name=>`${name}님, 지난번 장기요양 등급 판정 결과가 아쉬웠습니다. 상태가 달라지셨다면 언제든 다시 신청을 도와드리겠습니다. 편하실 때 연락 주세요.`,dropped:name=>`${name}님, 안녕하세요. 지난번 진행하던 장기요양 서비스 이용은 어떻게 되셨는지 안부 여쭙니다. 다시 진행하시려면 신청부터 도와드리겠습니다.`,consultOnly:name=>`${name}님, 안녕하세요. 지난 상담 이후 장기요양 서비스 이용을 다시 생각해 보셨는지 연락드렸습니다. 재신청을 원하시면 말씀해 주세요.`};
export const reapplyMessage=(reason,name)=>(messages[reason]||messages.consultOnly)(name);
const seoulDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
// 시각이 붙은 값은 서울 날짜로 바꾼다(UTC 자르기는 밤 9시 이후 하루가 밀린다).
const ymd=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}/.test(v))return null;if(v.length===10)return v;const t=new Date(v);return Number.isNaN(t.getTime())?v.slice(0,10):seoulDate.format(t);};
const maxDate=list=>list.map(ymd).filter(Boolean).sort().at(-1)||null;
const dayNumber=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)/86400000;};
// 이 날(서울) 전에 한 ⑤ 이후·signTag 체크만 이전 기록 근거로 본다(복지용구 칸·묶음 줄).
const bundleRulesSince='2026-12-30';
const waitSteps={gradeWait:{prev:'survey',next:'grade'},tagWait:{prev:'contract',next:'bundle'}};
export function newRecipientProgress(checklist,evidence,today){
 const rec=evidence.recipient,autoOn={contact:Boolean(evidence.created),fax:Boolean(evidence.faxedAt),grade:Boolean(rec?.grade),plan:Boolean(rec?.plan),calendar:Boolean(rec?.calendar),assignee:Boolean(rec?.assignee)};
 const cells={},missing=[],touched={};
 // 예전 카드(⑥을 이미 지났거나 계약 완료)는 묶음 줄을 모두 이전 기록으로 본다.
 const pastMark=x=>Boolean(x&&(x.legacy||[x.doneAt,x.filedAt].some(v=>{const d=ymd(v);return d&&d<bundleRulesSince;})));
 const legacyBundle=Boolean(checklist?.bundlePrint?.doneAt||checklist?.bundlePrint?.legacy||pastMark(checklist?.signTag)||evidence.stage==='contracted'); // signTag는 "⑦ 이후"를 대신하는 근거다.
 // ④ 복지용구 급여확인서는 나중에 생긴 칸이다. ⑤ 이후 진행 흔적이 있는 카드는 이 칸을 이전 기록으로 본다(사용자가 직접 적은 값은 그대로 둔다).
 const pastGrade=evidence.stage==='contracted'||pastMark(checklist?.bundlePrint)||newRecipientTasks.some(t=>!t.monthly&&['contract','tagWait','bundle','firstVisit'].includes(t.step)&&pastMark(checklist?.[t.id]));
 for(const t of newRecipientTasks){
  const own=checklist?.[t.id]||{};
  const e=t.step==='bundle'&&legacyBundle?{...own,legacy:true}:t.id==='welfareEquipment'&&pastGrade&&!(own.doneAt||own.filedAt||own.na)?{...own,legacy:true}:own,na=Boolean(e.na)||(t.id==='agentId'&&!evidence.hasAgent);
  const legacy=Boolean(e.legacy),manual=legacy||(t.date?Boolean(e.date):Boolean(e.doneAt)),done=t.auto&&autoOn[t.auto]?'auto':manual?'manual':null;
  const filed=t.filed?legacy||Boolean(e.filedAt):null,file=t.file?legacy||Boolean(evidence.files?.[t.file]):null;
  cells[t.id]={done,filed,file,na,legacy};
  if(!t.monthly&&(Boolean(e.na)||done||filed||file))touched[t.step]=true;
  if(na||t.monthly)continue;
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
 const bundle={r:{missing:0},c:{missing:0}};
 for(const m of missing){const mm=/^bundle\.([rc])\./.exec(m.taskId);if(mm)bundle[mm[1]].missing++;}
 return {step,waitStart,waitDays,missing,cells,complete,bundle};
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

// 목차 표지(HTML 인쇄와 묶음 PDF가 같이 쓴다). 구분 머리는 사용자 샘플 문구 그대로(센터용은 띄어쓰기 없음).
export const bundleTitles={r:'수급자용',c:'센터용'};
export const bundleGroups={r:{plan:'이용계획서',provided:'수급자 제공 자료'},c:{plan:'이용계획서',provided:'수급자 제공자료'}};
/** 목차 표지에 넣을 줄: 해당 없음은 빼고 1부터 다시 번호를 매긴다. 줄이 모두 빠진 구분 머리는 나오지 않는다. */
export function tocRows(progress,copy){
 return bundleItems.filter(b=>b.copy===copy&&!progress?.cells?.[`bundle.${copy}.${b.id}`]?.na).map((b,i)=>({no:i+1,id:b.id,label:b.label,group:b.group,monthly:Boolean(b.monthly)}));
}
