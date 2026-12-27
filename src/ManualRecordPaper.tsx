import {tasks,times,counts,changes,type ManualRecord} from '../shared/manual-record.mjs';
import type {Comparison} from '../shared/calendar-comparison.mjs';
import type {ReactNode} from 'react';

// The source form is 595 x 841 pt. Coordinates below use a width of 800.
// Keep the other six days and both handwritten signature spaces empty.
export function ManualRecordPaper({item,draft}:{item:Pick<Comparison,'name'|'date'|'number'>;draft:ManualRecord}) {
  const marks:ReactNode[]=[];
  function write(x:number,y:number,value:string,width:number,size=12) {
    if(!value)return;
    const length=Array.from(value).reduce((n,c)=>n+(c.charCodeAt(0)>127?1:0.58)*size,0);
    marks.push(<text key={marks.length} x={x} y={y+size*0.34} fontSize={size} textAnchor="middle"
      textLength={length>width?width:undefined} lengthAdjust="spacingAndGlyphs">{value}</text>);
  }
  write(202,155,item.name,75);write(356,155,draft.birth,94);
  write(531,155,draft.grade,58);
  // Leave enough width for all 11 characters in the identifier.
  marks.push(<rect key="number-label" x="566" y="145" width="153" height="20" fill="white"/>);
  write(607,155,'장기요양인정번호',79,11);
  write(684,155,item.number,66,11);
  write(295,181,draft.institution,213);write(614,181,draft.code,190);
  write(197,206,item.date.slice(0,4),60);
  function date(y:number,x:number) {
    write(x-11,y,item.date.slice(5,7),17);
    write(x+11,y,item.date.slice(8),17);
  }
  date(206,378);
  write(369,227,draft.total,32);
  [draft.start,draft.end].forEach((time,i)=>{
    write(367,248+i*21,time.slice(0,2),17);
    write(389,248+i*21,time.slice(3),17);
  });
  tasks.forEach(([,y],i)=>{if(draft.tasks[i])marks.push(<path key={marks.length} d={`M372 ${y-1} l5 5 l8 -11`} stroke="black" fill="none" strokeWidth="2"/>)});
  times.forEach(([,y],i)=>write(369,y,draft.times[i],31));
  counts.forEach(([,y],i)=>write(369,y,draft.counts[i],31));
  changes.forEach(([,y],i)=>{
    const x=350+14*Number(draft.changes[i]);
    if(draft.changes[i])marks.push(<path key={marks.length} d={`M${x-6} ${y-2} l5 6 l7 -11`} stroke="black" fill="none" strokeWidth="2"/>);
  });
  draft.notes.forEach((note,i)=>{
    if(note){date(865+i*17,156);write(449,865+i*17,note,528);}
  });
  write(373,898,draft.worker,40,10);
  return <div className="manual-paper">
    <img src="/templates/visit-record-front.png" alt="방문요양 급여제공기록지 앞쪽"/>
    <svg viewBox="0 0 800 1131" style={{fontFamily:'sans-serif',fill:'#111'}}>{marks}</svg>
  </div>;
}

export async function printRecord(paper:HTMLDivElement|HTMLDivElement[],back:boolean) {
  const frame=document.createElement('iframe');
  frame.title='방문요양 급여제공기록지 인쇄';
  frame.style.cssText='position:fixed;width:1px;height:1px;left:-9999px;border:0';
  document.body.append(frame);
  const doc=frame.contentDocument!,win=frame.contentWindow!;
  doc.title='방문요양 급여제공기록지';
  const style=doc.createElement('style');
  style.textContent='@page{size:A4 portrait;margin:0}body{margin:0}.manual-paper{position:relative}img,.manual-paper{display:block;width:210mm;height:296.8mm}svg{position:absolute;inset:0;width:100%;height:100%}body>*+*{break-before:page}';
  doc.head.append(style);
  for(const front of Array.isArray(paper)?paper:[paper]){
    doc.body.append(front.cloneNode(true));
    if(back){
      const image=doc.createElement('img');
      image.src='/templates/visit-record-back.png';doc.body.append(image);
    }
  }
  const cleanup=()=>frame.remove();
  try{
    await Promise.all(Array.from(doc.images,image=>image.decode()));
    win.addEventListener('afterprint',cleanup,{once:true});
    window.setTimeout(cleanup,300000);
    win.focus();win.print();
  }catch{cleanup();throw Error('인쇄 양식을 열지 못했습니다. 다시 시도해 주세요.');}
}
