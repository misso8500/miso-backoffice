import {hasPlanWorker,normalizeName,normalizeNumber} from './service-calendar.mjs';
// 서비스관리자(사회복지사) 방문 RFID 점검: 관리자 방문은 그날 급여제공 달력의 근무 시간 안,
// 그 칸에 적힌 요양보호사 시간에 있어야 한다. 요양보호사 RFID와는 맞추지 않는다(사용자 결정).

// 롱텀 엑셀 칸: 시각 '2000.01.02\n\n10:34', 수급자명 '홍길동\n\n(5등급)', 총시간 '22분'.
export function cleanManagerCell(text,kind) {
  const value=String(text??'').trim();
  if(kind==='time'){
    const m=value.match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})\.?\s+(\d{1,2}):(\d{2})/);
    return m?`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')} ${m[4].padStart(2,'0')}:${m[5]}`:null;
  }
  if(kind==='name')return value.replace(/\(\s*[^)]*등급\s*\)/g,'').replace(/\s+/g,' ').trim();
  if(kind==='minutes'){const m=value.match(/^(\d+)\s*분?$/);return m?Number(m[1]):null;}
  return value.replace(/\s+/g,' ');
}

const validDate=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const text=v=>typeof v==='string'&&v.trim()&&v.length<=100;
const FIELDS=['manager','name','number','worker','service','minutes','date','start','end'];

// 서버가 저장 전에 다시 검사한다. 핸드폰번호 같은 다른 칸은 버린다.
export function normalizeManagerVisits(input,month) {
  if(!Array.isArray(input)||!input.length||input.length>2000)throw Error('관리자 방문은 1~2,000건까지 등록할 수 있습니다.');
  const rows=new Map();
  for(const [index,item] of input.entries()){
    const {manager,name,number,worker,service,minutes,date,start,end}=item??{};
    if(![manager,name,worker,service].every(text)||typeof number!=='string'||!/^L\d{10}$/.test(number)||
       !validDate(date)||!validTime(start)||!validTime(end)||end<=start||
       !(minutes===null||(Number.isInteger(minutes)&&minutes>=0&&minutes<=1440)))
      throw Error((index+2)+'행의 관리자·수급자·요양요원·인정번호·시간을 확인해 주세요.');
    if(date.slice(0,7)!==month)throw Error((index+2)+'행이 조회 월과 다릅니다. '+date.slice(0,7)+' 자료입니다.');
    const row={manager:manager.trim(),name:name.trim(),number,worker:worker.trim(),service:service.trim(),minutes,date,start,end};
    rows.set(JSON.stringify(FIELDS.map(k=>row[k])),row);
  }
  return [...rows.values()].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start)||a.name.localeCompare(b.name,'ko'));
}

// 방문 하나를 가리키는 키. 사유는 이 키에 붙는다.
export const managerVisitKey=v=>[normalizeNumber(v.number),v.date,v.start,v.end,normalizeName(v.worker)].join('|');

export const MANAGER_RESULT_LABEL={ok:'통과',outside:'달력 시간 밖',worker:'요양요원 다름',noCalendar:'그날 달력 없음'};

// people: 일정 변경을 합친 달력 [{name,careNumber,schedule}], reasons: Map(key → {reason,note})
export function judgeManagerVisits(visits,people,reasons) {
  const byNumber=new Map(),byName=new Map();
  for(const p of people){
    const n=normalizeNumber(p.careNumber);
    if(n&&!byNumber.has(n))byNumber.set(n,p);
    const nm=normalizeName(p.name);
    if(nm&&!byName.has(nm))byName.set(nm,p);
  }
  const visited=new Set();
  const out=visits.map(v=>{
    const p=byNumber.get(normalizeNumber(v.number))??byName.get(normalizeName(v.name));
    if(p)visited.add(p);
    const plans=(p?.schedule??[]).filter(s=>s.date===v.date).map(s=>({start:s.start,end:s.end,worker:s.worker}))
      .sort((a,b)=>a.start.localeCompare(b.start));
    const inside=plans.filter(s=>s.start<=v.start&&v.end<=s.end);
    const result=!plans.length?'noCalendar':!inside.length?'outside':inside.some(s=>hasPlanWorker(s.worker,v.worker))?'ok':'worker';
    const key=managerVisitKey(v);
    const saved=result==='ok'?null:reasons.get(key);
    return {key,...v,plans,result,mark:result==='ok'?null:saved?'reason':'open',reason:saved?.reason??'',note:saved?.note??''};
  });
  const rank=x=>x.mark==='open'?0:x.mark==='reason'?1:2;
  out.sort((a,b)=>rank(a)-rank(b)||(a.date+a.start).localeCompare(b.date+b.start)||a.name.localeCompare(b.name,'ko'));
  const missing=people.filter(p=>(p.schedule??[]).length&&!visited.has(p)).map(p=>({name:p.name,careNumber:p.careNumber||''}))
    .sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const counts={total:out.length,ok:out.filter(x=>!x.mark).length,open:out.filter(x=>x.mark==='open').length,reasoned:out.filter(x=>x.mark==='reason').length};
  return {visits:out,missing,counts};
}

export const MANAGER_REASONS=['롱텀에서 수정함','달력 수정함','기타'];

// 엑셀 표(문자열 2차원 배열)를 관리자 방문 행으로 바꾼다. 머리는 두 줄(둘째 줄이 시작/종료시간)이고 칸 이름의 줄바꿈·공백은 무시한다.
// 핸드폰번호·서명여부 칸은 읽지 않는다. 사용여부가 '사용'인 행만 남긴다.
export function managerRowsFromTable(table) {
  const head=(table[0]??[]).map((v,i)=>String(table[1]?.[i]||v||'').replace(/\s/g,''));
  const col=name=>head.indexOf(name);
  const need=['서비스관리자명','수급자명','인정번호','요양요원명','급여종류','총시간','시작시간','종료시간','사용여부'];
  if(!need.every(n=>col(n)>=0))throw Error('첫 두 줄에 서비스관리자명과 시작·종료시간이 있는 서비스관리자 RFID 전송내용을 선택해 주세요.');
  const rows=[];
  for(let i=2;i<table.length;i++){
    const r=table[i]??[];
    const get=n=>String(r[col(n)]??'');
    if(!r.some(v=>String(v??'').trim()))continue;
    if(get('사용여부').trim()!=='사용')continue;
    const start=cleanManagerCell(get('시작시간'),'time'),end=cleanManagerCell(get('종료시간'),'time');
    if(!start||!end)throw Error((i+1)+'행의 시작·종료시간을 확인해 주세요.');
    if(start.slice(0,10)!==end.slice(0,10))throw Error((i+1)+'행이 자정을 넘깁니다. 롱텀에서 확인해 주세요.');
    rows.push({manager:cleanManagerCell(get('서비스관리자명'),'text'),name:cleanManagerCell(get('수급자명'),'name'),
      number:cleanManagerCell(get('인정번호'),'text').toUpperCase(),worker:cleanManagerCell(get('요양요원명'),'text'),
      service:cleanManagerCell(get('급여종류'),'text'),minutes:cleanManagerCell(get('총시간'),'minutes'),
      date:start.slice(0,10),start:start.slice(11),end:end.slice(11)});
  }
  if(!rows.length)throw Error('사용 중인 관리자 방문 행이 없습니다.');
  return rows;
}
