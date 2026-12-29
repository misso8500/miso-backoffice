import {useEffect,useRef,useState} from 'react';
import {Check,Hourglass,Paperclip,Printer,TriangleAlert} from 'lucide-react';
import {newRecipientSteps,newRecipientTasks,type NewRecipientProgress,type StepId,type Checklist,type NewRecipientTask} from '../shared/new-recipient-steps.mjs';
import DateInput from './DateInput';
import ProspectBundle from './ProspectBundle';
import type {BundleCover} from './ProspectBundlePrint';

export type Progress=NewRecipientProgress;
export type TaskField='done'|'filed'|'na'|'date';
const circled='①②③④⑤⑥⑦';
const workSteps=newRecipientSteps.filter(s=>!s.wait);
/** "⑤ 계약 준비"; 대기 단계는 번호 없이. */
export const stepLabel=(id:StepId)=>{const s=newRecipientSteps.find(row=>row.id===id)!,i=workSteps.indexOf(s);return i<0?s.label:`${circled[i]} ${s.label}`;};
export const stepMissing=(progress:Progress,step:StepId)=>progress.missing.filter(m=>newRecipientTasks.find(t=>t.id===m.taskId)?.step===step).length;
/** 목록 줄·카드 띠 요약: "⑤ 계약 준비 · 남은 3" / "판정 대기 12일째" / "대기 중". */
export function progressSummary(progress:Progress){
 const s=newRecipientSteps.find(row=>row.id===progress.step)!;
 if(s.wait)return {title:s.label,count:progress.waitDays!=null?`${progress.waitDays}일째`:'대기 중',text:progress.waitDays!=null?`${s.label} ${progress.waitDays}일째`:'대기 중',wait:true};
 if(progress.complete)return {title:'모든 단계 완료',count:'발급 가능',text:'모든 단계 완료',wait:false};
 const n=stepMissing(progress,progress.step);
 return {title:stepLabel(progress.step),count:`남은 ${n}`,text:`${stepLabel(progress.step)} · 남은 ${n}`,wait:false};
}
const isDoc=(t:NewRecipientTask)=>Boolean(t.file||t.filed);
const autoReason:Record<string,string>={contact:'고객 등록',fax:'팩스 보냄 기록',grade:'수급자 기초정보',plan:'계획서 작성됨',calendar:'달력 등록됨',assignee:'담당 직원 지정됨'};
const notes:Record<string,string>={fax:'R8b-1 신청서 · 팩스',agentId:'대리인이 있을 때만',notice:'포털 입력은 하지 않고 했음만',certificate:'대리 발급이면 위임장 필요',welfareEquipment:'복지용구를 쓰지 않으면 해당 없음',matching:'계약 담당 직원 지정'};

