import {syncVisitPlan,syncVisitMap,visitDesignId} from './visit-work-link.mjs';
import {workError,newWorkId} from './work-tasks.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {workDate,workPeriod,workRequestId,journalEvent} from './work-journal.mjs';
import {visitAssigneeIds} from '../shared/work-visits.mjs';
import {assertVisitAvailable} from './service-pauses.mjs';
export const roundingStatuses=['unplanned','coordinating','paperwork','visited'];
export function roundingValue(row,task) {
 const payload=row?JSON.parse(row.payload):{};
 const done=task && Boolean(task.completed_at || task.status==='done');
 return {plannedStartTime:payload.plannedStartTime||'',plannedEndTime:payload.plannedEndTime||'',tagStartTime:payload.tagStartTime||'',tagEndTime:payload.tagEndTime||'',plannedDate:payload.plannedDate??(payload.status!=='visited'?payload.date||'':''),status:done?'visited':payload.status==='visited'&&task?'coordinating':payload.status||'unplanned',date:payload.date||'',assigneeId:task?.roster_assignee_id||task?.assignee_id||payload.assigneeId||'',version:Number(row?.version??0),taskId:task?.id??null,taskVersion:task?Number(task.version):null};
}
export function createServiceRoundingStore(transaction,taskFromRow,event) {
 return {saveServiceRounding(month,id,body,current){
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'1000-01'||typeof id!=='string'||!id||!Number.isInteger(body.version)||body.version<0||!roundingStatuses.includes(body.status))throw workError(400,'라운딩 입력 내용을 확인해 주세요.');
  if(body.actualContent!==undefined&&(typeof body.actualContent!=='string'||!body.actualContent.trim()||body.actualContent.length>5000))throw workError(400,'수행 내용을 확인해 주세요.');
  const actualPeriod=body.actualPeriod===undefined?undefined:workPeriod(body.actualPeriod);
  const executionRequestId=body.executionRequestId===undefined?undefined:workRequestId(body.executionRequestId);
  const date=body.date?workDate(body.date):'';
  if(date&&date.slice(0,7)!==month)throw workError(400,'라운딩 일자는 선택한 월 안의 날짜로 입력해 주세요.');
  const assignee=body.assigneeId||'';
  if(assignee&&(!visitAssigneeIds.includes(assignee)||!current.assignees.some(a=>a.id===assignee)))throw workError(400,'담당 사회복지사를 선택해 주세요.');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(body.status==='visited'&&(!date||!assignee||date>today))throw workError(400,'방문완료는 실제 방문일과 담당자를 입력해야 하며 미래 날짜는 사용할 수 없습니다.');
  return transaction(async q=>{
   const person=(await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[id])).rows[0];if(!person)throw workError(404,'수급자를 찾을 수 없습니다.');
   const old=(await q(`SELECT * FROM recipient_service_rounding WHERE month=$1 AND recipient_id=$2${q.forUpdate??''}`,[month,id])).rows[0];
   if(Number(old?.version??0)!==body.version)throw workError(409,'라운딩 정보가 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
   let task=(await q(`SELECT t.* FROM work_visit_tasks v JOIN work_tasks t ON t.id=v.task_id WHERE v.month=$1 AND v.recipient_id=$2${q.forUpdate??''}`,[month,id])).rows[0];
   if((task?Number(task.version):null)!==(body.taskVersion??null))throw workError(409,'연결된 할일이 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
   if(body.visitMapVersion!==undefined){const run=(await q(`SELECT * FROM work_map_runs WHERE id=$1${q.forUpdate??''}`,[body.visitRunId])).rows[0];if(!run||Number(run.version)!==body.visitMapVersion)throw workError(409,'라운딩 계획이 변경되었습니다. 새로고침 후 확인해 주세요.');}
   const previous=roundingValue(old,task),payload=old?JSON.parse(old.payload):{},now=new Date().toISOString();
   const plannedStartTime=body.plannedStartTime===undefined?payload.plannedStartTime||'':body.plannedStartTime;
   const plannedEndTime=body.plannedEndTime===undefined?payload.plannedEndTime||'':body.plannedEndTime;
   const validTime=value=>typeof value==='string'&&(value===''||/^([01]\d|2[0-3]):[0-5]\d$/.test(value));
   if(!validTime(plannedStartTime)||!validTime(plannedEndTime)||Boolean(plannedStartTime)!==Boolean(plannedEndTime)||plannedStartTime&&plannedStartTime>=plannedEndTime)throw workError(400,'계획 시간대는 시작·종료 시각을 함께 입력하고, 종료 시각은 시작 시각보다 늦게 지정해 주세요.');
   // Actual RFID tag-in/out at the recipient's home, from the 방문 업무수행일지. Attendance uses it.
   const tagStartTime=body.status!=='visited'?'':body.tagStartTime===undefined?payload.tagStartTime||'':body.tagStartTime;
   const tagEndTime=body.status!=='visited'?'':body.tagEndTime===undefined?payload.tagEndTime||'':body.tagEndTime;
   if(!validTime(tagStartTime)||!validTime(tagEndTime)||Boolean(tagStartTime)!==Boolean(tagEndTime)||tagStartTime&&tagStartTime>=tagEndTime)throw workError(400,'RFID 태그 시각은 시작·종료를 함께 입력하고, 종료 시각은 시작 시각보다 늦게 입력해 주세요.');
   if(body.status==='visited'&&previous.status!=='visited'&&body.confirmComplete!==true)throw workError(400,'방문완료와 센터업무 연동을 확인해 주세요.');
   if(task?.status==='cancelled')throw workError(409,'연결된 라운딩 할일이 취소되어 있습니다. 센터업무에서 확인해 주세요.');
   const scheduled=Boolean(date&&assignee&&body.status!=='unplanned');
   if(scheduled) {
    if((await q('SELECT id FROM recipient_service_pauses WHERE recipient_id=$1 AND returned_date IS NULL',[id])).rows.length)throw workError(409,'서비스 일시정지 중에는 방문완료로 처리할 수 없습니다.');
    if(!task){
     const taskId=newWorkId(),related=JSON.stringify([{id,type:'recipient',name:person.name,info:person.operational_name||''}]);
     task=(await q("INSERT INTO work_tasks(id,requester_id,roster_assignee_id,title,description,category,due_date,related,status,version,created_at,updated_at,updated_by) VALUES($1,$2,$3,$4,$5,'service',$6,$7,'open',1,$8,$8,$2) RETURNING *",[taskId,current.me.id,assignee,`${person.name} 라운딩`,'사회복지사 방문 업무 · 라운딩에서 연결한 업무',date,related,now])).rows[0];
     await q('INSERT INTO work_visit_tasks(month,recipient_id,task_id) VALUES($1,$2,$3) RETURNING task_id',[month,id,taskId]);await event(q,task,'created',current.me.id);
    }
   }
   if(task){
    await assertVisitAvailable(q,task.id);
    const completed=body.status==='visited'?(task.completed_at||now):null;
    task=(await q('UPDATE work_tasks SET title=$7,roster_assignee_id=$1,assignee_id=NULL,due_date=$2,completed_at=$3,version=version+1,updated_by=$4,updated_at=$5 WHERE id=$6 RETURNING *',[assignee||null,date||null,completed,current.me.id,now,task.id,`${person.name} 라운딩`])).rows[0];
    await event(q,task,'updated',current.me.id);
   }
   const planDate=body.status==='visited'?(payload.plannedDate||previous.date||date):date;
   const planAssignee=body.status==='visited'?(payload.plannedAssigneeId||previous.assigneeId||assignee):assignee;
   const plan=task?await syncVisitPlan(q,{task,payload,date:planDate,assignee:planAssignee,start:plannedStartTime,end:plannedEndTime,actor:current.me.id,now,active:scheduled}):null;
   const execution=payload.executionId?(await q(`SELECT * FROM work_executions WHERE id=$1${q.forUpdate??''}`,[payload.executionId])).rows[0]:plan?(await q("SELECT * FROM work_executions WHERE plan_id=$1 AND assignee_id=$2 AND status='recorded'",[plan.id,assignee])).rows[0]:null;
   if(execution)payload.executionId=execution.id;
   if(body.actualExecutionVersion!==undefined&&(!execution||Number(execution.version)!==body.actualExecutionVersion))throw workError(409,'방문 수행 기록이 변경되었습니다. 새로고침 후 확인해 주세요.');
   if(body.status==='visited'){
    if(execution){const updated=(await q("UPDATE work_executions SET snapshot=$9,content=$8,period=$7,plan_id=$6,assignee_id=$1,work_date=$2,status='recorded',version=version+1,updated_by=$3,updated_at=$4 WHERE id=$5 RETURNING *",[assignee,date,current.me.id,now,execution.id,plan?.id??null,actualPeriod??execution.period,body.actualContent??execution.content,JSON.stringify({...JSON.parse(execution.snapshot),sourceDesignId:visitDesignId})])).rows[0];await journalEvent(q,'execution',updated,'updated',current.me.id);}
    else {payload.executionId=executionRequestId??newWorkId();const snapshot=plan?.snapshot??JSON.stringify({title:task.title,category:'service',related:JSON.parse(task.related)});const created=(await q("INSERT INTO work_executions(id,task_id,plan_id,assignee_id,work_date,period,content,snapshot,status,version,created_by,updated_by,created_at,updated_at) VALUES($1,$2,$9,$3,$4,$10,$5,$6,'recorded',1,$7,$7,$8,$8) RETURNING *",[payload.executionId,task.id,assignee,date,task.title,snapshot,current.me.id,now,plan?.id??null,actualPeriod??'unknown'])).rows[0];await journalEvent(q,'execution',created,'created',current.me.id);}
   }else if(execution&&execution.status==='recorded'){const updated=(await q("UPDATE work_executions SET status='voided',version=version+1,updated_by=$1,updated_at=$2 WHERE id=$3 RETURNING *",[current.me.id,now,execution.id])).rows[0];await journalEvent(q,'execution',updated,'voided',current.me.id);}
   payload.plannedDate=body.status==='visited'?(payload.plannedDate??(previous.status!=='visited'?previous.date:'')):(body.status==='unplanned'?'':date);
   Object.assign(payload,{plannedAssigneeId:planAssignee,plannedStartTime,plannedEndTime,tagStartTime,tagEndTime,status:body.status,date,assigneeId:assignee,updatedAt:now,updatedBy:current.me.id});
   if(task)await syncVisitMap(q,{month,person,task,payload,date:planDate,assignee:planAssignee,actor:current.me,now,active:scheduled});
   const saved=old?(await q('UPDATE recipient_service_rounding SET payload=$1,version=version+1 WHERE month=$2 AND recipient_id=$3 RETURNING *',[JSON.stringify(payload),month,id])).rows[0]:(await q('INSERT INTO recipient_service_rounding(month,recipient_id,payload,version) VALUES($1,$2,$3,1) RETURNING *',[month,id,JSON.stringify(payload)])).rows[0];
   return {month,recipientId:id,rounding:roundingValue(saved,task),task:task?{...taskFromRow(task),sourceDesignId:payload.visitRunId?visitDesignId:undefined,canEdit:true}:null};
  });
 }};
}
