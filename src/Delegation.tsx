import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import DateInput from './DateInput';
import PhoneInput from './PhoneInput';
import {requestJson} from './storage';
import {buildDelegation} from './lib/delegation-pdf';
import {showPdfPage,printPdf} from './lib/pdf-view';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {residentBirthDate} from '../shared/care-application.mjs';
import {centerInfo,defaultDelegation,delegationMissing,delegationPrint,delegationScopes,type Delegation as Value,type DelegationPerson} from '../shared/delegation.mjs';
import './CareApplication.css';
import './Delegation.css';

type Person=DelegationPerson&{id:string;version:number;archived:boolean;delegation?:Value|null};
type Saved<P>={prospect:P;events:unknown[]};
type Staff={id:string;name:string};
const message=(cause:unknown)=>cause instanceof Error?cause.message:'위임장을 처리하지 못했습니다.';
const Section=({title,children}:{title:string;children:ReactNode})=><section className="care-app-section"><h3>{title}</h3>{children}</section>;

/** 직원 기초정보에서 같은 이름이 한 사람뿐일 때만 생년월일을 쓴다. */
async function staffBirth(name:string){
 if(!name)return '';
 const {profiles}=await requestJson<{profiles:{name:string;birth:string}[]}>('/api/work/staff-directory');
 const births=[...new Set(profiles.filter(profile=>profile.name.replace(/\s/g,'')===name.replace(/\s/g,'')&&profile.birth).map(profile=>profile.birth))];
 return births.length===1?births[0]:'';
}

