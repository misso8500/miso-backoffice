import {normalizeProspectDocuments,verifyProspectDocuments,listProspectFiles,prospectReader} from './prospect-documents.mjs';
import {workError} from './work-tasks.mjs';
import {workDate,workRequestId} from './work-journal.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {prospectStages,prospectActivityKinds,prospectClosed} from '../shared/prospects.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {normalizeDelegation} from '../shared/delegation.mjs';
import {blankSchedule,normalizeSchedule} from '../shared/bundle-forms.mjs';
import {applicationChoices,applicationTexts,blankApplication} from '../shared/care-application.mjs';
import {maskedSecrets,openSecrets,sameSecrets,sealSecrets,withoutSecrets} from './prospect-secrets.mjs';
import {newRecipientTasks,newRecipientProgress,legacyStageToState,holdReasons} from '../shared/new-recipient-steps.mjs';
import {assertRecipientFree,connectRecipient,findRecipients,registerRecipient} from './prospect-recipients.mjs';
const string=(value,max=1000)=>{if(typeof value!=='string'||value.length>max)throw workError(400,'입력 길이와 내용을 확인해 주세요.');return value.trim();};
// R8b-2부터 stage는 열림·보류·종결·전환만 쓴다. 예전 단계와 체크리스트 없는 기록은 읽을 때 새 형태로 바꾼다.
const currentStages=['intake','deferred','lost','contracted'];
export function upgradeProspect(value){
 let {stage,checklist,hold}=value;const legacy=legacyStageToState(stage,value.stageReason||'');
 if(checklist===undefined||!currentStages.includes(stage))checklist={...legacy.checklist,...(checklist||{})};
 if(!currentStages.includes(stage))stage='intake';
 if(stage==='deferred'&&!hold)hold=legacyStageToState('deferred',value.stageReason||'').hold;
 return {...value,stage,checklist,hold:hold??null};
}
export const prospectFromRow=row=>({residentRegistrationNumber:'',contactResidentRegistrationNumber:'',registeredAddress:'',driveFolderId:'',documents:[],application:null,delegation:null,contractSchedule:blankSchedule(),id:row.id,...upgradeProspect(JSON.parse(row.payload)),version:Number(row.version),createdAt:row.created_at,updatedAt:row.updated_at});
const inList=(values,offset=0)=>values.map((_,i)=>'$'+(i+offset+1)).join(',');
const eventDate=payload=>typeof payload.date==='string'?payload.date:'';
/** 자동 근거를 모아 progress를 계산한다. 근거는 테이블마다 한 번씩만 조회한다. 반환: Map(prospect id → progress) */
export async function loadProspectProgress(q,rows,today=recurrenceToday()){
 const result=new Map();if(!rows.length)return result;
 const ids=rows.map(row=>row.id),fax=new Map(),waiting=new Map(),reappliedAt=new Map(rows.filter(row=>row.reappliedAt).map(row=>[row.id,row.reappliedAt]));
 for(const e of (await q(`SELECT prospect_id,kind,payload,created_at FROM work_prospect_events WHERE kind IN ('application_sent','stage_changed') AND prospect_id IN (${inList(ids)})`,ids)).rows){
  const payload=JSON.parse(e.payload),date=eventDate(payload),target=e.kind==='application_sent'?fax:(payload.legacyStage??payload.value?.stage)==='waiting'?waiting:null;
  // 재신청 전에 쌓인 팩스·대기 근거는 새 판정 흐름에 세지 않는다.
  if(target&&!(reappliedAt.has(e.prospect_id)&&!(e.created_at>reappliedAt.get(e.prospect_id)))&&date>(target.get(e.prospect_id)||''))target.set(e.prospect_id,date);
 }
 // 닫힌 카드는 자동 근거가 필요 없다. 연결 수급자가 삭제되었으면 근거 없이 손 체크로 둔다.
 const linkedIds=[...new Set(rows.filter(row=>row.linkedRecipientId&&!prospectClosed(row.stage)).map(row=>row.linkedRecipientId))],recipients=new Map();
 if(linkedIds.length){
  for(const r of (await q(`SELECT id,care_grade FROM recipients WHERE id IN (${inList(linkedIds)}) AND ${recipientNotDeleted()}`,linkedIds)).rows)recipients.set(r.id,{grade:Boolean(String(r.care_grade??'').trim()),plan:false,calendar:false,assignee:false});
  const alive=[...recipients.keys()];
  if(alive.length)for(const [key,table] of [['plan','recipient_plans'],['calendar','recipient_service_calendars'],['assignee','employment_contract_recipient_assignments']])
   for(const r of (await q(`SELECT DISTINCT recipient_id FROM ${table} WHERE recipient_id IN (${inList(alive)})`,alive)).rows)recipients.get(r.recipient_id)[key]=true;
 }
 for(const row of rows){
  const files=Object.fromEntries((row.documents||[]).map(d=>[d.kind,true])),recipient=!prospectClosed(row.stage)&&recipients.get(row.linkedRecipientId)||undefined;
  result.set(row.id,newRecipientProgress(row.checklist||{},{created:true,faxedAt:fax.get(row.id),legacyWaitingAt:waiting.get(row.id),stage:row.stage,files,recipient,hasAgent:row.application?.agent?row.application.agent!=='none':true},today));
 }
 return result;
}
const taskById=new Map(newRecipientTasks.map(t=>[t.id,t]));
const reapplyKinds=new Set(newRecipientTasks.filter(t=>t.step!=='call'&&t.file).map(t=>t.file));
const version=(row,value)=>{if(!Number.isInteger(value)||value!==(row?Number(row.version):0))throw workError(409,'다른 화면에서 잠재고객 기록이 변경되었습니다. 입력은 유지됩니다. 최신 기록을 불러와 비교해 주세요.');};
function residentNumber(value,label){
 if(value===undefined||value==='')return '';
 if(typeof value!=='string'||!/^\d{6}-?\d{7}$/.test(value.trim()))throw workError(400,`${label}는 숫자 13자리로 입력해 주세요.`);
 const digits=value.replace('-','').trim();return digits.slice(0,6)+'-'+digits.slice(6);
}
function careApplication(value){
 if(value===undefined||value===null)return null;
 if(typeof value!=='object'||Array.isArray(value))throw workError(400,'신청서 내용을 확인해 주세요.');
 const result=blankApplication();
 for(const [key,choices]of Object.entries(applicationChoices)){const choice=value[key]??'';if(choice!==''&&!Object.hasOwn(choices,choice)||choice===''&&['kind','agent'].includes(key))throw workError(400,'신청서에서 고른 항목을 확인해 주세요.');result[key]=choice;}
 for(const [key,max]of Object.entries(applicationTexts))result[key]=string(value[key]??'',max);
 result.agentResidentNumber=residentNumber(value.agentResidentNumber,'대리인 주민번호');result.date=value.date?workDate(value.date):'';
 return result;
}
// 위임장은 직원 id와 이름만 담는다. 이름은 명부에서 다시 읽는다.
function delegation(value,assignees){
 let result;try{result=normalizeDelegation(value);}catch(error){throw workError(400,error.message);}
 if(!result)return null;
 if(result.staffId){const staff=assignees.find(person=>person.id===result.staffId);if(!staff)throw workError(400,'위임장 대리인은 명부에 있는 직원으로 골라 주세요.');result.staffName=staff.name;}else result.staffName='';
 return result;
}
// 묶음 인쇄가 쓰는 연결 수급자 기초정보(카드 화면은 grade·number만 쓴다).
const linkedBasics=row=>({name:row.name??'',birthDate:row.birth_date??'',phone:row.phone??'',address:row.address??'',representativeName:row.representative_name??'',representativeRelation:row.representative_relation??'',representativePhone:row.representative_phone??'',reductionType:row.reduction_type??'',serviceStartDate:row.service_start_date??'',serviceEndDate:row.service_end_date??''});
// 묶음 인쇄의 담당 요양보호사: 연결 수급자에게 지금 유효한 배정(사용 중·초안 아님·계약 기간 안)이 정확히 한 명일 때만 이름, 아니면 null.
async function soleCaregiver(q,recipientId,today=recurrenceToday()){
 const rows=(await q('SELECT c.worker_name,c.enabled,c.is_draft,c.contract_start_date,c.contract_end_date FROM employment_contract_recipient_assignments a JOIN employment_contracts c ON c.id=a.employment_contract_id WHERE a.recipient_id=$1',[recipientId])).rows;
 const valid=rows.filter(r=>Boolean(r.enabled)&&!r.is_draft&&(!r.contract_start_date||r.contract_start_date<=today)&&(!r.contract_end_date||r.contract_end_date>=today));
 const names=[...new Set(valid.map(r=>String(r.worker_name||'').trim()).filter(Boolean))];
 return valid.length===1&&names.length===1?names[0]:null;
}
export function createProspectStore(transaction,dependencies={}){
 const reader=dependencies.reader??prospectReader,env=dependencies.env??process.env;
 const open=row=>{const {secure,...person}=openSecrets(prospectFromRow(row),row.id,env);return person;};
 async function record(q,id,lock=false){const row=(await q(`SELECT * FROM work_prospects WHERE id=$1${lock?q.forUpdate??'':''}`,[id])).rows[0];if(!row)throw workError(404,'잠재고객을 찾을 수 없습니다.');return row;}
 async function detail(q,id){
  const person=open(await record(q,id));
  const linked=person.linkedRecipientId
   ? (await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`,[person.linkedRecipientId])).rows[0]
   : undefined;
  const events=(await q('SELECT e.*,m.name AS actor_name FROM work_prospect_events e JOIN work_members m ON m.id=e.actor_id WHERE e.prospect_id=$1 ORDER BY e.created_at DESC,e.id DESC',[id])).rows;
  const progress=(await loadProspectProgress(q,[person])).get(person.id);
  const caregiverName=linked?await soleCaregiver(q,linked.id):null;
  return {
   prospect:{...person,caregiverName,linkedRecipientName:linked?.name||person.linkedRecipientName||'',linkedRecipient:linked?{grade:String(linked.care_grade??'').trim(),number:String(linked.long_term_care_number??'').trim(),...linkedBasics(linked)}:null,progress},
   events:events.map(e=>({id:e.id,kind:e.kind,...eventPayload(e),actorName:e.actor_name,createdAt:e.created_at})).sort((a,b)=>(b.recordVersion??0)-(a.recordVersion??0))
  };
 }
 const eventPayload=row=>{const payload=JSON.parse(row.payload);return payload.value&&typeof payload.value==='object'?{...payload,value:maskedSecrets(payload.value)}:payload;};
 async function event(q,id,kind,payload,current,eventId){await q('INSERT INTO work_prospect_events(id,prospect_id,kind,payload,actor_id,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[eventId,id,kind,JSON.stringify(payload),current.me.id,new Date().toISOString()]);}
 function normalize(body,current,previous){
  if(!Object.hasOwn(prospectStages,body.stage)||typeof body.archived!=='boolean')throw workError(400,'진행 단계와 보관 상태를 확인해 주세요.');
  const value={name:string(body.name,100),phone:string(body.phone,60),contactName:string(body.contactName,100),contactRelation:string(body.contactRelation,100),contactPhone:string(body.contactPhone,60),address:string(body.address,500),source:string(body.source,200),needs:string(body.needs,5000),stage:body.stage,stageReason:string(body.stageReason,1000),ownerId:string(body.ownerId,100),receivedDate:workDate(body.receivedDate),nextAction:string(body.nextAction,500),nextDate:body.nextDate?workDate(body.nextDate):'',linkedRecipientId:string(body.linkedRecipientId,100),archived:body.archived};
  Object.assign(value,{residentRegistrationNumber:residentNumber(body.residentRegistrationNumber,'고객 주민번호'),contactResidentRegistrationNumber:residentNumber(body.contactResidentRegistrationNumber,'보호자 주민번호'),registeredAddress:string(body.registeredAddress??'',500),application:careApplication(body.application),delegation:delegation(body.delegation,current.assignees),contractSchedule:normalizeSchedule(body.contractSchedule)},normalizeProspectDocuments(body));
  if(!value.name)throw workError(400,'잠재고객 이름을 입력해 주세요.');
  if(value.receivedDate>recurrenceToday())throw workError(400,'접수일은 오늘까지 입력할 수 있습니다.');
  if(value.ownerId&&!current.assignees.some(person=>person.id===value.ownerId))throw workError(400,'명부에 있는 담당자를 선택해 주세요.');
  if(value.nextDate&&!value.nextAction)throw workError(400,'다음 확인일에 할 업무도 함께 입력해 주세요.');
  if(['deferred','lost'].includes(value.stage)&&!value.stageReason)throw workError(400,'유보·종결 사유를 입력해 주세요.');
  if(value.stage==='contracted'&&!value.linkedRecipientId)throw workError(400,'계약을 완료한 수급자를 선택해 연결해 주세요.');
  // 계약·종결·보류로 옮기는 일은 전용 요청(전환·보류·재신청)만 한다. 같은 단계 저장과 예전 단계 값만 받는다.
  if(['contracted','lost','deferred'].includes(value.stage)&&previous?.stage!==value.stage)throw workError(400,'계약·종결·보류는 전용 버튼으로만 바꿀 수 있습니다.');
  // 계약 전 단계의 연결은 연결 전용 요청으로만 바뀐다. 여기서는 기존 연결을 지킨다.
  if(value.stage!=='contracted')value.linkedRecipientId=previous?.linkedRecipientId||'';
  if(prospectClosed(value.stage)){value.nextDate='';value.nextAction='';}
  // 체크리스트·보류·발급일은 전용 요청으로만 바뀐다. 예전 단계로 저장하면 새 형태로 바꿔 기록한다.
  const kept=upgradeProspect({stage:previous?.stage??'intake',stageReason:previous?.stageReason??'',checklist:previous?.checklist??{},hold:previous?.hold??null});
  const legacy=currentStages.includes(value.stage)?null:legacyStageToState(value.stage,value.stageReason);
  Object.assign(value,{checklist:{...legacy?.checklist,...kept.checklist},hold:value.stage==='deferred'?kept.hold:null,issuedAt:previous?.issuedAt||'',...(previous?.reappliedAt?{reappliedAt:previous.reappliedAt}:{})});
  if(legacy)value.stage='intake';
  return value;
 }
 // 등록 요청이 다시 왔을 때 같은 내용인지 본다. 이력에는 가린 주민번호만 있어 처음 저장된 값도 함께 비교한다.
 function sameCreate(original,value,current,row){
  if(original?.actor_id!==current.me.id)return false;
  const saved=JSON.parse(original.payload).value;
  return JSON.stringify(maskedSecrets(saved))===JSON.stringify(maskedSecrets(value))&&(Number(row.version)!==1||sameSecrets(open(row),value));
 }
 const withNotice=(result,notice)=>notice?{...result,notice}:result;
 async function change(id,body,current,kind,request,apply){
  const requestId=workRequestId(body.requestId);
  return transaction(async q=>{
   const old=await record(q,id,true),retry=(await q('SELECT * FROM work_prospect_events WHERE id=$1',[requestId])).rows[0];
   if(retry){const saved=JSON.parse(retry.payload);if(retry.prospect_id===id&&retry.actor_id===current.me.id&&retry.kind===kind&&Object.entries(request).every(([key,value])=>JSON.stringify(saved[key])===JSON.stringify(value)))return withNotice(await detail(q,id),saved.notice);throw workError(409,'이 요청은 이미 처리되었습니다. 다시 불러와 주세요.');}
   version(old,body.version);
   const stored=upgradeProspect(JSON.parse(old.payload));
   if(stored.archived)throw workError(409,'보관된 잠재고객은 복원한 뒤 바꿔 주세요.');
   if(prospectClosed(stored.stage))throw workError(409,'닫힌 카드는 바꿀 수 없습니다.');
   const {eventExtra,notice,...next}=await apply(stored,q);
   await q('UPDATE work_prospects SET payload=$1,version=version+1,updated_at=$2 WHERE id=$3 RETURNING id',[JSON.stringify(next),new Date().toISOString(),id]);
   await event(q,id,kind,{recordVersion:Number(old.version)+1,date:recurrenceToday(),...request,...eventExtra,...(notice?{notice}:{})},current,requestId);
   return withNotice(await detail(q,id),notice);
  });
 }
 return {
  prospects(current){return transaction(async q=>{
   const people=(await q(`SELECT id,name,is_draft,service_start_date,service_end_date FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`,[])).rows;
   const names=new Map(people.map(person=>[person.id,person.name]));
   const rows=(await q('SELECT * FROM work_prospects ORDER BY updated_at DESC,id',[])).rows.map(row=>withoutSecrets(prospectFromRow(row)));
   const progress=await loadProspectProgress(q,rows);
   return {
    prospects:rows.map(person=>({...person,linkedRecipientName:names.get(person.linkedRecipientId)||person.linkedRecipientName||'',progress:progress.get(person.id)})),
    assignees:current.assignees,
    recipientOptions:people.filter(r=>!r.is_draft&&r.service_start_date&&r.service_end_date).map(r=>({id:r.id,name:r.name,startDate:r.service_start_date,endDate:r.service_end_date}))
   };
  });},
  prospect(id){return transaction(q=>detail(q,id));},
  prospectRecipients(id,query){return transaction(async q=>findRecipients(q,open(await record(q,id)),string(query??'',100)));},
  async connectProspectRecipient(id,body,current){
   const requestId=workRequestId(body.requestId),kind={link:'recipient_linked',create:'recipient_created',unlink:'recipient_unlinked'}[body.action];
   if(!kind)throw workError(400,'수급자 연결 방법을 확인해 주세요.');
   return transaction(async q=>{
    const old=await record(q,id,true),retry=(await q('SELECT * FROM work_prospect_events WHERE id=$1',[requestId])).rows[0];
    if(retry){if(retry.prospect_id===id&&retry.actor_id===current.me.id&&retry.kind===kind&&(kind==='recipient_unlinked'||JSON.parse(retry.payload).recipient.id===body.recipientId))return detail(q,id);throw workError(409,'이 요청은 이미 처리되었습니다. 다시 불러와 주세요.');}
    version(old,body.version);
    const person=open(old),stored=JSON.parse(old.payload),now=new Date().toISOString();
    if(person.archived)throw workError(409,'보관된 잠재고객은 복원한 뒤 연결해 주세요.');
    let recipient;
    if(kind==='recipient_unlinked'){
     if(!person.linkedRecipientId)throw workError(409,'연결된 수급자가 없습니다.');
     if(person.stage==='contracted')throw workError(400,'계약 연결 단계에서는 연결을 해제할 수 없습니다. 진행 단계를 먼저 바꿔 주세요.');
     recipient={id:person.linkedRecipientId,name:person.linkedRecipientName||'',fields:[]};
    }else{
     if(person.linkedRecipientId)throw workError(409,'이미 연결된 수급자가 있습니다. 바꾸려면 먼저 연결을 해제해 주세요.');
     recipient=await (kind==='recipient_linked'?connectRecipient:registerRecipient)(q,person,body,now);
    }
    const linked=kind!=='recipient_unlinked';
    await q('UPDATE work_prospects SET payload=$1,version=version+1,updated_at=$2 WHERE id=$3 RETURNING id',[JSON.stringify({...stored,linkedRecipientId:linked?recipient.id:'',linkedRecipientName:linked?recipient.name:''}),now,id]);
    await event(q,id,kind,{recordVersion:Number(old.version)+1,date:recurrenceToday(),recipient},current,requestId);
    return detail(q,id);
   });
  },
  prospectDocumentFiles(folder){return listProspectFiles(folder,reader);},
  async saveProspect(id,body,current){
   const previous=id?open(await transaction(q=>record(q,id))):null;
   if(previous)version(previous,body.version);
   const requestId=workRequestId(body.requestId);
   let value=normalize({...previous,...body},current,previous);
   const verified=await verifyProspectDocuments(value,previous,reader);value={...value,documents:verified.documents};
   return transaction(async q=>{
   const prospectId=id||requestId,old=id?await record(q,id,true):(await q(`SELECT * FROM work_prospects WHERE id=$1${q.forUpdate??''}`,[prospectId])).rows[0];
   if(!id&&old){const original=(await q("SELECT * FROM work_prospect_events WHERE id=$1 AND prospect_id=$2 AND kind='created'",[requestId,prospectId])).rows[0];if(sameCreate(original,value,current,old))return detail(q,prospectId);throw workError(409,'등록 요청이 이미 처리되었습니다. 명단을 다시 불러와 주세요.');}
   version(old,body.version);
   let linkedName='';
   if(value.linkedRecipientId){const linked=(await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[value.linkedRecipientId])).rows[0];const before=old&&JSON.parse(old.payload),existingLink=before?.linkedRecipientId===value.linkedRecipientId&&(before.stage==='contracted'||value.stage!=='contracted');if((!linked||linked.is_draft||!linked.service_start_date||!linked.service_end_date)&&!existingLink)throw workError(400,'계약 정보가 등록된 수급자를 선택해 주세요.');linkedName=linked?.name||(old?JSON.parse(old.payload).linkedRecipientName:'')||'';await assertRecipientFree(q,value.linkedRecipientId,prospectId);}
   const before=old?JSON.parse(old.payload):null,payload=sealSecrets({...value,linkedRecipientName:linkedName,lastContactDate:before?.lastContactDate||''},prospectId,{env,stored:before}),now=new Date().toISOString();
   if(old)await q('UPDATE work_prospects SET payload=$1,version=version+1,updated_at=$2 WHERE id=$3 RETURNING id',[JSON.stringify(payload),now,prospectId]);
   else {const inserted=(await q('INSERT INTO work_prospects(id,payload,version,created_at,updated_at) VALUES($1,$2,1,$3,$3) ON CONFLICT(id) DO NOTHING RETURNING id',[prospectId,JSON.stringify(payload),now])).rows[0];if(!inserted){const original=(await q("SELECT * FROM work_prospect_events WHERE id=$1 AND prospect_id=$2 AND kind='created'",[requestId,prospectId])).rows[0];if(sameCreate(original,value,current,await record(q,prospectId)))return detail(q,prospectId);throw workError(409,'등록 요청이 이미 처리되었습니다. 다시 불러와 주세요.');}}
   const legacyStage=currentStages.includes(body.stage)?undefined:body.stage;
   const kind=!old?'created':before.archived!==value.archived?(value.archived?'archived':'restored'):before.stage!==(legacyStage??value.stage)?'stage_changed':'updated';
   await event(q,prospectId,kind,{legacyStage,recordVersion:Number(old?.version??0)+1,date:recurrenceToday(),before:before?{stage:before.stage,nextAction:before.nextAction,nextDate:before.nextDate}:null,value:maskedSecrets(value)},current,requestId);
   return detail(q,prospectId);
  });},
  // 체크·보류·재신청·전환은 저장된 payload의 일부만 바꾼다. 같은 requestId는 한 번만 적용한다.
  async setProspectTask(id,body,current){
   const task=taskById.get(body.taskId),field=body.field;
   if(!task||!['done','filed','na','date'].includes(field)||field==='done'&&task.date||field==='filed'&&!task.filed||field==='date'&&!task.date)throw workError(400,'할 일과 칸을 확인해 주세요.');
   if(field==='date'?typeof body.value!=='string':typeof body.value!=='boolean')throw workError(400,'체크 값을 확인해 주세요.');
   const value=field==='date'&&body.value?workDate(body.value):body.value;
   return change(id,body,current,'task_changed',{taskId:task.id,field,value},async(stored,q)=>{
    if(stored.stage==='deferred')throw workError(409,'보류 중인 고객입니다. 재신청한 뒤 체크해 주세요.');
    if(field==='done'||field==='na'){const cell=(await loadProspectProgress(q,[{...stored,id}])).get(id).cells[task.id];if(cell.done==='auto')throw workError(409,'자동으로 확인된 칸은 손으로 바꿀 수 없습니다.');}
    const now=new Date().toISOString(),checklist={...stored.checklist};let entry={...checklist[task.id]};
    // 예전 단계에서 옮겨 온 칸을 고치면 그때부터 실제 기록으로 바꾼다.
    if(entry.legacy){entry={doneAt:now,...(task.filed?{filedAt:now}:{}),...(task.date?{date:recurrenceToday()}:{}),...(entry.na?{na:true}:{})};}
    const key={done:'doneAt',filed:'filedAt',na:'na',date:'date'}[field];
    if(value===false||value==='')delete entry[key];else entry[key]=field==='na'?true:field==='date'?value:now;
    if(Object.keys(entry).length)checklist[task.id]=entry;else delete checklist[task.id];
    return {...stored,checklist};
   });
  },
  async holdProspect(id,body,current){
   if(!Object.hasOwn(holdReasons,body.reason))throw workError(400,'보류 사유를 골라 주세요.');
   const hold={reason:body.reason,note:string(body.note??'',1000),recontactDate:body.recontactDate?workDate(body.recontactDate):'',result:''};
   return change(id,body,current,'held',{hold},async stored=>{
    if(stored.stage==='deferred')throw workError(409,'이미 보류 중인 고객입니다.');
    return {...stored,stage:'deferred',stageReason:hold.note||holdReasons[hold.reason],hold};
   });
  },
  async resolveHold(id,body,current){
   if(!['reapply','close'].includes(body.action))throw workError(400,'재신청 또는 종결을 골라 주세요.');
   const result=string(body.result??'',500);
   return change(id,body,current,body.action==='reapply'?'reapplied':'hold_closed',{action:body.action,result},async stored=>{
    if(stored.stage!=='deferred')throw workError(409,'보류 중인 고객이 아닙니다. 다시 불러와 주세요.');
    const hold={...stored.hold,result};
    if(body.action==='close')return {...stored,stage:'lost',stageReason:result||holdReasons[hold.reason]||stored.stageReason,hold,nextAction:'',nextDate:''};
    // 재신청: ②~⑦ 체크·해당 없음과 그 단계의 파일 연결을 비워 이전 판정분 서류가 다시 세지지 않게 한다.
    const checklist=Object.fromEntries(Object.entries(stored.checklist).filter(([taskId])=>taskById.get(taskId)?.step==='call'));
    // 수급자는 날짜로 거를 수 없으므로 연결도 풀고, 새 판정 뒤에 다시 연결하게 한다.
    return {...stored,stage:'intake',stageReason:'',hold:null,checklist,documents:(stored.documents||[]).filter(d=>!reapplyKinds.has(d.kind)),reappliedAt:new Date().toISOString(),linkedRecipientId:'',linkedRecipientName:'',
     eventExtra:{before:{checklist:stored.checklist,documents:stored.documents||[],linkedRecipientId:stored.linkedRecipientId||'',linkedRecipientName:stored.linkedRecipientName||''},hold}};
   });
  },
  async convertProspect(id,body,current){
   return change(id,body,current,'converted',{},async(stored,q)=>{
    if(stored.stage==='deferred')throw workError(409,'보류 중인 고객은 재신청한 뒤 발급해 주세요.');
    if(!stored.linkedRecipientId)throw workError(400,'수급자 연결에서 연결 수급자를 먼저 정해 주세요.');
    if(!(await loadProspectProgress(q,[{...stored,id}])).get(id).complete)throw workError(400,'⑦ 첫 방문까지 모든 칸이 끝나야 수급자 카드를 발급할 수 있습니다.');
    const linked=(await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`,[stored.linkedRecipientId])).rows[0];
    if(!linked||linked.is_draft||!linked.service_start_date||!linked.service_end_date)throw workError(400,'계약 정보가 등록된 수급자를 연결해 주세요.');
    // 이용시간: 수급자 쪽이 비어 있을 때만 넘기고, 이미 있으면 덮지 않고 알린다.
    const mine=normalizeSchedule(stored.contractSchedule),blank=JSON.stringify(blankSchedule());let notice;
    if(JSON.stringify(mine)!==blank){
     let theirs='';try{const raw=String(linked.contract_schedule??'');theirs=raw?JSON.stringify(normalizeSchedule(JSON.parse(raw))):'';}catch{theirs='';}
     if(!theirs||theirs===blank)await q('UPDATE recipients SET contract_schedule=$1 WHERE id=$2 RETURNING id',[JSON.stringify(mine),linked.id]);
     else if(theirs!==JSON.stringify(mine))notice='수급자에 이용시간이 이미 있어 그대로 두었습니다';
    }
    return {...stored,stage:'contracted',issuedAt:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientName:linked.name,notice,eventExtra:{recipient:{id:linked.id,name:linked.name}}};
   });
  },
  async addProspectActivity(id,body,current){const requestId=workRequestId(body.requestId),date=workDate(body.date),content=string(body.content,5000);if(!Object.hasOwn(prospectActivityKinds,body.kind)||!content||date>recurrenceToday()||typeof body.completeFollowUp!=='boolean')throw workError(400,'기록 종류·실제 활동일·내용을 확인해 주세요.');return transaction(async q=>{
   const old=await record(q,id,true),value=JSON.parse(old.payload);
   const retry=(await q('SELECT * FROM work_prospect_events WHERE id=$1',[requestId])).rows[0];
   if(retry){const saved=JSON.parse(retry.payload);if(retry.prospect_id===id&&retry.actor_id===current.me.id&&retry.kind===body.kind&&saved.date===date&&saved.content===content&&saved.completeFollowUp===body.completeFollowUp)return detail(q,id);throw workError(409,'이 기록 요청은 이미 처리되었습니다.');}
   version(old,body.version);if(value.archived)throw workError(409,'보관된 잠재고객은 복원한 뒤 기록해 주세요.');
   if(date<value.receivedDate)throw workError(400,'활동일은 접수일 이후로 입력해 주세요.');
   const completedFollowUp=body.completeFollowUp?{action:value.nextAction,date:value.nextDate}:null;
   if(body.completeFollowUp&&!value.nextAction)throw workError(400,'완료할 다음 업무가 없습니다.');
   if(body.completeFollowUp){value.nextAction='';value.nextDate='';}
   if(!['note','application_sent'].includes(body.kind)&&date>(value.lastContactDate||''))value.lastContactDate=date;
   await q('UPDATE work_prospects SET payload=$1,version=version+1,updated_at=$2 WHERE id=$3 RETURNING id',[JSON.stringify(value),new Date().toISOString(),id]);
   await event(q,id,body.kind,{recordVersion:Number(old.version)+1,date,content,completeFollowUp:body.completeFollowUp,completedFollowUp},current,requestId);return detail(q,id);
  });}
 };
}
