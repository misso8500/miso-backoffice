import {useEffect,useState,useRef} from 'react';
import {seoulToday} from '../shared/inbox-deadlines.mjs';
import {reasons} from '../shared/calendar-exceptions.mjs';
import PageHeading from './PageHeading';
import {requestJson} from './storage';
import './OperationsDashboard.css';

const labels={
  scheduledPeople:'일정 수급자(명)',planned:'달력 일정(건)',recipients:'RFID 수급자(명)',
  visits:'사용 전송(건)',minutes:'전송 시간(분)',incomplete:'시간 확인 필요(건)',
  workers:'요양보호사(명)',singleDay:'하루만 근무(명)',claims:'청구 횟수(회)',
  claimMinutes:'청구 시간(분)',missing:'전송기록 없음(건)',open:'미해결 예외(건)'
};
type Metric=keyof typeof labels;
type Month=Record<Metric,number|null>&{month:string;through:string;reasons:Record<string,number>|null};
const keys=Object.keys(labels) as Metric[];
const show=(value?:number|null)=>value?.toLocaleString('ko-KR')??'—';

type Selection={month:string;key:string;label:string;value:number};
type Evidence={value:number|null;rows:string[][]};
function EvidenceDialog({selection,close}:{selection:Selection;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [data,setData]=useState<Evidence>();
  const [error,setError]=useState(false);
  const [limit,setLimit]=useState(60);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    const controller=new AbortController();
    const params=new URLSearchParams({month:selection.month,metric:selection.key});
    requestJson<Evidence>('/api/work/operations-dashboard?'+params,{signal:controller.signal,cache:'no-store'},true)
      .then(value=>{if(!controller.signal.aborted)setData(value);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>{controller.abort();dialog.close();};
  },[selection]);
  return <dialog className="ops-evidence" ref={ref} aria-labelledby="ops-title" onCancel={close}>
    <header><strong id="ops-title">{selection.month} · {selection.label} 집계 근거</strong>
      <button className="secondary-button" onClick={close}>닫기</button></header>
    {error?<p role="alert">근거를 불러오지 못했습니다. 닫고 다시 시도해 주세요.</p>:
      !data?<p role="status">근거를 불러오는 중입니다.</p>:<>
        {selection.value!==data.value&&<p role="status">집계가 변경되었습니다. 닫은 뒤 통계를 새로고침해 주세요.</p>}
        <p>현재 집계 <strong>{show(data.value)}</strong> · 근거 {data.rows.length}건</p>
        {data.value===null?<p>자료가 없거나 합계를 확인할 수 없습니다.</p>:
          !data.rows.length?<p>집계 조건에 해당하는 기록이 없습니다.</p>:
          <ol>{data.rows.slice(0,limit).map((row,i)=><li key={i}>{row.join(' · ')}</li>)}</ol>}
        {limit<data.rows.length&&<button className="secondary-button" onClick={()=>setLimit(n=>n+60)}>더 보기</button>}
      </>}
  </dialog>;
}

export default function OperationsDashboard(){
  const [month,setMonth]=useState(()=>seoulToday().slice(0,7));
  const [rows,setRows]=useState<Month[]>([]);
  const [metric,setMetric]=useState<Metric>('recipients');
  const [error,setError]=useState(false);
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setRows([]);setError(false);
    if(month)requestJson<Month[]>('/api/work/operations-dashboard?month='+month,
      {signal:controller.signal,cache:'no-store'},true)
      .then(data=>{if(!controller.signal.aborted)setRows(data);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[month,reload]);
  const [selection,setSelection]=useState<Selection>();
  const evidence=(month:string,key:string,label:string,value?:number|null)=>value==null?
    <span aria-label="자료 없음 또는 집계 불가">—</span>:
    <button className="ops-value" aria-label={month+' '+label+' '+show(value)+' 집계 근거'}
      onClick={()=>setSelection({month,key,label,value})}>{show(value)}</button>;
  const max=Math.max(1,...rows.map(row=>row[metric]??0));
  return <section className="operations-dashboard">
    <PageHeading title="운영 통계" guide="operationsDashboard" description="기준월까지 여섯 달 동안 등록한 달력, RFID, 청구 자료와 예외 처리 내역을 비교합니다."/>
    <div className="ops-controls">
      <label>기준월 <input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      <label>추이 항목 <select value={metric} onChange={e=>setMetric(e.target.value as Metric)}>
        {keys.map(key=><option key={key} value={key}>{labels[key]}</option>)}
      </select></label>
      <button className="secondary-button" onClick={()=>setReload(n=>n+1)}>새로고침</button>
    </div>
    {error?<p role="alert">자료를 불러오지 못했습니다. 기준월을 확인하고 새로고침해 주세요.</p>:
    !rows.length?<p role="status">{month?'통계를 불러오는 중입니다.':'기준월을 선택해 주세요.'}</p>:<>
      <div className="ops-chart" aria-label={labels[metric]} role="group">
        {rows.map(row=><div key={row.month}>
          <span>{row.month}</span>
          <div aria-hidden="true"><div style={{width:(row[metric]??0)/max*100+'%'}}/></div>
          <strong>{show(row[metric])}</strong>
        </div>)}
      </div>
      <p>표의 숫자를 누르면 해당 월의 집계 근거가 열립니다. 0은 집계 결과가 0인 경우입니다. — 표시는 자료가 없거나 합계를 확인할 수 없는 경우입니다. 이번 달과 일부만 등록한 달은 수치가 작게 보일 수 있습니다.</p>
      <div className="ops-scroll" tabIndex={0} role="region" aria-label="월별 운영 지표">
        <table>
          <thead><tr><th scope="col">항목</th>{rows.map(r=><th key={r.month} scope="col">{r.month}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">RFID 조회 종료</th>{rows.map(r=><td key={r.month}>{r.through?.slice(5,16).replace('T',' ')||(r.visits===null?'—':'범위 미확인')}</td>)}</tr>
            {keys.map(k=><tr key={k} className={metric===k?'ops-selected':''}>
              <th scope="row">{labels[k]}</th>{rows.map(r=><td key={r.month}>{evidence(r.month,k,labels[k],r[k])}</td>)}
            </tr>)}
            {reasons.map(reason=><tr key={reason}><th scope="row">완료 · {reason}</th>
              {rows.map(r=><td key={r.month}>{evidence(r.month,reason,'완료 · '+reason,r.reasons?.[reason])}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      <p>RFID는 사용 전송만 집계합니다. 수급자는 인정번호, 요양보호사는 이름으로 구분해 동명이인이 합산될 수 있습니다. 같은 날 여러 번 방문해도 근무일은 하루입니다.</p>
      <p>전송기록 없음은 등록한 달력 중 조회 범위 안에서 종료된 일정에 전송이 연결되지 않은 건입니다. 예외 처리 후에도 포함됩니다. 미해결에는 원본 변경으로 재확인이 필요한 이력도 포함합니다.</p>
      <p>전송 종료나 시간이 빠지면 월 전송 시간을, 청구 시간이 빠지면 월 청구 시간을 비워 둡니다. 청구는 등록한 대조 자료 기준이며 지급 여부는 확인할 수 없습니다.</p>
    </>}
    {selection&&<EvidenceDialog selection={selection} close={()=>setSelection(undefined)}/>}
  </section>;
}
