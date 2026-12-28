import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import DateInput from './DateInput';
import PhoneInput from './PhoneInput';
import {ResidentNumberInput} from './ResidentNumber';
import {requestJson} from './storage';
import {buildCareApplication} from './lib/care-application-pdf';
import {showPdfPage,printPdf} from './lib/pdf-view';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {applicationChoices,applicationIdentity,applicationMissing,applicationPrint,blankApplication,needsReason,type ApplicationPerson,type CareApplication as Application} from '../shared/care-application.mjs';
import './CareApplication.css';

type Person=ApplicationPerson&{id:string;version:number;archived:boolean;application:Application|null};
type Saved<P>={prospect:P;events:{kind:string;date:string}[]};
const personKeys=['name','residentRegistrationNumber','registeredAddress','address','phone','contactName','contactRelation','contactPhone','contactResidentRegistrationNumber'] as const;
const message=(cause:unknown)=>cause instanceof Error?cause.message:'신청서를 처리하지 못했습니다.';

function Choice({label,name,choices,value,onChange}:{label:string;name:string;choices:Record<string,string>;value:string;onChange:(value:string)=>void}){
 return <fieldset className="care-app-choice"><legend>{label}</legend>{Object.entries(choices).map(([key,text])=><label key={key}><input type="radio" name={'care-app-'+name} checked={value===key} onChange={()=>onChange(key)}/>{text}</label>)}</fieldset>;
}
const Section=({title,children}:{title:string;children:ReactNode})=><section className="care-app-section"><h3>{title}</h3>{children}</section>;

