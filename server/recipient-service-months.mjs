import {rowBasicsMarkers} from '../shared/recipient-basics.mjs';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import {currentCalendars,calendarDirectory,importCalendars} from './service-calendars.mjs';
import {readRows, snapshotReader} from './read-snapshot.mjs';
import {workError} from './work-tasks.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {roundingValue} from './recipient-service-rounding.mjs';
import {limitStatus} from '../shared/limit-check.mjs';
import {resolveRates} from '../shared/care-rates.mjs';
// 설정 저장값(care_year_settings)이 코드 기본값보다 우선한다.
export const monthRates=(month,settings)=>{
  const row=settings.find(s=>String(s.year)===month.slice(0,4));
  let stored={};try{stored=row?JSON.parse(row.payload)??{}:{};}catch(e){console.warn('care_year_settings payload parse failed',month.slice(0,4),e.message);}
  return resolveRates(month.slice(0,4),stored);
};
import {visitAssigneeIds} from '../shared/work-visits.mjs';
const validMonth=value=>typeof value==='string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
// Caregivers from employment contracts and staff profiles, as matched to recipients each month.
export async function loadServiceWorkers(q, lockProfiles = false) {
  const contracts = (await q('SELECT id,worker_name,worker_birth_date,job_title,enabled,is_draft,contract_start_date,contract_end_date FROM employment_contracts',[])).rows;
  const profiles = (await q(`SELECT id,anchor_contract_id,payload FROM staff_directory_profiles ORDER BY id${lockProfiles ? q.forUpdate ?? '' : ''}`,[])).rows;
  const byAnchor = new Map(profiles.filter(row=>row.anchor_contract_id).map(row=>[row.anchor_contract_id,JSON.parse(row.payload)]));
  const contractWorkers = contracts.map(row=>{
    const profile = byAnchor.get(row.id);
    return {id:row.id,name:profile?.name||row.worker_name,birthDate:profile?.birth||row.worker_birth_date||'',jobTitle:profile?.job||row.job_title||'',contractStartDate:row.contract_start_date||'',contractEndDate:row.contract_end_date||'',enabled:Boolean(row.enabled),isDraft:Boolean(row.is_draft)};
  });
  const profileWorkers = profiles.map(row=>{
    const profile = JSON.parse(row.payload);
    return {id:`staff:${row.id}`,name:profile.name,birthDate:profile.birth||'',jobTitle:profile.job||'',contractStartDate:profile.start||'',contractEndDate:profile.end||'',enabled:profile.status!=='퇴사',isDraft:false,profileOnly:true,anchorContractId:row.anchor_contract_id};
  });
  return [...contractWorkers,...profileWorkers].sort((a,b)=>a.name.localeCompare(b.name,'ko')||a.birthDate.localeCompare(b.birthDate)||a.id.localeCompare(b.id));
}
export function createRecipientServiceMonthStore(transaction, read = snapshotReader(transaction)) {
  const peopleSql = `SELECT id,name,birth_date,care_grade,service_start_date,service_end_date,enabled,is_draft,assigned_backoffice_user_id,phone,representative_phone,EXISTS (SELECT 1 FROM recipient_service_pauses p WHERE p.recipient_id=recipients.id AND p.returned_date IS NULL) AS paused FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`;
  const people = async q => (await q(peopleSql, [])).rows;
  const details = [
    'SELECT recipient_id,payload FROM recipient_service_workers WHERE month=$1',
    'SELECT recipient_id,payload,version FROM recipient_service_rounding WHERE month=$1',
    'SELECT v.recipient_id,t.id,t.status,t.version,t.completed_at,t.roster_assignee_id,t.assignee_id FROM work_visit_tasks v JOIN work_tasks t ON t.id=v.task_id WHERE v.month=$1',
    'SELECT id,name FROM work_assignees ORDER BY sort_order',
    currentCalendars,
    'SELECT year,payload FROM care_year_settings'
  ];
  function result(month,row,rows,[workerRows,rounding,tasks,staff,calendars,settings=[]]) {
    const rates=monthRates(month,settings);
    const labels=recipientLabels(rows);
    const schedules=new Map(calendars.map(c=>[c.recipient_id,JSON.parse(c.payload)]));
    const ids = new Set(row ? JSON.parse(row.recipient_ids) : []);
    const workerMap = new Map(workerRows.map(item => [item.recipient_id, JSON.parse(item.payload)]));
    const byRecipient = new Map(rounding.map(item => [item.recipient_id,item]));
    const visitTasks = new Map(tasks.map(item => [item.recipient_id,item]));
    const assignees = staff.filter(a => visitAssigneeIds.includes(a.id));
    return {month,assignees,version:Number(row?.version ?? 0),updatedAt:row?.updated_at ?? null,rows:rows.map(r=>({id:r.id,name:r.name,identityLabel:labels.get(r.id)||'',careGrade:r.care_grade||'',serviceStartDate:r.service_start_date||'',serviceEndDate:r.service_end_date||'',enabled:Boolean(r.enabled),servicePaused:Boolean(r.paused),isDraft:Boolean(r.is_draft),basics:rowBasicsMarkers(r),checked:ids.has(r.id),schedule:schedules.get(r.id)??[],workers:workerMap.get(r.id)||[],limit:limitStatus({grade:r.care_grade,entries:schedules.get(r.id)??[],year:month.slice(0,4),rates}),rounding:roundingValue(byRecipient.get(r.id),visitTasks.get(r.id))}))};
  }
  const serviceWorkers=loadServiceWorkers;

  return {
    async scheduledIds(month) {
      if(!validMonth(month))throw workError(400,'조회 월을 확인해 주세요.');
      const [rows]=await read([`SELECT DISTINCT c.recipient_id FROM recipient_service_calendars c
        JOIN recipients r ON r.id=c.recipient_id WHERE c.month=$1 AND ${recipientNotDeleted('r')}`],[month]);
      return rows.map(row=>row.recipient_id);
    },
    calendarDirectory(month) {
      if(!validMonth(month))throw workError(400,'조회 월을 확인해 주세요.');
      return transaction(q=>calendarDirectory(q,month));
    },
    importCalendars(month,body,current) {
      if(!validMonth(month))throw workError(400,'조회 월을 확인해 주세요.');
      return transaction(q=>importCalendars(q,createRecipientServiceMonthStore(fn=>fn(q)),month,body,current));
    },
    serviceWorkers() {
      return transaction(async q=>({workers:(await serviceWorkers(q)).filter(worker=>!worker.anchorContractId)}));
    },
    recipientServiceMonth(month) {
      if(!validMonth(month))throw workError(400,'연도와 월을 확인해 주세요.');
      return read([
        'SELECT recipient_ids,version,updated_at FROM recipient_service_months WHERE month=$1',
        peopleSql, ...details
      ], [month]).then(([[row], rows, ...related]) => result(month,row,rows,related));
    },
    saveRecipientServiceMonth(month,body,current,source='직접 변경') {
      if(!validMonth(month)||!Number.isInteger(body.version)||body.version<0||!Array.isArray(body.recipientIds)||body.recipientIds.length>10000||body.recipientIds.some(id=>typeof id!=='string'||!id||id.length>100))throw workError(400,'적용할 수급자 목록과 조회 버전을 확인해 주세요.');
      return transaction(async q=>{
        await q("INSERT INTO recipient_service_months(month,recipient_ids,version,updated_by,updated_at) VALUES($1,'[]',0,$2,$3) ON CONFLICT(month) DO NOTHING RETURNING month",[month,current.me.id,new Date().toISOString()]);
        const old=(await q(`SELECT * FROM recipient_service_months WHERE month=$1${q.forUpdate ?? ''}`,[month])).rows[0];
        if(Number(old.version)!==body.version)throw workError(409,'다른 사용자가 이 달의 목록을 변경했습니다. 변경 내용은 유지됩니다. 새로고침 후 다시 확인해 주세요.');
        const rows=await people(q),available=new Set(rows.map(r=>r.id)),ids=[...new Set(body.recipientIds)].sort();
        if(ids.some(id=>!available.has(id)))throw workError(400,'목록에 없는 수급자가 포함되어 있습니다. 새로고침해 주세요.');
        const previousIds=new Set(JSON.parse(old.recipient_ids));
        const prior=new Map((await q(details[0],[month])).rows.map(r=>[r.recipient_id,JSON.parse(r.payload)]));
        const updates=new Map();
        // Older clients can update the roster without replacing any worker links.
        if(body.workerAssignments!==undefined){
          if(!Array.isArray(body.workerAssignments)||body.workerAssignments.length>10000)throw workError(400,'요양보호사 매칭 목록을 확인해 주세요.');
          const seen=new Set(),workers=body.workerAssignments.length?await serviceWorkers(q,true):[],byId=new Map(workers.map(row=>[row.id,row]));
          for(const assignment of body.workerAssignments){
            if(!assignment||!ids.includes(assignment.recipientId)||seen.has(assignment.recipientId)||!Array.isArray(assignment.workers)||assignment.workers.length>30)throw workError(400,'이 달에 선택한 수급자에게 요양보호사를 연결해 주세요.');
            seen.add(assignment.recipientId);const linked=new Set(),payload=[];
            for(const item of assignment.workers){
              const worker=item&&byId.get(item.workerId);
              if(!worker||!['방문','가족'].includes(item.serviceType)||linked.has(worker.anchorContractId||worker.id))throw workError(400,'근로자 명부의 요양보호사와 방문요양·가족요양 구분을 확인해 주세요. 같은 근로자를 중복 연결할 수 없습니다.');
              linked.add(worker.anchorContractId||worker.id);payload.push({workerId:worker.id,workerName:worker.name,birthDate:worker.birthDate,serviceType:item.serviceType});
            }
            updates.set(assignment.recipientId,payload);
            await q('INSERT INTO recipient_service_workers(month,recipient_id,payload,updated_by,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(month,recipient_id) DO UPDATE SET payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at RETURNING recipient_id',[month,assignment.recipientId,JSON.stringify(payload),current.me.id,new Date().toISOString()]);
          }
        }
        const saved=(await q('UPDATE recipient_service_months SET recipient_ids=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND version=$5 RETURNING *',[JSON.stringify(ids),current.me.id,new Date().toISOString(),month,body.version])).rows[0];
        if(!saved)throw workError(409,'목록이 변경되었습니다. 새로고침해 주세요.');
        const selected=new Set(ids);
        const snapshot=({checked,workers})=>({checked,workers:workers.map(({workerId,workerName,serviceType})=>({workerId,workerName,serviceType}))});
        const links=workers=>JSON.stringify(workers.map(w=>[w.workerId,w.serviceType]));
        for(const person of rows) {
          const id=person.id;
          const before={checked:previousIds.has(id),workers:prior.get(id)??[]};
          const after={checked:selected.has(id),workers:updates.get(id)??before.workers};
          if(before.checked===after.checked&&links(before.workers)===links(after.workers))continue;
          await q(`INSERT INTO service_assignment_events(month,version,recipient_id,source,payload,actor_id,actor_name,created_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING version`,
            [month,saved.version,id,source,JSON.stringify({name:person.name,before:snapshot(before),after:snapshot(after)}),current.me.id,current.me.name||'',saved.updated_at]);
        }
        return result(month,saved,rows,await readRows(q,details,[month]));
      });
    }
  };
}