type Props={progress:Progress;checklist:Checklist;disabled:boolean;onTask:(taskId:string,field:TaskField,value:boolean|string)=>void;onPickFile:()=>void;documents?:{kind:string}[];cover?:BundleCover;onNavigate?:(view:string)=>void;onDelegation?:()=>void;onBundlePrint?:()=>void};
/** 계약자 카드 아래 서류철 탭(②~⑦)과 업무 서류 파일 카드·할 일 줄. */
export default function ProspectSteps({progress,checklist,disabled,onTask,onPickFile,documents=[],cover={name:'',birthDate:'',grade:''},onNavigate,onDelegation,onBundlePrint}:Props){
 const [tab,setTab]=useState<StepId>(progress.step==='call'?'application':progress.step);
 const tabs=useRef<HTMLDivElement>(null);
 // 켜진 탭이 가려지지 않게 가로 스크롤을 맞춘다.
 useEffect(()=>{const el=tabs.current?.querySelector<HTMLElement>('[aria-selected="true"],.is-open');if(el&&typeof el.scrollIntoView==='function')el.scrollIntoView({block:'nearest',inline:'nearest'});},[tab]);
 const missingOf=(id:string)=>progress.missing.filter(m=>m.taskId===id).map(m=>m.field);
 const waitState=(id:StepId)=>{const i=newRecipientSteps.findIndex(s=>s.id===id),cur=newRecipientSteps.findIndex(s=>s.id===progress.step);return progress.complete||cur>i?'done':cur===i?'cur':'fut';};
 const marker=(id:StepId)=>{const st=waitState(id),label=id==='gradeWait'?'판정 대기':'태그 대기';return <button type="button" key={id} className={`prospect-step-marker is-${st} ${tab===id?'is-open':''}`} aria-pressed={tab===id} onClick={()=>setTab(id)}><Hourglass size={12}/>{label}{st==='done'?' · 완료':st==='cur'?` · ${progress.waitDays!=null?progress.waitDays+'일째':'대기 중'}`:''}</button>;};
 const toggle=(t:NewRecipientTask,field:'done'|'filed',label:string)=>{
  const cell=progress.cells[t.id],on=field==='done'?Boolean(cell.done):Boolean(cell.filed),gap=missingOf(t.id).includes(field);
  if(field==='done'&&cell.done==='auto')return <span className="prospect-toggle is-locked" title={`자동 근거: ${autoReason[t.auto!]}`}><span className="prospect-box"><Check size={11}/></span>{label}<span className="prospect-auto">자동</span></span>;
  return <button type="button" className={`prospect-toggle ${on?'is-on':''} ${gap?'is-gap':''}`} aria-pressed={on} aria-label={`${t.label} ${label}`} disabled={disabled||(field==='filed'&&!cell.done)} onClick={()=>onTask(t.id,field,!on)}><span className="prospect-box">{on&&<Check size={11}/>}</span>{label}</button>;
 };
 const naButton=(t:NewRecipientTask)=>{const cell=progress.cells[t.id],own=Boolean(checklist?.[t.id]?.na);if(t.id==='contact'||cell.done==='auto')return null;if(cell.na&&!own)return <span className="prospect-na-note">자동 해당 없음</span>;return <button type="button" className="prospect-na-button" disabled={disabled} aria-label={`${t.label} ${own?'해당 없음 되돌리기':'해당 없음'}`} onClick={()=>onTask(t.id,'na',!own)}>{own?'해당 없음 되돌리기':'해당 없음'}</button>;};
 const state=(t:NewRecipientTask)=>progress.cells[t.id].na?'is-na':missingOf(t.id).length?'is-missing':'is-ok';
 const legacy=(t:NewRecipientTask)=>progress.cells[t.id].legacy&&<span className="prospect-legacy">이전 기록</span>;
 const doc=(t:NewRecipientTask)=>{const cell=progress.cells[t.id];return <article key={t.id} className={`prospect-doc ${state(t)}`} aria-label={t.label}>
  <h4>{t.label}</h4><p className="prospect-doc-sub">{notes[t.id]||''}{t.auto&&cell.done==='auto'?` 자동 근거: ${autoReason[t.auto]}`:''}{legacy(t)}</p><div className="prospect-doc-lines" aria-hidden="true"/>
  {cell.na?<p className="prospect-doc-sub">해당 없음 (이력에 남음)</p>:<div className="prospect-toggles">{toggle(t,'done','했음')}{t.filed&&toggle(t,'filed','철함')}</div>}
  {t.id==='certificate'&&onDelegation&&<div className="prospect-doc-actions"><button type="button" className="secondary-button" disabled={disabled} onClick={onDelegation}>위임장</button></div>}
  <div className="prospect-doc-drive">{cell.na?null:t.file?cell.file?<><span className="prospect-linked"><Paperclip size={12}/>연결됨</span><span className="prospect-auto">자동</span></>:<><span className="prospect-nofile"><TriangleAlert size={12}/>파일 없음</span><button type="button" className="prospect-pick" disabled={disabled} aria-label={`${t.label} 파일 고르기`} onClick={onPickFile}>파일 고르기</button></>:<span className="prospect-paper">디지털 파일 없음 (종이만)</span>}{naButton(t)}</div>
 </article>;};
 const row=(t:NewRecipientTask)=>{const cell=progress.cells[t.id];return <div key={t.id} className={`prospect-task ${state(t)}`}><div className="prospect-task-name"><strong>{t.label}</strong>{(t.date||notes[t.id])&&<small>{t.date?'판정 대기 일수의 시작일':notes[t.id]}</small>}{legacy(t)}</div>
  {cell.na?<span className="prospect-na-note">해당 없음</span>:t.date?<DateInput aria-label={t.label} disabled={disabled} value={checklist?.[t.id]?.date||''} onChange={e=>onTask(t.id,'date',e.target.value)}/>:toggle(t,'done','했음')}{naButton(t)}</div>;};
 const panel=()=>{
  const s=newRecipientSteps.find(row=>row.id===tab)!;
  if(s.wait){const st=waitState(tab),from=tab==='gradeWait'?'실사일':'RFID 태그 신청 체크한 날';return <><div className="prospect-panel-title"><h3><Hourglass size={15}/>{s.label}</h3></div><div className="prospect-waitbox">{st==='cur'?<><b>{progress.waitDays!=null?progress.waitDays+'일째':'대기 중'}</b>{from}부터 세는 대기 단계입니다. 내가 할 일은 없습니다.</>:st==='done'?<><b>완료</b>이 대기 단계는 끝났습니다.</>:<><b>아직 아님</b>앞 단계를 먼저 끝내면 대기가 시작됩니다.</>}</div></>;}
  if(tab==='bundle'){const m=stepMissing(progress,tab);return <><div className="prospect-panel-title"><h3>{stepLabel(tab)}</h3><span className="prospect-panel-tools"><span>{m?`남은 ${m}`:'이 단계는 모두 끝났습니다'}</span>{onBundlePrint&&<button type="button" className="primary-button" onClick={onBundlePrint}><Printer size={15}/>묶음 인쇄</button>}</span></div>
   <ProspectBundle progress={progress} checklist={checklist} documents={documents} disabled={disabled} cover={cover} onTask={onTask} onOpenTab={setTab} onNavigate={onNavigate}/></>;}
  const tasks=newRecipientTasks.filter(t=>t.step===tab),docs=tasks.filter(isDoc),rest=tasks.filter(t=>!isDoc(t)),m=stepMissing(progress,tab);
  return <><div className="prospect-panel-title"><h3>{stepLabel(tab)}</h3><span>{m?`남은 ${m}`:'이 단계는 모두 끝났습니다'}</span></div>
   {docs.length>0&&<div className="prospect-docs">{docs.map(doc)}</div>}
   {rest.length>0&&<div className={docs.length?'prospect-task-section':''}>{docs.length>0&&<h4>서류가 아닌 할 일</h4>}{rest.map(row)}</div>}</>;
 };
 const callDone=!stepMissing(progress,'call');
 return <section className="prospect-steps" aria-label="서류철">
  <div className="prospect-folder-scroll"><div ref={tabs} className="prospect-folder-tabs" role="tablist" aria-label="진행 단계 서류철">
   <span className={`prospect-step-marker ${callDone?'is-done':'is-cur'}`}>① 첫 전화{callDone?' · 완료':''}</span>
   {newRecipientSteps.filter(s=>s.id!=='call').map(s=>{if(s.wait)return marker(s.id);const m=stepMissing(progress,s.id);return <button type="button" role="tab" key={s.id} aria-selected={tab===s.id} className={`prospect-folder-tab ${m?'':'is-done'}`} onClick={()=>setTab(s.id)}>{stepLabel(s.id)}<span className={`prospect-badge ${m?'is-missing':'is-ok'}`}>{m?`남은 ${m}`:<Check size={11} aria-label="완료"/>}</span></button>;})}
  </div></div>
  <div className="prospect-folder-panel" role="tabpanel">{panel()}</div>
 </section>;
}
