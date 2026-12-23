import {useContext,useEffect,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {MonthNavigation,type MonthTarget} from './lib/month-jump';
import {requestJson} from './storage';

import {missingStatus,nextAction,type Overview} from './lib/month-workflow';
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
  const status=data&&missingStatus(data,saved);
  const action=data&&nextAction(data,saved);
  function navigate(target:MonthTarget|'달력') {
    if(target==='달력')showCalendar(false);
    else go?.({month,target});
  }
  function metric(title:string,label:string,target:MonthTarget|'달력'|(()=>void),attention=false) {
    return <button type="button" className={attention?'needs-attention':''}
      disabled={!data&&typeof target!=='function'}
      onClick={()=>typeof target==='function'?target():navigate(target)}>
      <span>{title}</span><strong>{label}</strong><ChevronRight size={16} aria-hidden/>
    </button>;
  }
  return <section className="month-overview" aria-label="월별 업무 현황">
    <header>
      <h2>{month.slice(0,4)}년 {Number(month.slice(5))}월 업무 현황</h2>
      {data?.through&&<span>RFID 조회 범위 {data.through.replace('T',' ')}까지</span>}
    </header>
    {action&&data&&<section className="month-flow" aria-label="월간 업무 안내">
      <article>
        <div><strong>다음 업무 · {['달력 준비','RFID 등록','실적 대조','마감 점검'][action.stage]}</strong>
          <p>{action.reason}</p>
          {action.stage===3&&<p>등록된 자료 기준입니다. 달력과 전송 파일이 월 전체를 포함하는지 확인하세요.</p>}
        </div>
        <button type="button" className="primary-button" onClick={()=>navigate(action.target)}>{action.target==='자료 범위 미확인'?'조회 범위 밖 일정 '+data.uncovered+'건 보기':action.label}</button>
      </article>
      {!!data.upcoming&&<p>예정·진행 중 {data.upcoming}건은 전송 누락에서 제외했습니다.</p>}
      {!!saved&&!!missing&&<p>달력 미등록 후보 {missing}명 중 일정이 있는 분만 추가하세요.</p>}
    </section>}
    <div className="month-metrics">
      {metric('태그 미전송 의심',status?.label??pending,status?.target??'확인 필요',!!data?.missing||!!data?.uncovered)}
      {metric('수기 처리 중',count(data?.manual),'수기 처리 중',!!data?.manual)}
      {metric('전체 확인 필요',count(data?.open),'확인 필요',!!data?.open)}
      {metric('월별 배정 미연결',rfid??count(data?.unlinked),rfid?'전송자료':'배정 미연결',!!data?.unlinked)}
      {metric('저장 급여대장 미반영',!data?pending:!data.provided?'실적 없음':data.payroll===null?'대장 확인':count(data.payroll),'저장 대장 미반영',!!data?.payroll)}
      {metric('RFID 최종 등록',data?updated:pending,'전송자료')}
      {metric('달력 등록',saved+'명',()=>showCalendar(false))}
      {metric('달력 미등록 후보',missing===null?'목록 확인':missing+'명',()=>showCalendar(true),!!missing)}
    </div>
    {failed?<p role="alert">업무 현황을 불러오지 못했습니다. <button type="button" onClick={()=>setRetry(n=>n+1)}>다시 조회</button></p>:
      <>
        <details>
          <summary>건수 집계 기준</summary>
          <p>전체 확인 필요는 일정 대조의 미해결 건입니다. 수기 처리 중과 전송 누락은 겹칠 수 있습니다. 조회 범위 밖 일정은 누락에 포함하지 않습니다. 배정과 급여는 수급자·요양보호사 조합별로 셉니다. 급여 미반영은 근로자 이름 기준입니다.</p>
        </details>
      </>}
  </section>;
}
