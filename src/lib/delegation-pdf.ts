import type {DelegationPrint} from '../../shared/delegation.mjs';
import {formAssets,openForm,type Mark} from './pdf-stamp.ts';

// 별지 제34호 서식(개정 2025.4.30.) 한 쪽. 좌표는 924칸 그리드에서 잰 값이다.
const relationMarks:Record<string,Mark>={family:[383,519],interested:[494,519],other:[652,519]};
const scopeMarks:Record<string,Mark>={certificate:[262,679],carePlanUse:[262,704],welfareEquipment:[262,729]};
const LEFT=312,RIGHT=625,WIDE=505,HALF=225,SHORT=190;

/** 빈 위임장 위에 값을 찍는다. 서명란은 비운다. 최소 크기로도 칸을 넘는 항목은 overflow로 알린다. */
export async function fillDelegationPdf(print:DelegationPrint,form:ArrayBuffer|Uint8Array,fontFile:ArrayBuffer|Uint8Array){
 const {pages:[page],text,check,save}=await openForm(form,fontFile),{recipient:r,agent:a}=print;
 text(page,'수급자 성명',r.name,LEFT,266,HALF);text(page,'수급자 생년월일',r.birthDate,RIGHT,266,SHORT);
 text(page,'수급자 주소',r.address,LEFT,312,WIDE);
 text(page,'수급자 전화번호',r.phone,LEFT,359,HALF);text(page,'수급자 휴대전화번호',r.mobile,RIGHT+27,359,SHORT-27);
 text(page,'위임사유',r.reason,LEFT,406,WIDE);
 text(page,'대리인 성명',a.name,LEFT,465,HALF);text(page,'대리인 생년월일',a.birthDate,RIGHT,465,SHORT);
 check(page,relationMarks[a.relation]);if(a.relation==='other')text(page,'대리인 관계',a.relationText,718,524,92,9);
 text(page,'대리인 주소',a.address,LEFT,557,WIDE);
 text(page,'대리인 전화번호',a.phone,LEFT,603,HALF);text(page,'대리인 휴대전화번호',a.mobile,RIGHT+27,603,SHORT-27);
 for(const [key,on]of Object.entries(print.scopes))if(on)check(page,scopeMarks[key]);
 if(print.date){const [year,month,day]=print.date.split('-');text(page,'날짜',year,610,862,45);text(page,'날짜',String(Number(month)),692,862,22);text(page,'날짜',String(Number(day)),747,862,22);}
 return save();
}

const assets=formAssets('/templates/delegation-form.pdf','위임장');
/** 브라우저에서 서식을 받아 채운다(처음 한 번만 받는다). */
export async function buildDelegation(print:DelegationPrint){
 const [form,font]=await assets();return fillDelegationPdf(print,form,font);
}
