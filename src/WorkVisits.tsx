import {readVisitTransfers} from './lib/visit-transfers';
import PageHeading from './PageHeading';
import { viewTitles } from './lib/navigation';
import { useServiceMonth } from './lib/service-month';
import ServicePauseControls,{type ServicePause} from './ServicePauseControls';
import {useEffect,useRef,useState} from 'react';
import {Check,ChevronLeft,ChevronRight,Plus,X} from 'lucide-react';
import {requestJson} from './storage';
import {loadWorkContext,workToday,type WorkContext,type WorkTask} from './lib/work-tasks';
import {visitAssigneeIds,applySavedRounding} from '../shared/work-visits.mjs';
import {monthDays} from '../shared/staff-records.mjs';
import {moveWorkCalendar} from '../shared/work-calendar.mjs';
import {emptyRounding,type Rounding} from './RecipientRoundingCells';
import './WorkVisits.css';
import './WorkRfid.css';
import './NavigationTabs.css';

type VisitRow={longTermCareNumber?:string;rounding:Rounding;plannedDates:string[];visitedDates:string[];servicePause:ServicePause|null;lastServicePause:ServicePause|null;recipientId:string;name:string;enabled:boolean;eligible:boolean;serviceStartDate:string;serviceEndDate:string;task:WorkTask|null};
type VisitMonth={month:string;dueDate:string;rows:VisitRow[]};
type SavedRounding={month:string;recipientId:string;rounding:Rounding;task:WorkTask|null};
const failure=(cause:unknown)=>cause instanceof Error?cause.message:'요청을 처리하지 못했습니다.';
const completed=(row:VisitRow)=>row.rounding.status==='visited'||row.task?.status==='done'||Boolean(row.visitedDates.length);
const held=(row:VisitRow)=>Boolean(row.servicePause||row.task?.onHold);
const owner=(row:VisitRow)=>row.rounding.assigneeId||row.task?.assigneeId||'';
const planTime=(row:VisitRow)=>row.rounding.plannedStartTime&&row.rounding.plannedEndTime?`${row.rounding.plannedStartTime}–${row.rounding.plannedEndTime}`:'';
const status=(row:VisitRow)=>completed(row)?'방문 완료':held(row)?'일시정지·보류':row.task?.status==='cancelled'?'취소됨':row.plannedDates.length?'방문 계획':'미계획';

