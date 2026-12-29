// 묶음 인쇄 PDF: 부(수급자용→센터용)마다 목차 표지 + 값을 찍은 서식을 이어 붙이고, 양면이면 빈 쪽을 넣는다.
// 브라우저(src/lib/bundle-print-pdf.ts)와 node 테스트가 같이 쓴다. 서식·로고는 load(경로)로, 글꼴은 바이트로 받는다.
import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {openForm} from '../src/lib/pdf-stamp.ts';
import {bundleTitles,bundleGroups,tocRows} from './new-recipient-steps.mjs';

export const FORM_DIR='templates/new-recipient/pdf/';
export const LOGO_PATH='brand/miso-logo.jpg';
const A4=[595.28,841.89];

/** plan에서 목차 줄을 만든다: 해당 없음(na)만 빼고 나머지(묶음에 안 들어가는 줄 포함)는 모두 목차에 남는다. */
export function planTocRows(plan,copy){
 const cells={};for(const x of plan.excluded)if(x.copy===copy&&x.reason==='na')cells[`bundle.${copy}.${x.id}`]={na:true};
 return tocRows({cells},copy);
}

/**
 * 양면 인쇄용 빈 쪽 자리. sections는 부마다 [표지 쪽 수, 서류별 쪽 수...]. 돌려주는 값은 빈 쪽을 넣은 뒤 최종 문서에서
 * 빈 쪽이 놓일 0부터 센 위치. copy: 각 부가 홀수 쪽에서 시작, item: 표지와 모든 서류가 홀수 쪽에서 시작. 마지막 뒤에는 넣지 않는다.
 */
export function padForDuplex(sections,mode){
 const out=[];if(mode==='none')return out;
 const units=mode==='item'?sections.flat().map(n=>[n]):sections;
 let at=0;
 units.forEach((unit,i)=>{at+=unit.reduce((a,b)=>a+b,0);if(i<units.length-1&&at%2===1){out.push(at);at++;}});
 return out;
}

const PURPLE=rgb(0x6f/255,0x5a/255,0x9f/255),GREY=rgb(.467,.467,.467),INK=rgb(.067,.067,.067),LINE=rgb(.2,.2,.2);

/** A4 세로 목차 표지 한 쪽(R8b-3a HTML 표지와 같은 내용·모양). 크기는 HTML의 cqw(쪽 너비의 1%)를 그대로 옮겼다. */
export function drawCover(doc,font,logo,{copy,rows,center,recipient,birth,grade}){
 const [W,H]=A4,page=doc.addPage(A4),u=W/100,L=9*u,R=91*u;
 const Y=y=>H-y;// y는 위에서 잰 pt
 const tw=(s,size)=>font.widthOfTextAtSize(s,size);
 const txt=(s,x,y,size,{color=INK,bold=false,spacing=0}={})=>{
  if(!s)return;const draw=dx=>{if(!spacing)return page.drawText(s,{x:x+dx,y:Y(y),size,font,color});let cx=x+dx;for(const ch of s){page.drawText(ch,{x:cx,y:Y(y),size,font,color});cx+=tw(ch,size)+spacing;}};
  draw(0);if(bold){draw(size*.03);}// 굵은 글꼴이 없어 살짝 비켜 두 번 찍는다.
 };
 const line=(x1,y1,x2,y2,thickness,color=LINE,dash)=>page.drawLine({start:{x:x1,y:Y(y1)},end:{x:x2,y:Y(y2)},thickness,color,dashArray:dash});
 // 머리: 로고 + 센터 이름, 오른쪽 위 부 이름 상자, 보라 밑줄
 const top=7*u,logoSize=11*u;
 if(logo){const s=Math.min(logoSize/logo.width,logoSize/logo.height),w=logo.width*s,h=logo.height*s;page.drawImage(logo,{x:L+(logoSize-w)/2,y:Y(top+(logoSize+h)/2),width:w,height:h});}
 txt(center,L+logoSize+2.5*u,top+logoSize/2+3.6*u*.36,3.6*u,{bold:true});
 const who=bundleTitles[copy],ws=2.6*u,bw=tw(who,ws)+4*u,bh=ws*1.5+.8*u,bx=R-bw,by=7.5*u;
 page.drawRectangle({x:bx,y:Y(by+bh),width:bw,height:bh,borderColor:PURPLE,borderWidth:.4*u*.6});
 txt(who,bx+2*u,by+bh/2+ws*.36,ws,{color:PURPLE,bold:true});
 const rule=top+logoSize+2.5*u;line(L,rule,R,rule,.5*u,PURPLE);
 // 제목
 const hs=6.4*u,title='수급자 파일 목차',sp=hs*.2,titleW=[...title].reduce((a,ch)=>a+tw(ch,hs)+sp,0)-sp;
 const titleTop=rule+5*u;txt(title,(W-titleW)/2,titleTop+hs*1.1,hs,{bold:true,spacing:sp});
 // 수급자 정보 표
 const fs=2.7*u,rh=fs*1.5+2*u,th=14*u,tableTop=titleTop+hs*1.5+3*u,mid=L+th+(R-L-2*th)/2;
 const cell=(x,y,w,head)=>{if(head)page.drawRectangle({x,y:Y(y+rh),width:w,height:rh,color:rgb(.94,.94,.94)});page.drawRectangle({x,y:Y(y+rh),width:w,height:rh,borderColor:LINE,borderWidth:.75});};
 const base=y=>y+rh/2+fs*.36;
 cell(L,tableTop,th,true);txt('수급자',L+(th-tw('수급자',fs))/2,base(tableTop),fs);
 if(grade){cell(L+th,tableTop,mid-L-th);cell(mid,tableTop,th,true);cell(mid+th,tableTop,R-mid-th);
  txt('등급',mid+(th-tw('등급',fs))/2,base(tableTop),fs);txt(grade,mid+th+1.8*u,base(tableTop),fs);}
 else cell(L+th,tableTop,R-L-th);
 txt(recipient,L+th+1.8*u,base(tableTop),fs,{bold:true});
 const row2=tableTop+rh;cell(L,row2,th,true);cell(L+th,row2,R-L-th);
 txt('생년월일',L+(th-tw('생년월일',fs))/2,base(row2),fs);txt(birth?birth.replaceAll('-','.'):'',L+th+1.8*u,base(row2),fs);
 // 목록: 쪽 아래(바닥글 위)까지 들어가지 않으면 줄 크기를 함께 줄인다.
 const listTop=row2+rh+3*u,footY=H-3*u,limit=footY-4*u;
 const groupsShown=rows.filter((r,i)=>i===0||r.group!==rows[i-1].group).length;
 const natural=groupsShown*(3*u*1.5+.8*u+2.3*u)+rows.length*(2.9*u*1.5+.6*u);
 const k=Math.min(1,(limit-listTop)/Math.max(natural,1));
 let y=listTop,last='';
 for(const r of rows){
  if(r.group!==last){last=r.group;const gs=3*u*k,gh=gs*1.5+.8*u*k;y+=1.8*u*k;
   page.drawRectangle({x:L,y:Y(y+gh),width:R-L,height:gh,color:rgb(.937,.918,.969)});page.drawRectangle({x:L,y:Y(y+gh),width:u,height:gh,color:PURPLE});
   txt(bundleGroups[copy][r.group],L+2.5*u,y+gh/2+gs*.36,gs,{bold:true});y+=gh+.5*u*k;}
  const s=2.9*u*k,h=s*1.5+.6*u*k,b=y+h/2+s*.36,no=String(r.no);
  txt(no,L+u+5*u-tw(no,s),b,s,{bold:true});txt(r.label,L+u+7*u,b,s);
  if(r.monthly){const m='매월 꽂을 자리',ms=2.1*u*k;txt(m,R-u-tw(m,ms),b,ms,{color:GREY});}
  y+=h;line(L,y,R,y,.2*u,rgb(.6,.6,.6),[1,1.2]);
 }
 const foot=`${who} · 해당 없음 줄은 뺀 목록입니다`,fz=2.2*u;txt(foot,(W-tw(foot,fz))/2,footY,fz,{color:GREY});
 return page;
}

