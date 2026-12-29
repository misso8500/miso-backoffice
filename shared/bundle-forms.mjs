// 묶음 인쇄 서식(PDF)에 찍을 칸 정의와 값, 어느 서류가 묶음에 들어가는지 정한다. 화면과 PDF 그리기가 같이 쓴다.
// 좌표는 924칸 그리드(pdf-stamp.ts와 같음)이고, 칸은 서식을 보고 채운다. 목록은 bundleItems의 id(부와 무관)를 키로 쓴다.
import {residentBirthDate} from './care-application.mjs';
import {bundleItems} from './new-recipient-steps.mjs';
import {centerInfo} from './delegation.mjs';

const F=(pdf,pages=null,fields=[],cover)=>({pdf,pages,fields,...(cover?{cover}:{})});
// 칸 하나: [쪽(1부터), 키, x, y(글자 바닥선), 너비, 글자 크기?, lines?]. lines:2면 안 들어갈 때 두 줄(pdf-stamp text2). 체크는 mark:true이고 at이 체크 표시 자리다.
const t=(page,key,x,y,width,size,lines)=>({page,key,at:[x,y],width,...(size?{size}:{}),...(lines?{lines}:{})});
const m=(page,key,x,y)=>({page,key,at:[x,y],width:0,mark:true});
const ymd=(page,pre,y,[yx,yw],[mx,mw],[dx,dw],size)=>[t(page,`${pre}.y`,yx,y,yw,size),t(page,`${pre}.m`,mx,y,mw,size),t(page,`${pre}.d`,dx,y,dw,size)];
const days=['mon','tue','wed','thu','fri','sat','sun'],rowLabels=['이용시간1','이용시간2'];
export const bundleForms={
 // 가로 5쪽. 1쪽 갑·을·병, 계약기간, 이용시간 표 / 4쪽 계약일, 개인정보 동의서. 서명·도장 칸과 미리 찍힌 방문요양 체크는 손대지 않는다.
 contract:F('contract.pdf',null,[
  t(1,'name',143,180,68),t(1,'grade',314,177,110,10),t(1,'number',314,193,110,10),
  t(1,'birth',143,214,104),t(1,'phone',314,214,110),t(1,'address',143,248,282,10,2),
  m(1,'reduction.general',154,280),m(1,'reduction.reduced',204,280),m(1,'reduction.basic',286,280),
  t(1,'center.rep',143,351,68),t(1,'centerPhone',314,351,110),t(1,'center.address',143,387,282,10,2),
  t(1,'guardian.name',143,423,68),t(1,'guardian.relation',314,423,110),
  t(1,'guardian.birth',143,456,104),t(1,'guardian.phone',314,456,110),t(1,'guardian.address',143,490,282,10,2),
  ...ymd(1,'period.start',85,[546,32],[595,21],[631,13],10),...ymd(1,'period.end',102,[546,32],[595,21],[631,13],10),
  ...[322,347].flatMap((y,i)=>days.map((d,j)=>t(1,`schedule.${i+1}.${d}`,522+j*39,y,36,9,2))),
  ...ymd(4,'date',245,[174,34],[225,15],[257,20]),
  t(4,'name',518,96,310),t(4,'address',518,114,310,10,2),
  ...ymd(4,'date',555,[590,36],[642,20],[677,15],10)]),
 // 22쪽 중 마지막 상호협력 동의서 쪽만.
 careGuide11:F('care-guide-11.pdf',null,[
  ...ymd(22,'date',1082,[372,56],[476,40],[564,40],12),
  t(22,'signer.name',208,1125,114,12),t(22,'caregiver',650,1125,120,12)]),
 needsAssessment:F('needs-assessment.pdf'),
 rfidConsent:F('rfid-consent.pdf',null,[
  t(1,'name',262,679,156,13),t(1,'birth',526,679,206,13),
  t(1,'signer.name',320,738,92,13),t(1,'signer.relation',612,738,125,13),
  ...ymd(1,'date',798,[290,62],[388,40],[466,34],13)])};

export const blankSchedule=()=>({rows:rowLabels.map(label=>({label,days:Object.fromEntries(days.map(d=>[d,'']))})),note:''});
/** 받은 값에서 이용시간 표만 골라 확인한다. 모르는 칸은 버리고 칸은 40자로 자른다. */
export function normalizeSchedule(x){
 const out=blankSchedule();if(!x||typeof x!=='object')return out;
 const cell=v=>typeof v==='string'?v.trim().slice(0,40):'';
 if(Array.isArray(x.rows))out.rows.forEach((row,i)=>{const src=x.rows[i];if(src&&typeof src==='object'&&src.days&&typeof src.days==='object')for(const d of days)row.days[d]=cell(src.days[d]);});
 out.note=typeof x.note==='string'?x.note.trim().slice(0,200):'';
 return out;
}

