// 묶음 인쇄 서식(PDF)에 찍을 칸 정의와 값, 어느 서류가 묶음에 들어가는지 정한다. 화면과 PDF 그리기가 같이 쓴다.
// 좌표는 924칸 그리드(pdf-stamp.ts와 같음)이고, 칸은 서식을 보고 채운다. 목록은 bundleItems의 id(부와 무관)를 키로 쓴다.
import {residentBirthDate} from './care-application.mjs';
import {bundleItems} from './new-recipient-steps.mjs';

const F=(pdf,pages=null,fields=[],cover)=>({pdf,pages,fields,...(cover?{cover}:{})});
export const bundleForms={
 contract:F('contract.pdf'),
 careGuide11:F('care-guide-11.pdf'),
 needsAssessment:F('needs-assessment.pdf'),
 rfidConsent:F('rfid-consent.pdf')};

const days=['mon','tue','wed','thu','fri','sat','sun'],rowLabels=['이용시간1','이용시간2'];
export const blankSchedule=()=>({rows:rowLabels.map(label=>({label,days:Object.fromEntries(days.map(d=>[d,'']))})),note:''});
/** 받은 값에서 이용시간 표만 골라 확인한다. 모르는 칸은 버리고 칸은 40자로 자른다. */
export function normalizeSchedule(x){
 const out=blankSchedule();if(!x||typeof x!=='object')return out;
 const cell=v=>typeof v==='string'?v.trim().slice(0,40):'';
 if(Array.isArray(x.rows))out.rows.forEach((row,i)=>{const src=x.rows[i];if(src&&typeof src==='object'&&src.days&&typeof src.days==='object')for(const d of days)row.days[d]=cell(src.days[d]);});
 out.note=typeof x.note==='string'?x.note.trim().slice(0,200):'';
 return out;
}

const keyLabels={name:'수급자 성명',birth:'수급자 생년월일',address:'수급자 주소',phone:'수급자 연락처',grade:'장기요양 등급',number:'장기요양 인정번호','guardian.name':'보호자 성명','guardian.relation':'보호자 관계','guardian.phone':'보호자 연락처','guardian.address':'보호자 주소','guardian.birth':'보호자 생년월일','period.start.y':'계약 시작일','period.end.y':'계약 종료일',caregiver:'담당 요양보호사'};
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
  'date.y':part(opts.date,0),'date.m':part(opts.date,1),'date.d':part(opts.date,2),centerPhone:opts.centerPhone||'',caregiver:opts.caregiver||''});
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
