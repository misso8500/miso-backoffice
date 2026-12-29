import {useEffect,useRef,useState} from 'react';
import {holdReasons,reapplyMessage,type Hold,type HoldReason} from '../shared/new-recipient-steps.mjs';
import DateInput from './DateInput';

/** 보류 사유를 고르는 대화상자. */
export function HoldDialog({name,busy,onCancel,onSubmit}:{name:string;busy:boolean;onCancel:()=>void;onSubmit:(value:{reason:HoldReason;note:string;recontactDate:string})=>void}){
 const ref=useRef<HTMLDialogElement>(null),[reason,setReason]=useState<HoldReason|''>(''),[note,setNote]=useState(''),[date,setDate]=useState('');
 useEffect(()=>{const node=ref.current;if(node&&!node.open)node.showModal();return()=>{if(node?.open)node.close();};},[]);
 return <dialog ref={ref} className="prospect-hold-dialog" aria-label="보류" onCancel={e=>{e.preventDefault();onCancel();}}><form onSubmit={e=>{e.preventDefault();if(reason)onSubmit({reason,note:note.trim(),recontactDate:date});}}>
  <header><small>보류</small><h2>{name}</h2></header>
  <div className="prospect-hold-body"><div className="prospect-hold-reasons" role="radiogroup" aria-label="보류 사유">{(Object.entries(holdReasons) as [HoldReason,string][]).map(([key,label])=><label key={key}><input type="radio" name="prospect-hold-reason" value={key} checked={reason===key} onChange={()=>setReason(key)}/>{label}</label>)}</div>
   <label>메모<textarea rows={3} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="예: 등급외 판정"/></label>
   <label>다시 연락할 날 (선택)<DateInput value={date} onChange={e=>setDate(e.target.value)}/></label></div>
  <footer><button type="button" className="secondary-button" onClick={onCancel}>취소</button><button type="submit" className="primary-button" disabled={busy||!reason}>보류하기</button></footer>
 </form></dialog>;
}

/** 보류 중이면 서류철 대신 보이는 패널: 재신청 안내 문구와 결과. */
export function HoldPanel({name,hold,missing,busy,onResolve,onCopied}:{name:string;hold:Hold;missing:number;busy:boolean;onResolve:(action:'reapply'|'close',result:string)=>void;onCopied:(ok:boolean)=>void}){
 const [result,setResult]=useState(hold.result||''),message=reapplyMessage(hold.reason,name);
 return <section className="prospect-hold-panel" aria-label="보류">
  <div className="prospect-hold-banner"><b>보류 중 · {holdReasons[hold.reason]}</b>{hold.note&&` · ${hold.note}`}<br/>다시 연락할 날 {hold.recontactDate||'정하지 않음'} · 체크 상태는 보존됩니다 (남은 {missing}).</div>
  <h3>{name}님 재신청 안내</h3>
  <p className="prospect-phrase">{message}</p>
  <button type="button" className="secondary-button" onClick={()=>{navigator.clipboard.writeText(message).then(()=>onCopied(true),()=>onCopied(false));}}>문구 복사</button>
  <label>결과 한 줄<input maxLength={500} value={result} onChange={e=>setResult(e.target.value)} placeholder="예: 12/30 통화, 재신청 원함"/></label>
  <div className="prospect-hold-actions"><button type="button" className="primary-button" disabled={busy} onClick={()=>onResolve('reapply',result.trim())}>재신청 → ②</button><button type="button" className="danger-button" disabled={busy} onClick={()=>onResolve('close',result.trim())}>종결</button><span>재신청은 ②~⑦ 체크와 파일 연결을 비우고 이전 기록은 이력에 남깁니다.</span></div>
 </section>;
}
