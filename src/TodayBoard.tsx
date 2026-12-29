import {useEffect,useState} from 'react';
import {GridBoard} from './design/GridBoard';
import {StatusChip} from './design/StatusChip';
import {workToday} from './lib/work-tasks';
import {viewTitles,type ViewId} from './lib/navigation';
import {autoReason,dismissable,doneText,dutyKey,dutyLabel,type TodayData,type TodoItem} from './lib/today';
import {checkDuty,dismissMemo,loadToday} from './lib/today-api';
import './design/today-board.css';

const actionLabel=(t:TodoItem)=>t.kind==='rfid'?'RFID 확인':t.kind==='memo'?'포스트잇 정리':viewTitles[t.target]+' 열기';
const shortDate=(iso:string)=>iso.slice(5,10).replace('-','/');

/** 오늘 탭: 해야 할 것(급한 순)과 이번 달 진행표. */
export default function TodayBoard({navigate}:{navigate:(view:ViewId,ref?:string)=>void}){
  const [date,setDate]=useState(workToday);
  const [data,setData]=useState<TodayData|null>(null);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  const [closing,setClosing]=useState<{id:string;reason:string}|null>(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const timer=setInterval(()=>setDate(workToday()),30000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    loadToday(date,controller.signal).then(v=>{if(!controller.signal.aborted){setData(v);setError('');}})
      .catch(()=>{if(!controller.signal.aborted)setError('오늘 할 일을 불러오지 못했습니다.');});
    return ()=>controller.abort();
  },[date,version]);
  const month=date.slice(0,7);
  async function run(task:()=>Promise<unknown>,failure:string){
    if(busy)return;
    setBusy(true);
    try{await task();setVersion(v=>v+1);return true;}
    catch(e){setError(e instanceof Error&&e.message?e.message:failure);return false;}
    finally{setBusy(false);}
  }
  const duties=data?.duties??[];
  const byKey=new Map(duties.map(d=>[dutyKey(d),d]));
  return <section className="today-board" aria-label="오늘">
    {error&&<p className="today-board-error" role="alert">{error}</p>}
    <section aria-labelledby="today-todo-title">
      <h2 id="today-todo-title" className="today-board-heading">해야 할 것</h2>
      {!data?<p className="today-board-empty">{error?'':'조회 중'}</p>:!data.todo.length?<p className="today-board-empty">오늘 할 일이 없습니다.</p>:
        <ul className="today-board-todo">
          {data.todo.map(t=><li key={t.kind+':'+t.id} data-mine={t.mine||undefined}>
            <div className="today-board-line">
              <StatusChip tone={t.tone}/>
              <span className="today-board-title">{t.title}</span>
              {t.related&&<span className="today-board-related">{t.related}</span>}
              <span className="today-board-due">{t.due?shortDate(t.due):'기한 없음'}</span>
              <span className="today-board-actions">
                <button type="button" className="secondary-button" onClick={()=>navigate(t.target,t.kind==='prospect'?t.ref:undefined)}>{actionLabel(t)}</button>
                {dismissable(t,date)&&closing?.id!==t.id&&<button type="button" className="secondary-button" onClick={()=>setClosing({id:t.id,reason:''})}>사유 달고 닫기</button>}
              </span>
            </div>
            {closing?.id===t.id&&<form className="today-board-dismiss" onSubmit={async e=>{
              e.preventDefault();
              const reason=closing.reason.trim();
              if(!reason){setError('닫는 사유를 입력해 주세요.');return;}
              if(await run(()=>dismissMemo(t.id,reason),'닫지 못했습니다.'))setClosing(null);
            }}>
              <input aria-label={t.title+' 닫는 사유'} maxLength={200} autoFocus value={closing.reason} onChange={e=>setClosing({id:t.id,reason:e.target.value})}/>
              <button type="submit" className="primary-button" disabled={busy}>닫기</button>
              <button type="button" className="secondary-button" onClick={()=>setClosing(null)}>취소</button>
            </form>}
          </li>)}
        </ul>}
    </section>
    <section aria-labelledby="today-duty-title">
      <h2 id="today-duty-title" className="today-board-heading">이번 달 진행표</h2>
      {duties.length>0&&<GridBoard rows={duties.map(d=>({id:dutyKey(d),label:dutyLabel(d)}))}
        columns={[{id:'due',label:'기한'},{id:'done',label:'완료'}]}
        cell={(rowId,colId)=>{
          const d=byKey.get(rowId);
          if(!d)return null;
          if(colId==='due')return {tone:'pending',text:shortDate(d.due),disabled:true};
          const auto=d.source==='auto';
          return {tone:d.tone,text:doneText(d,date),disabled:auto,
            title:auto?(autoReason[d.id]??'자동 완료'):d.doneAt?'누르면 완료 체크를 풉니다.':'누르면 완료로 체크합니다.'};
        }}
        onCellClick={(rowId,colId)=>{
          const d=byKey.get(rowId);
          if(colId!=='done'||!d||d.source==='auto')return;
          void run(()=>checkDuty(d.month??month,d.id,d.ref,!d.doneAt),'체크를 저장하지 못했습니다.');
        }}/>}
    </section>
  </section>;
}
