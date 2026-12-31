import MonthOverview from './MonthOverview';
import {useEffect,useRef,useState} from 'react';
import {CalendarBoard} from './design/CalendarBoard';
import {MaterialLine} from './design/MaterialLine';
import {scheduleDays} from './lib/schedule-days';
import './design/service-calendar.css';
import {calendarPerson,type CalendarPerson,type ScheduleEntry} from '../shared/service-calendar.mjs';
import {parseCalendars,type ParsedCalendar} from './lib/service-calendar';
import {requestJson} from './storage';
import './ServiceCalendarImport.css';
import LimitChip from './LimitChip';
import {limitStatus,type LimitStatus} from '../shared/limit-check.mjs';
import type {ResolvedRates} from '../shared/care-rates.mjs';

type Row={id:string;name:string;careGrade?:string;enabled:boolean;isDraft:boolean;serviceStartDate:string;serviceEndDate:string;schedule?:ScheduleEntry[];limit?:LimitStatus};
type Candidate=ParsedCalendar & {recipientId:string;file:string;before:ScheduleEntry[]};
type Props={version:number;rows:Row[];month:string;disabled:boolean;onBusy:(value:boolean)=>void;onSave:(items:Candidate[],version:number)=>Promise<void>};

// 등록할 일정과 등록된 일정을 날짜 목록 대신 달력판으로 보여준다(읽기 전용).
function Schedule({entries,month}:{entries:ScheduleEntry[];month:string}) {
  const days=scheduleDays(entries);
  return <CalendarBoard month={month} day={d=>days.has(d)?{text:days.get(d)}:null} onSelect={()=>{}}/>;
}

