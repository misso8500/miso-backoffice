import {calendarPerson,normalizeSchedule} from '../shared/service-calendar.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {workError} from './work-tasks.mjs';

export const currentCalendars = `SELECT c.recipient_id,c.payload FROM recipient_service_calendars c
  WHERE c.month=$1 AND c.version=(SELECT MAX(h.version) FROM recipient_service_calendars h
    WHERE h.month=c.month AND h.recipient_id=c.recipient_id)`;

export async function calendarDirectory(q,month) {
  const previous=new Date(month+'-01T00:00:00Z');
  previous.setUTCMonth(previous.getUTCMonth()-1);
  const prior=(await q('SELECT recipient_ids FROM recipient_service_months WHERE month=$1',[previous.toISOString().slice(0,7)])).rows[0];
  const ids=new Set(prior?JSON.parse(prior.recipient_ids):[]);
  const records=(await q(`SELECT id,name,long_term_care_number FROM recipients WHERE ${recipientNotDeleted()}`,[])).rows;
  return records.map(row=>({id:row.id,name:row.name,number:row.long_term_care_number?.startsWith('__draft__:')?'':row.long_term_care_number,previous:ids.has(row.id)}));
}

export async function importCalendars(q,store,month,body,current) {
  if(!Array.isArray(body.calendars)||!body.calendars.length||body.calendars.length>300||!Number.isInteger(body.version))
    throw workError(400,'등록할 달력은 1~300개까지 선택해 주세요.');
  const existing=await store.recipientServiceMonth(month);
  if(existing.version!==body.version)throw workError(409,'월별 명단이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
  const directory=await calendarDirectory(q,month);
  const roster=new Map(existing.rows.map(r=>[r.id,r]));
  const ids=new Set(existing.rows.filter(r=>r.checked).map(r=>r.id));
  const seen=new Set(),changes=[];
  for(const item of body.calendars) {
    let person,entries;
    try {
      person=calendarPerson(directory,item);
      entries=normalizeSchedule(item.entries,month);
    }catch(e){throw workError(400,e.message);}
    const row=roster.get(person.id);
    if(!row||item.recipientId!==person.id||seen.has(person.id))throw workError(400,'달력의 수급자 연결과 중복 여부를 확인해 주세요.');
    seen.add(person.id);
    if(JSON.stringify(row.schedule)===JSON.stringify(entries))continue;
    if(row.schedule.length && item.replace!==true)throw workError(409,'기존 달력 교체를 확인해 주세요.');
    changes.push({id:person.id,entries});
    ids.add(person.id);
  }
  if(!changes.length)return existing;
  // The roster version serializes imports with manual selections. Preserve worker links and other calendars.
  const saved=await store.saveRecipientServiceMonth(month,{version:body.version,recipientIds:[...ids]},current,'달력 등록');
  for(const change of changes) {
    await q(`INSERT INTO recipient_service_calendars(month,recipient_id,version,payload,updated_by,updated_at)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING recipient_id`,
      [month,change.id,saved.version,JSON.stringify(change.entries),current.me.id,saved.updatedAt]);
  }
  return store.recipientServiceMonth(month);
}
