import {recipientLabels} from '../shared/recipient-labels.mjs';
import {carryover,copayIdentity,copayTotals} from '../shared/copay-carryover.mjs';
import {randomUUID} from 'node:crypto';
import {workError} from './work-tasks.mjs';
import {parseCopayWorkbook} from './copay-import.mjs';
import {visibleCareNumber} from './recipient-drafts.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';

const monthKey=v=>{if(typeof v!=='string'||!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(v))throw workError(400,'조회 연월을 확인해 주세요.');return v;};
const empty=()=>({rows:[],filename:'',warnings:[],hash:'',meta:{provider:'미소 노인재가복지센터',code:'',business:'',address:'',bank:'',representative:''}});
const unpack=(month,row)=>({month,version:Number(row?.version||0),updatedAt:row?.updated_at||null,...(row?JSON.parse(row.payload):empty())});
const normalizeName=v=>v.trim().replace(/\s/g,'');
const identity=copayIdentity;
const previousMonth=m=>{const [y,n]=m.split('-').map(Number);return n===1?`${y-1}-12`:`${y}-${String(n-1).padStart(2,'0')}`;};
const safeText=(v,max=100)=>{if(typeof v!=='string'||v.length>max)throw workError(400,'입력 내용의 길이와 형식을 확인해 주세요.');return v.trim();};
export function validateCopayPayment(input,due){
  if(input===null)return null;
  if(!input||typeof input!=='object')throw workError(400,'수납 입력을 확인해 주세요.');
  const date=safeText(input.date,10),amount=input.amount,payer=safeText(input.payer,40),item=safeText(input.item,50);
  if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!Number.isSafeInteger(amount)||amount<0||amount>9999999999||(amount===0&&due>0)||(amount>0&&!payer)||typeof input.bank!=='boolean')throw workError(400,'실제 수납일, 수납금액, 납부자명을 확인해 주세요.');
  return {date,amount,payer,item,bank:input.bank};
}
// 연번은 재업로드 시 달라질 수 있다. 같은 사람의 수납·공제는 한 행에만 이전한다.
function restorePayments(old, parsed) {
  const groups = rows => {
    const map = new Map();
    for (const r of rows) {
      const key = identity(r);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    return map;
  };
  const incoming = groups(parsed.rows);
  const restored = new Map();
  const signature = r => JSON.stringify([r.sourceCode, r.grade, r.rate, r.limit, r.usage, r.copay, r.extra, r.sourceTotal]);
  for (const [key, prior] of groups(old.rows)) {
    const next = incoming.get(key) ?? [];
    const nextById = new Map(next.map(r=>[r.id,r]));
    // 엑셀을 다시 저장해 파일 해시만 달라져도 동일한 행은 연번으로 구분한다.
    const unchanged = prior.length === next.length && prior.every(r=>{
      const n = nextById.get(r.id);
      return n && normalizeName(n.name) === normalizeName(r.name) && signature(n) === signature(r);
    });
    for (const r of prior) {
      if (!r.payment && !r.familyCare && !r.deductionNote) continue;
      let match;
      if (old.hash === parsed.hash || unchanged) match = nextById.get(r.id);
      else if (prior.length === 1 && next.length === 1) match = next[0];
      else {
        const same = n => signature(n) === signature(r);
        const matches = next.filter(same);
        if (matches.length === 1 && prior.filter(same).length === 1) match = matches[0];
      }
      if (!match || restored.has(match.id)) throw workError(409,`기존 ${r.id}번 행의 수납·공제 내역을 옮길 행을 특정할 수 없습니다. 수급자 연결과 원본 금액을 확인해 주세요.`);
      restored.set(match.id, r);
    }
  }
  return parsed.rows.map(r => {
    const previous = restored.get(r.id);
    return {...r,payment:previous?.payment??null,familyCare:previous?.familyCare??false,deductionNote:previous?.deductionNote??'',statementReviewed:false,receiptReviewed:false};
  });
}

export function createCopayStore(transaction, read){
  const select=async(q,month,lock=false)=>(await q(`SELECT * FROM copay_months WHERE month=$1${lock?(q.forUpdate||''):''}`,[month])).rows[0];
  const list=async q=>(await q('SELECT month,version FROM copay_months ORDER BY month DESC',[])).rows.map(r=>({month:r.month,version:Number(r.version)}));
  const people=async q=>(await q(`SELECT id,name,long_term_care_number,birth_date FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`,[])).rows;
  async function withRecipientLinks(q,data){
    const recipients=await people(q);
    const labels=recipientLabels(recipients);
    const deleted=new Set((await q('SELECT recipient_id FROM recipient_deletions',[])).rows.map(r=>r.recipient_id));
    return {...data,rows:data.rows.map(row=>{
      if(deleted.has(row.recipientId))return {...row,recipientLink:{recipientId:null,identityLabel:'',status:'deleted',candidateCount:0}};
      const linked=recipients.find(p=>p.id===row.recipientId);
      const candidates=linked?[]:recipients.filter(p=>Boolean(row.code&&p.long_term_care_number===row.code)||normalizeName(p.name)===normalizeName(row.name));
      return {...row,...(linked?{code:visibleCareNumber(linked.long_term_care_number)}:{}),recipientLink:{recipientId:linked?.id||null,identityLabel:labels.get(linked?.id)||'',status:linked?'linked':candidates.length?'unlinked':'unregistered',candidateCount:candidates.length}};
    })};
  }
  async function write(q,month,body,current,kind,mutate){
    if(!Number.isInteger(body.version)||body.version<0)throw workError(400,'조회 버전이 필요합니다. 새로고침해 주세요.');
    const now=new Date().toISOString();
    await q('INSERT INTO copay_months(month,version,payload,updated_by,updated_at) VALUES($1,0,$2,$3,$4) ON CONFLICT(month) DO NOTHING RETURNING month',[month,JSON.stringify(empty()),current.me.id,now]);
    const old=await select(q,month,true);
    if(Number(old.version)!==body.version)throw workError(409,'다른 사용자가 이 달의 자료를 변경했습니다. 입력은 유지됩니다. 최신 자료를 확인하고 다시 저장하세요.');
    const changed=await mutate(unpack(month,old));
    const payload=Object.fromEntries(['rows','filename','warnings','hash','meta','sums'].filter(key=>changed[key]!==undefined).map(key=>[key,changed[key]]));
    const saved=(await q('UPDATE copay_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND version=$5 RETURNING *',[JSON.stringify(payload),current.me.id,now,month,body.version])).rows[0];
    if(!saved)throw workError(409,'자료가 변경되었습니다. 새로고침해 주세요.');
    await q('INSERT INTO copay_events(id,month,version,kind,payload,actor_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[randomUUID(),month,saved.version,kind,JSON.stringify(payload),current.me.id,now]);
    return withRecipientLinks(q,{...unpack(month,saved),months:await list(q)});
  }
  return {
    async payrollCopays(month) {
      monthKey(month);
      const [[row]] = await read(['SELECT payload FROM copay_months WHERE month=$1'], [month]);
      const rows = row ? JSON.parse(row.payload).rows ?? [] : [];
      return { rows: copayTotals(rows.filter(r => r?.recipientId)).map(({recipientId, copay}) => ({recipientId, copay})) };
    },
    async copayCarryover(month){
      monthKey(month);
      const prev=previousMonth(month);
      const [[before],[now]]=await read(['SELECT payload FROM copay_months WHERE month=$1','SELECT payload FROM copay_months WHERE month=$2'],[prev,month]);
      const rows=r=>r?(JSON.parse(r.payload).rows??[]).map(({name,grade,rate,usage,copay,extra,recipientId})=>({name,grade,rate,usage,copay,extra,recipientId})):[];
      const previous=rows(before);
      return {previousMonth:prev,hasPrevious:previous.length>0,changes:previous.length?carryover(previous,rows(now)):[]};
    },
    copayMonth(month){monthKey(month);return transaction(async q=>withRecipientLinks(q,{...unpack(month,await select(q,month)),months:await list(q)}));},
    async importCopay(body,current){
      if(typeof body.file!=='string'||body.file.length>2800000||!/^[A-Za-z0-9+/]*={0,2}$/.test(body.file))throw workError(400,'2MB 이하의 엑셀 파일을 선택해 주세요.');
      const parsed=await parseCopayWorkbook(Buffer.from(body.file,'base64'),safeText(body.filename,200));
      return transaction(async q=>{
        const recipients=await people(q),links=body.links||{},labels=recipientLabels(recipients);
        const previous=unpack(parsed.month,await select(q,parsed.month));
        const savedLinks=new Map(previous.hash===parsed.hash?previous.rows.map(r=>[r.id,r.recipientId]):[]);
        for(const r of parsed.rows){
          const candidates=recipients.filter(p=>r.code?p.long_term_care_number===r.code:normalizeName(p.name)===normalizeName(r.name));
          const saved=savedLinks.get(r.id);
          const suggested=saved&&recipients.some(p=>p.id===saved)?saved:(candidates.length===1?candidates[0].id:null);
          const chosen=Object.hasOwn(links,String(r.id))?links[r.id]:suggested;
          if(chosen!==null&&typeof chosen!=='string')throw workError(400,'수급자 연결을 확인해 주세요.');
          const p=chosen?recipients.find(p=>p.id===chosen):null;
          if(chosen&&!p)throw workError(400,'연결할 수급자를 찾을 수 없습니다.');
          Object.assign(r,{sourceCode:r.code||'',recipientId:p?.id||null,code:p?visibleCareNumber(p.long_term_care_number):(r.code||''),match:p?'linked':candidates.length>1?'ambiguous':'unmatched'});
        }
        if(body.apply!==true)return {...parsed,version:previous.version,
          recipients:recipients.map(p=>({id:p.id,name:p.name,identityLabel:labels.get(p.id)||'',
            birthYear:/^\d{4}/.exec(p.birth_date||'')?.[0]||'',careSuffix:visibleCareNumber(p.long_term_care_number)?.slice(-4)||''})),
          unmatched:parsed.rows.filter(r=>!r.recipientId).length};
        const unlinked=new Set();
        for(const r of parsed.rows)if(!r.recipientId){
          const key=identity(r);
          if(unlinked.has(key))throw workError(400,'이름과 등급이 같은 미연결 행이 있습니다. 수급자 명부에서 각 행을 연결해 주세요.');
          unlinked.add(key);
        }
        if(body.acknowledged!==true)throw workError(400,'전처리 결과를 확인한 뒤 적용해 주세요.');
        return write(q,parsed.month,body,current,'import',old=>{
          const rows=restorePayments(old,parsed);
          return {...parsed,rows,meta:old.meta};
        });
      });
    },
    saveCopay(month,body,current){
      monthKey(month);
      if(body.changes===undefined&&!body.review&&!body.meta&&!body.link)throw workError(400,'저장할 변경 내용이 없습니다.');
      return transaction(q=>write(q,month,body,current,body.link?'recipient_linked':'update',async old=>{
        if(!old.rows.length)throw workError(400,'먼저 종합현황 파일을 가져와 주세요.');
        const rows=old.rows.map(r=>({...r}));
        if(body.link){
          const r=rows.find(r=>r.id===body.link.id),recipients=await people(q),p=recipients.find(p=>p.id===body.link.recipientId);
          if(!r||!p)throw workError(400,'연결할 종합현황 행과 수급자를 확인해 주세요.');
          if(r.recipientId&&r.recipientId!==p.id&&recipients.some(p=>p.id===r.recipientId))throw workError(409,'이 행은 이미 다른 수급자와 연결되어 있습니다. 최신 연결을 확인해 주세요.');
          const code=visibleCareNumber(p.long_term_care_number),changed=r.recipientId!==p.id||r.code!==code;
          Object.assign(r,{sourceCode:r.sourceCode??r.code??'',recipientId:p.id,code,match:'linked',...(changed?{statementReviewed:false,receiptReviewed:false}:{})});
        }
        if(body.changes!==undefined){
          if(!Array.isArray(body.changes)||!body.changes.length||body.changes.length>5000)throw workError(400,'저장할 수납 입력을 확인해 주세요.');
          const seen=new Set();
          for(const change of body.changes){
            if(!change||seen.has(change.id))throw workError(400,'중복된 수납 입력입니다.');seen.add(change.id);
            const r=rows.find(r=>r.id===change.id);if(!r)throw workError(400,'종합현황에 없는 수급자입니다.');
            const payment=validateCopayPayment(change.payment,r.sourceTotal??r.copay+(r.extra||0));
            if(typeof change.familyCare!=='boolean')throw workError(400,'가족요양 공제 여부를 확인해 주세요.');
            const deductionNote=safeText(change.deductionNote,100);
            if(change.familyCare&&!deductionNote)throw workError(400,'가족요양 공제 내용을 작성해 주세요.');
            Object.assign(r,{payment,familyCare:change.familyCare,deductionNote,statementReviewed:false,receiptReviewed:false});
          }
        }
        if(body.review){const r=rows.find(r=>r.id===body.review.id);if(!r||!['statement','receipt'].includes(body.review.type))throw workError(400,'확인할 문서를 찾을 수 없습니다.');r[`${body.review.type}Reviewed`]=true;}
        const meta={...old.meta};
        if(body.meta){for(const key of ['provider','code','business','address','bank','representative'])meta[key]=safeText(body.meta[key],key==='address'?300:100);for(const r of rows){r.statementReviewed=false;r.receiptReviewed=false;}}
        return {...old,rows,meta};
      }));
    }
  };
}
