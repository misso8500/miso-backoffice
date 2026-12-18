import { useEffect, useRef, useState } from 'react';
import PageHeading from './PageHeading';
import { createRecipient } from './storage';
import { createRecipientId, emptyRecipientForm, requiredFormFields } from './lib/directory-forms';
import { dateInputError } from './lib/date-input';
import type { BackofficeUser, Recipient } from './types';
import './QuickRegister.css';

const initial = {...emptyRecipientForm, careGrade:'', assignedBackofficeUserId:''};
type Key = keyof typeof initial;
type Props = {
  recipients: Recipient[];
  users: BackofficeUser[];
  loading: boolean;
  loadError: string | null;
  reload: () => void;
  onDirty: (dirty:boolean)=>void;
  onBusy: (busy:boolean)=>void;
  onSaved: (person:Recipient, another:boolean)=>void;
};

function formatPhone(value:string) {
  const digits=value.replace(/\D/g,'');
  if (!/^\d[\d -]*$/.test(value)) return value;
  return digits.replace(/^(02|0\d{2})(\d{3,4})(\d{4})$/, '$1-$2-$3');
}
const normalize=(value:string)=>value.trim().replace(/\s/g,'').toUpperCase();

export default function QuickRegister({recipients,users,loading,loadError,reload,onDirty,onBusy,onSaved}:Props) {
  const [fields,setFields]=useState(initial);
  const [self,setSelf]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState<{person:Recipient,another:boolean}>();
  const form=useRef<HTMLFormElement>(null);
  const id=useRef('');
  const data=self?{...fields,representativeName:fields.name,representativeRelation:'본인',representativePhone:fields.phone}:fields;
  const dirty=self || fields!==initial;
  useEffect(()=>{onDirty(dirty);},[dirty,onDirty]);
  useEffect(()=>()=>{onDirty(false);onBusy(false);},[onDirty,onBusy]);
  // Navigate after the parent has cleared its unsaved-change guard.
  useEffect(()=>{
    if(!saved)return;
    setSaved(undefined);
    onSaved(saved.person,saved.another);
    if(saved.another) focus('name');
  },[saved,onSaved]);

  const number=normalize(data.longTermCareNumber);
  const duplicate=number && recipients.some(person=>normalize(person.longTermCareNumber)===number);
  const issues=requiredFormFields.flatMap(({key,label})=>{
    const value=data[key].trim();
    let problem=!value?'입력 필요':'';
    if(value && key.endsWith('Date'))problem=dateInputError(value);
    if(key==='longTermCareNumber' && duplicate)problem='이미 등록된 번호입니다.';
    if(key==='serviceEndDate' && !problem && data.serviceStartDate>value)problem='시작일보다 빠릅니다.';
    return problem?[{key,label,problem,missing:!value}]:[];
  });
  function focus(key:Key){
    const target=self && key==='representativePhone'?'phone':key;
    form.current?.querySelector<HTMLElement>('[name="'+target+'"]')?.focus();
  }
  function clear(){
    setFields(initial);setSelf(false);setError('');id.current='';onDirty(false);
  }
  function control(key:Key,label:string,options?:string[]){
    const date=key.endsWith('Date');
    const phone=key.toLowerCase().endsWith('phone');
    const required=requiredFormFields.some(item=>item.key===key);
    const linked=self && key.startsWith('representative');
    const issue=issues.find(item=>item.key===key && !item.missing);
    const attrs={
      name:key,value:data[key],required,
      onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>{
        let value=event.target.value;
        if(date)value=value.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
        if(phone)value=formatPhone(value);
        setFields(prev=>({...prev,[key]:value}));setError('');
      }
    };
    return <label className={key==='address'?'qr-wide':''}>
      <span>{label}{required && <b aria-hidden="true"> *</b>}</span>
      {options?<select {...attrs}>{options.map(option=><option key={option} value={option}>{option||'선택하세요'}</option>)}</select>:
        <input {...attrs} autoFocus={key==='name'} readOnly={linked} inputMode={date?'numeric':phone?'tel':'text'}
          placeholder={date?'YYYYMMDD':phone?'010-0000-0000':undefined} list={key==='representativeRelation'?'qr-relations':undefined}/>}
      {issue && <small>{issue.problem}</small>}
    </label>;
  }

  async function save(mode:'complete'|'another'|'draft'){
    if(busy || loading || loadError)return;
    const draft=mode==='draft';
    const first=issues.find(item=>!draft || !item.missing || item.key==='name');
    if(first){setError(first.label+' · '+first.problem);focus(first.key);return;}
    setBusy(true);onBusy(true);setError('');
    id.current ||= createRecipientId();
    try{
      const values={...data};
      for(const key of Object.keys(values) as Key[])Object.assign(values,{[key]:values[key].trim()});
      const person=await createRecipient({...values,id:id.current,longTermCareNumber:number,isDraft:draft,enabled:true,
        contractRegisteredDate:values.serviceStartDate,contractExpiredDate:values.serviceEndDate});
      clear();
      setSaved({person,another:mode==='another'});
    }catch(reason){
      setError(reason instanceof Error?reason.message:'등록하지 못했습니다. 다시 시도해 주세요.');
    }finally{setBusy(false);onBusy(false);}
  }

  return <form className="qr-form" ref={form} noValidate autoComplete="off"
    onSubmit={event=>{event.preventDefault();void save('complete');}}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.ctrlKey && event.key.toLowerCase()==='s'){event.preventDefault();void save('complete');}
      if(event.key==='Enter' && event.target instanceof HTMLInputElement){
        event.preventDefault();
        const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not([readonly]),select,button[type=submit]'));
        controls[controls.indexOf(event.target)+1]?.focus();
      }
    }}>
    <PageHeading title="수급자 간편등록" description="원하는 순서로 작성한 뒤 한 번에 저장하세요. * 표시는 등록에 필요한 항목입니다." guide="quickRegister"/>
    <div className="qr-layout">
      <fieldset disabled={busy}>
        <section><h2>01　수급자 기본정보</h2>
          {control('name','이름')}{control('birthDate','생년월일')}
          {control('longTermCareNumber','장기요양인정번호')}{control('careGrade','장기요양등급',['','1등급','2등급','3등급','4등급','5등급','인지지원등급'])}
          {control('phone','수급자 연락처')}{control('operationalName','업무식별명')}
          {control('address','주소 및 상세주소')}
        </section>
        <section><h2>02　대표 연락자</h2>
          <label className="qr-self"><input type="checkbox" checked={self} onChange={e=>{setSelf(e.target.checked);setError('');}}/> 수급자 본인과 동일</label>
          {control('representativeName','대표 연락자 이름')}{control('representativeRelation','관계')}
          <datalist id="qr-relations">{['배우자','자녀','형제자매','기타'].map(v=><option key={v}>{v}</option>)}</datalist>
          {control('representativePhone','대표 연락자 연락처')}{control('relatedPeople','기타 관계인')}
        </section>
        <section><h2>03　이용계약 및 서비스</h2>
          <p>센터와 체결한 이용계약서의 날짜를 입력하세요. 인정서 유효기간과 구분해 주세요.</p>
          {control('serviceStartDate','계약 시작일')}{control('serviceEndDate','계약 만료일')}
          {control('serviceType','서비스 종류',['방문','가족'])}{control('reductionType','본인부담 구분',['일반','감경','기초'])}
          <label>담당 사회복지사<select name="assignedBackofficeUserId" value={fields.assignedBackofficeUserId}
            onChange={e=>setFields({...fields,assignedBackofficeUserId:e.target.value})}>
            <option value="">미배정</option>{users.map(user=><option key={user.id} value={user.id}>{user.name}</option>)}
          </select></label>
        </section>
      </fieldset>
      <aside><h2>필수 정보　{requiredFormFields.length-issues.length} / {requiredFormFields.length}</h2>
        <progress max={requiredFormFields.length} value={requiredFormFields.length-issues.length}/>
        <p>{issues.length?'항목을 누르면 입력 칸으로 이동합니다.':'필수 정보를 모두 입력했습니다.'}</p>
        {issues.map(item=><button type="button" key={item.key} onClick={()=>focus(item.key)}>{item.label} ↗</button>)}
        <p>이름만 있어도 임시저장할 수 있습니다. 수급자 기초정보에서 이어서 작성하세요.</p>
      </aside>
    </div>
    <footer>
      {(error||loadError)&&<div role="alert">{loadError||error} {loadError&&<button type="button" onClick={reload}>다시 불러오기</button>}</div>}
      <button type="button" className="secondary-button" disabled={busy} onClick={()=>{if(!dirty||window.confirm('작성한 내용을 모두 지울까요?')){clear();focus('name');}}}>초기화</button>
      <button type="button" className="secondary-button" disabled={busy||loading||!!loadError} onClick={()=>void save('draft')}>임시저장</button>
      <button type="button" className="secondary-button" disabled={busy||loading||!!loadError} onClick={()=>void save('another')}>저장 후 계속 등록</button>
      <button type="submit" className="primary-button" disabled={busy||loading||!!loadError}>{busy?'저장 중':loading?'명단 확인 중':'등록 완료'}</button>
    </footer>
  </form>;
}
