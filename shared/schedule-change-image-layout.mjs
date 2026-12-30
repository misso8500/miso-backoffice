// 카톡용 변경 일정표 이미지의 배치 계산(그리기 없음). 원본 포털 "서비스 일정표 (수급자)" 모양을 따른다.
// 달력은 모든 변경이 반영된 최종 일정이고, 이번 변경분(fresh)만 강조한다.
import {activeChanges,effectivePlan} from './schedule-changes.mjs';

const FIXED_HOLIDAYS={'01-01':'신정','03-01':'삼일절','05-05':'어린이날','06-06':'현충일','08-15':'광복절','10-03':'개천절','10-09':'한글날','12-25':'성탄절'};
const name=w=>typeof w==='string'?w:w?.name??'';
const span=v=>`${v.start}~${v.end}`;
const byTime=(a,b)=>a.createdAt.localeCompare(b.createdAt)||String(a.id).localeCompare(String(b.id));

// 사유는 사람이 적은 글이라 전화·인정번호가 섞일 수 있다. 단톡에 올라가므로 가린다.
export function maskPrivate(text) {
  return String(text??'').replace(/L[\s-]?\d{10}(?!\d)/gi,'***').replace(/(?<!\d)0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)/g,'***').replace(/(?<!\d)\d{10}(?!\d)/g,'***');
}

export function copayText(reductionType) {
  const t=String(reductionType??'').trim();
  return t==='일반'?'일반/15.0%':t==='기초'?'기초/0.0%':t;
}

// 이미지 창에 보이는 후보: 지금 살아 있는 변경 + 이미 보낸 변경을 되돌린 기록. sent는 보냄 기록에 있는지.
export function imageCandidates(changes,shares) {
  const sent=new Set((shares??[]).flatMap(s=>s.changeIds??[]));
  const live=activeChanges(changes);
  const reverts=changes.filter(c=>c.kind==='revert'&&sent.has(c.targetId));
  return [...live,...reverts].sort((a,b)=>a.date.localeCompare(b.date)||byTime(a,b)).map(c=>({...c,sent:sent.has(c.id)}));
}

function describe(c,changes) {
  if(c.kind==='revert') {
    const target=changes.find(x=>x.id===c.targetId);
    return target?'되돌림: '+describe(target,changes):'되돌림';
  }
  if(c.kind==='time')return `시간 ${span(c.before)} → ${span(c.after)}`;
  if(c.kind==='cancel')return `방문 ${span(c.before)} → 취소`;
  if(c.kind==='add')return `방문 추가 ${span(c.after)}${name(c.after.worker)?` (${name(c.after.worker)})`:''}`;
  if(c.kind==='substitute')return `요양보호사 ${name(c.before?.worker)||'원래 요양보호사'} → ${name(c.after?.worker)}`;
  return '';
}

const seg=(text,style='plain')=>({text,style});
const live=v=>v&&!v.cancelled;
const workerLine=(v,kind)=>{const w=name(v.worker);return `[${v.kind&&v.kind!=='방문'?v.kind:kind}${w?'/'+w:''}]`;};

// 기준판(b)과 현재판(n)의 같은 방문을 비교해 칸 줄을 만든다.
function pairLines(b,n,kind,highlight) {
  if(!highlight)return live(n)?[[seg(workerLine(n,kind))],[seg(span(n))]]:[];
  if(!live(b)&&!live(n))return [];
  if(!live(b))return [[seg(workerLine(n,kind),'new')],[seg(span(n),'new')]];
  if(!live(n))return [[seg(workerLine(b,kind),'struck')],[seg(span(b),'struck'),seg(' 취소','new')]];
  const out=[];
  const wb=workerLine(b,kind),wn=workerLine(n,kind);
  out.push(...(wb===wn?[[seg(wn)]]:[[seg(wb,'struck')],[seg(wn,'new')]]));
  out.push(...(span(b)===span(n)?[[seg(span(n))]]:[[seg(span(b),'struck')],[seg(span(n),'new')]]));
  return out;
}

