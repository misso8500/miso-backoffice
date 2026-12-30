import {useMonthTarget} from './lib/month-jump';
import {reviewFilter} from '../shared/month-overview.mjs';
import ManualRecordDialog from './ManualRecordDialog';
import type {Comparison} from '../shared/calendar-comparison.mjs';
import CalendarException,{type Decision} from './CalendarException';
import {requestJson} from './storage';
import {reviewCases,evidence,type ReviewCase,type ReviewEvent} from '../shared/calendar-exceptions.mjs';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {RfidRecipient} from '../shared/work-rfid.mjs';
import type {Transfer} from '../shared/rfid-import.mjs';
import {claimRulesFor,compareCalendar,pendingFlags} from './lib/calendar-comparison';
import {difference} from './lib/rfid-check';

type Props={
  people:RfidRecipient[];rows:Transfer[];month:string;through:string;
  version:number;onSaving:(value:boolean)=>void;disabled:boolean;onConfirm:(through:string)=>void;
  focus?:{name:string;date?:string}|null;onClearFocus?:()=>void;
};
const seoulNow=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,19);
const delta=(value?:number)=>value===undefined?'—':value===0?'일치':difference(value);

export default function CalendarComparison({people,rows,month,through,disabled,onConfirm,version,onSaving,focus,onClearFocus}:Props) {
  const [manual,setManual]=useState<Comparison>();
  const path='/api/work/calendar-reviews?month='+month;
  const [events,setEvents]=useState<ReviewEvent[]>();
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let active=true;
    requestJson<ReviewEvent[]>(path,{cache:'no-store'}).then(items=>{if(active)setEvents(items);})
      .catch(()=>{if(active)setError('처리 이력을 읽지 못했습니다. 새로고침해 주세요.');});
    return ()=>{active=false;};
  },[path]);
  async function record(entry:ReviewCase,decision:Decision) {
    setError('');setNotice('');onSaving(true);
    try{
      const body={...decision,version,previous:entry.history.at(-1)?.seq??0,signature:evidence(entry.item),orphan:entry.orphan};
      setEvents(await requestJson<ReviewEvent[]>(path,{method:'PUT',body:JSON.stringify(body)}));
      setNotice(entry.item.date+' '+entry.item.name+' · '+decision.reason+' · '+(decision.done?'예외 처리를 완료했습니다.':'처리 중으로 저장했습니다.'));
    }catch(e){setError(e instanceof Error?e.message:'저장에 실패했습니다.');}
    finally{onSaving(false);}
  }
  const [now,setNow]=useState(seoulNow);
  const [date,setDate]=useState(''),[query,setQuery]=useState('');
  const target=useMonthTarget(month);
  const expand=target==='자료 범위 미확인'||target==='확인 필요'||target==='미해결 전송 누락'||target==='수기 처리 중';
  const [filter,setFilter]=useState<string>(expand?target:'확인 필요');
  const filterControl=useRef<HTMLSelectElement>(null);
  const timeControl=useRef<HTMLInputElement>(null);
  const arrived=useRef(false);
  useEffect(()=>{
    if(!expand||arrived.current||!filterControl.current)return;
    const control=(!through&&timeControl.current)||filterControl.current;
    if(control.disabled)return;
    arrived.current=true;
    control.focus({preventScroll:true});
    control.scrollIntoView({block:'center'});
  },[expand,events,through,disabled]);
  // A date picked on a recipient calendar narrows the list to that person and day.
  const box=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if(!focus)return;
    setFilter('전체');setQuery(focus.name);setDate(focus.date??'');
    if(box.current){box.current.open=true;box.current.scrollIntoView({block:'start'});}
  },[focus]);
  const [limit,setLimit]=useState(60);
  const [input,setInput]=useState(through);
  useEffect(()=>{
    const timer=window.setInterval(()=>setNow(seoulNow()),60000);
    return ()=>window.clearInterval(timer);
  },[]);
  const report=useMemo(()=>compareCalendar(people,rows,now,through,{claimRules:claimRulesFor(month)}),[people,rows,now,through,month]);
  const flags=[...new Set(report.flatMap(item=>item.flags))];
  const planCount=report.filter(item=>item.plan).length;
  const pending=report.filter(item=>item.flags.some(f=>pendingFlags.includes(f))).length;
  const cases=useMemo(()=>reviewCases(report,events??[],{claimRules:claimRulesFor(month)}),[report,events,month]);
  const review=cases.filter(c=>c.open).length;
  const done=cases.filter(c=>c.status==='예외 처리 완료').length;
  const resolved=cases.filter(c=>c.status==='재점검 정상').length;
  const visible=cases.filter(entry=>reviewFilter(entry,filter)).filter(({item})=>
    (!date||item.date===date)&&[item.name,item.number.slice(-4),item.actual?.worker,item.plan?.worker].some(v=>v?.includes(query.trim())))
    .sort((a,b)=>Number(b.open)-Number(a.open)||
      Number(reviewFilter(b,'미해결 전송 누락'))-Number(reviewFilter(a,'미해결 전송 누락')));
  const last=new Date(Date.parse(month+'-01T00:00Z'));
  last.setUTCMonth(last.getUTCMonth()+1,0);
  const monthEnd=last.toISOString().slice(0,10)+'T23:59';
  const max=now.slice(0,16)<monthEnd?now.slice(0,16):monthEnd;
  if(!events)return error?<p role="alert" className="work-day-error">{error}</p>:null;
  if(!cases.length)return null;
  return <details ref={box} open={expand||!!focus} className="calendar-compare">
    <summary>월별 일정과 RFID 대조 · {month} · 확인 필요 {review}건 · 대기 {pending}건</summary>
    <p>예정 {planCount}건 · 사용 전송 {rows.filter(r=>r.active).length}건 · 정상 {report.filter(r=>r.flags.includes('정상')).length}건</p>
    <p>청구 전 재점검 · 예외 처리 완료 {done}건 · 재점검 정상 {resolved}건</p>
    {!!pending&&<p>대기 중인 일정은 확인 필요 건수에 포함되지 않습니다.</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p className="work-day-error" role="alert">{error}</p>}
    {!planCount&&<p>서비스 관리에서 이달 개인별 급여제공 달력을 먼저 등록해 주세요.</p>}
    {!!planCount&&!!rows.length&&<>
      <p>시작이나 종료가 계획보다 30분을 초과해 차이 나면 표시합니다. 전송 행이 없으면 공단 자료가 포함하는 마지막 시각까지 점검합니다.</p>
      <div className="transfer-line">
        <label>자료 기준 시각 (한국 시간)
          <input ref={timeControl} type="datetime-local" min={month+'-01T00:00'} max={max} value={input} disabled={disabled} onChange={e=>setInput(e.target.value)}/>
        </label>
        {monthEnd<=now&&<button type="button" className="secondary-button" disabled={disabled} onClick={()=>setInput(monthEnd)}>월말까지</button>}
        <button type="button" className="secondary-button" disabled={disabled||input===through||input<month+'-01T00:00'||input>max} onClick={()=>onConfirm(input)}>기준 시각 적용</button>
      </div>
      <p>{through?'적용 중인 기준 시각 '+through.replace('T',' '):'기준 시각을 적용하기 전에는 전송 기록이 없는 지난 일정을 ‘자료 범위 미확인’으로 둡니다.'}</p>
    </>}
    <div className="transfer-line">
      <label>점검 항목<select ref={filterControl} value={filter} onChange={e=>{setFilter(e.target.value);setLimit(60);}}>
        {[...new Set(['확인 필요','전체','미해결 전송 누락','수기 처리 중','수기 제공기록','처리 중','예외 처리 완료','재점검 정상',...cases.map(c=>c.status),...flags,filter])].map(f=><option key={f}>{f}</option>)}
      </select></label>
      <label>제공일<input type="date" value={date} min={month+'-01'} max={monthEnd.slice(0,10)} onChange={e=>setDate(e.target.value)}/></label>
      <input type="search" aria-label="월별 대조 검색" placeholder="수급자·요양요원·번호 끝 4자리" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button type="button" className="secondary-button" onClick={()=>{setFilter('전체');setDate('');setQuery('');setLimit(60);onClearFocus?.();}}>전체 보기</button>
      <span>{visible.length}건</span>
    </div>
    {visible.length===0?<p>선택한 조건에 해당하는 항목이 없습니다.</p>:<div className="comparison-list">
      {visible.slice(0,limit).map(entry=>{
        const {name,number,date,plan,actual,flags,startDelta,endDelta}=entry.item;
        return <article key={evidence(entry.item)+'/'+(entry.history.at(-1)?.seq??0)}>
        <header><strong>{date.slice(5)} · {name} ({number.slice(-4)})</strong><span>{flags.join(' · ')}</span></header>
        {entry.status!=='정상'&&<strong>{entry.status}{entry.orphan?' · 원본이 바뀌어 이전 자료를 표시합니다.':''}</strong>}
        <div><b>계획</b> {plan?plan.worker+'　'+plan.start+' ~ '+plan.end+' · '+plan.kind:'—'}</div>
        <div><b>전송</b> {actual?actual.worker+'　'+actual.start.slice(11)+' ~ '+(actual.end?.slice(actual.end.startsWith(date)?11:5)??'종료 없음')+' · '+actual.kind:'—'}</div>
        {plan&&actual&&<small>시작 {delta(startDelta)}　종료 {delta(endDelta)}</small>}
        {!entry.orphan&&!flags.some(flag=>['수급자 확인','연결 확인','예정','진행 중'].includes(flag))&&
          <div><button type="button" className="secondary-button" disabled={disabled} onClick={()=>setManual(entry.item)}>수기 기록지 작성</button></div>}
        <CalendarException entry={entry} disabled={disabled} onSave={decision=>void record(entry,decision)}/>
      </article>;})}
      {visible.length>limit&&<button type="button" className="secondary-button" onClick={()=>setLimit(n=>n+60)}>더 보기</button>}
    </div>}
    {manual&&<ManualRecordDialog item={manual} version={version} onClose={()=>setManual(undefined)}/>}
  </details>;
}
