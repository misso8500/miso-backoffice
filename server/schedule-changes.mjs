import {workError} from './work-tasks.mjs';
import {workDate,workRequestId} from './work-journal.mjs';
import {currentCalendars} from './service-calendars.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {loadServiceWorkers} from './recipient-service-months.mjs';
import {canRevert,effectivePlan,validateChange} from '../shared/schedule-changes.mjs';

const kinds=['time','cancel','add','substitute','revert'];
const monthValid=v=>typeof v==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(v);
const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const recipientId=v=>{if(typeof v!=='string'||!v||v.length>200)throw workError(400,'수급자를 확인해 주세요.');return v;};
// 같은 밀리초에 저장돼도 순서가 뒤바뀌지 않도록 마지막 기록보다 항상 뒤로 잡는다.
const stamp=changes=>{const last=changes.reduce((m,c)=>c.createdAt>m?c.createdAt:m,'');let now=Date.now();if(last&&new Date(last).getTime()>=now)now=new Date(last).getTime()+1;return new Date(now).toISOString();};
const parse=v=>v?JSON.parse(v):null;
const fromRow=row=>({id:row.id,month:row.month,recipientId:row.recipient_id,date:row.date,kind:row.kind,before:parse(row.before_visit),after:parse(row.after_visit),
  ...(row.target_id?{targetId:row.target_id}:{}),reason:row.reason,actorId:row.actor_id,actorName:row.actor_name??'',createdAt:row.created_at});
const select=`SELECT c.*,m.name AS actor_name FROM schedule_changes c LEFT JOIN work_members m ON m.id=c.actor_id`;
// 서버 대조(청구 준비·예외 처리·대시보드)도 화면과 같은 계획을 쓰도록 그 달 변경 기록을 수급자별로 묶는다.
export async function monthChanges(q,month){
 const out=new Map();
 for(const row of (await q(`${select} WHERE c.month=$1 ORDER BY c.created_at,c.id`,[month])).rows){const c=fromRow(row);out.set(c.recipientId,[...out.get(c.recipientId)??[],c]);}
 return out;
}
export const withChanges=(rows,changes)=>rows.map(row=>{const list=changes.get(row.id);return list?.length?{...row,schedule:effectivePlan(row.schedule??[],list).visits}:row;});
const list=async(q,month,recipient)=>(await q(`${select} WHERE c.month=$1 AND c.recipient_id=$2 ORDER BY c.created_at,c.id`,[month,recipient])).rows.map(fromRow);
const shareRow=row=>({id:row.id,recipientId:row.recipient_id,changeIds:JSON.parse(row.change_ids),actorName:row.actor_name??'',createdAt:row.created_at});
const shareSelect=`SELECT s.*,m.name AS actor_name FROM schedule_change_shares s LEFT JOIN work_members m ON m.id=s.actor_id`;
const shares=async(q,month,recipient)=>(await q(`${shareSelect} WHERE s.month=$1 AND s.recipient_id=$2 ORDER BY s.created_at,s.id`,[month,recipient])).rows.map(shareRow);

// 방문 입력을 {date,start,end,worker?}로 정리한다. 새로 고르는 요양보호사(check)는 id만 받고, 이름은 저장할 때 근로자 명부에서 다시 읽는다.
function visit(value,date,needWorker,check=true){
 const bad=()=>{throw workError(400,'방문 날짜와 시간을 확인해 주세요.');};
 if(!value||typeof value!=='object'||value.date!==date||!time(value.start)||!time(value.end))bad();
 const out={date,start:value.start,end:value.end};
 if(value.worker!==undefined||needWorker){
  const w=value.worker,id=w?.id;
  if(!check){if(typeof w?.name==='string'&&w.name.length<=200)out.worker={...(typeof id==='string'?{id}:{}),name:w.name};}
  else{if(typeof id!=='string'||!id||id.length>200)throw workError(400,'대신할 요양보호사를 근로자 명부에서 선택해 주세요.');out.worker={id,name:''};}
 }
 return out;
}
// 서비스 매칭 화면과 같은 근로자 명부(근로계약·직원 명부, 사용 중인 사람만).
async function rosterWorker(q,id){
 const staff=(await loadServiceWorkers(q)).find(w=>w.id===id&&w.enabled&&!w.isDraft&&!w.anchorContractId);
 if(!staff)throw workError(400,'대신할 요양보호사를 근로자 명부에서 선택해 주세요.');
 return {id,name:staff.name};
}

