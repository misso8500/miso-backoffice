import {workError} from './work-tasks.mjs';
import {workRequestId} from './work-journal.mjs';
import {checkLedger} from '../shared/sign-ledger.mjs';
// 확인대장 저장소: 대장 하나 = 한 줄(payload JSON). 새로 만들 때 requestId를 id로 써서 같은 요청을 두 번 만들지 않는다.
const parsed=row=>({id:row.id,...JSON.parse(row.payload),version:Number(row.version),createdAt:row.created_at,updatedAt:row.updated_at});
const changed=()=>workError(409,'다른 화면에서 확인대장이 바뀌었습니다. 입력은 그대로 있습니다. 목록을 다시 불러와 확인해 주세요.');
function body(value){try{return checkLedger(value);}catch(error){throw workError(400,error.message);}}

export function createSignLedgerStore(transaction){
  async function one(q,id){const row=(await q('SELECT * FROM work_sign_ledgers WHERE id=$1',[id])).rows[0];if(!row)throw workError(404,'확인대장을 찾을 수 없습니다.');return row;}
  return {
    signLedgerList(){return transaction(async q=>({ledgers:(await q('SELECT * FROM work_sign_ledgers ORDER BY updated_at DESC,id',[])).rows.map(row=>{const v=parsed(row);
      return {id:v.id,title:v.title,rows:v.rows.length,named:v.rows.filter(r=>r.recipient).length,version:v.version,updatedAt:v.updatedAt};})}));},
    signLedgerDetail(id){return transaction(async q=>parsed(await one(q,id)));},
    async saveSignLedger(id,value,current){
      const ledger=body(value),now=new Date().toISOString();
      return transaction(async q=>{
        if(!id){
          const key=workRequestId(value?.requestId);
          const prior=(await q('SELECT * FROM work_sign_ledgers WHERE id=$1',[key])).rows[0];
          if(prior){if(prior.created_by===current.me.id&&JSON.stringify(JSON.parse(prior.payload))===JSON.stringify(ledger))return parsed(prior);throw workError(409,'이미 처리된 저장 요청입니다. 목록을 다시 불러와 주세요.');}
          const row=(await q('INSERT INTO work_sign_ledgers(id,title,payload,version,created_by,updated_by,created_at,updated_at) VALUES($1,$2,$3,1,$4,$4,$5,$5) RETURNING *',[key,ledger.title,JSON.stringify(ledger),current.me.id,now])).rows[0];
          return parsed(row);
        }
        const old=await one(q,id);
        if(!Number.isInteger(value?.version)||Number(old.version)!==value.version)throw changed();
        const row=(await q('UPDATE work_sign_ledgers SET title=$1,payload=$2,version=version+1,updated_by=$3,updated_at=$4 WHERE id=$5 AND version=$6 RETURNING *',[ledger.title,JSON.stringify(ledger),current.me.id,now,id,value.version])).rows[0];
        if(!row)throw changed();
        return parsed(row);
      });
    },
    deleteSignLedger(id,value){
      return transaction(async q=>{
        const old=await one(q,id);
        if(!Number.isInteger(value?.version)||Number(old.version)!==value.version)throw changed();
        const gone=(await q('DELETE FROM work_sign_ledgers WHERE id=$1 AND version=$2 RETURNING id',[id,value.version])).rows[0];
        if(!gone)throw changed();
        return {deleted:id};
      });
    },
  };
}
