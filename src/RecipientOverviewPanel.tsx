import {useDirectoryDialog} from './lib/use-directory-dialog';
import {formatCareNumber} from '../shared/recipient-directory.mjs';
import RecipientRegistrationHistory from './RecipientRegistrationHistory';
import RecipientServiceSignal from './RecipientServiceSignal';
import RecipientMonthHistory,{type MonthView} from './RecipientMonthHistory';
import CopyAddressButton from './CopyAddressButton';
import RecruitArea from './RecruitArea';
import {setServiceMonth} from './lib/service-month';
import {requestJson} from './storage';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {MapPin,ChevronRight,ChevronDown,X,UserRound} from 'lucide-react';
import type {Recipient,BackofficeUser} from './types';
import {StatusChip} from './design/StatusChip';
import {EmptyForm} from './design/EmptyForm';
import {areaOf,contractState,mainCaregiver,type Area,type OldSection} from './lib/person-card';
import type {ClaimPrep} from './lib/claim-prep-print';
import {normalizeNumber} from '../shared/service-calendar.mjs';
import {workToday} from './lib/work-tasks';
import './NavigationTabs.css';
import './RecipientDirectory.css';
import './design/person-card.css';
type EditorRenderer=(onDirty:(value:boolean)=>void,onBusy:(value:boolean)=>void)=>ReactNode;
const AREAS:[Area,string][]=[['visit','방문'],['contract','계약·계획'],['health','건강·등급'],['recruit','구인 조건'],['history','제공내역'],['admin','이력·관리']];
export default function RecipientOverviewPanel({identityLabel,embedded=false,recipient,users,status,initialSection='basic',onClose,onNavigate,onSectionChange,renderPlan,renderDocuments,renderProfile,managementActions,busy:externalBusy=false,onDirty,onBusy}:{identityLabel?:string;embedded?:boolean;recipient:Recipient;users:BackofficeUser[];status:string;initialSection?:OldSection|Area;onClose:()=>void;onNavigate:(view:MonthView)=>void;onSectionChange:()=>void;renderPlan:EditorRenderer;renderDocuments:EditorRenderer;renderProfile:(onDirty:(value:boolean)=>void,onBusy:(value:boolean)=>void,footerTarget:HTMLElement|null)=>ReactNode;managementActions:{label:string;className?:string;disabled?:boolean;onClick:()=>void}[];busy?:boolean;onDirty?:(dirty:boolean)=>void;onBusy?:(busy:boolean)=>void}){
 const [area,setArea]=useState<Area|null>(()=>areaOf(initialSection)),[docsOpen,setDocsOpen]=useState(initialSection==='documents'),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
 const dialog=useDirectoryDialog(embedded),scroll=useRef<HTMLDivElement>(null);
 const [footerTarget,setFooterTarget]=useState<HTMLDivElement|null>(null);
 const [claim,setClaim]=useState<ClaimPrep|null>(null);
 const [related,setRelated]=useState<{memos:{id:string;title:string;createdAt:string}[];tasks:{id:string;title:string;due:string|null}[];requests?:{id:string;month:string;item:string;amount:number|null}[]}>({memos:[],tasks:[]});
 const modified=dirty,locked=busy||externalBusy,today=workToday();
 useEffect(()=>{onDirty?.(dirty);return()=>onDirty?.(false);},[dirty,onDirty]);
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(modified||locked){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[modified,locked]);
 // 요약판의 이번 달 숫자와 담당 요양요원은 청구 밑작업과 같은 대조 자료에서 읽는다.
 useEffect(()=>{let live=true;requestJson<ClaimPrep>('/api/work/claim-prep?month='+today.slice(0,7),{cache:'no-store'}).then(v=>{if(live)setClaim(v);}).catch(()=>{});return()=>{live=false;};},[today]);
 // 카드 아래: 이 수급자 이름과 연결된 열린 포스트잇·할 일.
 useEffect(()=>{let live=true;requestJson<typeof related>('/api/work/person-related?name='+encodeURIComponent(recipient.name),{cache:'no-store'}).then(v=>{if(live)setRelated(v);}).catch(()=>{});return()=>{live=false;};},[recipient.name]);
 function canLeave(){return !locked&&(!modified||window.confirm('저장하지 않은 수급자 입력을 닫고 이동할까요?'));}
 function change(next:Area|null){if(next===area||!canLeave())return;setDirty(false);setBusy(false);setArea(next);onSectionChange();}
 function close(){if(canLeave()){onClose();}}
 function navigate(view:MonthView){if(canLeave()){onNavigate(view);}}
 const r=recipient,assigned=users.find(user=>user.id===r.assignedBackofficeUserId),plan=r.planSummary?.executionCurrent;
 const mine=claim?.recipients.find(c=>c.key===(normalizeNumber(r.longTermCareNumber??'')||`name:${r.name}`));
 const caregiver=mainCaregiver((mine?.days??[]).flatMap(d=>d.actual?[{worker:d.actual.worker}]:[]),[]);
 const contract=contractState(r.serviceStartDate,r.serviceEndDate,today);
 const toVisit={label:'기초정보에서 입력',onClick:()=>change('visit')};
 const section=(id:Area,label:string,content:ReactNode)=><section className="person-area" key={id} aria-label={label}>
  <button type="button" className="person-area-toggle" aria-expanded={area===id} disabled={locked&&area!==id} onClick={()=>change(area===id?null:id)}>{label}<ChevronDown size={16} aria-hidden/></button>
  {area===id&&<div className="person-area-body">{content}</div>}
 </section>;
 const content:Record<Area,ReactNode>={
  visit:<>{renderProfile(setDirty,setBusy,footerTarget)}
   <EmptyForm fields={[{label:'가족·돌봄 협조',value:r.familyNotes,source:toVisit}]}/>
   <section className="recipient-overview-jumps" aria-label="수급자 관련 업무">
    <button type="button" onClick={()=>navigate('staffServiceConnections')}><UserRound size={19}/><span><strong>이 달의 서비스 매칭</strong></span><ChevronRight size={17}/></button>
    <button type="button" onClick={()=>navigate('visits')}><MapPin size={19}/><span><strong>라운딩 계획·방문 확인</strong></span><ChevronRight size={17}/></button>
    <span className="person-pending"><StatusChip tone="pending" label="다음 라운딩 준비물 · 준비 중"/></span>
   </section></>,
  contract:<>
   <EmptyForm fields={[
    {label:'이용계약 기간',value:r.serviceStartDate&&r.serviceEndDate?`${r.serviceStartDate} ~ ${r.serviceEndDate}`:'',source:toVisit},
    {label:'인정기간',value:(r.recognitionPeriods??[]).map(p=>`${p.startDate} ~ ${p.endDate}`).join(', ')},
    {label:'현재 제공계획',value:plan?`${plan.effectiveDate} ~ ${plan.executionEndDate}`:''},
   ]}/>
   {renderPlan(setDirty,setBusy)}
   <section className="person-sub"><button type="button" className="person-area-toggle" aria-expanded={docsOpen} onClick={()=>setDocsOpen(v=>!v)}>관련 서류<ChevronDown size={16} aria-hidden/></button>{docsOpen&&renderDocuments(setDirty,setBusy)}</section>
  </>,
  health:<>
   <EmptyForm fields={[
    {label:'장기요양등급',value:r.careGrade,source:toVisit},
    {label:'병력·건강',value:r.medicalHistory,source:{label:'계획 작성·변경에서 입력',onClick:()=>change('contract')}},
    {label:'관련 병원',value:r.hospitalNotes,source:{label:'계획 작성·변경에서 입력',onClick:()=>change('contract')}},
   ]}/>
   <span className="person-pending"><StatusChip tone="pending" label="등급상향 신청서 초안 · 준비 중"/></span>
  </>,
  recruit:<RecruitArea recipient={r} onDirty={setDirty} onBusy={setBusy}/>,
  history:<RecipientMonthHistory recipientId={r.id} onOpen={(view,month)=>{if(canLeave()){setServiceMonth(month);onNavigate(view);}}}/>,
  admin:<><button type="button" className="secondary-button" onClick={()=>change('visit')}>기초정보·계약 함께 수정</button><RecipientRegistrationHistory recipient={r}/><details className="recipient-overview-reference"><summary>계약해지·복구·명부 관리</summary><div className="recipient-management-actions">{managementActions.map(action=><button key={action.label} type="button" className={action.className||'secondary-button'} disabled={locked||action.disabled} onClick={()=>{if(canLeave()){action.onClick();}}}>{action.label}</button>)}</div></details><details className="recipient-overview-reference"><summary>행정 정보</summary>{<EmptyForm fields={[{label:'감경 구분',value:r.reductionType},{label:'관련 지인',value:r.relatedPeople},{label:'복구·재계약 횟수',value:`${r.recontractCount}회`}]}/>}</details></>,
 };
 return <dialog ref={dialog} className="recipient-overview-dialog" aria-label={`${r.name} 상세 정보`} onCancel={event=>{event.preventDefault();close();}} onClick={event=>{if(event.target===event.currentTarget){const rect=dialog.current!.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();}}}><header className="recipient-overview-header"><div><small>수급자 기초정보 · {r.careGrade||'등급 미등록'}</small><h2>{r.name}{identityLabel&&' ('+identityLabel+')'}</h2><span className="recipient-overview-care-number">{formatCareNumber(r.longTermCareNumber)}</span></div><button type="button" className="icon-button" aria-label="수급자 상세 닫기" disabled={locked} onClick={close}><X size={20}/></button></header>
 <div className="recipient-overview-meta"><span><UserRound size={13}/>{assigned?.name||(r.assignedBackofficeUserId?'담당자 확인 필요':'담당 미배정')}</span><RecipientServiceSignal recipient={r} status={status}/></div>
 <div className="person-summary" role="region" aria-label="수급자 요약">
  {r.address?<span className="person-summary-item"><MapPin size={13}/>{r.address}<CopyAddressButton address={r.address} name={r.name}/><a href={`https://map.naver.com/p/search/${encodeURIComponent(r.address)}`} target="_blank" rel="noreferrer">지도</a></span>:<StatusChip tone="warn" label="주소 없음"/>}
  <StatusChip tone={contract.tone} label={contract.label}/>
  {mine&&mine.open>0&&<StatusChip tone="late" label={`이번 달 미해결 ${mine.open}`}/>}
  {mine&&mine.reasoned>0&&<StatusChip tone="warn" label={`사유 ${mine.reasoned}`}/>}
  {caregiver&&<span className="person-summary-item">요양보호사 {caregiver}</span>}
 </div>
 <div ref={scroll} className="recipient-overview-body">
 {AREAS.map(([id,label])=>section(id,label,content[id]))}
 {(related.memos.length>0||related.tasks.length>0)&&<section className="person-related" role="region" aria-label="관련 포스트잇·할 일"><h3>관련 포스트잇·할 일</h3><ul>
  {related.memos.map(m=><li key={'m'+m.id}><span className="person-related-kind">포스트잇</span>{m.title}</li>)}
  {related.tasks.map(t=><li key={'t'+t.id}><span className="person-related-kind">할 일</span>{t.title}{t.due&&<small> · {t.due.slice(5)}까지</small>}</li>)}
 </ul></section>}
 </div><div ref={setFooterTarget} className="recipient-overview-save-host" hidden={area!=='visit'}/></dialog>;
}