export default function CareApplication<P extends Person>({person,events,onSaved,onClose,onDirty}:{person:P;events:{kind:string;date:string}[];onSaved:(value:Saved<P>)=>void;onClose:()=>void;onDirty:(value:boolean)=>void}){
 const [draft,setDraft]=useState<ApplicationPerson>(()=>Object.fromEntries(personKeys.map(key=>[key,person[key]||''])) as ApplicationPerson);
 const [app,setApp]=useState<Application>(()=>person.application??{...blankApplication(),date:recurrenceToday()});
 const [same,setSame]=useState(()=>!person.address||person.address===person.registeredAddress);
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[previewError,setPreviewError]=useState(''),[overflow,setOverflow]=useState<string[]>([]);
 const [page,setPage]=useState(1),[sentDate,setSentDate]=useState(recurrenceToday());
 const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),lock=useRef(false),saveRequest=useRef(crypto.randomUUID()),sentRequest=useRef(crypto.randomUUID());
 const current=useMemo(()=>({...draft,address:same?draft.registeredAddress:draft.address}),[draft,same]);
 const missing=applicationMissing(current,app),lastSent=events.find(event=>event.kind==='application_sent')?.date;
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();},[]);
 useEffect(()=>{onDirty(dirty);return()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{
  let stale=false;const timer=setTimeout(async()=>{
   try{const result=await buildCareApplication(applicationPrint(current,app));if(stale)return;setOverflow(result.overflow);if(canvas.current)await showPdfPage(result.bytes,page,canvas.current,()=>stale);if(!stale)setPreviewError('');}
   catch(cause){if(!stale)setPreviewError(message(cause));}
  },300);
  return()=>{stale=true;clearTimeout(timer);};
 },[current,app,page]);
 const touch=()=>{setDirty(true);setNotice('');saveRequest.current=crypto.randomUUID();};
 const edit=(key:keyof ApplicationPerson,value:string)=>{setDraft(previous=>({...previous,[key]:value}));touch();};
 const change=(value:Partial<Application>)=>{setApp(previous=>({...previous,...value}));touch();};
 const text=(label:string,key:keyof ApplicationPerson,max:number,wide=false)=><label className={wide?'is-wide':undefined}>{label}<input maxLength={max} value={draft[key]} onChange={event=>edit(key,event.target.value)}/></label>;
 const appText=(label:string,key:'reason'|'guardianAddress'|'agentName'|'agentAddress'|'agentRelation',max:number,wide=false)=><label className={wide?'is-wide':undefined}>{label}<input maxLength={max} value={app[key]} onChange={event=>change({[key]:event.target.value})}/></label>;
 async function act(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await action();}catch(cause){setError(message(cause));}finally{lock.current=false;setBusy(false);}}
 async function store(){
  const result=await requestJson<Saved<P>>(`/api/work/prospects/${encodeURIComponent(person.id)}`,{method:'PUT',body:JSON.stringify({...person,...current,application:app,version:person.version,requestId:saveRequest.current})});
  saveRequest.current=crypto.randomUUID();setDirty(false);onSaved(result);return result.prospect;
 }
 const save=()=>act(async()=>{await store();setNotice('신청서를 저장했습니다.');});
 const print=()=>act(async()=>{
  if(dirty||!person.application)await store();
  const result=await buildCareApplication(applicationPrint(current,app));
  if(result.overflow.length)throw Error(`칸보다 글이 길어 인쇄하지 않았습니다. 줄여 주세요: ${result.overflow.join(', ')}`);
  printPdf(result.bytes);
 });
 const recordSent=()=>act(async()=>{
  const version=dirty||!person.application?(await store()).version:person.version;
  const result=await requestJson<Saved<P>>(`/api/work/prospects/${encodeURIComponent(person.id)}/activities`,{method:'POST',body:JSON.stringify({kind:'application_sent',date:sentDate,content:'장기요양신청서를 공단에 팩스로 보냄',completeFollowUp:false,version,requestId:sentRequest.current})});
  sentRequest.current=crypto.randomUUID();onSaved(result);setNotice('팩스 보낸 날짜를 기록했습니다.');
 });
 const close=()=>{if(busy||(dirty&&!window.confirm('저장하지 않은 신청서 입력을 닫을까요?')))return;onClose();};
 return <dialog ref={dialog} className="care-app" aria-label="장기요양신청서" onCancel={event=>{event.preventDefault();event.stopPropagation();close();}}>
  <header><div><h2>장기요양신청서</h2><p>{person.name} · {lastSent?`${lastSent} 팩스 보냄`:'아직 보내지 않음'}{dirty&&' · 저장하지 않은 입력 있음'}</p></div>
   <div className="care-app-actions"><button type="button" className="secondary-button" disabled={busy} onClick={close}>닫기</button><button type="button" className="secondary-button" disabled={busy||person.archived} onClick={()=>void save()}>{busy?'처리 중…':'저장'}</button><button type="button" className="primary-button" disabled={busy||person.archived} onClick={()=>void print()}>저장하고 인쇄</button></div></header>
  <div className="care-app-body"><form onSubmit={event=>{event.preventDefault();void save();}}><fieldset disabled={busy||person.archived}>
   {error&&<p role="alert" className="care-app-line is-danger">{error}</p>}{notice&&<p role="status" className="care-app-line is-success">✓ {notice}</p>}
   {missing.length?<p className="care-app-line is-warning">비어 있는 칸 {missing.length}개: {missing.join(', ')}. 비워 둔 채로도 인쇄할 수 있습니다.</p>:<p className="care-app-line is-success">✓ 모든 칸을 채웠습니다. 인쇄한 뒤 서명을 받으세요.</p>}
   {overflow.length>0&&<p role="alert" className="care-app-line is-danger">칸보다 글이 깁니다: {overflow.join(', ')}</p>}
   <Section title="신청 종류"><Choice label="신청 종류" name="kind" choices={applicationChoices.kind} value={app.kind} onChange={kind=>change({kind:kind as Application['kind']})}/>{needsReason(app.kind)&&<div className="care-app-grid">{appText('⑰ 변경 사유','reason',500,true)}</div>}</Section>
   <Section title="신청인 (수급자)"><div className="care-app-grid">{text('① 성명','name',100)}<ResidentNumberInput label="② 주민등록번호" value={draft.residentRegistrationNumber} onChange={value=>edit('residentRegistrationNumber',value)}/>{text('③ 주민등록지','registeredAddress',500,true)}
    <label className="care-app-check is-wide"><input type="checkbox" checked={same} onChange={event=>{setSame(event.target.checked);if(!event.target.checked)setDraft(previous=>({...previous,address:previous.address===previous.registeredAddress?'':previous.address}));touch();}}/>실제 거주지가 주민등록지와 같음</label>{!same&&text('④ 실제 거주지','address',500,true)}
    <label>⑤ 전화번호<PhoneInput maxLength={60} value={draft.phone} onChange={event=>edit('phone',event.target.value)}/></label></div></Section>
   <Section title="보호자"><Choice label="보호자" name="guardian" choices={applicationChoices.hasGuardian} value={app.hasGuardian} onChange={value=>change({hasGuardian:value as Application['hasGuardian'],...(value==='no'&&app.agent==='guardian'?{agent:'none' as const}:{})})}/>
    {app.hasGuardian!=='no'&&<div className="care-app-grid">{text('⑪ 성명','contactName',100)}{text('⑫ 신청인과의 관계','contactRelation',100)}{appText('⑬ 주소','guardianAddress',500,true)}<label>⑭ 전화번호<PhoneInput maxLength={60} value={draft.contactPhone} onChange={event=>edit('contactPhone',event.target.value)}/></label>{app.agent==='guardian'&&<ResidentNumberInput label="보호자 주민등록번호" value={draft.contactResidentRegistrationNumber} onChange={value=>edit('contactResidentRegistrationNumber',value)}/>}</div>}</Section>
   <Section title="대리인"><Choice label="대리인" name="agent" choices={applicationChoices.agent} value={app.agent} onChange={value=>change({agent:value as Application['agent'],...(value==='guardian'?{hasGuardian:'yes' as const}:{})})}/>
    {app.agent==='other'&&<div className="care-app-grid">{appText('⑥ 성명','agentName',100)}<ResidentNumberInput label="⑦ 주민등록번호" value={app.agentResidentNumber} onChange={value=>change({agentResidentNumber:value})}/>{appText('⑧ 주소','agentAddress',500,true)}<label>⑨ 전화번호<PhoneInput maxLength={60} value={app.agentPhone} onChange={event=>change({agentPhone:event.target.value})}/></label>{appText('⑩ 신청인과의 관계','agentRelation',100)}</div>}
    {app.agent!=='none'&&<Choice label="⑩ 유형" name="agent-type" choices={applicationChoices.agentType} value={app.agentType} onChange={value=>change({agentType:value as Application['agentType']})}/>}
    <p className="care-app-note">함께 보낼 신분증: {applicationIdentity(app)}{app.agent==='guardian'&&'. 보호자가 대리인과 같으면 서식의 ⑪~⑭ 칸은 비웁니다.'}</p></Section>
   <Section title="우편물과 확인 사항"><div className="care-app-grid"><Choice label="⑮ 우편물 받는 사람" name="mail-to" choices={applicationChoices.mailTo} value={app.mailTo} onChange={value=>change({mailTo:value as Application['mailTo']})}/><Choice label="⑯ 받는 곳" name="mail-at" choices={applicationChoices.mailAt} value={app.mailAt} onChange={value=>change({mailAt:value as Application['mailAt']})}/><Choice label="⑱ 전염성 질환" name="infectious" choices={applicationChoices.infectious} value={app.infectious} onChange={value=>change({infectious:value as Application['infectious']})}/><Choice label="⑱ 정신 질환" name="mental" choices={applicationChoices.mental} value={app.mental} onChange={value=>change({mental:value as Application['mental']})}/><label>작성일<DateInput value={app.date} onChange={event=>change({date:event.target.value})}/></label></div></Section>
   <Section title="서명받아 팩스로 보낸 뒤"><div className="care-app-sent"><label>보낸 날짜<DateInput max={recurrenceToday()} value={sentDate} onChange={event=>setSentDate(event.target.value)}/></label><button type="button" className="secondary-button" disabled={!sentDate} onClick={()=>void recordSent()}>팩스 보냄 기록</button></div><p className="care-app-note">서명한 스캔본은 고객 상세의 관련 파일에 “장기요양신청서”로 연결해 두세요.</p></Section>
  </fieldset></form>
  <aside><div className="care-app-pages">{[1,2].map(number=><button type="button" key={number} aria-pressed={page===number} onClick={()=>setPage(number)}>{number}쪽</button>)}</div>{previewError&&<p role="alert" className="care-app-line is-danger">{previewError}</p>}<canvas ref={canvas} role="img" aria-label={`장기요양신청서 ${page}쪽 미리보기`}/></aside></div>
 </dialog>;
}
