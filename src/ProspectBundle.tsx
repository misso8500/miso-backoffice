import {useEffect,useState} from 'react';
import {Check,Paperclip,TriangleAlert} from 'lucide-react';
import {bundleItems,type BundleItem,type StepId,type Checklist} from '../shared/new-recipient-steps.mjs';
import type {Progress,TaskField} from './ProspectSteps';
import ProspectBundlePrint,{bundleTitles,bundleGroups,type BundleCover} from './ProspectBundlePrint';

export type {BundleItem};
export type BundleCopy='r'|'c';
export const bundleTaskId=(b:BundleItem)=>`bundle.${b.copy}.${b.id}`;
const paperNotes:Record<string,string>={emergencyContact:'디자인 파일',recordCopy:'롱텀케어에서 출력'};
const serviceLabels:Record<string,string>={recipientServices:'달력 화면',copay:'본인부담금'};
// drive 줄의 파일이 없을 때 그 파일을 챙기는 탭.
const kindStep:Record<string,StepId>={certificate:'grade',carePlanUse:'grade',welfareEquipment:'grade',contract:'contract',assessment:'contract',servicePlan:'contract'};
const kindStepLabel:Record<string,string>={grade:'④ 판정',contract:'⑤ 계약 준비'};

// 서식 파일이 실제로 있는지 한 번만 확인한다. 개발 서버는 없는 파일에 index.html(200)을 주므로 HTML 응답도 없음으로 본다.
const templateState=new Map<string,Promise<boolean>>();
/** file은 templates/new-recipient/ 아래 경로(예: 'pdf/contract.pdf'). */
export function templateExists(file:string){
 let found=templateState.get(file);
 if(!found){found=fetch(`/templates/new-recipient/${file}`,{method:'HEAD'}).then(r=>r.ok&&!(r.headers.get('content-type')||'').includes('text/html'),()=>{templateState.delete(file);return false;});templateState.set(file,found);}
 return found;
}
function useMissingTemplates(){
 const [missing,setMissing]=useState<Set<string>>(new Set());
 useEffect(()=>{let live=true;const files=[...new Set(bundleItems.map(b=>b.template).filter((f):f is string=>Boolean(f)))];
  void Promise.all(files.map(async f=>[f,await templateExists(f)] as const)).then(rows=>{if(live)setMissing(new Set(rows.filter(([,ok])=>!ok).map(([f])=>f)));});
  return ()=>{live=false;};},[]);
 return missing;
}

