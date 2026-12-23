import {randomUUID} from 'node:crypto';
import {validBasicDate} from '../shared/recipient-basic-info.mjs';
import {getRecipientStatus} from '../shared/recipient-directory.mjs';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';

const titles={
  start:'신규 서비스 · 급여제공계획서와 첫 일정 확인',
  recontract:'재계약 · 변경된 이용 기간과 급여제공 일정 확인',
  renewal:'계약 갱신 · 보호자 상담과 재계약 일정 확인',
  pause:'서비스 중지 · 예정 일정 조정과 복귀 예정일 확인',
  resume:'서비스 재개 · 요양보호사 배정과 첫 일정 확인',
  end:'서비스 종료 · 마지막 제공 기록과 청구 내역 확인'
};

// Include the last week across a month boundary, e.g. expiry on the last day.
function since(today) {
  const weekAgo=new Date(Date.parse(today)-7*86400000).toISOString().slice(0,10);
  return [today.slice(0,7)+'-01',weekAgo].sort()[0];
}

export function serviceChanges(person,pause,today,contract) {
  const {service_start_date:start,service_end_date:end}=person;
  const month=today.slice(0,7);
  const first=since(today);
  const recent=date=>validBasicDate(date)&&date>=first&&date.slice(0,7)<=month;
  const changes=[];
  const add=(kind,basis,dueDate)=>changes.push({kind,basis,dueDate,title:titles[kind]});
  if(person.is_draft)return changes;
  if(!person.enabled||validBasicDate(end)&&end<today) {
    if(recent(end))add('end',end,end);
    return changes;
  }
  if(pause&&!pause.returned_date) {
    add('pause',pause.id,pause.expected_return_date||pause.start_date);
  } else if(recent(pause?.returned_date)&&(!contract||pause.returned_date>=contract.date)) {
    add('resume',pause.id,pause.returned_date);
  } else if(contract?.type==='restored'&&recent(contract.date)) {
    add('resume',contract.id,contract.date);
  } else if(contract?.type==='recontracted'&&contract.service_start_date===start&&recent(start)) {
    add('recontract',contract.id,start);
  } else if(recent(start)) {
    add('start',start,start);
  }
  if(validBasicDate(start)&&validBasicDate(end)&&start<=end) {
    const status=getRecipientStatus({serviceStartDate:start,serviceEndDate:end},new Date(today+'T12:00:00'));
    if(['급여갱신필요','계약종료예정'].includes(status))add('renewal',end,end);
  }
  return changes;
}

const key=(id,kind,basis)=>JSON.stringify([id,kind,basis]);
export async function syncServiceMemos(q,current,today,insert) {
  const people=(await q(`SELECT id,name,birth_date,enabled,is_draft,service_start_date,service_end_date,assigned_backoffice_user_id
    FROM recipients WHERE ${recipientNotDeleted()} ORDER BY id`,[])).rows;
  const labels=recipientLabels(people);
  const first=since(today);
  const contracts=new Map();
  const from=new Date(first+'T00:00:00+09:00').toISOString();
  for(const event of (await q(`SELECT id,recipient_id,type,service_start_date,created_at
      FROM recipient_contract_events WHERE type IN ('restored','recontracted') AND created_at >= $1
      ORDER BY created_at,id`,[from])).rows) {
    const date=new Date(Date.parse(event.created_at)+9*3600000).toISOString().slice(0,10);
    contracts.set(event.recipient_id,{...event,date});
  }
  const pauses=new Map();
  for(const p of (await q(`SELECT * FROM recipient_service_pauses WHERE returned_date IS NULL OR returned_date >= $1
    ORDER BY start_date,created_at,id`,[first])).rows)pauses.set(p.recipient_id,p);
  const old=(await q(`SELECT s.*,m.closed_at,m.deleted_at,m.assignee_id FROM service_change_memos s
    JOIN work_quick_memos m ON m.id=s.memo_id ORDER BY s.recipient_id,s.kind,s.basis`,[])).rows;
  const existing=new Map(old.map(r=>[key(r.recipient_id,r.kind,r.basis),r]));
  const owners=new Set(current.assignees.map(a=>a.id));
  const wanted=new Set();
  const directory=new Map(people.map(p=>[p.id,p]));
  for(const person of people) {
    for(const change of serviceChanges(person,pauses.get(person.id),today,contracts.get(person.id))) {
      const {kind,basis,title,dueDate}=change;
      const k=key(person.id,kind,basis);
      wanted.add(k);
      if(existing.has(k))continue;
      const id=randomUUID();
      // Reserve the source before inserting its note, including concurrent first loads.
      const claim=await q(`INSERT INTO service_change_memos(recipient_id,kind,basis,memo_id)
        VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING memo_id`,[person.id,kind,basis,id]);
      if(!claim.rows.length)continue;
      const relatedName=[person.name,labels.get(person.id)].filter(Boolean).join(' · ');
      const owner=person.assigned_backoffice_user_id;
      await insert(q,{id,title,relatedName,category:'recipient',dueDate,dueKind:'deadline',
        assigneeId:owners.has(owner)?owner:null},{...current,me:{...current.me,name:'서비스 변동 자동 생성'}});
    }
  }
  for(const row of old) {
    if(row.manual||row.closed_at||row.deleted_at&&!row.retired)continue;
    const person=directory.get(row.recipient_id);
    const needed=wanted.has(key(row.recipient_id,row.kind,row.basis));
    // A month boundary alone must not discard unfinished work.
    const obsolete=!needed&&(!person||person.is_draft||row.kind==='pause'||
      (row.kind==='renewal'&&(person.service_end_date!==row.basis||!person.enabled||person.service_end_date<today))||
      (row.kind==='end'&&(person.service_end_date!==row.basis||person.enabled&&person.service_end_date>=today))||
      (['resume','recontract'].includes(row.kind)&&(!person.enabled||person.service_end_date<today||pauses.has(person.id)||contracts.has(person.id)))||
      (row.kind==='start'&&(!person.enabled||person.service_start_date!==row.basis||person.service_end_date<today||pauses.has(person.id))));
    if(row.retired&&!needed)continue;
    const owner=person?.assigned_backoffice_user_id;
    const assignee=owners.has(owner)?owner:null;
    if(!obsolete&&!row.retired&&row.assignee_id===assignee)continue;
    const saved=await q(`UPDATE work_quick_memos SET deleted_at=$1,assignee_id=$2
      WHERE id=$3 AND closed_at IS NULL AND (deleted_at IS NULL OR $4=1)
      AND EXISTS(SELECT 1 FROM service_change_memos WHERE memo_id=$5 AND manual=0) RETURNING id`,
      [obsolete?new Date().toISOString():null,assignee,row.memo_id,row.retired,row.memo_id]);
    if(saved.rows.length)await q('UPDATE service_change_memos SET retired=$1 WHERE memo_id=$2',[obsolete?1:0,row.memo_id]);
  }
}
