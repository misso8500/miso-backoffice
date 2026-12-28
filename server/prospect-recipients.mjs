import {workError} from './work-tasks.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {draftNumberPrefix,visibleCareNumber} from './recipient-drafts.mjs';
import {recipientFieldLabels,recipientFieldsFrom,recipientMatch} from '../shared/care-application.mjs';

export const recipientColumns={birthDate:'birth_date',phone:'phone',address:'address',representativeName:'representative_name',representativeRelation:'representative_relation',representativePhone:'representative_phone'};
const fromRow=row=>({id:row.id,name:row.name,operationalName:row.operational_name||'',careNumber:visibleCareNumber(row.long_term_care_number)||'',careGrade:row.care_grade||'',isDraft:Boolean(row.is_draft),enabled:Boolean(row.enabled),serviceStartDate:row.service_start_date||'',serviceEndDate:row.service_end_date||'',updatedAt:row.updated_at,...Object.fromEntries(Object.entries(recipientColumns).map(([key,column])=>[key,row[column]||'']))});
const plain=value=>value.replace(/[\s-]/g,'').toLowerCase();

async function linkedNames(q,exceptId){
 const names=new Map();for(const row of (await q('SELECT id,payload FROM work_prospects',[])).rows){const value=JSON.parse(row.payload);if(row.id!==exceptId&&value.linkedRecipientId)names.set(value.linkedRecipientId,value.name);}
 return names;
}
/** 검색어가 없으면 같은 사람으로 보이는 수급자만, 있으면 검색 결과를 근거와 함께 돌려준다. */
export async function findRecipients(q,person,query=''){
 const text=plain(query),linked=await linkedNames(q,person.id);
 const rows=(await q(`SELECT * FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`,[])).rows.map(fromRow).map(row=>({...row,...recipientMatch(person,row),linkedProspectName:linked.get(row.id)||''}));
 const found=rows.filter(row=>text?[row.name,row.operationalName,row.phone,row.representativePhone,row.careNumber,row.birthDate].some(value=>plain(value).includes(text)):row.matched);
 return {recipients:found.sort((a,b)=>Number(b.strong)-Number(a.strong)||b.reasons.length-a.reasons.length).slice(0,30).map(({matched,...row})=>row),total:found.length};
}
export async function assertRecipientFree(q,recipientId,prospectId){
 if((await linkedNames(q,prospectId)).has(recipientId))throw workError(409,'이미 다른 잠재고객과 연결된 수급자입니다. 기존 기록을 확인해 주세요.');
}
export async function connectRecipient(q,person,body,now){
 const id=typeof body.recipientId==='string'?body.recipientId:'';if(!id)throw workError(400,'연결할 수급자를 선택해 주세요.');
 const fields=body.fields??[];if(!Array.isArray(fields)||new Set(fields).size!==fields.length||fields.some(key=>!Object.hasOwn(recipientFieldLabels,key)))throw workError(400,'수급자에게 옮길 항목을 확인해 주세요.');
 const row=(await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}${q.forUpdate??''}`,[id])).rows[0];if(!row)throw workError(404,'수급자를 찾을 수 없습니다. 목록을 새로 확인해 주세요.');
 await assertRecipientFree(q,id,person.id);
 if(fields.length){
  if(row.updated_at!==body.recipientUpdatedAt)throw workError(409,'다른 화면에서 수급자 정보가 변경되었습니다. 수급자를 다시 찾아 비교해 주세요.');
  const values=recipientFieldsFrom(person);if(fields.some(key=>!values[key]))throw workError(400,'비어 있는 값은 수급자에게 옮길 수 없습니다.');
  await q(`UPDATE recipients SET ${fields.map((key,i)=>`${recipientColumns[key]}=$${i+1}`).join(',')},updated_at=$${fields.length+1} WHERE id=$${fields.length+2} RETURNING id`,[...fields.map(key=>values[key]),now,id]);
 }
 return {id,name:row.name,fields};
}
/** 기초정보 화면에서 이어서 채울 "작성 중" 수급자를 만든다. */
export async function registerRecipient(q,person,body,now){
 const id=body.recipientId;if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))throw workError(400,'등록 요청을 확인해 주세요.');
 if((await q('SELECT id FROM recipients WHERE id=$1',[id])).rows.length)throw workError(409,'이미 처리된 등록 요청입니다. 다시 불러와 확인해 주세요.');
 if(body.confirmDuplicate!==true){const same=(await findRecipients(q,person)).recipients.find(row=>row.strong);if(same)throw workError(409,`같은 사람으로 보이는 수급자 ${same.name}이(가) 이미 있습니다. 기존 수급자를 연결하거나, 다른 사람이 맞는지 확인해 주세요.`);}
 const f=recipientFieldsFrom(person);
 await q(`INSERT INTO recipients(id,name,birth_date,long_term_care_number,care_grade,phone,address,representative_name,representative_relation,representative_phone,service_type,caregiver_requirements,reduction_type,related_people,service_start_date,service_end_date,contract_registered_date,contract_expired_date,enabled,created_at,updated_at,is_draft,medical_history)
  VALUES($1,$2,$3,$4,'',$5,$6,$7,$8,$9,'방문','','일반','','','','','',TRUE,$10,$10,TRUE,'') RETURNING id`,[id,person.name,f.birthDate,draftNumberPrefix+id,f.phone,f.address,f.representativeName,f.representativeRelation,f.representativePhone,now]);
 return {id,name:person.name,fields:Object.keys(f).filter(key=>f[key])};
}
