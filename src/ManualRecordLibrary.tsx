import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {ManualRecord} from '../shared/manual-record.mjs';
import {ManualRecordPaper,printRecord} from './ManualRecordPaper';
import {requestJson} from './storage';
import './ManualRecordDialog.css';

type Revision={version:number;at:string;actor:string;draft:ManualRecord};
type Entry={key:string;visit:{date:string;name:string;number:string};blocked:string;versions:Revision[]};
const label='수기 기록지 묶음 출력과 이력';
const stamp=(at:string)=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const read=(month:string)=>requestJson<Entry[]>('/api/work/manual-record?month='+month,{cache:'no-store'});

export default function ManualRecordLibrary({month,disabled}:{month:string;disabled:boolean}) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="secondary-button" disabled={disabled} onClick={()=>setOpen(true)}>{label}</button>
    {open&&<Library month={month} close={()=>setOpen(false)}/>}
  </>;
}

function Library({month,close}:{month:string;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),printArea=useRef<HTMLDivElement>(null);
  const preview=useRef<HTMLDivElement>(null);
  const [records,setRecords]=useState<Entry[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [focus,setFocus]=useState<Entry>();
  const [index,setIndex]=useState(0);
  const [search,setSearch]=useState('');
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const [checked,setChecked]=useState(false),[back,setBack]=useState(true);
  useEffect(()=>{
    const node=dialog.current!;
    let active=true;
    node.showModal();
    read(month).then(list=>{if(active){setRecords(list);setFocus(list[0]);}})
      .catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;node.close();};
  },[month]);
  const visible=records.filter(({visit,versions})=>[visit.name,visit.date,visit.number.slice(-4),versions[0].draft.worker].some(s=>s.includes(search.trim())));
  const chosen=records.filter(r=>!r.blocked&&selected.includes(r.key));
  function choose(keys:string[]){setSelected(keys);setChecked(false);}
  async function print(){
    if(!checked||busy||!chosen.length)return;
    setBusy(true);setError('');
    try{
      const latest=await read(month);
      const byKey=new Map(latest.map(r=>[r.key,r]));
      if(chosen.some(r=>{
        const now=byKey.get(r.key);
        return !now||now.blocked||now.versions[0].version!==r.versions[0].version;
      })){
        setRecords(latest);setFocus(latest[0]);setIndex(0);choose([]);
        setError('선택한 초안이나 원본이 바뀌었습니다. 최신 목록에서 다시 확인해 주세요.');
        return;
      }
      const papers=Array.from(printArea.current!.querySelectorAll<HTMLDivElement>('.manual-paper'));
      if(papers.length!==chosen.length)throw Error('인쇄할 기록지를 다시 선택해 주세요.');
      await printRecord(papers,back);
    }catch(e){setError(e instanceof Error?e.message:'기록지 인쇄 준비에 실패했습니다.');}
    finally{setBusy(false);}
  }
  return createPortal(<dialog ref={dialog} className="manual-dialog manual-library" aria-label={label}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><h2>{month} · {label}</h2><button className="secondary-button" disabled={busy} onClick={close}>닫기</button></header>
    <div className="manual-body">
      <fieldset disabled={busy}>
        <input type="search" aria-label="기록지 검색" placeholder="날짜·수급자·요양보호사·번호 끝 4자리"
          value={search} onChange={e=>{setSearch(e.target.value);choose([]);}}/>
        <div className="library-actions">
          <button type="button" className="secondary-button" onClick={()=>choose(visible.filter(r=>!r.blocked).map(r=>r.key))}>검색 결과 선택</button>
          <button type="button" className="secondary-button" onClick={()=>choose([])}>선택 해제</button>
        </div>
        {!visible.length&&<p role="status">{busy?'조회 중…':error?'':'해당하는 저장 초안이 없습니다.'}</p>}
        {visible.map(r=>{
          const {visit,versions,blocked}=r,draft=versions[0].draft;
          return <div className="library-entry" key={r.key}>
            <label className="manual-check"><input type="checkbox" disabled={!!blocked} checked={selected.includes(r.key)}
              onChange={e=>choose(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/>
              {visit.date||'방문일 미상'} · {visit.name} {visit.number.slice(-4)} · {draft.worker||'요양보호사 미기재'}
            </label>
            <p>{draft.start||'—'} ~ {draft.end||'—'} · {draft.total||'—'}분 {blocked&&<strong> · {blocked} · 조회 전용</strong>}</p>
            <button className="secondary-button" aria-pressed={focus===r} onClick={()=>{setFocus(r);setIndex(0);preview.current?.scrollIntoView({block:'nearest'});}}>미리보기·이력 {versions.length}건</button>
          </div>;
        })}
      </fieldset>
      {focus&&<div className="manual-preview" ref={preview}>
        <label>저장 이력
          <select disabled={busy} value={index} onChange={e=>setIndex(Number(e.target.value))}>
            {focus.versions.map((v,i)=><option key={v.version} value={i}>{i?'이전':'최신'} v{v.version} · {stamp(v.at)} · {v.actor}</option>)}
          </select>
        </label>
        {(focus.blocked||index>0)&&<p><strong>조회 전용 · 이 버전은 출력되지 않습니다.</strong></p>}
        <ManualRecordPaper item={focus.visit} draft={focus.versions[index].draft}/>
      </div>}
    </div>
    <footer>
      {error&&<p role="alert">{error}</p>}
      <p>선택한 방문의 최신본만 날짜순으로 한 장씩 출력합니다. 빈칸과 서명은 출력 후 직접 작성하세요.</p>
      <label className="manual-check"><input type="checkbox" disabled={busy} checked={back} onChange={e=>setBack(e.target.checked)}/>뒤쪽 안내 포함</label>
      <label className="manual-check"><input type="checkbox" disabled={busy||!chosen.length} checked={checked} onChange={e=>setChecked(e.target.checked)}/>선택한 최신본을 확인했습니다</label>
      <button className="primary-button" disabled={busy||!checked||!chosen.length} onClick={()=>void print()}>선택 인쇄 {chosen.length}건 · {chosen.length*(back?2:1)}쪽</button>
    </footer>
    <div hidden ref={printArea}>{chosen.map(r=><ManualRecordPaper key={r.key} item={r.visit} draft={r.versions[0].draft}/>)}</div>
  </dialog>,document.body);
}
