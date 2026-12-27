import {recipientReader} from './recipient-documents.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {recognitionPeriods} from '../shared/recipient-validity.mjs';
import {recipientLabels} from '../shared/recipient-labels.mjs';

export async function recipientRegister(transaction,verify,reader=recipientReader) {
  const {rows,plans}=await transaction(async q=>{
    const rows=(await q(`SELECT r.id,r.name,r.birth_date,r.enabled,r.is_draft,d.payload
    FROM recipients r LEFT JOIN recipient_documents d ON d.recipient_id=r.id
    WHERE ${recipientNotDeleted('r')} ORDER BY r.name,r.id`,[])).rows;
    const latest=await q(`SELECT recipient_id,schedule FROM (
      SELECT recipient_id,schedule,ROW_NUMBER() OVER(PARTITION BY recipient_id,COALESCE(plan_id,id) ORDER BY revision DESC) AS rank_no
      FROM recipient_plans) ranked WHERE rank_no=1 AND schedule IS NOT NULL`,[]);
    const plans=new Map();
    for(const row of latest.rows){
      const schedule=typeof row.schedule==='string'?JSON.parse(row.schedule):row.schedule;
      if(!schedule.recognitionPeriod)continue;
      const group=plans.get(row.recipient_id)??[];
      group.push({schedule});
      plans.set(row.recipient_id,group);
    }
    return {rows,plans};
  });
  const labels=recipientLabels(rows);
  // Drive calls run outside the database transaction. Keep folder and file IDs on the server.
  const result=[];
  let next=0;
  async function scan(){
    while(next<rows.length){
      const index=next++,row=rows[index];
      const docs=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
      const pages=docs?.pages??[];
      let state=docs?.folderId?'등록 기준':'폴더 미연결';
      let available;
      if(verify&&docs?.folderId){
        try {
          const tree=await reader(docs.folderId).tree();
          available=new Set(tree.files.map(f=>f.id));
          state='원본 확인';
        }catch{state='조회 실패';}
      }
      const linked=docs?.periods??[];
      const periods=recognitionPeriods({recognitionPeriods:linked,planSummary:{plans:plans.get(row.id)??[]}})
        .map(({startDate,endDate})=>({startDate,endDate,
          id:linked.find(p=>p.startDate===startDate&&p.endDate===endDate)?.id??null}));
      result[index]={id:row.id,name:row.name,label:labels.get(row.id)??'',enabled:!!row.enabled,draft:!!row.is_draft,
        state,periods,pages:pages.map(p=>({kind:p.kind,periodId:p.periodId,missing:!!available&&!available.has(p.fileId)}))};
    }
  }
  await Promise.all(Array.from({length:Math.min(4,rows.length)},scan));
  return result;
}