export function createScheduleChangeStore(transaction){
 return {
  // recipient를 빼면 그 달 전체를 한 번에 준다. RFID 확인이 수급자마다 따로 부르면 DB 연결 하나에 요청이 몰려 500·503이 났다.
  async scheduleChanges(month,recipient){
   if(!monthValid(month))throw workError(400,'월을 확인해 주세요.');
   if(recipient==null)return transaction(async q=>({
    changes:(await q(`${select} WHERE c.month=$1 ORDER BY c.created_at,c.id`,[month])).rows.map(fromRow),
    shares:(await q(`${shareSelect} WHERE s.month=$1 ORDER BY s.created_at,s.id`,[month])).rows.map(shareRow)}));
   recipientId(recipient);
   return transaction(async q=>({changes:await list(q,month,recipient),shares:await shares(q,month,recipient)}));
  },
  // 카톡용 이미지를 내려받거나 공유할 때 그 이미지에 강조한 변경을 '보냄'으로 남긴다(추가만).
  async addScheduleChangeShare(body,current){
   const id=workRequestId(body?.requestId),month=body?.month;
   if(!monthValid(month))throw workError(400,'월을 확인해 주세요.');
   const recipient=recipientId(body.recipientId);
   const ids=body.changeIds;
   if(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(v=>typeof v!=='string'||!v||v.length>200)||new Set(ids).size!==ids.length)
    throw workError(400,'보낸 변경을 확인해 주세요.');
   return transaction(async q=>{
    if(!(await q(`SELECT id FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[recipient])).rows[0])throw workError(404,'수급자를 찾을 수 없습니다.');
    const saved=(await q(`${shareSelect} WHERE s.id=$1`,[id])).rows[0];
    if(saved){
     const old=shareRow(saved);
     if(saved.month!==month||saved.recipient_id!==recipient||saved.actor_id!==current.me.id||JSON.stringify(old.changeIds)!==JSON.stringify(ids))throw workError(409,'이 요청은 이미 다른 내용으로 처리되었습니다.');
     return {share:old};
    }
    const known=new Set((await list(q,month,recipient)).map(c=>c.id));
    if(ids.some(v=>!known.has(v)))throw workError(400,'이 수급자의 이 달 변경만 보낼 수 있어요.');
    const all=await shares(q,month,recipient);
    const last=all.reduce((m,x)=>x.createdAt>m?x.createdAt:m,'');
    let now=Date.now();if(last&&new Date(last).getTime()>=now)now=new Date(last).getTime()+1;
    await q('INSERT INTO schedule_change_shares(id,month,recipient_id,change_ids,actor_id,created_at) VALUES($1,$2,$3,$4,$5,$6)',[id,month,recipient,JSON.stringify(ids),current.me.id,new Date(now).toISOString()]);
    return {share:shareRow((await q(`${shareSelect} WHERE s.id=$1`,[id])).rows[0])};
   });
  },
  async addScheduleChange(body,current){
   const id=workRequestId(body?.requestId),{month,kind}=body;
   if(!monthValid(month)||!kinds.includes(kind))throw workError(400,'월과 변경 종류를 확인해 주세요.');
   const recipient=recipientId(body.recipientId),date=workDate(body.date);
   if(!date.startsWith(month+'-'))throw workError(400,'날짜가 선택한 달 안에 있어야 해요.');
   const reason=typeof body.reason==='string'?body.reason.trim():'';
   if(reason.length>2000||(kind!=='revert'&&!reason))throw workError(400,'변경 사유를 적어 주세요.');
   let before=null,after=null,targetId=null;
   if(kind==='revert'){
    if(typeof body.targetId!=='string'||!body.targetId)throw workError(400,'되돌릴 변경을 선택해 주세요.');
    targetId=body.targetId;
   }else{
    before=kind==='add'?null:visit(body.before,date,false,false);
    after=kind==='cancel'?null:visit(body.after,date,kind==='substitute');
    if(kind==='substitute'&&(before.start!==after.start||before.end!==after.end))throw workError(400,'담당 직원만 바꾸는 변경은 시간이 같아야 해요.');
    for(const v of [before,after])if(v&&v.start>=v.end)throw workError(400,'시작 시간이 끝 시간보다 앞이어야 해요.');
   }
   return transaction(async q=>{
    // 수급자 행을 먼저 잠가 같은 수급자의 쓰기를 한 줄로 세운다. 요청 id 재확인도 이 잠금 뒤에 한다.
    if(!(await q(`SELECT id FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[recipient])).rows[0])throw workError(404,'수급자를 찾을 수 없습니다.');
    if(after?.worker)after.worker=await rosterWorker(q,after.worker.id);
    const saved=(await q(`${select} WHERE c.id=$1`,[id])).rows[0];
    if(saved){
     const old=fromRow(saved),same=JSON.stringify([old.month,old.recipientId,old.date,old.kind,old.before,old.after,old.reason,old.targetId??null,old.actorId]);
     if(same!==JSON.stringify([month,recipient,date,kind,before,after,reason,targetId,current.me.id]))throw workError(409,'이 변경 요청은 이미 다른 내용으로 처리되었습니다.');
     return {change:old};
    }
    const changes=await list(q,month,recipient);
    const draft={id,month,recipientId:recipient,date,kind,before,after,...(targetId?{targetId}:{}),reason,actorId:current.me.id,createdAt:stamp(changes)};
    if(kind==='revert'){
     const target=changes.find(c=>c.id===targetId);
     if(!target||target.date!==date)throw workError(409,'되돌릴 변경을 찾을 수 없어요');
     const verdict=canRevert(changes,targetId);if(!verdict.ok)throw workError(409,verdict.reason);
    }else{
     const calendar=(await q(currentCalendars,[month])).rows.find(r=>r.recipient_id===recipient);
     const plan=effectivePlan(calendar?JSON.parse(calendar.payload):[],changes).visits;
     const verdict=validateChange(plan,draft);if(!verdict.ok)throw workError(400,verdict.reason);
    }
    await q('INSERT INTO schedule_changes(id,month,recipient_id,date,kind,before_visit,after_visit,target_id,reason,actor_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
     [id,month,recipient,date,kind,before&&JSON.stringify(before),after&&JSON.stringify(after),targetId,reason,draft.actorId,draft.createdAt]);
    return {change:fromRow((await q(`${select} WHERE c.id=$1`,[id])).rows[0])};
   });
  }
 };
}