/** 서식 하나에 값을 찍는다(값은 두 부가 같으므로 한 번만 찍어 부마다 복사한다). */
async function stampForm(bytes,font,form,values){
 const f=await openForm(bytes,font);
 for(const fd of form.fields){
  const page=f.pages[fd.page-1],v=values[fd.key]||'';
  if(fd.mark){if(v==='1')f.check(page,fd.at);}
  else (fd.lines===2?f.text2:f.text)(page,fd.key,v,fd.at[0],fd.at[1],fd.width,fd.size);
 }
 return {pdf:f.pdf,overflow:[...f.overflow]};
}

/**
 * 묶음 PDF를 만든다. 쪽이 있는 서류는 plan.copies[].items 중 forms에 PDF가 있는 것뿐이고, 표지는 해당 없음만 뺀 목차 전체를 싣는다.
 * 넣을 서류가 하나도 없으면 Error('empty').
 */
export async function buildBundlePdf({plan,values,forms,duplex='none',cover},load,font){
 const copies=plan.copies.map(c=>({copy:c.copy,rows:planTocRows(plan,c.copy),items:c.items.filter(i=>forms[i.id]?.pdf)})).filter(c=>c.items.length);
 if(!copies.length)throw Error('empty');
 const doc=await PDFDocument.create();doc.registerFontkit(fontkit);
 const coverFont=await doc.embedFont(font,{subset:false});
 let logo=null;try{logo=await doc.embedJpg(await load(LOGO_PATH));}catch{logo=null;}// 로고가 없어도 표지는 만든다.
 const stamped=new Map(),overflow=[];
 for(const id of new Set(copies.flatMap(c=>c.items.map(i=>i.id)))){
  const s=await stampForm(await load(FORM_DIR+forms[id].pdf),font,forms[id],values);
  for(const key of s.overflow)overflow.push({item:id,key});
  stamped.set(id,s.pdf);
 }
 const sections=copies.map(c=>[1,...c.items.map(i=>stamped.get(i.id).getPageCount())]);
 const blanks=new Set(padForDuplex(sections,duplex));
 // layout: 미리보기가 부·서류별로 쪽을 묶어 보이도록 각 단위의 시작 쪽(1부터)·쪽 수·뒤에 붙은 빈 쪽을 남긴다.
 const layout=[];let unit=null;
 const pad=()=>{if(blanks.has(doc.getPageCount())){doc.addPage(A4);if(unit)unit.blankAfter=true;}};
 for(const c of copies){
  const part={copy:c.copy,units:[]};layout.push(part);
  pad();unit={id:'cover',label:`${bundleTitles[c.copy]} 목차 표지`,start:doc.getPageCount()+1,pages:1,blankAfter:false};part.units.push(unit);
  drawCover(doc,coverFont,logo,{copy:c.copy,rows:c.rows,...cover});
  for(const item of c.items){
   pad();const src=stamped.get(item.id);
   unit={id:item.id,label:item.label,start:doc.getPageCount()+1,pages:src.getPageCount(),blankAfter:false};part.units.push(unit);
   for(const p of await doc.copyPages(src,src.getPageIndices()))doc.addPage(p);
  }
 }
 return {bytes:await doc.save(),overflow,pages:doc.getPageCount(),layout};
}
