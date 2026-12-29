import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {bundleItems} from '../shared/new-recipient-steps.mjs';
import type {Progress} from './ProspectSteps';
import printCss from './ProspectBundlePrint.css?inline';
import './ProspectBundlePrint.css';

export type BundleCover={name:string;birthDate:string;grade:string};
export const bundleTitles={r:'수급자용',c:'센터용'} as const;
// 목차 구분 머리는 사용자 샘플 문구 그대로(센터용은 띄어쓰기 없음).
export const bundleGroups={r:{plan:'이용계획서',provided:'수급자 제공 자료'},c:{plan:'이용계획서',provided:'수급자 제공자료'}} as const;
const titles=bundleTitles,groups=bundleGroups;
const dot=(ymd:string)=>ymd.replaceAll('-','.');

/** 목차 표지에 넣을 줄: 해당 없음은 빼고 1부터 다시 번호를 매긴다. 줄이 모두 빠진 구분 머리는 나오지 않는다. */
export function tocRows(progress:Progress,copy:'r'|'c'){
 return bundleItems.filter(b=>b.copy===copy&&!progress.cells[`bundle.${copy}.${b.id}`]?.na).map((b,i)=>({no:i+1,label:b.label,group:b.group,monthly:Boolean(b.monthly)}));
}

function Page({copy,rows,cover}:{copy:'r'|'c';rows:ReturnType<typeof tocRows>;cover:BundleCover}){
 let last='';
 return <section className="bundle-toc-page" aria-label={`${titles[copy]} 목차 표지`}>
  <div className="bundle-toc-inner">
   <div className="bundle-toc-logo"><img src={new URL('/brand/miso-logo.jpg',window.location.href).href} alt=""/><b>미소 노인재가복지센터</b></div>
   <div className="bundle-toc-who">{titles[copy]}</div>
   <h2>수급자 파일 목차</h2>
   <table className="bundle-toc-info"><tbody>
    <tr><th>수급자</th><td colSpan={cover.grade?1:3}><b>{cover.name}</b></td>{cover.grade&&<><th>등급</th><td>{cover.grade}</td></>}</tr>
    <tr><th>생년월일</th><td colSpan={3}>{cover.birthDate?dot(cover.birthDate):''}</td></tr>
   </tbody></table>
   <ol>{rows.flatMap(r=>{const out=[];if(r.group!==last){last=r.group;out.push(<li key={'g'+r.group} className="bundle-toc-group">{groups[copy][r.group]}</li>);}
    out.push(<li key={r.no}><i>{r.no}</i><span>{r.label}</span>{r.monthly&&<small>매월 꽂을 자리</small>}</li>);return out;})}</ol>
  </div>
  <div className="bundle-toc-foot">{titles[copy]} · 해당 없음 줄은 뺀 목록입니다</div>
 </section>;
}

/** 목차 표지 미리보기. [인쇄]는 A4 세로 두 쪽(수급자용·센터용)을 함께 인쇄한다. */
export default function ProspectBundlePrint({progress,cover,onClose}:{progress:Progress;cover:BundleCover;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),pages=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();},[]);
 const copies=(['r','c'] as const).map(copy=>({copy,rows:tocRows(progress,copy)})).filter(p=>p.rows.length>0);
 const print=()=>{
  if(!copies.length||!pages.current)return;
  const frame=document.createElement('iframe');frame.title='인쇄할 목차 표지';frame.style.cssText='position:fixed;width:1px;height:1px;left:-9999px;top:0;border:0';
  frame.srcdoc='<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>수급자 파일 목차</title><style>'+printCss+'</style></head><body class="bundle-toc-printing">'+pages.current.innerHTML+'</body></html>';
  frame.onload=()=>{frame.contentWindow?.focus();frame.contentWindow?.print();};document.body.append(frame);
  frame.contentWindow?.addEventListener('afterprint',()=>frame.remove(),{once:true});window.setTimeout(()=>frame.remove(),300000);
 };
 return createPortal(<dialog ref={dialog} className="bundle-toc-dialog" aria-label="목차 표지 인쇄 미리보기" onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}}>
  <header className="bundle-toc-bar"><b>목차 표지 인쇄 미리보기</b><span>A4 세로 · {copies.length}쪽 ({copies.map(p=>titles[p.copy]).join('·')||'없음'})</span>
   <button type="button" className="primary-button" disabled={!copies.length} onClick={print}>인쇄</button><button type="button" className="secondary-button" onClick={onClose}>닫기</button></header>
  <div className="bundle-toc-pages" ref={pages}>{copies.length?copies.map(p=><Page key={p.copy} copy={p.copy} rows={p.rows} cover={cover}/>):<p className="bundle-toc-empty" role="status">넣을 서류가 없습니다</p>}</div>
 </dialog>,document.body);
}
