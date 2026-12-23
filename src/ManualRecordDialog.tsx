import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Comparison} from '../shared/calendar-comparison.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';
import {tasks,times,changes,counts,validateRecord,type ManualRecord} from '../shared/manual-record.mjs';
import {requestJson} from './storage';
import {ManualRecordPaper,printRecord} from './ManualRecordPaper';
import './ManualRecordDialog.css';

type Saved={version:number;draft:ManualRecord};
type Props={item:Comparison;version:number;onClose:()=>void};
export default function ManualRecordDialog({item,version,onClose}:Props) {
  const ref=useRef<HTMLDialogElement>(null),paper=useRef<HTMLDivElement>(null);
  const [saved,setSaved]=useState<Saved>(),[draft,setDraft]=useState<ManualRecord>();
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
  const [checked,setChecked]=useState(false),[back,setBack]=useState(true);
  const path='/api/work/manual-record?month='+item.date.slice(0,7);
  const signature=evidence(item);
  const linkedSource='https://www.law.go.kr/LSW/flDownload.do?bylClsCd=110202&flSeq=159225959';
  const dirty=JSON.stringify(saved?.draft)!==JSON.stringify(draft);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    let active=true;
    requestJson<Saved>(path,{method:'POST',body:JSON.stringify({version,signature})}).then(value=>{
      if(active){setSaved(value);setDraft(value.draft);}
    }).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;dialog.close();};
  },[path,version,signature]);
  useEffect(()=>{
    if(!dirty)return;
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue='';}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  function close(){
    if(!busy&&(!dirty||window.confirm('저장하지 않은 작성 내용을 닫을까요?')))onClose();
  }
  function update(patch:Partial<ManualRecord>){
    setDraft(old=>old&&({...old,...patch}));setChecked(false);setStatus('');setError('');
  }
  const invalid=draft?validateRecord(draft):'';
  async function submit(print:boolean) {
    if(!draft||!saved||invalid||busy||(print&&!checked))return;
    setBusy(true);setError('');setStatus('');
    try{
      const value=await requestJson<Saved>(path,{method:'PUT',body:JSON.stringify({version,signature,revision:saved.version,draft})});
      setSaved(value);setDraft(value.draft);setStatus('초안을 저장했습니다.');
      if(print&&paper.current)await printRecord(paper.current.querySelector<HTMLDivElement>('.manual-paper')!,back);
    }catch(e){setError(e instanceof Error?e.message:'초안 저장에 실패했습니다.');}
    finally{setBusy(false);}
  }
  function field(key:'institution'|'code'|'birth'|'grade'|'worker'|'start'|'end'|'total',label:string,type='text',max=20){
    return <label>{label}<input type={type} value={draft?.[key]??''} maxLength={max} min={type==='number'?1:undefined} max={type==='number'?1440:undefined} onChange={e=>update({[key]:e.target.value})}/></label>;
  }
  function list(key:'times'|'counts'|'notes',index:number,value:string) {
    if(draft)update({[key]:draft[key].map((v,i)=>index===i?value:v)});
  }
  return createPortal(<dialog className="manual-dialog" ref={ref} aria-label="수기 제공기록지 작성" onCancel={e=>{e.preventDefault();close();}}>
    <header><div><h2>수기 급여제공기록지</h2><strong>{item.date} · {item.name} · {item.number}</strong></div>
      <button className="secondary-button" disabled={busy} onClick={close}>닫기</button></header>
    {!draft&&!error&&<p role="status">기록지 준비 중…</p>}
    {draft&&<div className="manual-body">
      <fieldset disabled={busy}>
        <p>{saved?.version?'저장한 초안입니다. ':''}기본 정보와 전송 시각을 확인하세요. 미확인 항목은 비워 두고 출력 후 직접 작성할 수 있습니다.</p>
        {item.plan&&<p>계획 참고 · {item.plan.worker} {item.plan.start}~{item.plan.end}</p>}
        {item.actual&&<p>RFID · {item.actual.worker} {item.actual.start.slice(11)} ~ {item.actual.end?.slice(11)??'종료 없음'}</p>}
        <div className="manual-grid">
          {field('birth','생년월일','date')}{field('grade','장기요양등급','text',10)}
          {field('institution','기관명','text',40)}{field('code','기관기호')}
          {field('worker','실제 요양보호사','text',16)}{field('total','총시간(분)','number')}
          {field('start','실제 시작','time')}{field('end','실제 종료','time')}
        </div>
        <h3>실제 제공 항목</h3>
        <div className="manual-grid">{tasks.map(([label],i)=><label key={label} className="manual-check">
          <input type="checkbox" checked={draft.tasks[i]} onChange={e=>update({tasks:draft.tasks.map((v,j)=>i===j?e.target.checked:v)})}/>{label}
        </label>)}</div>
        <h3>지원 시간(분)</h3>
        <div className="manual-grid">{times.map(([label],i)=><label key={label}>{label}
          <input type="number" min={0} max={1440} value={draft.times[i]} onChange={e=>list('times',i,e.target.value)}/>
        </label>)}</div>
        <h3>변화 상태</h3>
        <div className="manual-grid">
          {changes.map(([label],i)=><label key={label}>{label} 기능<select value={draft.changes[i]} onChange={e=>update({changes:draft.changes.map((v,j)=>i===j?e.target.value:v)})}>
            <option value="">미기재</option><option value="1">호전</option><option value="2">유지</option><option value="3">악화</option>
          </select></label>)}
          {counts.map(([label],i)=><label key={label}>{label}(회)<input type="number" min={0} max={99} value={draft.counts[i]} onChange={e=>list('counts',i,e.target.value)}/></label>)}
        </div>
        {draft.notes.map((note,i)=><label key={i}>특이사항 {i+1}<input maxLength={40} value={note} onChange={e=>list('notes',i,e.target.value)}/></label>)}
      </fieldset>
      <div className="manual-preview" ref={paper}>
        <ManualRecordPaper item={item} draft={draft}/>
        <p>한 번의 방문을 첫 칸에 기재합니다. 서명은 출력 후 직접 받으세요.</p>
        <p><a href={linkedSource} target="_blank" rel="noreferrer">별지 제12호서식 원본 보기 · 2025. 12. 12. 개정</a></p>
      </div>
    </div>}
    <footer>
      {(error||invalid)&&<p role="alert">{error||invalid}</p>}
      {status&&<p role="status">{status}</p>}
      {draft&&<>
        <label className="manual-check"><input type="checkbox" checked={back} onChange={e=>setBack(e.target.checked)}/>뒤쪽 안내 포함</label>
        <label className="manual-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>출력할 내용을 확인했습니다</label>
        <button className="secondary-button" disabled={!!invalid||busy} onClick={()=>void submit(false)}>초안 저장</button>
        <button className="primary-button" disabled={!!invalid||busy||!checked} onClick={()=>void submit(true)}>저장 후 인쇄</button>
      </>}
    </footer>
  </dialog>,document.body);
}