export type CalendarRow=Row;
export type CalendarCandidate=Candidate;
// 달력 파일 읽기·미리보기·저장. 서비스 관리와 RFID 확인 화면이 함께 쓴다.
export function useCalendarImport(month:string,rows:Row[],version:number,onBusy:(value:boolean)=>void) {
  const previewVersion=useRef(version);
  const [people,setPeople]=useState<CalendarPerson[]>([]);
  const [pending,setPending]=useState<Candidate[]>([]);
  const [issues,setIssues]=useState<string[]>([]);
  const [message,setMessage]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [error,setError]=useState('');
  const changes=pending.filter(p=>p.before.length);
  const directory=async()=>{
    const list=await requestJson<CalendarPerson[]>('/api/work/calendar-directory?month='+month,{cache:'no-store'});
    setPeople(list);setLoaded(true);
    return list;
  };
  // only: 한 수급자만 올릴 때. 다른 수급자 달력은 등록 대상에서 빼고 개수만 알린다.
  async function preview(files:File[],only?:{number:string}):Promise<{candidates:Candidate[];errors:string[]}> {
    setError('');setMessage('');setIssues([]);setPending([]);setConfirmed(false);
    if(files.length>300){setError('한 번에 300개까지 선택해 주세요.');return {candidates:[],errors:[]};}
    previewVersion.current=version;
    onBusy(true);
    try{
      const list=await directory();
      const found=new Map<string,Candidate>(),conflicts=new Set<string>(),errors:string[]=[];
      let repeated=0,same=0,other=0;
      for(const [index,file] of files.entries()) {
        setMessage('달력 확인 중 '+(index+1)+' / '+files.length);
        try{
          if(file.size>2_000_000||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('2MB 이하의 .xlsx 파일을 선택해 주세요.');
          const {calendars,errors:pages}=await parseCalendars(await file.arrayBuffer(),month);
          errors.push(...pages.map(p=>file.name+' / '+p));
          for(const calendar of calendars) {
            if(only&&calendar.number!==only.number){other++;continue;}
            try{
              const {id}=calendarPerson(list,calendar);
              const row=rows.find(r=>r.id===id);
              if(!row)throw Error('수급자 명부를 새로고침해 주세요.');
              const prior=found.get(id);
              if(prior) {
                if(JSON.stringify(prior.entries)===JSON.stringify(calendar.entries))repeated++;
                else{
                  conflicts.add(id);
                  errors.push(prior.file+' / '+file.name+' — '+calendar.name+' 일정이 서로 다릅니다. 최신 파일 하나만 선택하세요.');
                }
              }else found.set(id,{...calendar,recipientId:id,file:file.name,before:row.schedule??[]});
            }catch(e){errors.push(file.name+' / '+calendar.name+' — '+(e instanceof Error?e.message:'수급자를 확인하지 못했습니다.'));}
          }
        }catch(e){errors.push(file.name+' — '+(e instanceof Error?e.message:'파일을 읽지 못했습니다.'));}
      }
      const candidates=[...found.values()].filter(item=>{
        if(conflicts.has(item.recipientId))return false;
        if(JSON.stringify(item.entries)===JSON.stringify(item.before)){same++;return false;}
        return true;
      });
      setPending(candidates);setIssues(errors);
      setMessage('등록 대상 '+candidates.length+'명 · 기존과 동일 '+same+'명 · 중복 파일 '+repeated+'개'+(other?' · 다른 수급자 '+other+'명 제외':''));
      return {candidates,errors};
    }catch(e){setMessage('');setError(e instanceof Error?e.message:'명단을 읽지 못했습니다.');return {candidates:[],errors:[]};}
    finally{onBusy(false);}
  }
  // items: 미리보기 직후 바로 저장할 때(한 수급자 올리기) 넘긴다. 없으면 지금 미리보기 목록.
  async function save(onSave:Props['onSave'],items?:Candidate[]):Promise<boolean> {
    const list=items??pending;
    setError('');onBusy(true);
    try{
      await onSave(list,previewVersion.current);
      setMessage(month+' 달력 '+list.length+'명 · '+list.reduce((sum,p)=>sum+p.entries.length,0)+'건 등록 완료');
      setPending([]);setConfirmed(false);
      return true;
    }catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.');return false;}
    finally{onBusy(false);}
  }
  const clear=()=>{setPending([]);setIssues([]);setMessage('');setConfirmed(false);};
  return {people,loaded,setLoaded,directory,pending,setPending,issues,setIssues,message,setMessage,error,setError,confirmed,setConfirmed,changes,preview,save,clear};
}

export default function ServiceCalendarImport({version,rows,month,disabled,onBusy,onSave}:Props) {
  const folder=useRef<HTMLInputElement>(null);
  const {people,loaded,setLoaded,directory,pending,setPending,issues,setIssues,message,setMessage,error,setError,confirmed,setConfirmed,changes,preview,save:saveWith}=useCalendarImport(month,rows,version,onBusy);
  const save=()=>saveWith(onSave);
  const [rates,setRates]=useState<ResolvedRates>();
  const saved=rows.filter(r=>r.schedule?.length);
  const previous=new Set(people.filter(p=>p.previous).map(p=>p.id));
  const missing=rows.filter(r=>!r.schedule?.length && r.enabled && !r.isDraft && (previous.has(r.id)||
    (r.serviceStartDate && r.serviceStartDate.slice(0,7)<=month && (!r.serviceEndDate||r.serviceEndDate.slice(0,7)>=month))));
  useEffect(()=>{
    setRates(undefined);
    void requestJson<{rates:ResolvedRates}>('/api/work/care-settings/'+month.slice(0,4),{cache:'no-store'}).then(r=>setRates(r.rates)).catch(()=>setRates(undefined));
  },[month]);
  // 등록 전 미리보기용 한도 계산. 수가표나 등급을 모르면 "한도 확인 필요"로 남는다.
  const pendingLimit=(item:Candidate)=>limitStatus({grade:rows.find(r=>r.id===item.recipientId)?.careGrade,entries:item.entries,year:month.slice(0,4),rates:rates as ResolvedRates});
  const panel=useRef<HTMLDetailsElement>(null);
  const candidates=useRef<HTMLDetailsElement>(null);
  const registered=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{void directory().catch(()=>setLoaded(false));},[month]);
  function showCalendar(missing:boolean) {
    if(!panel.current)return;
    panel.current.open=true;
    const list=missing?candidates.current:registered.current;
    if(list)list.open=true;
    (list??panel.current).scrollIntoView({block:'center'});
  }
  return <>
  <MonthOverview key={month+":"+version} month={month} version={version} saved={saved.length} missing={loaded?missing.length:null} showCalendar={showCalendar}/>
  {!saved.length&&<MaterialLine missing="급여제공 달력" enables="RFID 대조·한도 점검" action={{label:'달력 올리기',onClick:()=>{
    if(panel.current)panel.current.open=true;
    (panel.current?.querySelector('input[type=file]') as HTMLInputElement|null)?.click();
  }}}/>}
  <details ref={panel} className="service-calendar-import"  onToggle={e=>{
    if(e.currentTarget.open&&!loaded)void directory().catch(()=>setError('미등록 후보를 불러오지 못했습니다. 파일 선택 시 다시 확인합니다.'));
  }}>
    <summary>월별 급여제공 달력 일괄 등록 · {saved.length}명 등록됨</summary>
    <p>수급자별 방문요양 달력(.xlsx)을 여러 개 선택하거나, 여러 수급자가 묶인 서비스 일정표 파일 하나를 선택하세요. 파일 이름은 그대로 두셔도 됩니다. 등록하면 해당 수급자가 이달 서비스 명단에 추가됩니다.</p>
    <input aria-label="개인별 급여제공 달력" type="file" multiple accept=".xlsx" disabled={disabled}
      onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void preview(files);}}/>
    <input hidden type="file" multiple ref={folder} onChange={e=>{
      const files=Array.from(e.target.files??[]).filter(file=>/\.xlsx$/i.test(file.name)&&!file.name.startsWith('~$'));
      e.target.value='';
      if(files.length)void preview(files);
      else {setPending([]);setIssues([]);setMessage('');setError('폴더에 .xlsx 파일이 없습니다.');}
    }}/>
    <button type="button" className="secondary-button" disabled={disabled} onClick={()=>{
      if(folder.current){folder.current.webkitdirectory=true;folder.current.click();}
    }}>폴더 선택</button>
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {!!issues.length&&<details open><summary>확인 필요 {issues.length}건 · 등록 제외</summary>
      <ul>{issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul></details>}
    {!!pending.length&&<>
      <div className="calendar-plan-list">{pending.map(item=><details key={item.recipientId}>
        <summary>{item.before.length?'교체':'신규'} · {item.name} ({item.number.slice(-4)}) · {item.before.length?item.before.length+'건 → ':''}{item.entries.length}건 <LimitChip limit={pendingLimit(item)}/>{!!item.notes.length&&<small className="calendar-plan-note"> · 확인 {item.notes.length}건</small>}</summary>
        {!!item.notes.length&&<ul className="calendar-plan-notes">{item.notes.map((note,i)=><li key={i}>{note}</li>)}</ul>}
        {item.before.length?<div className="calendar-plan-pair">
          <div><b>기존 일정</b><Schedule month={month} entries={item.before}/></div>
          <div><b>새 일정</b><Schedule month={month} entries={item.entries}/></div>
        </div>:<Schedule month={month} entries={item.entries}/>}
      </details>)}</div>
      {!!changes.length&&<label><input type="checkbox" checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/> {changes.length}명의 이달 일정 전체를 새 파일로 교체합니다.</label>}
      <div className="calendar-plan-actions">
        <button className="primary-button" disabled={disabled||!!changes.length&&!confirmed} onClick={()=>void save()}>달력 {pending.length}명 등록</button>
        <button className="secondary-button" disabled={disabled} onClick={()=>{setPending([]);setMessage('');}}>취소</button>
      </div>
    </>}
    {loaded&&<details ref={candidates}><summary>달력 미등록 후보 {missing.length}명</summary>
      <p>전월 이용자 또는 이달 계약 유효자 중 아직 달력을 등록하지 않은 수급자입니다. 이번 달 일정이 없는 분도 포함될 수 있습니다.</p>
      <ul>{missing.map(p=><li key={p.id}>{p.name} · {previous.has(p.id)?'전월 이용':'계약 유효'}</li>)}</ul>
    </details>}
    {!!saved.length&&<details ref={registered}><summary>등록한 달력 조회</summary>
      <div className="calendar-plan-list">{saved.map(row=><details key={row.id}>
        <summary>{row.name} · {row.schedule!.length}건 · {[...new Set(row.schedule!.map(e=>e.worker))].join(', ')} <LimitChip limit={row.limit}/></summary>
        <Schedule month={month} entries={row.schedule!}/>
      </details>)}</div>
    </details>}
  </details></>;
}
