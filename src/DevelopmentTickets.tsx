import {useEffect,useState} from 'react';
import tickets from '../development-tickets.json';
import {isViewId,viewTitles,type ViewId} from './lib/navigation';
import PageHeading from './PageHeading';
import './DevelopmentTickets.css';

const design = tickets.filter(ticket => ticket.category === 'design');
const development = tickets.filter(ticket => !ticket.qaId && ticket.category !== 'design');
const qa = tickets.filter(ticket => ticket.qaId);
const options=['미검증','진행 중','통과','안내 필요','막힘'];
const storageKey=(user:string,id:string)=>'miso.qa.v1.'+user+'.'+id;

function readResults(user:string){
  const values:Record<string,string>={};
  try {
    for(const {qaId} of qa){
      const saved=localStorage.getItem(storageKey(user,qaId!));
      if(saved&&options.includes(saved))values[qaId!]=saved;
    }
    return {values,failed:false};
  } catch {return {values,failed:true};}
}

type Props={userId:string;origin?:string;navigate:(view:ViewId,id:string)=>void};
export default function DevelopmentTickets({userId,origin,navigate}:Props) {
  const [results,setResults]=useState(()=>readResults(userId));
  const [filter,setFilter]=useState('전체');
  const result=(id:string)=>results.values[id]??options[0];
  function change(id:string,value:string){
    try {
      localStorage.setItem(storageKey(userId,id),value);
      setResults({values:{...results.values,[id]:value},failed:false});
    } catch {setResults({...results,failed:true});}
  }
  useEffect(()=>{
    if(!origin)return;
    const row=document.getElementById(origin);
    row?.querySelector('details')?.setAttribute('open','');
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'center'});
  },[origin]);

  function links(id:string,targets:unknown[]){
    return targets.filter(isViewId).filter(view=>view!=='developmentTickets').map(view=>
      <button key={view} className="secondary-button" onClick={()=>navigate(view,id)}>{viewTitles[view]} 열기</button>);
  }
  const visible=qa.filter(t=>filter==='전체'||result(t.qaId!)===filter);
  return <section className="development-tickets">
    <PageHeading guide="developmentTickets" title="개발 티켓" description="테스트용 자료를 준비하세요. 업무 화면에서 저장하거나 파일을 등록하면 실제 자료가 변경됩니다." />
    <details className="ticket-design">
      <summary>디자인 개선 · {design.length}건 중 {design.filter(t=>t.status==='완료').length}건 완료</summary>
      <p>입력·탐색·기억·판단 부담을 줄입니다. 각 항목을 펼쳐 작업 범위와 완료 기준을 확인하세요.</p>
      <ol aria-label="디자인 개선">
        {design.map(({ticketId,title,status,description,acceptance,verification})=>
          <li key={ticketId}>
            <span className="ticket-order">{ticketId}</span>
            <details>
              <summary>{title}</summary>
              <p>{description}</p>
              <p><strong>완료 기준</strong> {acceptance}</p>
              {verification&&<p><strong>검증 기록</strong> {verification}</p>}
            </details>
            <span className="ticket-status" data-status={status}>{status}</span>
          </li>)}
      </ol>
    </details>
    <div className="ticket-summary">
      <h2>사용자 QA</h2>
      <span aria-live="polite">{qa.length}건 중 {qa.filter(t=>result(t.qaId!)==='통과').length}건 통과 · 통합 검증 포함</span>
    </div>
    <p>절차를 펼쳐 업무 화면을 열고 돌아와 결과를 선택하세요. 결과는 이 브라우저의 현재 계정에만 저장됩니다.</p>
    <div className="ticket-tools">
      <label>결과 필터 <select value={filter} onChange={e=>setFilter(e.target.value)}>
        {['전체',...options].map(o=><option key={o}>{o}</option>)}
      </select></label>
      <span>{visible.length}건 표시</span>
    </div>
    {results.failed&&<p role="alert">브라우저 저장소에 접근할 수 없습니다. 저장 설정을 확인하고 새로고침하세요.</p>}
    <ol className="ticket-qa" aria-label="사용자 QA">
      {visible.map(({qaId,title,description,expected,views})=>{
        const id=qaId!;
        const target=development.find(t=>t.ticketId===id.slice(3))?.view;
        return <li key={id} id={id} tabIndex={-1}>
          <span className="ticket-order">{id}</span>
          <h3>{title}</h3>
          <select aria-label={id+' 검증 결과'} value={result(id)} onChange={e=>change(id,e.target.value)}>
            {options.map(o=><option key={o}>{o}</option>)}
          </select>
          <details>
            <summary>테스트 절차와 통과 기준</summary>
            <p>{description}</p>
            <p><strong>통과 기준</strong> {expected}</p>
            <div className="ticket-tools">{links(id,views??[target])}</div>
          </details>
        </li>;
      })}
    </ol>
    {!visible.length&&<p role="status">이 결과에 해당하는 검증 항목이 없습니다.</p>}
    <div className="ticket-summary">
      <h2>개발 목록</h2>
      <span>전체 {development.length}건 중 {development.filter(t=>t.status==='완료').length}건 완료</span>
    </div>
    <ol aria-label="개발 목록">
      {development.map(({ticketId,title,description,status,view})=>
        <li key={ticketId} id={'개발-'+ticketId} tabIndex={-1}>
          <span className="ticket-order">{ticketId}</span>
          <h3>{title}</h3>
          <span className="ticket-status" data-status={status}>{status}</span>
          <p>{description}</p>
          {view&&view!=='developmentTickets'&&<div className="ticket-tools">{links('개발-'+ticketId,[view])}</div>}
        </li>)}
    </ol>
  </section>;
}
