import {useState} from 'react';
import {plainReasons as reasons,type ReviewCase} from '../shared/calendar-exceptions.mjs';

export type Decision={reason:string;note:string;done:boolean};
type Props={entry:ReviewCase;disabled:boolean;onSave:(value:Decision)=>void};

export default function CalendarException({entry,disabled,onSave}:Props) {
  const last=entry.history.at(-1);
  const [reason,setReason]=useState(last?.reason??'');
  const [note,setNote]=useState(last?.note??'');
  const editable=entry.open||entry.status==='예외 처리 완료';
  const invalid=disabled||!reason||(reason==='기타'&&!note.trim());
  return <>
    {last&&<p>최근 사유 · {last.reason} {last.note&&'— '+last.note}</p>}
    {editable&&<details className="exception-editor">
      <summary>{last?'처리 내용 수정':'예외 사유 기록'}</summary>
      <div className="transfer-line">
        <label>예외 사유<select aria-label="예외 사유" value={reason} disabled={disabled} onChange={e=>setReason(e.target.value)}>
          <option value="">사유 선택</option>
          {reasons.map(r=><option key={r}>{r}</option>)}
        </select></label>
        <label>메모 {reason==='기타'?'(필수)':'(선택)'}
          <input value={note} maxLength={500} disabled={disabled} onChange={e=>setNote(e.target.value)}/>
        </label>
      </div>
      <p>정정이 남아 있으면 처리 중으로 저장하세요. 예외 처리 완료는 청구나 수기 기록지 작성을 대신하지 않습니다.</p>
      <div className="transfer-line">
        <button type="button" className="secondary-button" disabled={invalid} onClick={()=>onSave({reason,note,done:false})}>
          {entry.status==='예외 처리 완료'?'다시 열기':'처리 중으로 저장'}
        </button>
        <button type="button" className="primary-button" disabled={invalid} onClick={()=>onSave({reason,note,done:true})}>
          {entry.status==='예외 처리 완료'?'완료 내용 저장':'예외 처리 완료'}
        </button>
      </div>
    </details>}
    {!!last&&<details>
      <summary>처리 이력 {entry.history.length}건</summary>
      {[...entry.history].reverse().map(event=><div className="review-entry" key={event.seq}>
        <small>{new Date(event.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · {event.actor} · 전송 {event.version}회차</small>
        <div>{event.done?'완료':'처리 중'} · {event.reason} {event.note}</div>
        <small>{event.item.flags.join(' · ')}　계획 {event.item.plan?event.item.plan.worker+' '+event.item.plan.start+'~'+event.item.plan.end:'없음'}　전송 {event.item.actual?event.item.actual.worker+' '+event.item.actual.start.slice(11)+'~'+(event.item.actual.end?.slice(11)??'종료 없음'):'없음'}</small>
      </div>)}
    </details>}
  </>;
}