export default function WorkVisits({onBusy,onDirty,initialRecipient}:{initialRecipient?:{id:string;name:string};onBusy:(busy:boolean)=>void;onDirty?:(dirty:boolean)=>void}){
 const [month,setMonth]=useServiceMonth(),[data,setData]=useState<VisitMonth|null>(null),[context,setContext]=useState<WorkContext|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [assignee,setAssignee]=useState('all'),[query,setQuery]=useState(initialRecipient?.name||''),[date,setDate]=useState(''),[editorOpen,setEditorOpen]=useState(false);
 const [recipientId,setRecipientId]=useState(''),[draft,setDraft]=useState({date:'',assigneeId:'',plannedStartTime:'',plannedEndTime:'',tagStartTime:'',tagEndTime:''}),[dirty,setDirty]=useState(false);
 const [adding,setAdding]=useState(false),[addQuery,setAddQuery]=useState(''),[addAssignee,setAddAssignee]=useState('');
 const [addStartTime,setAddStartTime]=useState(''),[addEndTime,setAddEndTime]=useState('');
 const detail=useRef<HTMLElement>(null);
 const lock=useRef(false),generation=useRef(0),calendar=useRef<HTMLDivElement>(null);
 const path=`/api/work/visits/${month}`;
 useEffect(()=>{onBusy(busy);return()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{onDirty?.(dirty);return()=>onDirty?.(false);},[dirty,onDirty]);
 useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 async function load(background=false){const run=++generation.current;if(!background){setLoading(true);setError('');}try{const [value,ctx]=await Promise.all([requestJson<VisitMonth>(path,undefined,background),loadWorkContext()]);if(run===generation.current){setData(value);setContext(ctx);}}catch(cause){if(run===generation.current)setError(background?`저장은 완료했지만 최신 목록을 다시 불러오지 못했습니다. ${failure(cause)}`:failure(cause));}finally{if(run===generation.current&&!background)setLoading(false);}}
 useEffect(()=>{setData(null);setAdding(false);setDate('');setEditorOpen(false);setRecipientId('');setDirty(false);void load();return()=>{generation.current++;};},[month]);
 function canLeave(){return !busy&&(!dirty||window.confirm('저장하지 않은 라운딩 입력을 닫고 이동할까요?'));}
 function changeMonth(value:string){if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)||value===month||!canLeave())return;setMonth(value);setNotice('');}
 function selectPerson(row:VisitRow){if(!canLeave())return;setRecipientId(row.recipientId);setDraft({plannedStartTime:row.rounding.plannedStartTime||'',plannedEndTime:row.rounding.plannedEndTime||'',tagStartTime:row.rounding.tagStartTime||'',tagEndTime:row.rounding.tagEndTime||'',date:row.rounding.date||date,assigneeId:owner(row)||(assignee==='all'?'':assignee)});setDirty(false);setAdding(false);setEditorOpen(true);}
 function selectDate(value:string){if(!canLeave())return;setDate(value);setRecipientId('');setDirty(false);setAdding(false);setAddQuery('');setAddStartTime('');setAddEndTime('');setAddAssignee(assignee==='all'?'':assignee);setEditorOpen(true);}
 function closeDetail(){if(!canLeave())return;setEditorOpen(false);setDirty(false);setAdding(false);calendar.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});}
 async function act(operation:()=>Promise<void>,{background=false}:{background?:boolean}={}){if(lock.current)return false;lock.current=true;setBusy(true);setError('');setNotice('');try{await operation();setDirty(false);if(background)void load(true);else await load();return true;}catch(cause){setError(failure(cause));return false;}finally{lock.current=false;setBusy(false);}}
 function applySaved(saved:SavedRounding){if(saved.month!==month)return;generation.current++;setData(current=>current&&{...current,rows:current.rows.map(row=>applySavedRounding(row,saved))});}
 async function save(row:VisitRow,visited=false){if(visited&&!window.confirm(`${row.name}님의 ${draft.date} 실제 방문을 완료로 기록할까요? 센터업무와 방문요양 서비스 관리에도 반영됩니다.`))return;await act(async()=>{applySaved(await requestJson<SavedRounding>(`/api/work/service-rounding?month=${month}`,{method:'PUT',body:JSON.stringify({...row.rounding,...draft,recipientId:row.recipientId,status:visited?'visited':'coordinating',confirmComplete:visited})}));setNotice(visited?'실제 방문과 연결된 할일 완료를 저장했습니다.':'방문 계획을 저장했습니다. 방문요양 서비스 관리에서도 확인할 수 있습니다.');},{background:true});}
 async function addPerson(row:VisitRow){
  const assigneeId=addAssignee||owner(row);
  if(!date||!assigneeId||busy||held(row)||row.task?.status==='cancelled')return;
  await act(async()=>{applySaved(await requestJson<SavedRounding>(`/api/work/service-rounding?month=${month}`,{method:'PUT',body:JSON.stringify({...row.rounding,recipientId:row.recipientId,status:'coordinating',date,assigneeId,plannedStartTime:addStartTime,plannedEndTime:addEndTime})}));setNotice(`${date} 방문 계획에 ${row.name}님을 추가했습니다.`);},{background:true});
 }
 useEffect(()=>{if(editorOpen)detail.current?.focus({preventScroll:true});},[editorOpen,date]);
 async function serviceAction(row:VisitRow,action:'pause'|'resume',body:Record<string,unknown>){return act(async()=>{await requestJson(`/api/work/recipient-services/${encodeURIComponent(row.recipientId)}/${action}`,{method:'POST',body:JSON.stringify(body)});setNotice(action==='pause'?'서비스 일시정지와 라운딩 보류를 반영했습니다.':'복귀를 반영했습니다. 완료 기록은 유지합니다.');});}
 const allRows=(data?.rows??[]).map(row=>({...row,rounding:row.rounding??emptyRounding,plannedDates:row.plannedDates??[],visitedDates:row.visitedDates??[]}));
 const rows=allRows.filter(row=>(!initialRecipient||query!==initialRecipient.name||row.recipientId===initialRecipient.id)&&(assignee==='all'||owner(row)===assignee)&&row.name.includes(query.trim()));
 const done=rows.filter(completed),remaining=rows.filter(row=>!completed(row)),planned=remaining.filter(row=>!held(row)&&row.plannedDates.length),unplanned=remaining.filter(row=>!held(row)&&!row.plannedDates.length);
 const candidates=allRows.filter(row=>(!initialRecipient||query!==initialRecipient.name||row.recipientId===initialRecipient.id)&&!completed(row)&&!row.plannedDates.includes(date)&&(assignee==='all'||owner(row)===assignee||!owner(row))&&row.name.includes(query.trim())&&row.name.includes(addQuery.trim()));
 const [transferDate,setTransferDate]=useState('');
 const importDay=transferDate.startsWith(month+'-')?transferDate:'';
 async function importTransfers(file:File){
  if(!importDay||busy||dirty||!context||data?.month!==month)return;
  await act(async()=>{
   const {visits,skipped}=await readVisitTransfers(await file.arrayBuffer(),importDay);
   const pending=visits.flatMap(visit=>{
    const matches=allRows.filter(row=>row.longTermCareNumber?.replace(/\s/g,'').toUpperCase()===visit.number);
    const row=matches[0];
    const staff=context.assignees.filter(person=>visitAssigneeIds.includes(person.id)&&person.name.trim()===visit.manager);
    const reason=matches.length!==1||row.name.trim()!==visit.name?'이름·인정번호 불일치 또는 월 명단 제외':
     visits.filter(item=>item.number===visit.number).length>1?'중복 전송':
     staff.length!==1?'담당자 확인':completed(row)?'이미 완료':
     held(row)||row.task?.status==='cancelled'?'보류·취소':'';
    if(reason){skipped.push(visit.name+' '+reason);return [];}
    return [{row,visit,assigneeId:staff[0].id}];
   });
   const omitted=()=>skipped.length?' 제외 '+skipped.length+'건 ('+skipped.join(', ')+')':'';
   if(!pending.length){setNotice(importDay+' 반영 가능한 기록이 없습니다.'+omitted());return;}
   const preview=pending.map(({visit:v})=>v.name+' · '+v.manager+' '+v.start+'–'+v.end).join('\n');
   if(!window.confirm(importDay+' 전체 담당자 대상 '+pending.length+'건을 방문 완료로 저장할까요? 센터업무와 근태에도 반영됩니다.\n'+preview+'\n'+omitted()))return;
   let count=0;
   for(const {row,visit,assigneeId} of pending){
    try{
     const body={...row.rounding,recipientId:row.recipientId,date:importDay,assigneeId,status:'visited',confirmComplete:true,tagStartTime:visit.start,tagEndTime:visit.end};
     applySaved(await requestJson<SavedRounding>('/api/work/service-rounding?month='+month,{method:'PUT',body:JSON.stringify(body)}));
     count++;
    }catch(cause){skipped.push(visit.name+' '+failure(cause));}
   }
   setNotice(importDay+' 방문 완료 '+count+'건 저장.'+omitted());
  },{background:true});
 }
 const selected=allRows.find(row=>row.recipientId===recipientId);
 const days=monthDays(month),today=workToday();
 const events=(day:string)=>rows.flatMap(row=>[...(row.plannedDates.includes(day)?[{row,kind:'planned' as const}]:[]),...(row.visitedDates.includes(day)?[{row,kind:'visited' as const}]:[])]);
 const assigneeName=(id:string)=>context?.assignees.find(person=>person.id===id)?.name||'담당 미지정';
 const personButton=(row:VisitRow)=><button key={row.recipientId} type="button" disabled={busy} className={`visit-person ${completed(row)?'is-done':''} ${row.recipientId===recipientId?'is-selected':''}`} onClick={()=>selectPerson(row)}><strong>{row.name}</strong><span>{assigneeName(owner(row))} · {status(row)}</span><small>{completed(row)?row.visitedDates.join(', ')||'방문일 확인 필요':row.plannedDates.join(', ')||'일정 미정'}{planTime(row)&&` · 계획 ${planTime(row)}`}</small></button>;
 return <section className="work-visits"><PageHeading guide="visits" title={viewTitles.visits} description="이 달의 수급자 중 누가 방문했고, 누구의 방문이 남았는지 한 달력에서 확인합니다."><button type="button" className="secondary-button" disabled={busy||loading} onClick={()=>{if(canLeave()){setDirty(false);setRecipientId('');void load();}}}>새로고침</button></PageHeading>
 <div className="rfid-toolbar"><div className="rfid-month-picker"><button type="button" className="secondary-button" aria-label="라운딩 이전 달" disabled={busy||month==='1000-01'} onClick={()=>changeMonth(moveWorkCalendar(month+'-01','month',-1).slice(0,7))}><ChevronLeft size={18}/></button><label>조회 월<input aria-label="라운딩 조회 월" type="month" min="1000-01" max="9999-12" value={month} disabled={busy} onChange={e=>changeMonth(e.target.value)}/></label><button type="button" className="secondary-button" aria-label="라운딩 다음 달" disabled={busy||month==='9999-12'} onClick={()=>changeMonth(moveWorkCalendar(month+'-01','month',1).slice(0,7))}><ChevronRight size={18}/></button></div><label>수급자 검색<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="이름 검색"/></label></div>
 <div className="rfid-toolbar">
  <label>전송일<input type="date" value={importDay} min={month+'-01'} max={days[days.length-1]<today?days[days.length-1]:today} disabled={busy||dirty||month>today.slice(0,7)} onChange={e=>setTransferDate(e.target.value)}/></label>
  <label>전송내용 엑셀 등록<input type="file" accept=".xlsx" disabled={!importDay||importDay>today||busy||dirty||loading||!context||data?.month!==month} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importTransfers(file);}}/></label>
  <small>조회 월에서 방문일을 선택하세요. 검색·담당자 필터와 관계없이 해당 날짜의 방문 완료 기록을 불러옵니다.</small>
 </div>
 {initialRecipient&&query===initialRecipient.name&&<p className="recipient-handoff-note">{initialRecipient.name}님의 라운딩을 보고 있습니다. <button type="button" disabled={busy} onClick={()=>setQuery('')}>전체 대상 보기</button></p>}
 <p className="rfid-guidance">방문요양 서비스 관리에서 체크하고 적용한 ‘이 달의 수급자’만 표시합니다. 보라색은 계획, 초록색은 실제 방문입니다. 담당 미지정 수급자는 ‘모두’에서 확인하세요.</p>
 <nav className="app-navigation-tabs visit-owner-tabs" aria-label="라운딩 담당자">{[{id:'all',name:'모두'},...visitAssigneeIds.map(id=>({id,name:id==='staff-park-jungyu'?'박준규':'황영상'}))].map(person=><button type="button" key={person.id} disabled={busy} aria-current={assignee===person.id?'page':undefined} onClick={()=>{if(canLeave()){setAssignee(person.id);setRecipientId('');setDirty(false);setAdding(false);setAddAssignee(person.id==='all'?'':person.id);}}}>{person.name}<span className="visit-tab-count">{allRows.filter(row=>person.id==='all'||owner(row)===person.id).length}</span></button>)}</nav>
 {error&&!editorOpen&&<p role="alert" className="work-day-error">{error} 입력 내용은 유지됩니다.<button type="button" className="secondary-button" disabled={busy} onClick={()=>{if(canLeave()){setDirty(false);setRecipientId('');void load();}}}>다시 불러오기</button></p>}{notice&&!editorOpen&&<p role="status" className="work-notice">{notice}</p>}
 {data&&<><div className="visit-dashboard-summary" aria-label="이번 달 라운딩 현황">{[['대상',rows.length],['방문 완료',done.length],['남은 대상',remaining.length],['방문 계획',planned.length],['미계획',unplanned.length],['보류',remaining.filter(held).length]].map(([label,count])=><div key={label}><small>{label}</small><strong>{count}<span>명</span></strong></div>)}</div>
 {rows.some(row=>completed(row)&&!row.visitedDates.length)&&<p className="work-visit-guidance">방문일이 없는 기존 완료 기록은 아래 ‘방문 완료’ 명단에서 확인하고 실제 방문일을 보완해 주세요.</p>}
 <div className="visit-calendar-layout"><section className="rfid-calendar visit-calendar" aria-label={`${month} 전체 수급자 라운딩 달력`}><div className="rfid-calendar-heading"><h3>{Number(month.slice(5))}월 · {assignee==='all'?'모든 담당자':assigneeName(assignee)}</h3><small>날짜를 눌러 그날의 방문 명단 확인</small></div><div className="rfid-calendar-grid" ref={calendar}>{['일','월','화','수','목','금','토'].map((label,index)=><span key={label} className={`rfid-weekday day-${index}`}>{label}</span>)}{Array.from({length:new Date(month+'-01T12:00:00Z').getUTCDay()},(_,i)=><span key={'empty'+i}/>)}{days.map(day=>{const daily=events(day),visited=daily.filter(e=>e.kind==='visited');return <button type="button" disabled={busy} key={day} aria-label={`${day} 계획 ${daily.length-visited.length}명 방문 ${visited.length}명`} aria-pressed={editorOpen&&day===date} className={`rfid-date visit-date ${daily.length?'is-scheduled':''} ${visited.length?'is-checked':''} ${editorOpen&&day===date?'is-selected':''} ${day===today?'is-today':''}`} onClick={()=>selectDate(day)}><span>{Number(day.slice(8))}{day===today&&<small>오늘</small>}</span>{daily.slice(0,3).map(({row,kind})=><small key={row.recipientId+kind} className={`visit-calendar-name ${kind}`} title={`${row.name}${kind==='planned'&&planTime(row)?' · 계획 '+planTime(row):''}`}><span>{kind==='visited'?'✓':'○'} {row.name}{kind==='planned'&&planTime(row)&&` ${planTime(row)}`}{held(row)?' · 보류':row.task?.status==='cancelled'?' · 취소':''}</span></small>)}{daily.length>3&&<small>외 {daily.length-3}건</small>}{!daily.length&&<small>—</small>}</button>;})}</div><div className="rfid-calendar-legend"><span>○ 보라 · 방문 계획</span><span>✓ 초록 · 실제 방문</span><span>한 날짜에 여러 수급자를 표시합니다.</span></div></section>
 <div className={`visit-detail-slide ${editorOpen?'is-open':''}`} inert={!editorOpen}><aside ref={detail} tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeDetail();}}} className="rfid-day-editor visit-detail-panel" aria-label="라운딩 상세"><header><div><small>{selected?'수급자 방문 일정':date?'이 날짜의 라운딩':'월간 라운딩'}</small><h3>{selected?.name||date||'대상자 선택'}</h3></div><button type="button" className="icon-button" aria-label="라운딩 상세 닫기" disabled={busy} onClick={closeDetail}><X size={18}/></button></header>
 {error&&editorOpen&&<p role="alert" className="work-day-error">{error} 입력 내용은 유지됩니다. 다시 시도해 주세요.</p>}{notice&&editorOpen&&<p role="status" className="work-notice">{notice}</p>}
 {selected&&date&&<button type="button" className="secondary-button visit-back-to-day" disabled={busy} onClick={()=>{if(canLeave()){setRecipientId('');setDirty(false);}}}><ChevronLeft size={16}/>{date} 명단으로</button>}
 {!selected?<><p className="rfid-day-hint">{events(date).length?'수급자를 누르면 방문 일정과 완료 기록을 관리할 수 있습니다.':'이 날짜의 방문 계획·완료 기록이 없습니다. 방문계획 수급자를 추가해 주세요.'}</p>
 <button type="button" className="primary-button visit-add-toggle" disabled={busy} aria-expanded={adding} aria-controls="visit-add-list" onClick={()=>setAdding(value=>!value)}><Plus size={17}/>방문계획 수급자 추가</button>
 <div id="visit-add-list" className={`visit-add-collapse ${adding?'is-open':''}`} inert={!adding}><div className="visit-add-clip"><section className="visit-add-list" aria-label="방문계획에 추가할 남은 대상"><h4>남은 대상 <small>{candidates.length}명</small></h4><label>남은 대상 검색<input type="search" value={addQuery} onChange={e=>setAddQuery(e.target.value)} placeholder="수급자 이름 검색"/></label><label>추가할 방문 담당자<select aria-label="추가할 방문 담당자" value={addAssignee} disabled={busy} onChange={e=>setAddAssignee(e.target.value)}><option value="">기존 담당자 유지</option>{visitAssigneeIds.map(id=><option key={id} value={id}>{assigneeName(id)}</option>)}</select></label><fieldset className="visit-time-range" disabled={busy}><legend>계획 시간대 <small>선택 · 미입력 시 시간 미정</small></legend><label>시작 시각<input aria-label="추가할 계획 시작 시각" type="time" value={addStartTime} onChange={e=>setAddStartTime(e.target.value)}/></label><label>종료 시각<input aria-label="추가할 계획 종료 시각" type="time" value={addEndTime} onChange={e=>setAddEndTime(e.target.value)}/></label></fieldset><p className="rfid-day-hint">이름을 누르면 {date} 계획으로 바로 저장합니다. 담당 미지정 대상은 위에서 담당자를 선택하세요. 다른 날의 계획이 있으면 선택한 날짜로 변경합니다.</p><div className="visit-add-buttons">{candidates.map(row=><button type="button" key={row.recipientId} className="visit-add-person" disabled={busy||held(row)||row.task?.status==='cancelled'||!(addAssignee||owner(row))} onClick={()=>void addPerson(row)}><span><strong>{row.name}</strong><small>{held(row)?'일시정지·보류':row.task?.status==='cancelled'?'취소됨':`${assigneeName(addAssignee||owner(row))} · ${row.plannedDates.length?row.plannedDates.join(', ')+' → '+date:'미계획'}`}</small></span><Plus size={16}/></button>)}</div>{!candidates.length&&<p className="rfid-day-hint">추가할 남은 대상이 없습니다. 완료했거나 이미 이 날짜에 계획한 대상은 제외합니다.</p>}</section></div></div>
 <div className="visit-day-people" aria-label="선택 날짜 방문 명단">{events(date).map(({row,kind})=><div key={row.recipientId+kind}><small>{kind==='visited'?'실제 방문':'방문 계획'}</small>{personButton(row)}</div>)}</div></>:<><p className="rfid-day-hint">{status(selected)} · 서비스 {selected.serviceStartDate||'미입력'} ~ {selected.serviceEndDate||'미입력'}</p><form onSubmit={e=>{e.preventDefault();void save(selected);}}><fieldset disabled={busy||held(selected)||selected.task?.status==='cancelled'}><label>방문일<input required aria-label={`${selected.name} 방문일`} type="date" min={month+'-01'} max={days.at(-1)} value={draft.date} onChange={e=>{setDraft({...draft,date:e.target.value});setDirty(true);}}/></label><fieldset className="visit-time-range"><legend>계획 시간대 <small>선택 · 실제 방문 시간과 구분</small></legend><label>시작 시각<input aria-label={`${selected.name} 계획 시작 시각`} type="time" required={Boolean(draft.plannedEndTime)} value={draft.plannedStartTime} onChange={e=>{setDraft({...draft,plannedStartTime:e.target.value});setDirty(true);}}/></label><label>종료 시각<input aria-label={`${selected.name} 계획 종료 시각`} type="time" required={Boolean(draft.plannedStartTime)} value={draft.plannedEndTime} onChange={e=>{setDraft({...draft,plannedEndTime:e.target.value});setDirty(true);}}/></label></fieldset><label>담당 사회복지사<select required aria-label={`${selected.name} 라운딩 담당자`} value={draft.assigneeId} onChange={e=>{setDraft({...draft,assigneeId:e.target.value});setDirty(true);}}><option value="">사회복지사 선택</option>{visitAssigneeIds.map(id=><option key={id} value={id}>{assigneeName(id)}</option>)}</select></label><fieldset className="visit-time-range visit-tag-range"><legend>실제 방문 RFID 태그 시각 <small>방문 완료 시 · 출근부 근거</small></legend><label>태그 시작<input aria-label={`${selected.name} 태그 시작 시각`} type="time" required={Boolean(draft.tagEndTime)} value={draft.tagStartTime} onChange={e=>{setDraft({...draft,tagStartTime:e.target.value});setDirty(true);}}/></label><label>태그 종료<input aria-label={`${selected.name} 태그 종료 시각`} type="time" required={Boolean(draft.tagStartTime)} value={draft.tagEndTime} onChange={e=>{setDraft({...draft,tagEndTime:e.target.value});setDirty(true);}}/></label></fieldset><div className="rfid-actions">{!completed(selected)&&<button type="submit" className="secondary-button">방문 계획 저장</button>}<button type="button" className="primary-button" disabled={!draft.date||!draft.assigneeId||draft.date>today} onClick={()=>void save(selected,true)}><Check size={15}/>{completed(selected)?'방문 기록 저장':'실제 방문 완료'}</button></div></fieldset></form><p className="rfid-save-hint">계획일을 실제 방문일로 확인한 뒤 완료를 눌러 주세요. 미래 날짜는 계획으로만 저장할 수 있습니다.</p><ServicePauseControls name={selected.name} pause={selected.servicePause} last={selected.lastServicePause} disabled={busy} canChange={month===today.slice(0,7)&&selected.enabled&&(selected.eligible||Boolean(selected.servicePause))} onSave={(action,body)=>serviceAction(selected,action,body)}/></>}
 </aside></div></div>
 <div className="visit-month-roster" role="region" aria-label="월간 라운딩 명단">{[{title:'방문 완료',list:done},{title:'남은 대상',list:remaining}].map(group=><section key={group.title}><h3>{group.title} <small>{group.list.length}명</small></h3><div className="visit-person-list">{group.list.map(personButton)}</div>{!group.list.length&&<p className="rfid-day-hint">해당하는 수급자가 없습니다.</p>}</section>)}</div>
 {!allRows.length&&<p className="empty-state">이 달의 수급자가 없습니다. 방문요양 서비스 관리에서 대상자를 체크하고 ‘선택 적용’을 눌러 주세요.</p>}{!rows.length&&Boolean(allRows.length)&&<p className="rfid-day-hint">현재 담당자·검색 조건에 맞는 수급자가 없습니다.</p>}</>}
 {loading&&!data&&<p role="status">이 달의 수급자와 라운딩 기록을 불러오는 중입니다.</p>}
 </section>;
}
