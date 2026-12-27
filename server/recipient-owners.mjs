import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {validBasicDate} from '../shared/recipient-basic-info.mjs';
import {visitAssigneeIds} from '../shared/work-visits.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {roundingValue} from './recipient-service-rounding.mjs';
import {workError} from './work-tasks.mjs';

export const firstOwnerSql=`INSERT INTO recipient_owner_events
  (recipient_id,seq,effective_date,previous_id,owner_id,actor_id,created_at) VALUES($1,1,$2,'',$3,$4,$5)`;
export function firstOwnerValues(person,actor) {
  if(!person.assignedBackofficeUserId)return null;
  if(!visitAssigneeIds.includes(person.assignedBackofficeUserId))throw workError(400,'담당 사회복지사를 명부에서 선택해 주세요.');
  return [person.id,recurrenceToday(),person.assignedBackofficeUserId,actor,new Date().toISOString()];
}

const conflict=()=>workError(409,'담당자나 수급자 정보가 변경되었습니다. 다시 조회해 주세요.');
export async function recordOwner(q,id,previous,next,date,actor,at) {
  if(previous===next)return;
  const [last]=(await q('SELECT seq,effective_date FROM recipient_owner_events WHERE recipient_id=$1 ORDER BY seq DESC LIMIT 1',[id])).rows;
  if(last&&last.effective_date>date)throw workError(409,'최근 담당 변경일보다 앞선 날짜를 적용할 수 없습니다.');
  const result=await q(`INSERT INTO recipient_owner_events
    (recipient_id,seq,effective_date,previous_id,owner_id,actor_id,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING seq`,
    [id,Number(last?.seq??0)+1,date,previous,next,actor,at]);
  if(!result.rows.length)throw conflict();
}

export function ownerDecision(records) {
  const visits=records.filter(r=>r.kind==='방문');
  const basis=visits.length?visits:records;
  const counts=new Map();
  for(const record of basis)counts.set(record.id,(counts.get(record.id)??0)+1);
  const ranked=[...counts].sort((a,b)=>b[1]-a[1]);
  if(!ranked.length)return {suggestion:'',explanation:'최근 3개월에 담당자가 명확한 방문·계획이 없습니다. 새 담당을 직접 선택하세요.'};
  const [id,count]=ranked[0];
  const source=visits.length?'방문 완료':'완료된 방문이 없어 계획';
  if(count===ranked[1]?.[1])return {suggestion:'',explanation:source+' 기준 최다 횟수가 '+count+'회로 같습니다. 새 담당을 직접 선택하세요.'};
  return {suggestion:id,explanation:source+' '+basis.length+'회 중 '+count+'회를 담당했습니다.'};
}

export function recommendOwner(records) {
  return ownerDecision(records).suggestion;
}

async function evidence(q,today) {
  const start=new Date(today.slice(0,7)+'-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth()-2);
  const months=[start.toISOString().slice(0,7),today.slice(0,7)];
  const {rows}=await q(`SELECT r.recipient_id,r.month,r.payload,t.id,t.status,t.completed_at,t.roster_assignee_id,t.assignee_id
    FROM recipient_service_rounding r LEFT JOIN work_visit_tasks v ON v.month=r.month AND v.recipient_id=r.recipient_id
    LEFT JOIN work_tasks t ON t.id=v.task_id WHERE r.month BETWEEN $1 AND $2 ORDER BY r.month DESC`,months);
  const byPerson=new Map();
  for(const row of rows) {
    if(row.status==='cancelled')continue;
    const r=roundingValue(row,row.id?row:null);
    const stored=JSON.parse(row.payload);
    const visited=r.status==='visited'&&stored.status==='visited'&&r.date&&r.date<=today;
    const id=visited?stored.assigneeId:stored.plannedAssigneeId||r.assigneeId;
    const date=visited?r.date:r.plannedDate;
    if(!visitAssigneeIds.includes(id)||!date||r.status==='unplanned')continue;
    const list=byPerson.get(row.recipient_id)??[];
    list.push({id,date,kind:visited?'방문':'계획',tagged:Boolean(visited&&r.tagStartTime&&r.tagEndTime)});
    byPerson.set(row.recipient_id,list);
  }
  return byPerson;
}

export function createOwnerStore(transaction) {
  return {
    recipientOwners(){
      return transaction(async q=>{
        const today=recurrenceToday();
        const people=(await q(`SELECT id,name,birth_date,enabled,is_draft,assigned_backoffice_user_id,updated_at FROM recipients
          WHERE ${recipientNotDeleted()} ORDER BY name,id`,[])).rows;
        const records=await evidence(q,today);
        const events=(await q('SELECT recipient_id,effective_date,previous_id,owner_id,created_at FROM recipient_owner_events ORDER BY recipient_id,seq',[])).rows;
        const histories=new Map();
        for(const e of events) {
          const list=histories.get(e.recipient_id)??[];
          list.push({from:e.effective_date,previous:e.previous_id,owner:e.owner_id,at:e.created_at});
          histories.set(e.recipient_id,list);
        }
        return {today,rows:people.map(p=>{
          const owner=p.assigned_backoffice_user_id||'',proof=records.get(p.id)??[];
          return {id:p.id,name:p.name,birthDate:p.birth_date,enabled:Boolean(p.enabled),draft:Boolean(p.is_draft),
            owner,updatedAt:p.updated_at,history:histories.get(p.id)??[],proof,
            ...(!owner&&p.enabled&&!p.is_draft?ownerDecision(proof):{suggestion:''})};
        })};
      });
    },
    assignOwners(body,current){
      const today=recurrenceToday();
      const {date,changes}=body??{};
      if(typeof date!=='string'||!validBasicDate(date)||date>today||!Array.isArray(changes)||!changes.length||changes.length>500||
        changes.some(c=>!c||typeof c.id!=='string'||typeof c.updatedAt!=='string'||typeof c.owner!=='string'||typeof c.previous!=='string'||
          (c.recommended!==undefined&&typeof c.recommended!=='boolean')||
          (c.owner!==''&&!visitAssigneeIds.includes(c.owner)))||new Set(changes.map(c=>c.id)).size!==changes.length)
        throw workError(400,'오늘까지의 적용일과 대상자, 사회복지사를 확인해 주세요.');
      return transaction(async q=>{
        const records=changes.some(c=>c.recommended)?await evidence(q,today):null;
        for(const c of [...changes].sort((a,b)=>a.id.localeCompare(b.id))) {
          const [p]=(await q(`SELECT assigned_backoffice_user_id,updated_at,enabled,is_draft FROM recipients
            WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[c.id])).rows;
          if(!p||!p.enabled||p.is_draft||p.updated_at!==c.updatedAt)throw conflict();
          const previous=p.assigned_backoffice_user_id||'';
          if(previous===c.owner||previous!==c.previous)throw conflict();
          if(c.recommended&&(previous||c.owner!==recommendOwner(records.get(c.id)??[])))throw conflict();
          const at=new Date(Math.max(Date.now(),Date.parse(p.updated_at)+1||0)).toISOString();
          await recordOwner(q,c.id,previous,c.owner,date,current.me.id,at);
          const saved=await q('UPDATE recipients SET assigned_backoffice_user_id=$1,updated_at=$2 WHERE id=$3 AND updated_at=$4 RETURNING id',
            [c.owner||null,at,c.id,p.updated_at]);
          if(!saved.rows.length)throw conflict();
        }
        return {count:changes.length};
      });
    }
  };
}