// 두 판의 방문을 짝짓는다. 달력 방문은 같은 자리, 기록으로 더해진 방문은 처음 기록 id(origin)로.
function pairs(baseVisits,nowVisits,size) {
  const out=[];
  for(let i=0;i<size;i++)out.push([baseVisits[i],nowVisits[i]]);
  const extraB=baseVisits.slice(size),extraN=nowVisits.slice(size);
  for(const n of extraN)out.push([extraB.find(b=>b.origin===n.origin),n]);
  for(const b of extraB)if(!extraN.some(n=>n.origin===b.origin))out.push([b,undefined]);
  return out;
}

export function buildImageLayout({month,recipient,calendar,changes,fresh,holidays=[],printedAt}) {
  const freshSet=new Set(fresh);
  const picked=changes.filter(c=>freshSet.has(c.id));
  const now=effectivePlan(calendar,changes).visits;
  const before=effectivePlan(calendar,changes.filter(c=>!freshSet.has(c.id))).visits;
  const kinds=calendar.map(e=>e.kind).filter(Boolean);
  const kind=kinds.sort((a,b)=>kinds.filter(k=>k===b).length-kinds.filter(k=>k===a).length)[0]??'방문';
  const highlightDates=new Set(picked.map(c=>c.date));
  const byDate=new Map();
  for(const [b,n] of pairs(before,now,calendar.length)) {
    const date=(n??b).date;
    if(!byDate.has(date))byDate.set(date,[]);
    byDate.get(date).push([b,n]);
  }
  const reduction=String(recipient?.reductionType??'').trim();
  const [y,m]=month.split('-').map(Number);
  const first=new Date(Date.UTC(y,m-1,1)).getUTCDay(),days=new Date(Date.UTC(y,m,0)).getUTCDate();
  const flat=Array(first).fill(null);
  for(let d=1;d<=days;d++) {
    const date=`${month}-${String(d).padStart(2,'0')}`,dow=(first+d-1)%7,isHoliday=holidays.includes(date);
    const list=(byDate.get(date)??[]).sort((p,q)=>((p[1]??p[0]).start).localeCompare((q[1]??q[0]).start));
    // 이번 변경분이 있어도 실제로 달라진 방문이 없으면(이미 달력에 반영된 변경 등) 강조하지 않는다.
    const marked=highlightDates.has(date)?list.flatMap(([b,n])=>pairLines(b,n,kind,true)):[];
    const highlight=marked.some(line=>line.some(x=>x.style!=='plain'));
    flat.push({date,day:d,dow,highlight,tone:dow===0||isHoliday?'sun':dow===6?'sat':'',
      holiday:isHoliday?FIXED_HOLIDAYS[date.slice(5)]??'':'',label:`${d}${reduction?` (${reduction})`:''}`,
      lines:highlight?marked:list.flatMap(([b,n])=>pairLines(b,n,kind,false))});
  }
  while(flat.length%7)flat.push(null);
  const weeks=[];for(let i=0;i<flat.length;i+=7)weeks.push(flat.slice(i,i+7));
  const [date,clock]=String(printedAt??'').split('T');
  return {
    title:`${y} 년 ${m} 월`,
    printed:`출력일자:  ${date?.replace(/-/g,'. ')??''}  ${clock?.slice(0,5)??''} · 변경 반영`,
    header:[['수급자명',recipient?.name??''],['등급',recipient?.grade??''],['본인부담율(최종)',copayText(reduction)]],
    weeks,
    list:[...picked].sort((a,b)=>a.date.localeCompare(b.date)||byTime(a,b)).map(c=>({
      date:`${Number(c.date.slice(5,7))}/${Number(c.date.slice(8))}`,text:maskPrivate(describe(c,changes)),reason:c.kind==='revert'?'원래대로':maskPrivate(c.reason)})),
  };
}
