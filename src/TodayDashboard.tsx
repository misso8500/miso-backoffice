import {useContext,useEffect,useState} from 'react';
import {ChevronRight,RefreshCw} from 'lucide-react';
import {requestJson} from './storage';
import {workToday} from './lib/work-tasks';
import {MonthNavigation} from './lib/month-jump';
import {missingStatus,type Overview} from './lib/month-workflow';
import {recipientChecks,staffChecks,type RecipientFiles} from './lib/document-register';
import type {RosterData} from './lib/staff-year-roster';
import {visitCompleted,hasBalance} from './lib/today';
import './TodayDashboard.css';

type Destination='수급자'|'직원'|'visits'|'copay'|'recipientServices';
type Props={open:(destination:Destination,month:string)=>void;copayDirty:boolean};
type Summary={overview:Overview&{calendarCount:number};people:number;staff:number;visits:number;copay:number|null};

export default function TodayDashboard(props:Props){
  const [date,setDate]=useState(workToday);
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    const timer=setInterval(()=>setDate(workToday()),30000);
    return ()=>clearInterval(timer);
  },[]);
  // The <details> stays outside the keyed panel so 새로고침 does not fold it.
  return <details className="today-dashboard"><summary>이번 달 점검</summary>
    <SummaryPanel {...props} key={date+':'+version} date={date} refresh={()=>{
      setDate(workToday());setVersion(v=>v+1);
    }}/>
  </details>;
}

function SummaryPanel({date,refresh,open,copayDirty}:Props&{date:string;refresh:()=>void}){
  const month=date.slice(0,7);
  const {go}=useContext(MonthNavigation);
  const [data,setData]=useState<Partial<Summary>>({});
  const [errors,setErrors]=useState<(keyof Summary)[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load<T,K extends keyof Summary>(key:K,path:string,read:(value:T)=>Summary[K]){
      try{
        const result=read(await requestJson<T>('/api/work/'+path,{signal,cache:'no-store'},true));
        if(!signal.aborted)setData(current=>({...current,[key]:result}));
      }catch{
        if(!signal.aborted)setErrors(current=>[...current,key]);
      }
    }
    void load('overview','month-overview?month='+month,(v:Summary['overview'])=>v);
    void load('people','recipient-document-register',(rows:RecipientFiles[])=>rows.filter(r=>
      r.enabled&&recipientChecks(r,date).some(c=>c.status==='만료 임박')).length);
    void load('staff','staff-year-roster/'+date.slice(0,4)+'?register=1',(v:RosterData)=>
      v.rows.filter(r=>staffChecks(r,undefined,date,[]).some(c=>c.status==='만료 임박')).length);
    void load('visits','visits/'+month,(v:{rows:Parameters<typeof visitCompleted>[0][]})=>
      v.rows.filter(r=>!visitCompleted(r)).length);
    void load('copay','copay?month='+month,(v:{rows:Parameters<typeof hasBalance>[0][]})=>
      v.rows.length?v.rows.filter(hasBalance).length:null);
    return ()=>controller.abort();
  },[month,date]);
  const summary=data.overview;
  const missing=summary&&missingStatus(summary,summary.calendarCount);
  function card(key:keyof Summary,title:string,label:string|number|undefined,click:()=>void,attention=false){
    return <button type="button" disabled={label===undefined} onClick={click} data-attention={attention||typeof label==='number'&&label>0}>
      <span>{title}</span><strong>{typeof label==='number'?label+'명':label??(errors.includes(key)?'조회 실패':'조회 중')}</strong>
      <ChevronRight size={16} aria-hidden/>
    </button>;
  }
  return <>
    <header><h2>이번 달 점검</h2><time dateTime={date}>{date}</time>
      <button type="button" onClick={refresh}><RefreshCw size={15} aria-hidden/>새로고침</button></header>
    <div>
      {card('overview','태그 미전송 의심',missing?.label,()=>{
        if(!missing)return;
        if(missing.target==='달력')open('recipientServices',month);
        else go?.({month,target:missing.target});
      },!!summary?.missing)}
      {card('visits','라운딩 남은 대상',data.visits,()=>open('visits',month))}
      {card('people','수급자 인정기간 만료 임박',data.people,()=>open('수급자',month))}
      {card('staff','직원 근로계약 만료 임박',data.staff,()=>open('직원',month))}
      {card('overview','저장 급여대장 미반영',!summary?undefined:!summary.provided?'실적 없음':
        summary.payroll===null?'대장 확인':summary.payroll+'건',
        ()=>go?.({month,target:summary?.payroll===null?'근무시간':'저장 대장 미반영'}),!!summary?.payroll)}
      {card('copay','본인부담금 미수',copayDirty?'작성 중인 대장':data.copay===null?'미등록':data.copay,()=>open('copay',month))}
    </div>
    <p>이번 달 저장 자료 기준 · 라운딩은 보류 포함 · 인정기간 1개월, 근로계약 3개월 이내
      {summary?.through&&' · RFID 조회 '+summary.through.replace('T',' ')+'까지'}</p>
    {!!errors.length&&<p role="alert">조회에 실패한 항목이 있습니다. 새로고침으로 다시 확인하세요.</p>}
  </>;
}
