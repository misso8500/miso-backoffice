import {createHash} from 'node:crypto';
import {initialRecord,validateRecord} from '../shared/manual-record.mjs';
import {normalizeNumber,normalizeName} from '../shared/service-calendar.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';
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
  const prior=(await q('SELECT version,payload FROM work_manual_records WHERE recipient_id=$1 AND month=$2 AND evidence_hash=$3',params)).rows[0];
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
  const result=await q(`INSERT INTO work_manual_records(recipient_id,month,evidence_hash,version,payload,updated_by,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(recipient_id,month,evidence_hash)
    DO UPDATE SET version=excluded.version,payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    WHERE work_manual_records.version=$8 RETURNING version`,[...params,version+1,JSON.stringify(draft),current.me.id,new Date().toISOString(),version]);
  if(!result.rows.length)throw workError(409,'저장된 내용이 변경됐습니다. 다시 열어 주세요.');
  return {version:version+1,draft};
}
