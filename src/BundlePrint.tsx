import {Fragment,useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import DateInput from './DateInput';
import PhoneInput from './PhoneInput';
import {requestJson} from './storage';
import {buildBundle} from './lib/bundle-print-pdf';
import {openPdf,printPdf} from './lib/pdf-view';
import {templateExists} from './ProspectBundle';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {centerInfo} from '../shared/delegation.mjs';
import {bundleForms,bundlePlan,bundleValues,keyLabels,normalizeSchedule,type BundleExclusion,type Schedule,type ScheduleDay} from '../shared/bundle-forms.mjs';
import type {BundleBuildResult,Duplex} from '../shared/bundle-pdf-core.mjs';
import {bundleTitles} from '../shared/new-recipient-steps.mjs';
import type {Progress} from './ProspectSteps';
import './BundlePrint.css';

export type BundlePrintPerson=Record<string,any>&{id:string;version:number;name:string;archived:boolean;progress?:Progress;contractSchedule?:Schedule;caregiverName?:string|null;linkedRecipient?:Record<string,string>&{grade:string;number:string}|null};
type Saved<P>={prospect:P;events:unknown[]};
const days:ScheduleDay[]=['mon','tue','wed','thu','fri','sat','sun'],dayNames=['월','화','수','목','금','토','일'];
const duplexKey='bundlePrint.duplex';
const duplexChoices:[Duplex,string,string][]=[['none','빈 쪽 없음 (단면)','쪽을 그대로 이어서 뽑습니다'],['copy','부마다 새 종이 (양면)','수급자용·센터용이 끝나면 홀수 쪽 뒤에 빈 쪽'],['item','서류마다 새 종이 (양면)','서류가 끝날 때마다 홀수 쪽 뒤에 빈 쪽']];
const reasons:[BundleExclusion['reason'],string,string][]=[['no-pdf','PDF 준비 중','파일이 오면 자동으로 들어갑니다'],['drive','공단 서류 — 원본 넣기',''],['paper','종이로 넣기',''],['monthly','매월','신규 묶음에서는 뺍니다'],['na','해당 없음','']];
const savedDuplex=():Duplex=>{try{const v=localStorage.getItem(duplexKey);return v==='copy'||v==='item'?v:'none';}catch{return 'none';}};
const message=(cause:unknown)=>cause instanceof Error?cause.message:'묶음 PDF를 만들지 못했습니다.';
const fieldLabel=(key:string)=>keyLabels[key]||({centerPhone:'대표 연락처','signer.name':'서명자 성명','signer.relation':'서명자 관계'} as Record<string,string>)[key.replace(/\.[ymd]$/,'.y')]||key;

// 서식 PDF가 실제로 있는 서류 id. 없는 서류는 "PDF 준비 중"으로 빠진다.
function useAvailable(){
 const [available,setAvailable]=useState<Set<string>|null>(null);
 useEffect(()=>{let live=true;
  void Promise.all(Object.entries(bundleForms).map(async([id,f])=>[id,await templateExists('pdf/'+f.pdf)] as const)).then(rows=>{if(live)setAvailable(new Set(rows.filter(([,ok])=>ok).map(([id])=>id)));});
  return()=>{live=false;};},[]);
 return available;
}

/** 쪽이 많은 서류는 앞 3쪽과 마지막 쪽만 그리고 사이는 "…생략"으로 줄인다. */
const shown=(pages:number)=>pages<=5?[...Array(pages).keys()]:[0,1,2,pages-1];

/** ⑥ 묶음 인쇄: 수급자용 → 센터용 PDF 한 묶음. 이용시간만 저장하고 작성일·대표 연락처는 매번 새로 쓴다. */
export default function BundlePrint<P extends BundlePrintPerson>({person,onSaved,onClose,onDirty}:{person:P;onSaved:(value:Saved<P>)=>void;onClose:()=>void;onDirty:(value:boolean)=>void}){
 const [date,setDate]=useState(recurrenceToday()),[centerPhone,setCenterPhone]=useState(centerInfo.phone);
 const [schedule,setSchedule]=useState<Schedule>(()=>normalizeSchedule(person.contractSchedule));
 const savedSchedule=JSON.stringify(normalizeSchedule(person.contractSchedule)),dirty=JSON.stringify(schedule)!==savedSchedule;
 const [duplex,setDuplex]=useState<Duplex>(savedDuplex);
 const [result,setResult]=useState<BundleBuildResult|null>(null),[building,setBuilding]=useState(true),[buildError,setBuildError]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[zoom,setZoom]=useState<number|'blank'|null>(null);
 const dialog=useRef<HTMLDialogElement>(null),strip=useRef<HTMLDivElement>(null),zoomCanvas=useRef<HTMLCanvasElement>(null),lock=useRef(false),saveRequest=useRef(crypto.randomUUID());
 const available=useAvailable();
 const recipient=person.linkedRecipient?{...person.linkedRecipient,careGrade:person.linkedRecipient.grade,longTermCareNumber:person.linkedRecipient.number}:null;
 const values=useMemo(()=>bundleValues(person,recipient,{date,centerPhone,schedule,caregiver:person.caregiverName??null}),[person,date,centerPhone,schedule]);// eslint-disable-line react-hooks/exhaustive-deps
 const plan=useMemo(()=>available?bundlePlan(person,person.progress,available):null,[person,available]);
 const input=useMemo(()=>plan&&{plan,values:values.values,forms:bundleForms,duplex,cover:{center:'미소 노인재가복지센터',recipient:values.values.name,birth:values.values.birth,grade:values.values.grade}},[plan,values,duplex]);
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();},[]);
 useEffect(()=>{onDirty(dirty);return()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{try{localStorage.setItem(duplexKey,duplex);}catch{/* 이 브라우저가 저장을 막으면 기본값으로 돌아간다 */}},[duplex]);
 useEffect(()=>{
  if(!input)return;let stale=false;setBuilding(true);
  const timer=setTimeout(async()=>{
   try{const r=await buildBundle(input);if(!stale){setResult(r);setBuildError('');}}
   catch(cause){if(!stale){setResult(null);setBuildError(message(cause)==='empty'?'묶음에 넣을 서류가 없습니다.':message(cause));}}
   finally{if(!stale)setBuilding(false);}
  },300);
  return()=>{stale=true;clearTimeout(timer);};
 },[input]);
 // 썸네일: 문서를 한 번 열어 보이는 쪽만 차례로 그린다.
 useEffect(()=>{
  if(!result)return;let stale=false;
  void (async()=>{const pdf=await openPdf(result.bytes);try{for(const canvas of strip.current?.querySelectorAll<HTMLCanvasElement>('canvas[data-no]')??[]){if(stale)break;await pdf.render(Number(canvas.dataset.no),canvas,.5,()=>stale);}}finally{await pdf.close();}})().catch(()=>undefined);
  return()=>{stale=true;};
 },[result]);
 useEffect(()=>{
  if(!result||typeof zoom!=='number')return;let stale=false;
  void (async()=>{const pdf=await openPdf(result.bytes);try{if(zoomCanvas.current)await pdf.render(zoom,zoomCanvas.current,1.6,()=>stale);}finally{await pdf.close();}})().catch(()=>undefined);
  return()=>{stale=true;};
 },[result,zoom]);
 const setCell=(row:number,day:ScheduleDay,text:string)=>{setSchedule(previous=>({...previous,rows:previous.rows.map((r,i)=>i===row?{...r,days:{...r.days,[day]:text}}:r)}));setNotice('');saveRequest.current=crypto.randomUUID();};
 async function act(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await action();}catch(cause){setError(message(cause)==='empty'?'묶음에 넣을 서류가 없습니다.':message(cause));}finally{lock.current=false;setBusy(false);}}
 const save=()=>act(async()=>{
  const saved=await requestJson<Saved<P>>(`/api/work/prospects/${encodeURIComponent(person.id)}`,{method:'PUT',body:JSON.stringify({...person,contractSchedule:schedule,version:person.version,requestId:saveRequest.current})});
  saveRequest.current=crypto.randomUUID();onSaved(saved);setSchedule(normalizeSchedule(saved.prospect.contractSchedule));setNotice('요일별 이용시간을 저장했습니다. 다음에 불러옵니다.');
 });
 const print=()=>act(async()=>{if(!input)return;const r=await buildBundle(input);printPdf(r.bytes,'인쇄할 신규 파일 묶음');});
 const close=()=>{if(busy||(dirty&&!window.confirm('저장하지 않은 이용시간을 닫을까요?')))return;onClose();};

 const scheduleEmpty=schedule.rows.every(r=>days.every(d=>!r.days[d].trim()));
 const itemLabel=(id:string)=>plan?.copies.flatMap(c=>c.items).find(i=>i.id===id)?.label||id;
 const checks:{kind:'b'|'d'|'o';tag:string;text:string;note:string}[]=[
  ...(scheduleEmpty?[{kind:'b' as const,tag:'빈 칸',text:'요일별 이용시간이 모두 비어 있음',note:'계약서 이용시간 표가 빈칸으로 인쇄됩니다'}]:[]),
  ...values.blanks.map(b=>({kind:'b' as const,tag:'빈 칸',...(b.key==='caregiver'?{text:'담당 요양보호사가 한 명으로 정해지지 않음',note:'11종 상호협력 동의서 칸이 빈칸으로 인쇄됩니다'}:{text:`${b.label} 없음`,note:'빈칸으로 인쇄됩니다'})})),
  ...values.differs.map(d=>({kind:'d' as const,tag:'다른 값',text:`${d.label}이(가) 고객 정보와 다름 — 기초정보 값 사용`,note:`고객: ${d.prospect} / 기초정보: ${d.recipient}`})),
  ...(result?.overflow??[]).map(o=>({kind:'o' as const,tag:'칸 넘침',text:`${itemLabel(o.item)} ${fieldLabel(o.key)}이(가) 칸보다 깁니다`,note:'가장 작은 글자로도 넘칩니다. 줄여 쓰거나 인쇄 뒤 손으로 고쳐 주세요'})),
  ...(dirty?[{kind:'d' as const,tag:'저장 안 됨',text:'이용시간을 바꿨지만 저장하지 않았습니다',note:'[저장]을 눌러야 다음에 불러옵니다'}]:[]),
 ];
 const excluded=reasons.map(([reason,title,why])=>({reason,title,why,labels:[...new Set((plan?.excluded??[]).filter(x=>x.reason===reason).map(x=>x.label))]})).filter(g=>g.labels.length);
 const blanks=result?result.layout.flatMap(p=>p.units).filter(u=>u.blankAfter).length:0;
 const sheets=result?(duplex==='none'?result.pages:Math.ceil(result.pages/2)):0;

 const thumb=(no:number)=><figure key={no} className="bundle-print-thumb"><button type="button" aria-label={`${no}쪽 크게 보기`} onClick={()=>setZoom(no)}><canvas data-no={no}/></button><figcaption>p.{no}</figcaption></figure>;
 const blankThumb=(no:number)=><figure key={'b'+no} className="bundle-print-thumb"><button type="button" className="bundle-print-blank" aria-label={`${no}쪽 빈 쪽`} onClick={()=>setZoom('blank')}><span>빈 쪽<small>뒷면</small></span></button><figcaption>p.{no}</figcaption></figure>;
 const preview=()=>{
  if(!result)return <p className="bundle-print-status" role={buildError?'alert':'status'}>{buildError||'묶음 PDF를 만드는 중입니다…'}</p>;
  return result.layout.map((part,pi)=>{
   const first=part.units[0].start,lastUnit=part.units.at(-1)!,last=lastUnit.start+lastUnit.pages-1+(lastUnit.blankAfter?1:0),title=bundleTitles[part.copy];
   return <section key={part.copy} className="bundle-print-part" aria-label={`${title} 미리보기`}>
    <h3 className={`bundle-print-band ${pi?'is-second':''}`}>{pi?'↓ 여기서부터 ':''}{title}<small>{last-first+1}쪽 · p.{first}–p.{last}{duplex!=='none'&&pi===0&&result.layout.length>1?` · 새 종이에서 ${bundleTitles[result.layout[1].copy]} 시작`:''}</small></h3>
    {part.units.map(u=>{const idx=shown(u.pages),end=u.start+u.pages-1;
     return <Fragment key={u.id}><div className="bundle-print-unit">{u.label}<em>{u.pages}쪽</em>{u.blankAfter&&<span className="bundle-print-pad">+ 빈 쪽 1{u===lastUnit&&duplex==='copy'?` · ${title} 끝`:''}</span>}</div>
      <div className="bundle-print-strip">{idx.map((i,k)=><Fragment key={i}>{k>0&&i-idx[k-1]>1&&<div className="bundle-print-dots"><div><b>…</b>{i-idx[k-1]-1}쪽 생략<br/>p.{u.start+idx[k-1]+1}–p.{u.start+i-1}</div></div>}{thumb(u.start+i)}</Fragment>)}{u.blankAfter&&blankThumb(end+1)}</div></Fragment>;})}
   </section>;});
 };
 return createPortal(<dialog ref={dialog} className="bundle-print" aria-label="묶음 인쇄" onCancel={e=>{e.preventDefault();e.stopPropagation();if(zoom!==null)setZoom(null);else close();}}>
  <header className="bundle-print-head"><div><small>⑥ 파일 묶음 · 수급자용 → 센터용</small><h2>묶음 인쇄 — {person.name}님</h2></div>
   {result&&<span className="bundle-print-count" role="status"><b>총 {result.pages}쪽</b> · 종이 {sheets}장 ({duplex==='none'?'단면':'양면'}){blanks?` · 빈 쪽 ${blanks}`:''}</span>}</header>
  <div className="bundle-print-body">
   <div className="bundle-print-inputs"><fieldset disabled={busy}>
    {error&&<p role="alert" className="bundle-print-line is-danger">{error}</p>}{notice&&<p role="status" className="bundle-print-line is-success">✓ {notice}</p>}
    <label className="bundle-print-field">작성일<DateInput aria-label="작성일" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="bundle-print-field">대표 연락처<PhoneInput aria-label="대표 연락처" maxLength={60} value={centerPhone} onChange={e=>setCenterPhone(e.target.value)}/><span className="bundle-print-hint">저장하지 않음 · 열 때마다 기본값으로 돌아옵니다</span></label>
    <div><h3>요일별 이용시간 <span>· 계약서 이용시간 표에 들어갑니다</span></h3>
     <div className="bundle-print-schedule"><div className="bundle-print-grid" role="group" aria-label="요일별 이용시간"><span/>{dayNames.map((d,i)=><b key={d} className={i>4?'is-weekend':''}>{d}</b>)}
      {schedule.rows.map((row,ri)=><Fragment key={ri}><span className="bundle-print-rowlabel">이용<br/>시간{ri+1}</span>{days.map((d,di)=><input key={d} type="text" maxLength={40} placeholder="—" title={row.days[d]} aria-label={`이용시간${ri+1} ${dayNames[di]}`} value={row.days[d]} onChange={e=>setCell(ri,d,e.target.value)}/>)}</Fragment>)}</div></div>
     <p className="bundle-print-tip">자유롭게 쓰세요 (예: 09:00~12:00). <b>[저장]</b>해 두면 다음에 불러옵니다.</p></div>
    <div role="radiogroup" aria-label="인쇄 방식"><h3>인쇄 방식</h3><div className="bundle-print-seg">{duplexChoices.map(([value,label,note])=><label key={value}><input type="radio" name="bundle-print-duplex" value={value} checked={duplex===value} onChange={()=>setDuplex(value)}/><span>{label}</span><small>{note}</small></label>)}</div></div>
    <div><h3>확인할 것 <span>· {checks.length}건</span></h3>
     {checks.length?<ul className="bundle-print-checks" aria-label="확인할 것">{checks.map((c,i)=><li key={i} className={`is-${c.kind}`}><i>{c.tag}</i><span><span>{c.text}</span><small>{c.note}</small></span></li>)}</ul>:<p className="bundle-print-tip">빈 칸 없이 채워졌습니다.</p>}
     <p className="bundle-print-tip">인쇄는 막지 않습니다. 빈 칸은 빈 채로 인쇄됩니다.</p></div>
    <div><h3>묶음에서 빠지는 서류</h3>
     {excluded.map(g=><div key={g.reason} className="bundle-print-excluded" role="group" aria-label={g.title}><h4>{g.title}{g.why&&<span> · {g.why}</span>}</h4><p>{g.labels.join(' · ')}</p></div>)}</div>
   </fieldset>
    <div className="bundle-print-actions"><button type="button" className="secondary-button" disabled={busy||person.archived||!dirty} onClick={()=>void save()}>저장</button><button type="button" className="primary-button" disabled={busy||!result} onClick={()=>void print()}>{busy?'처리 중…':'인쇄'}</button><button type="button" className="secondary-button" disabled={busy} onClick={close}>닫기</button><span className="bundle-print-hint">저장 = 이용시간</span></div>
   </div>
   <div className="bundle-print-preview" ref={strip} aria-busy={building}>
    {preview()}
    {zoom!==null&&<div className="bundle-print-zoom" role="button" tabIndex={0} aria-label="크게 보기 닫기" onClick={()=>setZoom(null)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')setZoom(null);}}>
     <div className="bundle-print-zoom-page"><p>{zoom==='blank'?'빈 쪽 (앞 장의 뒷면)':`p.${zoom}`} · 누르면 닫힘</p>{zoom==='blank'?<div className="bundle-print-blank"><span>빈 쪽<small>뒷면</small></span></div>:<canvas ref={zoomCanvas} role="img" aria-label={`${zoom}쪽 미리보기`}/>}</div></div>}
   </div>
  </div>
 </dialog>,document.body);
}
