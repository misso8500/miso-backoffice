import {useState} from 'react';
import {requestJson} from './storage';
import {recipientFieldLabels,recipientFieldsFrom,type ApplicationPerson,type RecipientFields} from '../shared/care-application.mjs';

type Person=ApplicationPerson&{id:string;version:number;archived:boolean;stage:string;linkedRecipientId:string;linkedRecipientName:string};
type Candidate=RecipientFields&{id:string;name:string;operationalName:string;careNumber:string;careGrade:string;isDraft:boolean;enabled:boolean;updatedAt:string;reasons:string[];strong:boolean;linkedProspectName:string};
type Field=keyof RecipientFields;
const fieldKeys=Object.keys(recipientFieldLabels) as Field[];
const comparable=(value:string)=>value.replace(/[\s-]/g,'');

/** 잠재고객을 기존 수급자와 연결하거나, 입력한 정보로 새 수급자를 등록한다. */
export default function ProspectRecipient<D>({person,disabled,onSaved,onBusy,onRecipientsChanged}:{person:Person;disabled:boolean;onSaved:(value:D)=>void;onBusy:(value:boolean)=>void;onRecipientsChanged:()=>void}){
 const [list,setList]=useState<{recipients:Candidate[];total:number;query:string}|null>(null),[query,setQuery]=useState(''),[picked,setPicked]=useState<Candidate|null>(null),[fields,setFields]=useState<Field[]>([]);
 const [creating,setCreating]=useState(false),[different,setDifferent]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState(''),[ids,setIds]=useState<{request:string;recipient:string}>(()=>({request:crypto.randomUUID(),recipient:crypto.randomUUID()}));
 const values=recipientFieldsFrom(person),url=`/api/work/prospects/${encodeURIComponent(person.id)}/recipient`,strong=list?.recipients.find(row=>row.strong),blocked=disabled||working;
 async function run(action:()=>Promise<void>){if(blocked)return;setWorking(true);onBusy(true);setError('');try{await action();}catch(cause){setError(cause instanceof Error?cause.message:'수급자 연결을 처리하지 못했습니다.');}finally{setWorking(false);onBusy(false);}}
 const find=(text:string)=>run(async()=>{setPicked(null);setCreating(false);const result=await requestJson<{recipients:Candidate[];total:number}>(`${url}?query=${encodeURIComponent(text)}`);setList({...result,query:text});});
 const pick=(row:Candidate)=>{setPicked(row);setError('');setFields(fieldKeys.filter(key=>values[key]&&!row[key]));setIds({request:crypto.randomUUID(),recipient:''});};
 // 등록 전에 항상 같은 사람이 있는지 먼저 찾는다.
 const startCreate=()=>run(async()=>{const result=await requestJson<{recipients:Candidate[];total:number}>(`${url}?query=`);setList({...result,query:''});setPicked(null);setDifferent(false);setIds({request:crypto.randomUUID(),recipient:crypto.randomUUID()});setCreating(true);});
 const send=(body:object)=>run(async()=>{const result=await requestJson<D>(url,{method:'POST',body:JSON.stringify({...body,version:person.version,requestId:ids.request})});setIds({request:crypto.randomUUID(),recipient:crypto.randomUUID()});setList(null);setPicked(null);setCreating(false);setQuery('');onRecipientsChanged();onSaved(result);});
 const describe=(row:Candidate)=>[row.birthDate||'생년월일 미등록',row.careGrade,row.phone||row.representativePhone,row.isDraft?'작성 중':row.enabled?'':'계약 종료'].filter(Boolean).join(' · ');
 return <section className="prospect-recipient" aria-label="수급자 연결"><h3>수급자 연결</h3>
  {error&&<p role="alert" className="care-app-line is-danger">{error}</p>}
  {person.linkedRecipientId?<><p>✓ 수급자 <strong>{person.linkedRecipientName||'이름 미등록'}</strong>과(와) 연결되어 있습니다. 인정번호·등급·계약기간은 수급자 기초정보에서 이어서 입력하세요.</p>{person.stage!=='contracted'&&!person.archived&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>{if(window.confirm('수급자 연결을 해제할까요? 수급자 정보는 지워지지 않습니다.'))void send({action:'unlink'});}}>연결 해제</button>}</>
  :person.archived?<p>보관된 고객입니다. 복원한 뒤 연결할 수 있습니다.</p>:<>
   <p>이미 등록된 수급자면 찾아서 연결하고, 없으면 입력한 정보로 새로 등록합니다.</p>
   <div className="prospect-recipient-actions"><button type="button" className="secondary-button" disabled={blocked} onClick={()=>void find('')}>{working?'처리 중…':'같은 사람 찾기'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>void startCreate()}>새 수급자로 등록</button></div>
   {list&&!picked&&!creating&&<><form className="prospect-recipient-search" onSubmit={event=>{event.preventDefault();void find(query.trim());}}><input type="search" aria-label="수급자 검색" placeholder="이름·전화·인정번호·생년월일" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)}/><button type="submit" className="secondary-button" disabled={blocked}>검색</button></form>
    {list.recipients.length?<ul>{list.recipients.map(row=><li key={row.id}><div><strong>{row.name}</strong> {row.operationalName&&row.operationalName!==row.name&&`(${row.operationalName})`}<small>{describe(row)}</small>{row.reasons.length>0&&<small className={row.strong?'is-strong':undefined}>{row.strong?'✓ 같은 사람으로 보임: ':'확인 필요: '}{row.reasons.join(', ')}</small>}{row.linkedProspectName&&<small>잠재고객 {row.linkedProspectName}과(와) 이미 연결됨</small>}</div><button type="button" className="secondary-button" disabled={blocked||Boolean(row.linkedProspectName)} aria-label={`${row.name} ${row.birthDate} 선택`} onClick={()=>pick(row)}>선택</button></li>)}</ul>:<p>{list.query?'검색 결과가 없습니다.':'이름이 같은 수급자가 없습니다. 이름·전화로 검색하거나 새로 등록하세요.'}</p>}
    {list.total>list.recipients.length&&<p>{list.total}명 중 {list.recipients.length}명만 보입니다. 더 자세히 검색해 주세요.</p>}</>}
   {picked&&<><p><strong>{picked.name}</strong> 수급자에 옮길 값을 고르세요. 비어 있던 칸만 미리 골라 두었습니다.</p><table><thead><tr><th scope="col">옮길 항목</th><th scope="col">신청서 값</th><th scope="col">수급자 현재 값</th></tr></thead><tbody>{fieldKeys.map(key=>{const equal=comparable(values[key])===comparable(picked[key]);return <tr key={key}><th scope="row"><label><input type="checkbox" disabled={blocked||!values[key]||equal} checked={fields.includes(key)} onChange={event=>setFields(previous=>event.target.checked?[...previous,key]:previous.filter(item=>item!==key))}/>{recipientFieldLabels[key]}</label></th><td>{values[key]||'없음'}</td><td>{equal&&values[key]?'같음':picked[key]||'비어 있음'}</td></tr>;})}</tbody></table>
    <div className="prospect-recipient-actions"><button type="button" className="primary-button" disabled={blocked} onClick={()=>void send({action:'link',recipientId:picked.id,recipientUpdatedAt:picked.updatedAt,fields})}>{fields.length?`연결하고 ${fields.length}개 옮기기`:'연결만 하기'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setPicked(null)}>다른 수급자 보기</button></div></>}
   {creating&&<>{strong&&<><p className="care-app-line is-warning">같은 사람으로 보이는 수급자 {strong.name}({describe(strong)})이(가) 있습니다. 같은 사람이면 새로 등록하지 말고 연결하세요.</p><label className="prospect-checkbox"><input type="checkbox" checked={different} onChange={event=>setDifferent(event.target.checked)}/>다른 사람이 맞습니다</label></>}
    <table><thead><tr><th scope="col">항목</th><th scope="col">등록할 값</th></tr></thead><tbody><tr><th scope="row">이름</th><td>{person.name}</td></tr>{fieldKeys.map(key=><tr key={key}><th scope="row">{recipientFieldLabels[key]}</th><td>{values[key]||'나중에 입력'}</td></tr>)}</tbody></table>
    <p>수급자 명단에 “작성 중”으로 등록합니다. 인정번호·등급·계약기간은 판정 뒤 기초정보에서 채우세요.</p>
    <div className="prospect-recipient-actions"><button type="button" className="primary-button" disabled={blocked||Boolean(strong&&!different)} onClick={()=>void send({action:'create',recipientId:ids.recipient,confirmDuplicate:different})}>수급자로 등록</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setCreating(false)}>{strong?'기존 수급자 보기':'취소'}</button></div></>}
  </>}
 </section>;
}