type Props={progress:Progress;checklist:Checklist;documents:{kind:string}[];disabled:boolean;cover:BundleCover;onTask:(taskId:string,field:TaskField,value:boolean|string)=>void;onOpenTab:(step:StepId)=>void;onNavigate?:(view:string)=>void};
/** ⑥ 파일 묶음: 수급자용·센터용 두 묶음의 목차 줄. 체크는 "넣음" 하나다. */
export default function ProspectBundle({progress,checklist,documents,disabled,cover,onTask,onOpenTab,onNavigate}:Props){
 const missingTemplates=useMissingTemplates(),[printing,setPrinting]=useState(false);
 const linked=new Set(documents.map(d=>d.kind));
 const drive=(b:BundleItem)=>{if(!b.kind||!kindStep[b.kind])return null;if(linked.has(b.kind))return <span className="prospect-linked"><Paperclip size={12}/>연결됨</span>;
  const step=kindStep[b.kind];return <button type="button" className="prospect-bundle-goto" onClick={()=>onOpenTab(step)}><TriangleAlert size={12}/>파일 없음 → {kindStepLabel[step]}</button>;};
 const action=(b:BundleItem)=>{
  if(b.source==='hwp'){if(missingTemplates.has(b.template!))return <button type="button" className="prospect-bundle-link" disabled>서식 준비 중</button>;
   return <a className="prospect-bundle-link" href={`/templates/new-recipient/${b.template}`} download={b.templateName} title={b.templateName} aria-label={`${bundleTitles[b.copy]} ${b.label} 서식 받기`}>서식 받기</a>;}
  if(b.source==='service')return <button type="button" className="prospect-bundle-link" disabled={!onNavigate} onClick={()=>onNavigate?.(b.view!)}>{serviceLabels[b.view!]||'화면 열기'}</button>;
  if(b.source==='paper')return <span className="prospect-bundle-paper">종이{paperNotes[b.id]?` · ${paperNotes[b.id]}`:''}</span>;
  return null;
 };
 const row=(b:BundleItem,no:number)=>{
  const id=bundleTaskId(b),cell=progress.cells[id],own=Boolean(checklist?.[id]?.na),on=Boolean(cell?.done),name=`${bundleTitles[b.copy]} ${b.label}`;
  const main=action(b),status=drive(b),sub=main&&status?status:null;
  return <div key={id} className={`prospect-bundle-row ${cell?.na?'is-na':b.monthly?'is-monthly':''}`} role="listitem" aria-label={name}>
   <span className="prospect-bundle-no">{no}</span>
   <div className="prospect-bundle-name"><b>{b.label}</b>{b.monthly&&<span className="prospect-bundle-tag">매월 · 꽂을 자리</span>}{cell?.legacy&&<span className="prospect-legacy">이전 기록</span>}</div>
   {cell?.na?<div className="prospect-bundle-src is-na">해당 없음</div>:<div className="prospect-bundle-src">{main||status}</div>}
   {!cell?.na&&<button type="button" className={`prospect-bundle-check ${on?'is-on':''}`} aria-pressed={on} aria-label={`${name} 넣음`} disabled={disabled||Boolean(cell?.legacy)} onClick={()=>onTask(id,'done',!on)}><span className="prospect-box">{on&&<Check size={10}/>}</span>넣음</button>}
   <div className="prospect-bundle-sub">{cell?.na?null:sub}</div>
   <button type="button" className="prospect-na-button prospect-bundle-na" disabled={disabled} aria-label={`${name} ${own?'해당 없음 되돌리기':'해당 없음'}`} onClick={()=>onTask(id,'na',!own)}>{own?'되돌리기':'해당 없음'}</button>
  </div>;
 };
 const binder=(copy:BundleCopy)=>{
  const items=bundleItems.filter(b=>b.copy===copy),n=progress.bundle?.[copy]?.missing??0;let last='';
  return <section className="prospect-binder" aria-label={`${bundleTitles[copy]} 파일 묶음`}>
   <div className="prospect-binder-head"><h4>{bundleTitles[copy]}</h4><span className={`prospect-binder-count ${n?'':'is-done'}`}>{n?`남은 ${n}`:<><Check size={11}/>완료</>}</span><button type="button" className="secondary-button" onClick={()=>setPrinting(true)}>목차 표지 인쇄</button></div>
   <div className="prospect-binder-sheet" role="list">{items.flatMap((b,i)=>{const out=[];if(b.group!==last){last=b.group;out.push(<div key={'g'+b.group} className="prospect-bundle-group" role="presentation">{bundleGroups[copy][b.group]}</div>);}out.push(row(b,i+1));return out;})}</div>
  </section>;
 };
 return <>
  <div className="prospect-bundles">{binder('r')}{binder('c')}</div>
  <p className="prospect-bundle-note">[묶음 인쇄] 한 번으로 수급자용 → 센터용 PDF 한 묶음을 만들어 인쇄합니다. 체크는 “이 부에 넣음” 하나입니다. 드라이브 연결은 ④·⑤에서 챙기고 여기서는 상태만 보입니다. 매월 줄은 남은 칸에 세지 않고, 체크하면 넣음으로만 표시됩니다.</p>
  {printing&&<ProspectBundlePrint progress={progress} cover={cover} onClose={()=>setPrinting(false)}/>}
 </>;
}
