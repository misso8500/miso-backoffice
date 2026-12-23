import {useContext,useEffect,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {MonthNavigation,type MonthTarget} from './lib/month-jump';
import {requestJson} from './storage';

import {nextAction,type Overview} from './lib/month-workflow';
type Props={month:string;version:number;saved:number;missing:number|null;showCalendar:(missing:boolean)=>void};
export default function MonthOverview({month,version,saved,missing,showCalendar}:Props) {
  const {go}=useContext(MonthNavigation);
  const [data,setData]=useState<Overview>();
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setData(undefined);setFailed(false);
    requestJson<Overview>('/api/work/month-overview?month='+month,{cache:'no-store'})
      .then(value=>{if(active)setData(value);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[month,version,retry]);
  const pending=failed?'조회 실패':'조회 중';
  const updated=data?.updated?new Date(data.updated).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'미등록';
  const count=(n?:number)=>n===undefined?pending:n+'건';
  const rfid=data&&!data.version?'미등록':undefined;
  const tagStatus=!data?pending:!saved?'달력 미등록':rfid??(!data.through?'기준 시각 설정':count(data.missing));
  const action=data&&nextAction(data,saved);
  function proceed(){
    if(!action)return;
    const {target}=action;
    if(target==='달력')showCalendar(false);
    else go?.({month,target});
  }
  function card(title:string,label:string,action:MonthTarget|(()=>void),attention=false) {
    return <button type="button" className={attention?'needs-attention':''}
      onClick={()=>typeof action==='function'?action():go?.({month,target:action})}>
      <span>{title}</span><ChevronRight size={16} aria-hidden/><strong>{label}</strong>
    </button>;
  }
  return <section className="month-overview" aria-label="월별 업무 현황">
    <h2>{Number(month.slice(5))}월 업무 현황</h2>
    {action&&data&&<section className="month-flow" aria-label="월간 업무 안내">
      <ol>{['달력 준비','RFID 등록','실적 대조','마감 점검'].map((label,i)=>
        <li key={label} aria-current={i===action.stage?'step':undefined}>{i+1} {label}</li>)}</ol>
      <article>
        <div><strong>다음 업무 · {action.label}</strong><p>{action.reason}</p></div>
        <button type="button" className="primary-button" onClick={proceed}>{action.label}</button>
      </article>
      {!!saved&&missing!==0&&<p>{missing===null?'달력 후보 목록을 확인하세요.':'달력 미등록 후보 '+missing+'명 중 일정이 있는 분만 추가하세요.'}</p>}
      {action.stage===3&&<p>등록된 자료 기준입니다. 달력과 전송 파일이 월 전체를 포함하는지 확인하세요.</p>}
    </section>}
    <div>
      {card('달력 등록',saved+'명',()=>showCalendar(false))}
      {card('달력 미등록 후보',missing===null?'목록 확인':missing+'명',()=>showCalendar(true),!!missing)}
      {card('RFID 최종 등록',data?updated:pending,'전송자료')}
      {card('월별 배정 미연결',rfid??count(data?.unlinked),rfid?'전송자료':'배정 미연결',!!data?.unlinked)}
      {card('태그 미전송 의심',tagStatus,!saved?()=>showCalendar(false):'미해결 전송 누락',!!data?.missing)}
      {card('수기 처리 중',count(data?.manual),'수기 처리 중',!!data?.manual)}
      {card('전체 확인 필요',count(data?.open),'확인 필요',!!data?.open)}
      {card('저장 급여대장 미반영',!data?pending:!data.provided?'실적 없음':data.payroll===null?'대장 확인':count(data.payroll),'저장 대장 미반영',!!data?.payroll)}
    </div>
    {failed?<p role="alert">업무 현황을 불러오지 못했습니다. <button type="button" onClick={()=>setRetry(n=>n+1)}>다시 조회</button></p>:
      <p>{data?.through&&'RFID 조회 범위 '+data.through.replace('T',' ')+'까지 · '}전체 확인 필요는 일정 대조의 미해결 건입니다. 배정과 급여는 수급자·요양보호사 조합별로 셉니다. 급여 미반영은 근로자 이름 기준입니다.</p>}
  </section>;
}
