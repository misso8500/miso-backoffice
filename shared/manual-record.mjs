// Vertical positions on the 800-unit preview of the 2025-12-12 visit-care form.
export const tasks=[
  ['개인위생',373],['몸 씻기',403],['식사',432],['체위 변경',462],
  ['이동',492],['화장실 이용',522],['가사 지원',691],['외출 등 개인활동',729]
];
export const times=[
  ['신체활동',543],['인지 자극',564],['일상생활 함께하기',585],
  ['인지 관리',614],['정서 지원',651],['가사·일상생활',759]
];
export const changes=[['신체',779],['식사',796],['인지',814]];
export const counts=[['대변 실수',831],['소변 실수',849]];

export function initialRecord(item,recipient,meta) {
  const actual=item.actual;
  const sameDay=actual?.end?.startsWith(item.date);
  return {
    birth:recipient.birth_date||'',grade:recipient.care_grade||'',
    institution:String(meta?.provider??''),code:String(meta?.code??''),
    worker:actual?.worker||'',start:actual?.start.slice(11,16)||'',
    end:sameDay?actual.end.slice(11,16):'',
    total:sameDay&&actual.minutes?String(actual.minutes):'',
    tasks:tasks.map(()=>false),times:times.map(()=>''),changes:changes.map(()=>''),counts:counts.map(()=>''),
    notes:['','']
  };
}

export function validateRecord(draft) {
  if(!draft||typeof draft!=='object')return '작성 내용을 확인해 주세요.';
  const text=(value,max)=>typeof value==='string'&&value.length<=max&&!/[\r\n]/.test(value);
  const number=(v,max)=>v===''||(typeof v==='string'&&/^\d{1,4}$/.test(v)&&Number(v)<=max);
  const list=(v,fields,check)=>Array.isArray(v)&&v.length===fields.length&&v.every(check);
  if(!text(draft.institution,40)||!text(draft.code,20)||!text(draft.worker,16)||!text(draft.grade,10)||
    !list(draft.notes,[1,2],v=>text(v,40)))return '기관 정보와 작성 내용을 확인해 주세요.';
  if(draft.birth && (!/^\d{4}-\d\d-\d\d$/.test(draft.birth)||!Number.isFinite(Date.parse(draft.birth))||
    new Date(draft.birth).toISOString().slice(0,10)!==draft.birth))return '생년월일을 확인해 주세요.';
  if(!text(draft.birth,10)||![draft.start,draft.end].every(t=>t===''||typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||
    (draft.start&&draft.end&&draft.start>=draft.end))return '같은 날짜 안에서 시작과 종료 시각을 확인해 주세요.';
  if(!number(draft.total,1440)||(draft.total!==''&&Number(draft.total)===0)||!list(draft.times,times,v=>number(v,1440))||
    !list(draft.tasks,tasks,v=>typeof v==='boolean')||!list(draft.counts,counts,v=>number(v,99))||
    !list(draft.changes,changes,v=>['','1','2','3'].includes(v)))return '제공 시간과 상태 입력값을 확인해 주세요.';
  if(draft.total&&draft.times.reduce((sum,t)=>sum+Number(t),0)>Number(draft.total))return '항목별 제공 시간이 총시간보다 깁니다.';
  return '';
}
