import DirectorySearch from './DirectorySearch';
import {getRecipientStatus,renewalLabel,servicePriority} from '../shared/recipient-directory.mjs';
import ServiceCalendarImport from './ServiceCalendarImport';
import type {ScheduleEntry} from '../shared/service-calendar.mjs';
import { useServiceMonth } from './lib/service-month';
import {CompactServiceWorkerCell,matchKey,type WorkerMatch,type ServiceWorker} from './ServiceWorkerMatching';
import './NavigationTabs.css';
import PageHeading from './PageHeading';
import { viewTitles } from './lib/navigation';
import {useCallback,useEffect,useRef,useState} from 'react';
import {requestJson} from './storage';
import {conditionOverlapsMonth} from './lib/staff-directory';
import {getWorkerKey} from './lib/employment-contracts';
import RfidMatches from './RfidMatches';
import type {EmploymentContract,Recipient} from './types';
import {workToday} from './lib/work-tasks';
import {useWorkCacheUpdates} from './lib/use-work-cache';
import './RecipientServiceMonth.css';
import LimitChip from './LimitChip';
import BasicsChips from './BasicsChips';
import type {LimitStatus} from '../shared/limit-check.mjs';
import RecipientRoundingCells,{emptyRounding,type Rounding} from './RecipientRoundingCells';
type ManagerTag={recipientId:string;date:string;start:string;end:string;manager:string};
type ManagerData={month:string;registered:boolean;visits?:ManagerTag[];unverified?:string[];unmatched?:number};
type Row={limit?:LimitStatus;servicePaused?:boolean;schedule?:ScheduleEntry[];id:string;name:string;identityLabel:string;careGrade?:string;serviceStartDate:string;serviceEndDate:string;enabled:boolean;isDraft:boolean;basics?:string[];checked:boolean;workers?:WorkerMatch[];rounding?:Rounding};
type Data={month:string;version:number;updatedAt:string|null;rows:Row[];assignees?:{id:string;name:string}[]};
export default function RecipientServiceMonth({onDirty,onBusy,initialRecipient,connectionContracts,connectionRecipients,directoryLoading,onManageStaff}:{connectionRecipients?:Recipient[];directoryLoading?:boolean;connectionContracts?:EmploymentContract[];onManageStaff?:()=>void;initialRecipient?:{id:string;name:string};onDirty:(value:boolean)=>void;onBusy:(value:boolean)=>void}) {
 const compact=connectionContracts!==undefined;
 const [month,setMonth]=useServiceMonth(),[data,setData]=useState<Data|null>(null),[draft,setDraft]=useState<Set<string>>(new Set());
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState(initialRecipient?.name||''),[filter,setFilter]=useState('all');
 const [manager,setManager]=useState<ManagerData|null>(null);
 const [managerError,setManagerError]=useState('');
 const [yearBase,setYearBase]=useState(()=>Math.min(9995,Math.max(1000,Number(month.slice(0,4))-2)));
 const [workerOptions,setWorkerOptions]=useState<ServiceWorker[]>([]),[workerLoading,setWorkerLoading]=useState(true),[workerError,setWorkerError]=useState(''),[workerDraft,setWorkerDraft]=useState<Record<string,WorkerMatch[]>>({});
 const sourceVersion=useRef<number|undefined>(undefined);
 const generation=useRef(0),lock=useRef(false);
 const [editingCount,setEditingCount]=useState(0);
 // Rounding status, date and assignee edits wait here and are saved with the other changes in one request.
 const [roundingDraft,setRoundingDraft]=useState<Record<string,Rounding>>({});
 const onEditing=useCallback((active:boolean)=>setEditingCount(n=>Math.max(0,n+(active?1:-1))),[]);
 const rows=data?.month===month?data.rows:[];
 const workerChanges=rows.filter(r=>draft.has(r.id)&&matchKey(workerDraft[r.id]||[])!==matchKey(r.workers||[]));
 const invalidMatches=rows.some(r=>draft.has(r.id)&&(workerDraft[r.id]||[]).some(item=>!item.workerId));
 const selectionChanges=rows.filter(r=>r.checked!==draft.has(r.id)||workerChanges.includes(r)).length;
 const roundingChanges=rows.filter(r=>roundingDraft[r.id]).length;
 const changes=rows.filter(r=>r.checked!==draft.has(r.id)||workerChanges.includes(r)||roundingDraft[r.id]).length,dirty=changes>0||editingCount>0;
 const path=`/api/work/service-month?month=${month}`;
 function accept(value:Data){sourceVersion.current=undefined;setData(value);setWorkerDraft(Object.fromEntries(value.rows.map(r=>[r.id,r.workers||[]])));setDraft(new Set(value.rows.filter(r=>r.checked).map(r=>r.id)));setRoundingDraft({});}
 useWorkCacheUpdates<Data>(path,value=>{if(!dirty&&!busy)accept(value);});
 async function loadWorkers(){setWorkerLoading(true);setWorkerError('');try{const result=await requestJson<{workers:ServiceWorker[]}>('/api/work/service-workers');setWorkerOptions(result.workers);}catch(cause){setWorkerError(cause instanceof Error?cause.message:'근로자 명부를 불러오지 못했습니다.');}finally{setWorkerLoading(false);}}
 useEffect(()=>{if(compact)void loadWorkers();},[compact]);
 useEffect(()=>{onDirty(dirty);return ()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{onBusy(busy);return ()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 async function loadManager(current:number){
  setManager(null);setManagerError('');
  try{
   const result=await requestJson<ManagerData>(`/api/work/manager-rfid?month=${month}`,{cache:'no-store'});
   if(current===generation.current)setManager(result);
  }catch{
   if(current===generation.current)setManagerError('서비스관리자 RFID를 불러오지 못했습니다.');
  }
 }
 async function load(force=false){const current=++generation.current;if(!compact)void loadManager(current);setLoading(true);setError('');setNotice('');try{const value=await requestJson<Data>(path,force?{cache:'reload'}:undefined);if(current===generation.current)accept(value);}catch(e){if(current===generation.current)setError(e instanceof Error?e.message:'목록을 불러오지 못했습니다.');}finally{if(current===generation.current)setLoading(false);}}
 useEffect(()=>{void load();return()=>{generation.current++;};},[month]);
 function move(next:string){if(next===month||busy)return;if(dirty&&!window.confirm('적용하지 않은 수급자 선택·매칭·라운딩 변경을 버리고 이동할까요?'))return;setMonth(next);setNotice('');setQuery(initialRecipient?.name||'');}
 const matched = (row: Row) => row.checked && row.workers?.some(worker => worker.workerId);
 const [includeEnded,setIncludeEnded]=useState(false);
 const [scope,setScope]=useState('all');
 const source=manager?.month===month?manager:null;
 const tags=new Map<string,ManagerTag[]>();
 for(const tag of source?.visits??[]){
  const list=tags.get(tag.recipientId)??[];
  list.push(tag);tags.set(tag.recipientId,list);
 }
 const unknown=new Set(source?.unverified);
 const registered=!!source?.registered;
 const scheduled=(row:Row)=>!!row.schedule?.length;
 const activeScope=!registered&&(scope==='sent'||scope==='absent')?'all':scope;
 function inScope(row:Row){
  switch(activeScope){
   case 'sent':return tags.has(row.id);
   case 'absent':return !tags.has(row.id)&&!unknown.has(row.id);
   case 'renewal':return !!renewalLabel(getRecipientStatus(row));
   case 'paused':return !!row.servicePaused;
   case 'scheduled':return scheduled(row);
   default:return true;
  }
 }
 const managed=rows.filter(row=>(includeEnded||row.enabled)&&(matched(row)||scheduled(row)||tags.has(row.id)));
 const visible = (compact?rows:managed).filter(row =>
   (compact ? (filter === 'all' || (filter === 'checked') === draft.has(row.id)) : inScope(row)) &&
   (!initialRecipient || query !== initialRecipient.name || row.id === initialRecipient.id) &&
   `${row.name} ${row.identityLabel}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

 if(!compact)visible.sort((a,b)=>servicePriority(a,scheduled(a))-servicePriority(b,scheduled(b))||
   (a.serviceEndDate||'9999').localeCompare(b.serviceEndDate||'9999'));
 const proposals = new Map<string, WorkerMatch[]>();
 const eligible = new Map(rows.filter(r => (r.enabled || month < workToday().slice(0,7))).map(r => [r.id, r]));
 for (const contract of connectionContracts ?? []) {
   for (const condition of contract.workConditions?.conditions ?? []) {
     const supported = condition.familyCare || ['가족','가족요양','방문','방문요양'].includes(condition.serviceType.trim());
     const recipient = eligible.get(condition.recipientId);
     if (!supported || !recipient || !conditionOverlapsMonth(contract, condition, month, recipient)) continue;
     const workers = proposals.get(condition.recipientId) ?? [];
     const serviceType = condition.familyCare || condition.serviceType.startsWith('가족') ? '가족' : '방문';
     if (!workers.some(item => item.workerId === contract.id && item.serviceType === serviceType)) {
       workers.push({workerId:contract.id,workerName:contract.workerName,birthDate:contract.workerBirthDate,serviceType});
       proposals.set(condition.recipientId,workers);
     }
   }
 }
 const contractsById = new Map(connectionContracts?.map(contract => [contract.id, contract]));
 const workerKey = (match: WorkerMatch) => {
   const contract = contractsById.get(match.workerId);
   return contract ? getWorkerKey(contract) : match.workerId;
 };
 const suggestions = new Map<string, WorkerMatch[]>();
 let ambiguousCount = 0;
 for (const [recipientId, workers] of proposals) {
   const current = workerDraft[recipientId] ?? [];
   if (current.some(worker => !worker.workerId)) continue;
   const assigned = new Set(current.map(workerKey));
   const byWorker = new Map<string, WorkerMatch[]>();
   for (const worker of workers) {
     const key = workerKey(worker);
     if (assigned.has(key)) continue;
     const candidates = byWorker.get(key) ?? [];
     candidates.push(worker);
     byWorker.set(key, candidates);
   }
   const additions: WorkerMatch[] = [];
   for (const candidates of byWorker.values()) {
     if (candidates.length === 1) additions.push(candidates[0]);
     else ambiguousCount++;
   }
   if (current.length + additions.length > 30) continue;
   if (additions.length || (current.length && !draft.has(recipientId))) {
     suggestions.set(recipientId, [...current, ...additions]);
   }
 }
 function loadContractSuggestions() {
   setDraft(previous => new Set([...previous, ...suggestions.keys()]));
   setWorkerDraft(previous => ({ ...previous, ...Object.fromEntries(suggestions) }));
   setFilter('checked');
   setQuery('');
   setNotice(`수급자 ${suggestions.size}명의 요양보호사 연결을 채웠습니다. 확인 후 적용하세요.`);
 }
 function toggle(id:string,checked:boolean){setDraft(old=>{const next=new Set(old);if(checked)next.add(id);else next.delete(id);return next;});if(!checked)setWorkerDraft(previous=>({...previous,[id]:rows.find(r=>r.id===id)?.workers||[]}));setNotice('');}
 async function apply(){if(lock.current||!data||!changes||invalidMatches)return;lock.current=true;setBusy(true);setError('');setNotice('');try{
  const roundings=rows.filter(r=>roundingDraft[r.id]).map(r=>({...roundingDraft[r.id],recipientId:r.id}));
  const value=await requestJson<Data>(path,{method:'PUT',body:JSON.stringify({version:data.version,...(selectionChanges?{rfidVersion:sourceVersion.current,recipientIds:[...draft],workerAssignments:workerChanges.map(r=>({recipientId:r.id,workers:workerDraft[r.id]}))}:{}),roundings})});
  accept(value);setNotice(selectionChanges?`${month} 수급자 ${value.rows.filter(r=>r.checked).length}명의 선택과 요양보호사 매칭${roundings.length?`, 라운딩 ${roundings.length}명 변경을 한 번에`:'을'} 적용했습니다.`:`라운딩 ${roundings.length}명의 변경을 한 번에 저장했습니다.`);}catch(e){setError(e instanceof Error?e.message:'적용하지 못했습니다. 변경 내용은 유지됩니다.');}finally{lock.current=false;setBusy(false);}}
 function stageRounding(row:Row,value:Rounding){
  const saved=row.rounding??emptyRounding,same=(['status','date','assigneeId'] as const).every(key=>value[key]===saved[key]);
  setError('');setNotice('');setRoundingDraft(({[row.id]:_,...rest})=>same?rest:{...rest,[row.id]:value});return true;
 }
 async function saveRounding(row:Row,rounding:Rounding,confirmComplete=false){if(lock.current)return false;lock.current=true;setBusy(true);setError('');setNotice('');try{const saved=await requestJson<{rounding:Rounding}>(`/api/work/service-rounding?month=${month}`,{method:'PUT',body:JSON.stringify({...rounding,recipientId:row.id,confirmComplete})});setData(previous=>previous?{...previous,rows:previous.rows.map(r=>r.id===row.id?{...r,rounding:saved.rounding}:r)}:previous);setNotice(confirmComplete?`${row.name} 방문완료를 센터업무 할일과 수행 기록에 반영했습니다.`:`${row.name} 라운딩 정보를 저장했습니다.`);return true;}catch(e){setError(e instanceof Error?e.message:'라운딩 정보를 저장하지 못했습니다.');return false;}finally{lock.current=false;setBusy(false);}}
 return <section className={`recipient-service-month${compact?' staff-compact-month':''}`} aria-label={compact?"월별 서비스 배정":"방문요양 서비스 관리"}>{!compact&&<PageHeading guide="recipientServices" title={viewTitles.recipientServices}><button type="button" className="secondary-button" disabled={busy||loading} onClick={()=>{if(!dirty||window.confirm('수정 중인 내용을 닫고 최신 목록을 불러올까요?'))void load(true);}}>새로고침</button></PageHeading>}
 {compact?<div className="list-toolbar service-assignment-toolbar">
  <div className="service-assignment-title">
   <div><span>선택 {draft.size} / 전체 {rows.length}명 · 미매칭 {rows.filter(r => draft.has(r.id) && !workerDraft[r.id]?.some(item => item.workerId)).length}명</span></div>
   <div className="service-assignment-utilities">
    <button type="button" className="secondary-button" disabled={busy||loading} onClick={()=>{if(!dirty||window.confirm('적용하지 않은 변경을 버리고 최신 목록을 불러올까요?')){void load(true);void loadWorkers();}}}>새로고침</button>
    <button type="button" className="secondary-button" onClick={onManageStaff}>직원 기초정보</button>
   </div>
  </div>
  <div className="toolbar-controls service-assignment-group" role="group" aria-labelledby="service-assignment-find-label">
    <span className="service-assignment-group-label" id="service-assignment-find-label">조회</span>
    <label className="directory-period-filter">서비스 월<input className="filter-select" type="month" value={month} disabled={busy} onChange={event=>{if(event.target.value)move(event.target.value);}} /></label>
    <select className="filter-select" aria-label="수급자 체크 필터" value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="all">전체 수급자</option><option value="checked">이 달 서비스 대상</option><option value="unchecked">미체크 수급자</option>
    </select>
    <DirectorySearch label="수급자 검색" placeholder="이름·운영상 표기 검색" value={query} onChange={setQuery} clearFilters={() => setFilter('all')}/>
  </div>
  <div className="toolbar-controls service-assignment-group" role="group" aria-labelledby="service-assignment-bulk-label">
    <span className="service-assignment-group-label" id="service-assignment-bulk-label">한꺼번에 체크</span>
    <button type="button" className="secondary-button" disabled={busy||loading||!suggestions.size} onClick={loadContractSuggestions}>계약 조건에서 불러오기{suggestions.size ? ` · ${suggestions.size}명` : ''}</button>
    <button type="button" className="secondary-button" disabled={busy||loading||!visible.some(row=>!draft.has(row.id))}
      onClick={()=>{setDraft(previous=>new Set([...previous,...visible.map(row=>row.id)]));setNotice('');}}>현재 목록 미체크 선택</button>
  </div>
 </div>:<div className="service-period"><nav className="service-years app-navigation-tabs" aria-label="서비스 연도"><button disabled={busy||yearBase<=1000} onClick={()=>setYearBase(y=>Math.max(1000,y-5))} aria-label="이전 연도 목록">←</button>{Array.from({length:5},(_,i)=>yearBase+i).filter(y=>y<=9999).map(year=><button key={year} aria-label={year+"년"} disabled={busy} aria-current={month.startsWith(String(year))?'page':undefined} onClick={()=>move(`${year}-${month.slice(5)}`)}>{year}<span className="year-unit">년</span></button>)}<button disabled={busy||yearBase>=9995} onClick={()=>setYearBase(y=>Math.min(9995,y+5))} aria-label="다음 연도 목록">→</button></nav>
 <nav className="service-months app-navigation-tabs" aria-label="서비스 월">{Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')).map(m=><button key={m} disabled={busy} aria-current={month.slice(5)===m?'page':undefined} onClick={()=>move(`${month.slice(0,4)}-${m}`)}>{Number(m)}월</button>)}</nav></div>}
 {!compact&&data?.month===month&&!loading&&<ServiceCalendarImport version={data.version} key={month} month={month} rows={rows}
   disabled={busy||dirty||!!error} onBusy={setBusy} onSave={async (items,version)=>{
     const calendars=items.map(({recipientId,entries,name,number,before})=>({recipientId,entries,name,number,replace:!!before.length}));
     const value=await requestJson<Data>(path,{method:'PUT',body:JSON.stringify({version,calendars})});
     accept(value);setQuery('');setNotice('');
   }}/>}
 {connectionContracts&&connectionRecipients&&!loading&&<RfidMatches rosterVersion={data?.version??0} key={month} month={month} recipients={connectionRecipients}
   contracts={connectionContracts} workers={workerOptions} draft={draft} assignments={workerDraft}
   disabled={busy||!!error||workerLoading||!!workerError||!!directoryLoading}
   onFill={(matches,version)=>{
     sourceVersion.current=version;
     setDraft(previous=>new Set([...previous,...matches.keys()]));
     setWorkerDraft(previous=>({...previous,...Object.fromEntries(matches)}));
     setQuery('');setFilter('checked');
     setNotice('RFID 전송내용에서 수급자 '+matches.size+'명의 배정을 채웠습니다. 확인 후 적용하세요.');
   }}/>}
 {initialRecipient&&query===initialRecipient.name&&<p className="recipient-handoff-note">{initialRecipient.name}님의 서비스 명단을 보고 있습니다. <button type="button" disabled={busy} onClick={()=>setQuery('')}>전체 대상 보기</button></p>}
 {!compact&&<div className="service-month-toolbar">
  <h2>{month.replace('-','년 ')}월 <small>매칭 완료 {managed.filter(matched).length}명 · 갱신과 일시정지는 현재 기준</small></h2>
  <select aria-label="월별 서비스 상태" value={activeScope} onChange={e=>setScope(e.target.value)}>
    <option value="all">서비스 전체</option><option value="scheduled">일정 등록</option>
    <option value="sent" disabled={!registered}>관리자 RFID 전송</option>
    <option value="absent" disabled={!registered}>관리자 RFID 기록 없음</option>
    <option value="renewal">현재 갱신 대상</option><option value="paused">현재 일시정지</option>
  </select>
  <label><input type="checkbox" checked={includeEnded} onChange={e=>setIncludeEnded(e.target.checked)}/> 해지자 포함</label>
  <DirectorySearch label="수급자 검색" placeholder="이름·동명이인 구분 검색" value={query} onChange={setQuery}
    clearFilters={() => { setScope('all'); setIncludeEnded(true); }}/>
 </div>}

 {!compact&&<div className="manager-rounding-summary">
  <strong>서비스관리자 RFID</strong>
  {managerError?<span role="alert">{managerError}</span>:!source?'조회 중…':!registered?'이 달 자료 미등록 · RFID 확인에서 서비스관리자 전송내역을 등록해 주세요.':
   <><span>전송 {managed.filter(r=>tags.has(r.id)).length}명 · 기록 없음 {managed.filter(r=>!tags.has(r.id)&&!unknown.has(r.id)).length}명</span>
    {!!source.unmatched&&<span>수급자 연결 확인 {source.unmatched}건</span>}
    <small>전송 기록만 표시하며 방문완료 상태는 직접 확인합니다.</small></>}
  <button type="button" className="secondary-button" disabled={!source&&!managerError} onClick={()=>void loadManager(generation.current)}>RFID 다시 조회</button>
 </div>}
 {compact&&ambiguousCount>0&&<p>같은 요양보호사의 적용 계약이나 서비스 구분이 여러 개인 연결 {ambiguousCount}건은 직접 선택하세요.</p>}
 {compact&&!loading&&!error&&!draft.size&&!suggestions.size&&<p>적용된 서비스 대상이 없습니다. 수급자별 근무 조건을 등록하거나 ‘전체 수급자’에서 직접 선택하세요.</p>}
 {workerError&&<div className="error-banner" role="alert">{workerError} <button type="button" disabled={busy||workerLoading} onClick={()=>void loadWorkers()}>근로자 명부 다시 불러오기</button></div>}{invalidMatches&&<p className="service-notice">추가한 매칭의 근로자를 선택하거나 빈 매칭을 해제해 주세요.</p>}
 {error&&<div className="error-banner" role="alert">{error}</div>}{notice&&<p className="service-notice" role="status">{notice}</p>}
 {loading ? <p role="status">목록을 불러오는 중입니다.</p> :
  <div className={compact ? 'recipient-directory-list directory-table wide-table-scroll ledger-scroll' : 'service-month-table wide-table-scroll ledger-scroll'}
    role="region" aria-label={compact ? '월별 배정 표' : '월별 서비스 표'} tabIndex={0}>
   <table>
    {compact&&<colgroup><col className="service-assignment-check-column"/><col className="service-assignment-name-column"/>
      <col className="service-assignment-identifier-column"/><col className="service-assignment-grade-column"/>
      <col/><col className="service-assignment-owner-column"/></colgroup>}
    <thead><tr>
     {compact&&<th scope="col">대상</th>}<th scope="col">수급자</th><th scope="col">동명이인 구분</th>
     {compact ? <><th scope="col">등급</th><th scope="col">요양보호사 · 서비스 구분</th><th scope="col">담당자</th></> :
      <><th scope="col">서비스 계약 기간</th><th scope="col">라운딩 계획</th><th scope="col">라운딩 일자</th><th scope="col">담당자</th><th scope="col">서비스관리자 RFID</th><th scope="col">서비스 상태</th></>}
    </tr></thead>
    <tbody>{visible.map(row => <tr key={row.id} className={[(draft.has(row.id)?'is-checked':''),(!compact&&row.servicePaused?'is-paused':'')].join(' ')}>
     {compact&&<td><input type="checkbox" aria-label={`${row.name} 이 달의 수급자`} checked={draft.has(row.id)} disabled={busy}
      onChange={event=>toggle(row.id,event.target.checked)}/></td>}
     <th scope="row">{row.name}{!compact&&!!row.schedule?.length&&<small style={{display:"block"}}>예정 {row.schedule.length}회</small>}{!!row.schedule?.length&&<LimitChip limit={row.limit}/>}<BasicsChips markers={row.basics}/></th>
     <td className={compact ? 'service-assignment-identifier' : undefined}>{row.identityLabel || '—'}</td>
     {compact ? <>
      <td>{row.careGrade || '—'}</td>
      <CompactServiceWorkerCell onCreated={worker=>setWorkerOptions(previous=>[worker,...previous])} name={row.name} selected={draft.has(row.id)} value={workerDraft[row.id] || []} workers={workerOptions}
       busy={busy} available={!workerLoading&&!workerError}
       onChange={value=>{setWorkerDraft(previous=>({...previous,[row.id]:value}));setNotice('');}}/>
     </> : <td>{row.serviceStartDate || '미입력'} ~ {row.serviceEndDate || '미입력'}</td>}
     <RecipientRoundingCells key={`${month}:${row.id}`} name={row.name} value={roundingDraft[row.id] ?? row.rounding ?? emptyRounding} pending={Boolean(roundingDraft[row.id])} assignees={data?.assignees ?? []}
      ownerOnly={compact} busy={busy} serverError={error} onEditing={onEditing} onSave={(value,confirmed)=>confirmed?saveRounding(row,value,true).then(ok=>{if(ok)setRoundingDraft(({[row.id]:_,...rest})=>rest);return ok;}):Promise.resolve(stageRounding(row,value))}/>
     {!compact&&<td className="manager-rounding-cell">
      {!registered?'—':unknown.has(row.id)?'인정번호 확인':!tags.has(row.id)?'기록 없음':
       <ManagerRounding tags={tags.get(row.id)!} date={(roundingDraft[row.id]??row.rounding)?.date}/>}
     </td>}
     {!compact&&<td>{!row.enabled?'계약 해지':row.isDraft?'정보 입력 중':row.servicePaused?'현재 일시정지':scheduled(row)?'일정 등록':matched(row)?'배정만 등록':'관리자 전송만 등록'}
      {row.enabled&&row.servicePaused&&scheduled(row)&&<small>일정 등록</small>}
      {renewalLabel(getRecipientStatus(row))&&<strong className="renewal-label">{renewalLabel(getRecipientStatus(row))}</strong>}
      {row.enabled&&getRecipientStatus(row)==='계약종료'&&<small>기간 만료</small>}</td>}
    </tr>)}</tbody>
   </table>
   {!visible.length&&<p className="service-empty">{compact
    ? (rows.length ? '조건에 맞는 수급자가 없습니다.' : '등록된 수급자가 없습니다.')
    : (query||activeScope!=='all' ? '검색 조건에 맞는 수급자가 없습니다.' : '이달 달력을 등록하거나 서비스 매칭에서 배정을 적용하세요.')}</p>}
  </div>}
 {(compact||roundingChanges>0)&&<footer className="service-apply" role="region" aria-label="적용하지 않은 변경">
  <div><strong>{changes ? `${changes}명 변경됨` : '적용할 변경이 없습니다.'}</strong><small>{compact?'검색으로 숨겨진 수급자의 선택도 유지됩니다. 매칭은 이 달에만 저장됩니다.':'라운딩 상태·일자·담당자 변경을 모아 한 번에 저장합니다. 방문완료는 확인 즉시 반영됩니다.'}</small></div>
  <button type="button" className="secondary-button" disabled={busy||!changes} onClick={()=>{if(data)accept(data);}}>변경 취소</button>
  <button type="button" className="primary-button" disabled={busy||loading||!changes||editingCount>0||invalidMatches} onClick={()=>void apply()}>
   {busy?'적용 중…':compact?'선택·매칭 적용':`라운딩 ${roundingChanges}명 한 번에 저장`}
  </button>
 </footer>}
 </section>;
}

function ManagerRounding({tags,date}:{tags:ManagerTag[];date?:string}){
 return <>
  {tags.map((tag,i)=><div key={i}><strong>{tag.date.slice(5).replace('-','/')} 전송</strong>
    <small>{tag.start}–{tag.end} · {tag.manager}</small></div>)}
  {date&&!tags.some(tag=>tag.date===date)&&<small className="renewal-label">라운딩 일자와 다름</small>}
 </>;
}
