import {createHash} from 'node:crypto';
import {initialRecord,validateRecord} from '../shared/manual-record.mjs';
import {normalizeNumber,normalizeName} from '../shared/service-calendar.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {workError} from './work-tasks.mjs';

export const recordHash=item=>createHash('sha256').update(evidence({...item,flags:[]})).digest('hex');

export async function manualRecord(q,month,body,current,people,report,write) {
  const entries=report.filter(item=>evidence(item)===body.signature);
  const item=entries[0];
  if(entries.length!==1||item.flags.some(f=>['수급자 확인','연결 확인','예정','진행 중'].includes(f)))
    throw workError(409,'수급자와 방문 내역을 다시 확인해 주세요.');
  const matches=people.filter(p=>normalizeNumber(p.careNumber)===item.number&&normalizeName(p.name)===normalizeName(item.name));
  if(matches.length!==1||!item.number)throw workError(409,'수급자를 확인할 수 없습니다.');
  const id=matches[0].id;
  // A change to the review cutoff alone must not hide a draft.
  const hash=recordHash(item);
  const params=[id,month,hash];
  const prior=(await q('SELECT version,payload,updated_by,updated_at FROM work_manual_records WHERE recipient_id=$1 AND month=$2 AND evidence_hash=$3',params)).rows[0];
  const version=prior?.version??0;
  if(!write&&prior)return {version,draft:JSON.parse(prior.payload)};
  const person=(await q('SELECT birth_date,care_grade FROM recipients WHERE id=$1',[id])).rows[0];
  const meta=(await q('SELECT payload FROM copay_months ORDER BY CASE WHEN month=$1 THEN 0 ELSE 1 END, month DESC',[month])).rows
    .map(row=>JSON.parse(row.payload).meta).find(value=>value?.provider);
  const defaults=initialRecord(item,person,meta);
  if(!write)return {version,draft:defaults};
  if(body.revision!==version)throw workError(409,'다른 직원이 수정했습니다. 다시 열어 최신 내용을 확인해 주세요.');
  const error=validateRecord(body.draft);
  if(error)throw workError(400,error);
  const draft=Object.fromEntries(Object.keys(defaults).map(key=>[key,body.draft[key]]));
  const now=new Date().toISOString(),payload=JSON.stringify(draft);
  const result=await q(`INSERT INTO work_manual_records(recipient_id,month,evidence_hash,version,payload,updated_by,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(recipient_id,month,evidence_hash)
    DO UPDATE SET version=excluded.version,payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    WHERE work_manual_records.version=$8 RETURNING version`,[...params,version+1,payload,current.me.id,now,version]);
  if(!result.rows.length)throw workError(409,'저장된 내용이 변경됐습니다. 다시 열어 주세요.');
  const visit=JSON.stringify({date:item.date,name:item.name,number:item.number});
  const archive=`INSERT INTO work_manual_revisions(recipient_id,month,evidence_hash,version,visit,payload,updated_by,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`;
  // Retain the pre-upgrade draft when it is first edited.
  if(prior)await q(archive+' ON CONFLICT DO NOTHING',[...params,version,visit,prior.payload,prior.updated_by,prior.updated_at]);
  await q(archive,[...params,version+1,visit,payload,current.me.id,now]);
  return {version:version+1,draft};
}

export async function manualLibrary(q,month,people,cases) {
  const live=new Map();
  for(const entry of cases) {
    if(entry.orphan)continue;
    const hash=recordHash(entry.item);
    live.set(hash,live.has(hash)?null:entry);
  }
  const directory=new Map(people.map(p=>[p.id,p]));
  // Older installations kept only the latest draft without visit metadata.
  const {rows}=await q(`SELECT r.recipient_id,r.evidence_hash,p.name,
    v.visit,COALESCE(v.version,r.version) AS revision,COALESCE(v.payload,r.payload) AS draft,
    COALESCE(v.updated_at,r.updated_at) AS saved,m.name AS actor
    FROM work_manual_records r JOIN recipients p ON p.id=r.recipient_id
    LEFT JOIN work_manual_revisions v ON v.month=r.month AND v.recipient_id=r.recipient_id AND v.evidence_hash=r.evidence_hash
    LEFT JOIN work_members m ON m.id=COALESCE(v.updated_by,r.updated_by)
    WHERE r.month=$1 AND ${recipientNotDeleted('p')}
    ORDER BY r.recipient_id,r.evidence_hash,v.version DESC`,[month]);
  const records=new Map();
  for(const row of rows) {
    const key=row.recipient_id+'/'+row.evidence_hash;
    if(!records.has(key)) {
      const entry=live.get(row.evidence_hash),item=entry?.item;
      const person=directory.get(row.recipient_id);
      const visit=row.visit?JSON.parse(row.visit):{date:item?.date??'',name:row.name,number:item?.number??''};
      const blocked=!item||!person||normalizeNumber(person.careNumber)!==item.number||
        normalizeName(person.name)!==normalizeName(item.name)?'원본 변경·연결 확인':
        item.flags.some(f=>['수급자 확인','연결 확인','예정','진행 중'].includes(f))?'방문 확인':
        entry.status==='예외 처리 완료'&&['서비스 취소','입원·일시중지'].includes(entry.history.at(-1)?.reason)?'취소·중지 처리':'';
      records.set(key,{key,visit,blocked,versions:[]});
    }
    records.get(key).versions.push({version:row.revision,draft:JSON.parse(row.draft),at:row.saved,actor:row.actor??''});
  }
  return [...records.values()].sort((a,b)=>a.visit.date.localeCompare(b.visit.date)||a.visit.name.localeCompare(b.visit.name,'ko')||
    a.versions[0].draft.start.localeCompare(b.versions[0].draft.start));
}