/** 위임장(별지 제34호) 작성·인쇄. 수급자 칸은 고객 정보와 같은 값이라 고치면 고객 정보도 바뀐다. 대리인은 센터 직원이다. */
export default function Delegation<P extends Person>({person,staffList,onSaved,onClose,onDirty}:{person:P;staffList:Staff[];onSaved:(value:Saved<P>)=>void;onClose:()=>void;onDirty:(value:boolean)=>void}){
 const addressKey=person.address?'address':'registeredAddress';
 const [draft,setDraft]=useState({name:person.name||'',phone:person.phone||'',[addressKey]:person[addressKey]||''});
 const [value,setValue]=useState<Value>(()=>person.delegation??defaultDelegation(person,staffList,recurrenceToday()));
 const [birth,setBirth]=useState(''),[birthFound,setBirthFound]=useState(false);
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[previewError,setPreviewError]=useState(''),[overflow,setOverflow]=useState<string[]>([]);
 const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),lock=useRef(false),saveRequest=useRef(crypto.randomUUID());
 const staff=staffList.find(item=>item.id===value.staffId);
 const current=useMemo(()=>({...person,...draft}),[person,draft]);
 const print=useMemo(()=>delegationPrint(current,value,staff?{name:staff.name,birthDate:birth}:null,centerInfo),[current,value,staff,birth]);
 const missing=delegationMissing(print);
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();},[]);
 useEffect(()=>{onDirty(dirty);return()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{
  let stale=false;setBirth('');setBirthFound(false);
  staffBirth(staff?.name||'').then(found=>{if(!stale){setBirth(found);setBirthFound(Boolean(found));}},()=>undefined);
  return()=>{stale=true;};
 },[staff?.name]);
 useEffect(()=>{
  let stale=false;const timer=setTimeout(async()=>{
   try{const result=await buildDelegation(print);if(stale)return;setOverflow(result.overflow);if(canvas.current)await showPdfPage(result.bytes,1,canvas.current,()=>stale);if(!stale)setPreviewError('');}
   catch(cause){if(!stale)setPreviewError(message(cause));}
  },300);
  return()=>{stale=true;clearTimeout(timer);};
 },[print]);
 const touch=()=>{setDirty(true);setNotice('');saveRequest.current=crypto.randomUUID();};
 const edit=(key:string,text:string)=>{setDraft(previous=>({...previous,[key]:text}));touch();};
 const change=(next:Partial<Value>)=>{setValue(previous=>({...previous,...next}));touch();};
 async function act(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await action();}catch(cause){setError(message(cause));}finally{lock.current=false;setBusy(false);}}
 async function store(){
  const result=await requestJson<Saved<P>>(`/api/work/prospects/${encodeURIComponent(person.id)}`,{method:'PUT',body:JSON.stringify({...person,...draft,delegation:value,version:person.version,requestId:saveRequest.current})});
  saveRequest.current=crypto.randomUUID();setDirty(false);onSaved(result);
 }
 const save=()=>act(async()=>{await store();setNotice('위임장을 저장했습니다.');});
 const printNow=()=>act(async()=>{
  if(dirty||!person.delegation)await store();
  const result=await buildDelegation(print);
  if(result.overflow.length)throw Error(`칸보다 글이 길어 인쇄하지 않았습니다. 줄여 주세요: ${result.overflow.join(', ')}`);
  printPdf(result.bytes,'인쇄할 위임장');
 });
 const close=()=>{if(busy||(dirty&&!window.confirm('저장하지 않은 위임장 입력을 닫을까요?')))return;onClose();};
 return <dialog ref={dialog} className="care-app" aria-label="위임장" onCancel={event=>{event.preventDefault();event.stopPropagation();close();}}>
  <header><div><h2>위임장 작성 — {person.name}</h2><p>④ 판정 · 장기요양인정서 대리 발급{dirty&&' · 저장하지 않은 입력 있음'}</p></div>
   <div className="care-app-actions"><button type="button" className="secondary-button" disabled={busy} onClick={close}>닫기</button><button type="button" className="secondary-button" disabled={busy||person.archived} onClick={()=>void save()}>{busy?'처리 중…':'저장'}</button><button type="button" className="primary-button" disabled={busy||person.archived} onClick={()=>void printNow()}>저장하고 인쇄</button></div></header>
  <div className="care-app-body"><form onSubmit={event=>{event.preventDefault();void save();}}><fieldset disabled={busy||person.archived}>
   {error&&<p role="alert" className="care-app-line is-danger">{error}</p>}{notice&&<p role="status" className="care-app-line is-success">✓ {notice}</p>}
   {missing.length?<p className="care-app-line is-warning">비어 있는 칸 {missing.length}개: {missing.join(', ')}. 비워 둔 채로도 인쇄할 수 있습니다.</p>:<p className="care-app-line is-success">✓ 모든 칸을 채웠습니다. 인쇄한 뒤 수급자 서명을 받으세요.</p>}
   {overflow.length>0&&<p role="alert" className="care-app-line is-danger">칸보다 글이 깁니다: {overflow.join(', ')}</p>}
   <Section title="수급자 (본인)"><div className="care-app-grid">
    <label>성명<input maxLength={100} value={draft.name} onChange={event=>edit('name',event.target.value)}/></label>
    <label>생년월일<input readOnly value={residentBirthDate(person.residentRegistrationNumber)} placeholder="주민번호를 고객 정보에 넣으면 채워집니다"/></label>
    <label className="is-wide">주소<input maxLength={500} value={draft[addressKey]} onChange={event=>edit(addressKey,event.target.value)}/></label>
    <label>전화번호<PhoneInput maxLength={60} value={draft.phone} onChange={event=>edit('phone',event.target.value)}/></label>
    <label className="is-wide">위임사유<input maxLength={200} value={value.reason} onChange={event=>change({reason:event.target.value})} placeholder="예: 거동이 불편하여 직접 수령이 어려움"/></label></div>
    <p className="care-app-note">수급자 칸은 고객 정보와 같은 값입니다. 고치면 고객 정보도 바뀝니다. 생년월일은 주민번호에서 날짜만 씁니다.</p></Section>
   <Section title="대리인"><div className="care-app-grid">
    <label>대리인 직원<select aria-label="대리인 직원" value={value.staffId} onChange={event=>change({staffId:event.target.value,staffName:staffList.find(item=>item.id===event.target.value)?.name||''})}><option value="">직원을 고르세요</option>{staffList.map(item=><option key={item.id} value={item.id}>{item.name}{item.id===person.ownerId?' · 담당':''}</option>)}</select></label>
    <label>생년월일{birthFound?<input readOnly value={birth}/>:<DateInput aria-label="대리인 생년월일" value={birth} disabled={!staff} onChange={event=>setBirth(event.target.value)}/>}</label></div>
    <p className="care-app-note">관계: 기타(장기요양기관 직원). 주소·전화: 센터({centerInfo.address}, {centerInfo.phone}). 직원 휴대전화는 서식에 넣지 않습니다.{staff&&!birthFound&&' 직원 기초정보에 생년월일이 없어 직접 입력합니다. 이 값은 저장하지 않습니다.'}</p></Section>
   <Section title="위임내용">{Object.entries(delegationScopes).map(([key,label])=><label key={key} className="care-app-check"><input type="checkbox" checked={value.scopes[key as keyof Value['scopes']]} onChange={event=>change({scopes:{...value.scopes,[key]:event.target.checked}})}/>{label}</label>)}</Section>
   <Section title="날짜"><div className="care-app-grid"><label>작성일<DateInput value={value.date} onChange={event=>change({date:event.target.value})}/></label></div><p className="care-app-note">서명란은 비워 둡니다. 서명한 위임장 스캔은 관련 파일에 “위임장”으로 연결할 수 있습니다.</p></Section>
  </fieldset></form>
  <aside>{previewError&&<p role="alert" className="care-app-line is-danger">{previewError}</p>}<canvas ref={canvas} role="img" aria-label="위임장 미리보기"/></aside></div>
 </dialog>;
}
