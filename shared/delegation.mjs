// 장기요양인정서 등 신청(수령) 대리인 위임장(별지 제34호 서식)에 적는 값과 규칙. 화면, 인쇄, 서버가 같이 쓴다.
// 대리인은 센터 직원이다. 저장하는 값에는 주민번호와 직원 생년월일을 담지 않는다.
import {residentBirthDate} from './care-application.mjs';

export const centerInfo=Object.freeze({rep:'신 수연',address:'광주광역시 광산구 수등로258번길10, 205호',phone:'062-952-8500'});
export const delegationScopes={certificate:'장기요양인정서',carePlanUse:'개인별장기요양이용계획서',welfareEquipment:'복지용구급여확인서'};
export const blankDelegation=()=>({staffId:'',staffName:'',reason:'',scopes:{certificate:true,carePlanUse:true,welfareEquipment:false},date:''});

const text=(value,max,label)=>{if(value===undefined||value===null)return '';if(typeof value!=='string'||value.length>max)throw Error(`위임장 ${label}을 확인해 주세요.`);return value.trim();};
/** 받은 값에서 위임장 칸만 골라 확인한다. 없으면 null. 틀리면 Error. */
export function normalizeDelegation(body){
 if(body===undefined||body===null)return null;
 if(typeof body!=='object'||Array.isArray(body))throw Error('위임장 내용을 확인해 주세요.');
 const date=text(body.date,10,'날짜');
 if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('위임장 날짜를 확인해 주세요.');
 const scopes=body.scopes&&typeof body.scopes==='object'?body.scopes:{};
 return {staffId:text(body.staffId,100,'직원'),staffName:text(body.staffName,100,'직원 이름'),reason:text(body.reason,200,'위임사유'),
  scopes:Object.fromEntries(Object.keys(delegationScopes).map(key=>[key,scopes[key]===true])),date};
}

/** 처음 열 때 값: 담당 직원, 오늘, 복지용구는 ④ 할 일이 해당 없음이 아니면 체크. */
export function defaultDelegation(person,staffList,today){
 const owner=staffList.find(staff=>staff.id===person.ownerId),value=blankDelegation();
 return {...value,staffId:owner?.id||'',staffName:owner?.name||'',scopes:{...value.scopes,welfareEquipment:!person.checklist?.welfareEquipment?.na},date:today};
}

const mobile=phone=>/^01\d/.test((phone||'').replace(/\D/g,''));
// 입력한 값을 종이에 찍힐 값으로 바꾼다. 수급자 칸은 고객 정보와 같은 값이다.
export function delegationPrint(person,delegation,staff,center){
 const phone=person.phone||'';
 return {
  recipient:{name:person.name||'',birthDate:residentBirthDate(person.residentRegistrationNumber),address:person.address||person.registeredAddress||'',phone:mobile(phone)?'':phone,mobile:mobile(phone)?phone:'',reason:delegation.reason||''},
  agent:{name:staff?.name||'',birthDate:staff?.birthDate||'',relation:'other',relationText:'장기요양기관 직원',address:center.address,phone:center.phone,mobile:''},
  scopes:{...delegation.scopes},date:delegation.date||''
 };
}
export function delegationMissing(print){
 const missing=[],need=(value,label)=>{if(!value)missing.push(label);},{recipient:r,agent:a}=print;
 need(r.name,'수급자 성명');need(r.birthDate,'수급자 생년월일');need(r.address,'수급자 주소');need(r.phone||r.mobile,'수급자 전화번호');need(r.reason,'위임사유');
 need(a.name,'대리인 성명');need(a.birthDate,'대리인 생년월일');
 need(Object.values(print.scopes).some(Boolean),'위임내용');need(print.date,'날짜');
 return missing;
}