export const keyLabels={name:'수급자 성명',birth:'수급자 생년월일',address:'수급자 주소',phone:'수급자 연락처',grade:'장기요양 등급',number:'장기요양 인정번호','guardian.name':'보호자 성명','guardian.relation':'보호자 관계','guardian.phone':'보호자 연락처','guardian.address':'보호자 주소','guardian.birth':'보호자 생년월일','period.start.y':'계약 시작일','period.end.y':'계약 종료일',caregiver:'담당 요양보호사'};
const diffKeys=['name','birth','address','phone','guardian.name','guardian.relation','guardian.phone'];
const plain=v=>(v||'').replace(/\s/g,''),digits=v=>(v||'').replace(/\D/g,'');
const same=(key,a,b)=>/phone$|^phone$/.test(key)?digits(a)===digits(b):plain(a)===plain(b);
const str=v=>typeof v==='string'?v.trim():'';
const part=(date,i)=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(date||'');return m?(i===0?m[1]:String(Number(m[i+1]))):'';};
// 경감 구분은 일반 / 경감대상자 / 국민기초생활 수급권자 중 하나만. 모르는 값은 표시하지 않는다.
const reductionKind=v=>{const t=plain(v);return t==='일반'?'general':/기초/.test(t)?'basic':/경감/.test(t)?'reduced':'';};

/** 서식에 찍을 값. 연결 수급자 값이 우선, 없으면 고객 정보. 주민번호는 날짜만 남긴다. */
export function bundleValues(prospect,recipient,opts){
 const p=prospect||{},r=recipient||null,app=p.application||{},get=(c,s)=>r?str(r[c]??r[s]):'';
 const fromP={name:str(p.name),birth:residentBirthDate(p.residentRegistrationNumber),address:str(p.address)||str(p.registeredAddress),phone:str(p.phone)};
 const noGuardian=app.hasGuardian==='no';
 const gP=noGuardian?{}:{'guardian.name':str(p.contactName),'guardian.relation':str(p.contactRelation),'guardian.phone':str(p.contactPhone),'guardian.address':str(app.guardianAddress),'guardian.birth':residentBirthDate(p.contactResidentRegistrationNumber)};
 const fromR={name:get('name'),birth:get('birthDate','birth_date'),address:get('address'),phone:get('phone'),
  'guardian.name':noGuardian?'':get('representativeName','representative_name'),'guardian.relation':noGuardian?'':get('representativeRelation','representative_relation'),'guardian.phone':noGuardian?'':get('representativePhone','representative_phone')};
 const prospectSide={...fromP,...gP},values={},differs=[];
 for(const key of diffKeys.concat(['guardian.address','guardian.birth'])){
  const a=prospectSide[key]||'',b=fromR[key]||'';
  values[key]=b||a;
  if(b&&a&&diffKeys.includes(key)&&!same(key,a,b))differs.push({key,label:keyLabels[key],prospect:a,recipient:b});
 }
 const start=get('serviceStartDate','service_start_date'),end=get('serviceEndDate','service_end_date'),kind=reductionKind(get('reductionType','reduction_type'));
 Object.assign(values,{grade:get('careGrade','care_grade'),number:get('longTermCareNumber','long_term_care_number'),
  'reduction.general':kind==='general'?'1':'','reduction.reduced':kind==='reduced'?'1':'','reduction.basic':kind==='basic'?'1':'',
  'period.start.y':part(start,0),'period.start.m':part(start,1),'period.start.d':part(start,2),'period.end.y':part(end,0),'period.end.m':part(end,1),'period.end.d':part(end,2),
  'center.rep':centerInfo.rep,'center.address':centerInfo.address,
  'date.y':part(opts.date,0),'date.m':part(opts.date,1),'date.d':part(opts.date,2),centerPhone:opts.centerPhone||'',caregiver:opts.caregiver||''});
 // 서명하는 사람: 보호자가 있으면 보호자, 없으면 수급자 본인.
 values['signer.name']=values['guardian.name']||values.name;values['signer.relation']=values['guardian.name']?values['guardian.relation']:'본인';
 const sched=normalizeSchedule(opts.schedule);
 sched.rows.forEach((row,i)=>{for(const d of days)values[`schedule.${i+1}.${d}`]=row.days[d];});
 const blanks=Object.keys(keyLabels).filter(key=>!values[key]&&!(noGuardian&&key.startsWith('guardian.'))).map(key=>({key,label:keyLabels[key]}));
 // 맨 앞 값(이름 등)이 비는 경우도 blanks에 담는다. 경감 구분은 모르는 값이면 알린다.
 if(r&&!kind)blanks.push({key:'reduction.general',label:'경감 구분'});
 return {values,blanks,differs};
}

/** 묶음 목차(bundleItems) 순서대로 부마다 들어갈 서류와 빠지는 서류(이유 포함). available은 PDF가 있는 서식 id. */
export function bundlePlan(person,progress,available){
 const copies=[{copy:'r',items:[]},{copy:'c',items:[]}],excluded=[];
 for(const item of bundleItems){
  const reason=progress?.cells?.[`bundle.${item.copy}.${item.id}`]?.na?'na':item.monthly?'monthly':item.source==='drive'?'drive':item.source==='paper'?'paper':!bundleForms[item.id]||!available.has(item.id)?'no-pdf':'';
  if(reason)excluded.push({id:item.id,label:item.label,copy:item.copy,reason});
  else copies.find(c=>c.copy===item.copy).items.push({id:item.id,label:item.label,group:item.group});
 }
 return {copies,excluded};
}
