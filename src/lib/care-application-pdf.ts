import type {ApplicationPrint} from '../../shared/care-application.mjs';
import {formAssets,openForm,type Mark} from './pdf-stamp.ts';

const kindMarks:Record<string,Mark>={new:[85,92,1.3],renewal:[85,129,1.3],grade:[85,165,1.3],benefit:[90,201,1.3]};
const agentMarks:Record<string,Mark>={family:[266,744],relative:[354,744],interested:[441,744]};
const guardianMarks:Record<string,Mark>={yes:[291,917,1],no:[597,917,1]};
const mailToMarks:Record<string,Mark>={self:[270,109],guardian:[545,109]};
const mailAtMarks:Record<string,Mark>={registered:[270,178],actual:[445,178],guardian:[600,178]};
const yesNo=(y:number):Record<string,Mark>=>({yes:[429,y,.8],no:[511,y,.8]});

/** 빈 서식 위에 값을 찍는다. 최소 크기로도 칸을 넘는 항목은 overflow로 알린다. */
export async function fillCareApplication(print:ApplicationPrint,form:ArrayBuffer|Uint8Array,fontFile:ArrayBuffer|Uint8Array){
 const {pages:[first,second],text,check,save}=await openForm(form,fontFile);
 const {agent,guardian}=print;
 check(first,kindMarks[print.kind]);
 text(first,'① 성명',print.name,250,306,200);text(first,'② 주민등록번호',print.number,640,306,230);
 text(first,'③ 주민등록지',print.registered,150,378,720);text(first,'④ 실제 거주지',print.actual,150,445,720);text(first,'⑤ 전화번호',print.phone,150,512,720);
 text(first,'⑥ 대리인 성명',agent.name,250,548,200);text(first,'⑦ 대리인 주민등록번호',agent.number,640,548,230);
 text(first,'⑧ 대리인 주소',agent.address,150,620,720);text(first,'⑨ 대리인 전화번호',agent.phone,440,654,430);
 check(first,agentMarks[agent.type]);text(first,'⑩ 신청인과의 관계',agent.relation,674,748,68,9);
 check(first,guardianMarks[print.hasGuardian]);
 text(first,'⑪ 보호자 성명',guardian.name,250,988,200);text(first,'⑫ 보호자 관계',guardian.relation,650,988,220);
 text(first,'⑬ 보호자 주소',guardian.address,215,1039,655);text(first,'⑭ 보호자 전화번호',guardian.phone,440,1097,430);
 check(second,mailToMarks[print.mailTo]);check(second,mailAtMarks[print.mailAt]);text(second,'⑰ 변경 사유',print.reason,75,262,790);
 check(second,yesNo(312)[print.infectious]);check(second,yesNo(348)[print.mental]);
 if(print.date){const [year,month,day]=print.date.split('-');text(second,'작성일',year,675,507,40);text(second,'작성일',String(Number(month)),755,507,25);text(second,'작성일',String(Number(day)),825,507,20);}
 text(second,'① 성명',print.name,560,551,170);text(second,'⑥ 대리인 성명',agent.name,560,604,170);
 return save();
}

const assets=formAssets('/templates/care-application-form.pdf','신청서');
export async function buildCareApplication(print:ApplicationPrint){
 const [form,font]=await assets();return fillCareApplication(print,form,font);
}
