import './design/design.css';
import {visitAssigneeIds} from '../shared/work-visits.mjs';
import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {Save,CheckCircle2} from 'lucide-react';
import {getRecipientStatus,recipientServiceSignal} from '../shared/recipient-directory.mjs';
import PhoneInput from './PhoneInput';
import DateInput from './DateInput';
import CopyAddressButton from './CopyAddressButton';
import {basicInfoDraft,registrationFields,registrationIssues,type RecipientBasicInfoValues} from '../shared/recipient-basic-info.mjs';
import {loadRecipient,saveRecipientBasicInfo} from './storage';
import type {Recipient,BackofficeUser} from './types';
import './RecipientBasicInfoEditor.css';
const reasonFor=(person:Recipient)=>person.isDraft||!person.serviceStartDate&&!person.serviceEndDate?'initial':'correction';
export default function RecipientBasicInfoEditor({compact=false,recipient,users,onSaved,onDirty,onBusy,footerTarget}:{compact?:boolean;recipient:Recipient;users:BackofficeUser[];onSaved:(person:Recipient)=>void;onDirty:(value:boolean)=>void;onBusy:(value:boolean)=>void;footerTarget:HTMLElement|null}){
 const [base,setBase]=useState(recipient),[draft,setDraft]=useState(()=>basicInfoDraft(recipient)),[periodReason,setPeriodReason]=useState<'initial'|'renewal'|'correction'>(reasonFor(recipient)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');const formId=useId(),form=useRef<HTMLFormElement>(null),lock=useRef(false);
 const [editing,setEditing]=useState<'contact'|'identity'|'contract'|'all'|null>(null);
 const summary=compact&&!base.isDraft;
 useEffect(()=>{
   if(summary)form.current?.closest('.recipient-overview-body')?.scrollTo({top:0});
 },[editing,summary]);
 const viewing=summary&&!editing;
 function cancelEdit(){
   if(dirty&&!window.confirm('수정한 내용을 버리고 돌아갈까요?'))return;
   setDraft(basicInfoDraft(base));
   setPeriodReason(reasonFor(base));
   setError('');
   setNotice('');
   setEditing(null);
 }
 const dirty=JSON.stringify(draft)!==JSON.stringify(basicInfoDraft(base)),issues=registrationIssues(draft),periodChanged=draft.serviceStartDate!==base.serviceStartDate||draft.serviceEndDate!==base.serviceEndDate;
 const currentSignal=recipientServiceSignal(base,getRecipientStatus(base));
 const afterRegistration={...base,...draft,isDraft:false},nextSignal=recipientServiceSignal(afterRegistration,getRecipientStatus(afterRegistration));
 const blockers=[...(base.isDraft?['필수정보 입력과 등록 완료는 별도입니다. ‘저장하고 등록 완료’를 눌러야 입력 중 상태가 해제됩니다.']:[]),...(base.enabled===false?['계약 종료 상태입니다. 이력·관리에서 계약복구가 필요합니다.']:[]),...(base.servicePaused?['서비스가 일시정지되어 있습니다. 방문요양 서비스 관리에서 복귀 처리가 필요합니다.']:[]),...(getRecipientStatus(afterRegistration)==='계약종료'&&base.enabled!==false?[`이용계약이 ${draft.serviceEndDate}에 만료되었습니다. 실제 갱신 계약을 확인해 기간을 수정해 주세요.`]:[]),...(nextSignal.state==='yellow'?[`이용계약 만료일(${draft.serviceEndDate})이 60일 이내여서 갱신 필요 상태입니다.`]:[]),...(getRecipientStatus(afterRegistration)==='급여시작'?[`이용계약 시작일(${draft.serviceStartDate}) 전입니다. 시작일부터 서비스 진행 상태가 됩니다.`]:[])];
 useEffect(()=>{onDirty(dirty);return()=>onDirty(false);},[dirty,onDirty]);useEffect(()=>{onBusy(busy);return()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{if(!dirty&&recipient.updatedAt!==base.updatedAt){setBase(recipient);setDraft(basicInfoDraft(recipient));setPeriodReason(reasonFor(recipient));}},[recipient,dirty,base.updatedAt]);
 function update<K extends keyof RecipientBasicInfoValues>(key:K,value:RecipientBasicInfoValues[K]){setDraft(previous=>({...previous,[key]:value}));setError('');setNotice('');}
 function focus(key:keyof RecipientBasicInfoValues){const input=form.current?.querySelector<HTMLInputElement|HTMLSelectElement>(`[name="${key}"]`);input?.focus();input?.scrollIntoView({block:'center',behavior:'smooth'});}
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(lock.current)return;const completeRegistration=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='complete';if(!dirty&&!completeRegistration)return;if(completeRegistration&&issues.length){setError('등록 완료에 필요한 필수정보를 확인해 주세요.');focus(issues[0].key);return;}
  lock.current=true;setBusy(true);setError('');setNotice('');try{const saved=await saveRecipientBasicInfo(base.id,{...draft,updatedAt:base.updatedAt,completeRegistration,periodReason});setBase(saved);setDraft(basicInfoDraft(saved));setPeriodReason(reasonFor(saved));onSaved(saved);setEditing(null);setNotice(summary?'변경사항을 저장했습니다.':completeRegistration?'기초정보와 계약정보를 저장하고 등록을 완료했습니다.':'기초정보·연락처·담당자·계약정보를 함께 저장했습니다.');}catch(cause){setError(cause instanceof Error?cause.message:'저장하지 못했습니다.');}finally{lock.current=false;setBusy(false);}}
 async function reload(){if(busy||dirty&&!window.confirm('입력 내용을 버리고 최신 기초정보를 불러올까요?'))return;setBusy(true);try{const latest=await loadRecipient(base.id);setBase(latest);setDraft(basicInfoDraft(latest));setPeriodReason(reasonFor(latest));onSaved(latest);setError('');setNotice('최신 정보를 불러왔습니다. 다시 수정해 주세요.');}catch(cause){setError(cause instanceof Error?cause.message:'최신 정보를 불러오지 못했습니다.');}finally{setBusy(false);}}
 const recordCard=(group:'contact'|'identity'|'contract',title:string,rows:[string,string|undefined][])=>(
   <section className="recipient-record-card">
     <header><h3>{title}</h3><button type="button" aria-label={title+' 수정'} onClick={()=>{setNotice('');setEditing(group);}}>수정</button></header>
     <dl>{rows.map(([label,value])=><div key={label}>
       <dt>{label}</dt>
       <dd>{value||<><span className="ds-empty-form-blank" aria-hidden="true"/><button type="button" className="ds-empty-form-source" onClick={()=>{setNotice('');setEditing(group);}}>입력</button></>}
         {value&&label==='방문 주소'&&<CopyAddressButton name={base.name} address={value}/>}
         {value&&label.endsWith('연락처')&&/[0-9]/.test(value)&&<a href={'tel:'+value} aria-label={label+' 전화'}>전화</a>}
       </dd>
     </div>)}</dl>
   </section>
 );
 const input=(key:keyof RecipientBasicInfoValues,label:string,kind:'text'|'phone'|'date'='text',optional=false)=>{const common={name:key,'aria-label':label,value:draft[key],disabled:busy,onChange:(event:{target:{value:string}})=>update(key,event.target.value)};return <label key={key}><span>{label}{optional&&<small>선택</small>}</span>{kind==='phone'?<PhoneInput {...common}/>:kind==='date'?<DateInput {...common} min={key==='serviceEndDate'&&draft.serviceStartDate?draft.serviceStartDate:undefined}/>:<input {...common} maxLength={key==='address'?500:key==='relatedPeople'?5000:200} placeholder={key==='longTermCareNumber'?'L1234567890':undefined} onBlur={key==='longTermCareNumber'?()=>{const value=draft.longTermCareNumber.trim();if(/^[Ll]?\d{10}$/.test(value))update(key,'L'+value.replace(/^[Ll]/,''));}:undefined}/>}</label>;};
 const footer=viewing?null:<div className="recipient-basic-save-footer"><div><strong>{busy?'함께 저장하고 있습니다.':base.isDraft&&!issues.length?'필수정보 입력 완료 · 등록 완료가 남았습니다.':dirty?'저장하지 않은 변경이 있습니다.':'저장할 변경이 없습니다.'}</strong><small>{summary&&editing!=='all'?'수정한 내용을 확인한 뒤 저장하세요.':'모든 변경을 함께 저장합니다.'}</small></div><div>{summary&&<button type="button" disabled={busy} className="secondary-button" onClick={cancelEdit}>취소</button>}{base.isDraft?<><button type="submit" form={formId} name="intent" value="save" className="secondary-button" disabled={busy||!dirty}><Save size={15}/>입력한 내용 함께 저장</button><button type="submit" form={formId} name="intent" value="complete" className="primary-button" disabled={busy||issues.length>0}><CheckCircle2 size={15}/>저장하고 등록 완료</button></>:<button type="submit" form={formId} name="intent" value="save" className="primary-button" disabled={busy||!dirty}><Save size={15}/>{summary?'변경사항 저장':'변경사항 함께 저장'}</button>}</div></div>;
 return <><form id={formId} ref={form} className="recipient-basic-editor" noValidate onSubmit={event=>void save(event)}>
  {!viewing&&(base.phone||base.representativePhone)&&<div className="recipient-basic-quick-contact" aria-label="연락 바로하기">{base.phone&&<a href={`tel:${base.phone}`}><span>수급자</span>{base.phone}</a>}{base.representativePhone&&<a href={`tel:${base.representativePhone}`}><span>{base.representativeName||'대표 연락자'}</span>{base.representativePhone}</a>}</div>}
  {(!summary||editing==="all"||editing==="contract")&&<section className="recipient-registration-guide" aria-label="등록 준비 상태"><strong>{base.isDraft?`등록 준비 · 필수정보 ${registrationFields.length-issues.length}/${registrationFields.length}개 입력`:'기초정보 등록 완료'}</strong><p>{base.isDraft?'아는 항목부터 입력해 함께 저장하세요. 필수정보를 모두 채우면 ‘저장하고 등록 완료’로 계약 상태 표시를 시작할 수 있습니다.':editing==='contract'?'이용계약 기간을 바꾸면 변경 사유를 선택해 주세요.':'연락처·인정번호·담당자·계약기간을 수정한 뒤 아래에서 한 번에 저장하세요.'}</p>{base.isDraft&&<div className="recipient-registration-missing">{issues.length?issues.map(issue=><button key={issue.key} type="button" disabled={busy} onClick={()=>focus(issue.key)}>{issue.label} · {issue.message}</button>):<span>등록 완료에 필요한 정보가 모두 입력되었습니다.</span>}</div>}<small>담당자는 선택 항목입니다.</small><div className="recipient-registration-status" aria-label="신호등 상태 안내"><strong>현재 신호등: {currentSignal.label}</strong>{blockers.length>0&&<ul>{blockers.map(message=><li key={message}>{message}</li>)}</ul>}{issues.length===0&&<p> {base.isDraft?'등록 완료 후 예상':'변경사항 저장 후 예상'}: <strong data-state={nextSignal.state}>{nextSignal.label}</strong>{nextSignal.state==='green'?' · 초록색 신호등 조건을 충족합니다.':''}</p>}{base.isDraft&&issues.length===0&&<button type="submit" name="intent" value="complete" className="primary-button" disabled={busy}>등록 완료하고 상태 반영</button>}</div></section>}
  {notice&&<p role="status" className="recipient-contact-notice">{notice}</p>}{error&&<div role="alert" className="recipient-contact-error">{error} 입력 내용은 유지됩니다.{error.includes('다른 화면')&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void reload()}>최신 기초정보 불러오기</button>}</div>}
  {(!summary||editing==="all"||editing==="identity")&&<section className="recipient-overview-card"><h3>수급자·인정정보</h3><div className="recipient-basic-fields">{input('name','수급자 이름')}{input('birthDate','생년월일','date')}<label><span>장기요양등급</span><select name="careGrade" aria-label="장기요양등급" disabled={busy} value={draft.careGrade} onChange={event=>update('careGrade',event.target.value)}><option value="">등급 선택</option>{['1등급','2등급','3등급','4등급','5등급','인지지원등급'].map(value=><option key={value}>{value}</option>)}</select></label>{input('longTermCareNumber','장기요양인정번호')}</div><p className="recipient-directory-help">인정번호는 숫자 10자리만 입력해도 L을 붙여 저장합니다.</p></section>}
  {(!summary||editing==="all"||editing==="contact")&&<section className="recipient-overview-card recipient-contact-section"><h3>연락·방문 정보</h3><div className="recipient-basic-fields">{input('phone','수급자 연락처','phone',true)}<div className="recipient-basic-address">{input('address','방문 주소')}<CopyAddressButton address={draft.address} name={draft.name||recipient.name}/></div>{input('representativeName','대표 연락자 이름')}{input('representativeRelation','대표 연락자 관계')}{input('representativePhone','대표 연락자 연락처','phone')}</div><div className="recipient-contact-shortcuts"><button type="button" className="secondary-button" disabled={busy||!draft.name} onClick={()=>{setDraft(previous=>({...previous,representativeName:previous.name,representativeRelation:'본인',representativePhone:previous.phone}));setNotice('');}}>수급자 본인이 연락자</button><button type="button" className="secondary-button" disabled={busy||!draft.representativePhone.trim()} onClick={()=>update('phone',draft.representativePhone)}>보호자와 연락처 동일</button></div><p className="recipient-directory-help">‘보호자와 연락처 동일’은 대표 연락자 연락처를 수급자 연락처에 복사합니다.</p></section>}
  {(!summary||editing==="all"||editing==="contract")&&<section className="recipient-overview-card"><h3>담당자·이용계약</h3><div className="recipient-contract-start-guide"><strong>센터와 체결한 이용계약서의 날짜를 입력하세요.</strong><p>계약서의 서비스 시작일과 만료일을 아래에 옮겨 적습니다. 장기요양인정서의 유효기간은 ‘관련 서류’에서 별도로 관리합니다.</p></div><div className="recipient-basic-fields"><label><span>담당 사회복지사<small>선택</small></span><select name="assignedBackofficeUserId" aria-label="담당 사회복지사" disabled={busy} value={draft.assignedBackofficeUserId} onChange={event=>update('assignedBackofficeUserId',event.target.value)}><option value="">담당 미배정</option>{draft.assignedBackofficeUserId&&!users.some(user=>user.id===draft.assignedBackofficeUserId)&&<option value={draft.assignedBackofficeUserId}>기존 담당자 확인 필요</option>}{users.filter(u=>visitAssigneeIds.includes(u.id)||u.id===base.assignedBackofficeUserId).map(user=><option value={user.id} key={user.id}>{user.name}</option>)}</select></label>{input('serviceStartDate','이용계약 시작일','date')}{input('serviceEndDate','이용계약 만료일','date')}</div><p className="recipient-directory-help">동명이인은 출생연도와 필요한 경우 내부 구분번호로 표시합니다.</p>{periodChanged&&<label>계약정보 변경 사유<select aria-label="계약정보 변경 사유" disabled={busy} value={periodReason} onChange={event=>setPeriodReason(event.target.value as typeof periodReason)}>{(base.isDraft||!base.serviceStartDate&&!base.serviceEndDate)&&<option value="initial">처음 계약정보 입력</option>}<option value="renewal">새 계약으로 갱신</option><option value="correction">기존 날짜 정정</option></select></label>}</section>}
  {(!summary||editing==="all")&&<details className="recipient-overview-reference"><summary>추가 행정정보</summary><div className="recipient-basic-fields"><label>서비스 구분<select disabled={busy} value={draft.serviceType} onChange={event=>update('serviceType',event.target.value)}><option>방문</option><option>가족</option></select></label><label>감경 구분<select disabled={busy} value={draft.reductionType} onChange={event=>update('reductionType',event.target.value)}><option>일반</option><option>감경</option><option>기초</option></select></label></div><label>관련 지인·연락 메모<textarea aria-label="관련 지인·연락 메모" disabled={busy} maxLength={5000} value={draft.relatedPeople} onChange={event=>update('relatedPeople',event.target.value)}/></label></details>}
  {viewing&&<div className="recipient-record">
    {recordCard('contact','연락·방문 정보',[
      ['수급자 연락처',base.phone],['방문 주소',base.address],
      ['대표 연락자',[base.representativeName,base.representativeRelation].filter(Boolean).join(' · ')],
      ['대표 연락처',base.representativePhone],['연락 메모',base.relatedPeople]
    ])}
    {recordCard('identity','수급자·인정정보',[
      ['이름',base.name],['생년월일',base.birthDate],['장기요양등급',base.careGrade],['인정번호',base.longTermCareNumber]
    ])}
    {recordCard('contract','담당자·이용계약',[
      ['담당자',users.find(user=>user.id===base.assignedBackofficeUserId)?.name||(base.assignedBackofficeUserId?'기존 담당자 확인 필요':'미배정')],
      ['시작일',base.serviceStartDate],['만료일',base.serviceEndDate]
    ])}
    <button type="button" className="secondary-button" onClick={()=>{setNotice('');setEditing('all');}}>전체 정보·행정정보 수정</button>
  </div>}
 </form>{footerTarget?createPortal(footer,footerTarget):footer}</>;
}
