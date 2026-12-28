import {matchingGuidance} from './lib/matching-guidance';
import type {MatchingInfo} from '../shared/rfid-assignment.mjs';
import {unlinked} from '../shared/transfer-pairs.mjs';
import {useMonthTarget} from './lib/month-jump';
import {useEffect,useMemo,useState} from 'react';
import type {Transfer} from '../shared/rfid-import.mjs';
import type {Recipient,EmploymentContract} from './types';
import type {ServiceWorker,WorkerMatch} from './ServiceWorkerMatching';
import {matchTransfers,type Pair} from './lib/rfid-matching';
import {requestJson} from './storage';
import BasicsChips from './BasicsChips';
import {basicsMarkers} from '../shared/recipient-basics.mjs';
import './RfidMatches.css';

type Props={
  rosterVersion:number; month:string; recipients:Recipient[]; contracts:EmploymentContract[]; workers:ServiceWorker[];
  draft:Set<string>; assignments:Record<string,WorkerMatch[]>; disabled:boolean;
  onFill:(matches:Map<string,WorkerMatch[]>,version:number)=>void;
};
type Batch={matching?:MatchingInfo;version:number;rows:Transfer[]};

export default function RfidMatches(props:Props) {
  const {month,recipients,contracts,workers,draft,assignments,disabled,onFill}=props;
  const [batch,setBatch]=useState<Batch>();
  const [error,setError]=useState('');
  const [reverse,setReverse]=useState(false);
  const [query,setQuery]=useState('');
  const expand=useMonthTarget(month)==='배정 미연결';
  const [filter,setFilter]=useState(expand?'배정 미연결':'전체');
  const [choices,setChoices]=useState<Record<string,WorkerMatch['serviceType']>>({});
  useEffect(()=>{
    let active=true;setBatch(undefined);setError('');setChoices({});
    requestJson<Batch>('/api/work/rfid-imports?month='+month+'&matching=1',{cache:'no-store'})
      .then(result=>{if(active)setBatch(result);})
      .catch(e=>{if(active)setError(e instanceof Error?e.message:'전송내용을 불러오지 못했습니다.');});
    return ()=>{active=false;};
  },[month,props.rosterVersion]);
  const pairs=useMemo(()=>matchTransfers(batch?.rows??[],recipients,workers,contracts),[batch,recipients,workers,contracts]);
  if(error)return <p className="error-banner" role="alert">{error}</p>;
  if(!batch||(!batch.version&&!batch.matching?.history.length))return null;
  const decisions=new Map(batch.matching?.decisions.map(entry=>[entry.key,entry]));
  const history=batch.matching?.history??[];

  const rowHistory=new Map<string,{source:string;actor:string;at:string;before:string;after:string}[]>();
  for(const event of history)for(const change of event.changes) {
    const key=JSON.stringify([event.recipientId,change.workerId]);
    const rows=rowHistory.get(key)??[];
    rows.push({...change,source:event.source,actor:event.actor,at:event.at});
    rowHistory.set(key,rows);
  }
  const links=new Map<string,WorkerMatch[]>();
  const people=new Map(recipients.map(p=>[p.id,p]));
  const entries=pairs.map(pair=>{
    const {employee,recipientId:id,serviceType}=pair;
    const existing=id&&employee?assignments[id]?.find(w=>w.workerId===employee.id):undefined;
    const person=id?people.get(id):undefined;
    const decision=decisions.get(pair.key);
    const requiresChoice=!!decision?.reason&&!existing;
    const type=existing?.serviceType||choices[pair.key]||(!requiresChoice?serviceType:undefined);
    let state=pair.issue;
    if(!state&&existing&&id&&!draft.has(id)&&decision?.reason)state=decision.reason;
    if(!state && existing && serviceType && existing.serviceType!==serviceType)state='배정 구분 확인';
    if(!state && existing && id && draft.has(id))state='배정됨';
    if(!state && (!person?.enabled||person.servicePaused))state='수급자 상태 확인';
    if(!state && pair.incomplete===pair.visits.length)state='제공 기록 확인';
    if(!state && id && employee) {
      const current=links.get(id)??assignments[id];
      if(!current||(!existing && current.length>=30)||current.some(w=>!w.workerId))state='배정 확인';
      else if(!type)state='구분 선택';
      else {
        links.set(id,existing?current:[...current,{workerId:employee.id,workerName:employee.name,birthDate:employee.birthDate,serviceType:type}]);
        state='배정 가능';
      }
    }
    const review=!!decision?.reason||pair.incomplete>0||!['배정됨','배정 가능'].includes(state);
    const missing=!id||!draft.has(id)||unlinked(pair,assignments);
    const difference=pair.incomplete>0||pair.visits.some(v=>v.kind==='전송수정')||
      state==='배정 구분 확인'||['예정 제공자·구분 확인','배정 구분 확인','급여종류 확인'].includes(decision?.reason??'');
    const flags:Record<string,boolean>={
      '배정 미연결':missing,'전송 차이':difference,'직접 해제':decision?.reason==='직접 해제한 배정',
      '대체 후보':decision?.classification==='대체 후보','하루 근무':pair.days.length===1,
      '확인 필요':review,'자동 반영':!!decision?.automatic,
      '변경 후보':['대체 후보','교체 후보','복수 제공'].includes(decision?.classification??'')
    };
    const priority=missing?0:difference?1:review?2:3;
    return {pair,state,type,flags,priority,decision,editable:!existing&&(!serviceType||requiresChoice)&&['구분 선택','배정 가능'].includes(state)};
  });
  const quick=['배정 미연결','전송 차이','직접 해제','대체 후보','하루 근무'];
  const searched=entries.filter(({pair})=>[pair.name,pair.worker,pair.number.slice(-4)].some(label=>label.includes(query.trim())));
  const visible=searched.filter(({flags})=>filter==='전체'||flags[filter]);
  const title=(pair:Pair)=>reverse?pair.worker:pair.name;
  visible.sort((a,b)=>a.priority-b.priority||title(a.pair).localeCompare(title(b.pair),'ko'));
  return <details open={expand} className="rfid-pairs">
    <summary>RFID 자동 매칭 · {pairs.length}개 조합 · 미연결 {entries.filter(e=>e.flags['배정 미연결']).length}건 · 전송 차이 {entries.filter(e=>e.flags['전송 차이']).length}건 · 확인 필요 {entries.filter(e=>e.flags['확인 필요']).length+(batch.matching?.stale.length??0)}건</summary>
    {batch.version>0?<p>{month} 전송내용 {batch.version}회차의 사용 기록입니다. 종료 시각이나 총시간이 없는 건은 시간 합계에서 제외했습니다.</p>:<p>{month} 전송내용이 없습니다.</p>}
    {!!batch.matching?.stale.length&&<div className="service-notice">
      <strong>정정 후 배정 확인 {batch.matching.stale.length}건</strong>
      <p>자동 배정 후 해당 실적을 찾을 수 없습니다. 아래 월별 배정에서 유지 또는 해제를 결정하세요.</p>
      {batch.matching.stale.map((p,i)=><div key={i}>{p.name} · {p.worker}</div>)}
    </div>}
    {!!history.length&&<details className="assignment-history"><summary>월별 배정 변경 이력 {history.length}건</summary>
      {history.map((h,i)=><p key={i}><strong>{h.name} · {h.source}</strong> {h.before} → {h.after}
        <small> {new Date(h.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · {h.actor}</small></p>)}
    </details>}
    <p>전월과 이달의 근무일, 계약 종료일을 비교한 분류입니다. 대체·교체 후보는 확인용이며 기존 배정을 종료하지 않습니다.</p>
    <div className="rfid-pair-tools">
      <button type="button" aria-pressed={!reverse} onClick={()=>setReverse(false)}>수급자별</button>
      <button type="button" aria-pressed={reverse} onClick={()=>setReverse(true)}>요양보호사별</button>
      <input type="search" aria-label="RFID 매칭 검색" placeholder="수급자·요양보호사 검색" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="RFID 근무 필터" value={filter} onChange={e=>setFilter(e.target.value)}>
        {['전체',...quick,'확인 필요','자동 반영','변경 후보'].map(option=><option key={option}>{option}</option>)}
      </select>
    </div>
    <div className="rfid-pair-tools" role="group" aria-label="검색 결과 빠른 필터">
      {quick.map(label=><button key={label} type="button" aria-pressed={filter===label}
        onClick={()=>setFilter(filter===label?'전체':label)}>{label} {searched.filter(e=>e.flags[label]).length}건</button>)}
    </div>
    <div className="rfid-pair-list" key={JSON.stringify([filter,query,reverse])}>
      {!visible.length&&<p>해당 기록이 없습니다.</p>}
      {visible.map(({pair:p,state,type,editable,decision,flags})=>{
        const events=rowHistory.get(JSON.stringify([p.recipientId,p.employee?.id]));
        const reason=decision?.reason||p.issue||(p.incomplete?'제공 기록 확인':state);
        const {action,basis}=matchingGuidance(reason,decision?.classification);
        const recipient=p.name+' · '+p.number.slice(-4);
        const worker=p.worker+(p.employee?.birthDate?' ('+p.employee.birthDate.slice(0,4)+')':'');
        const person=p.recipientId?people.get(p.recipientId):undefined;
        return <div className="rfid-pair" key={p.key}>
          <div><strong>{reverse?worker:recipient}</strong> → {reverse?recipient:worker}
            {person&&<BasicsChips markers={basicsMarkers(person)}/>}
            {p.employee&&(!p.employee.contractStartDate||!p.employee.contractEndDate)&&<BasicsChips markers={['근로계약 기간 미등록']}/>}
            <small>{['배정 미연결','전송 차이','하루 근무'].filter(label=>flags[label]).join(' · ')}</small>
            {decision?.classification&&<div>{decision.classification}{decision.automatic?' · 자동 반영':''}</div>}
            {decision?.detail&&<small>{decision.detail}</small>}
            {decision?.reason&&decision.reason!==state&&<small>{decision.reason}</small>}
            {!!p.incomplete&&<small>시간 확인 {p.incomplete}건</small>}</div>
          <details><summary>{p.days.length}일 · {p.visits.length}회 · {p.minutes}분</summary>
            {p.visits.map((v,i)=><div key={i}>{v.start.slice(5)} ~ {v.end?.slice(5)??'종료 없음'} · {v.kind}</div>)}
          </details>
          <div>{editable?<select disabled={disabled} aria-label={recipient+' '+worker+' 서비스 구분'} value={type||''}
            onChange={e=>setChoices({...choices,[p.key]:e.target.value as WorkerMatch['serviceType']})}>
            <option value="">구분 선택</option><option value="방문">방문요양</option><option value="가족">가족요양</option>
          </select>:<>{type&&type+' · '}{state}</>}</div>
          <details className="matching-guidance">
            <summary>{decision?.reason||p.issue||p.incomplete?'확인 이유와 처리 방법':'배정 근거와 처리 방법'}</summary>
            {decision?.automatic&&<p>{decision.source??'RFID 자동 배정'}에 연결했습니다. 자동 배정 시에는 근무일별 확정 근무조건과 이용계약 기간, 전송 시간 정보를 확인하고 등록된 달력과 충돌하는 조합은 제외합니다.</p>}
            {basis&&<p>{basis}</p>}
            {action&&<p>{action}</p>}
            {editable&&decision?.reason&&<p>확인 후 직접 반영하려면 서비스 구분을 고르고 배정 채우기 후 선택·매칭 적용을 누르세요.</p>}
          </details>
          {!!events?.length&&<details className="matching-guidance pair-history">
            <summary>이 배정의 변경 이력 {events.length}건</summary>
            {events.map((event,i)=><p key={i}><strong>{event.source}</strong> {event.before} → {event.after}
              <br/>{new Date(event.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · {event.actor}</p>)}
          </details>}
        </div>;
      })}
    </div>
    <p>검색과 관계없이 배정 가능한 전체 조합을 추가합니다. 기존 배정은 유지되며, 아래에서 ‘선택·매칭 적용’을 눌러 저장합니다.</p>
    <button type="button" className="secondary-button" disabled={disabled||!links.size} onClick={()=>onFill(links,batch.version)}>RFID로 월별 배정 채우기 · 수급자 {links.size}명</button>
  </details>;
}
