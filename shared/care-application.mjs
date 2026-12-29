// 장기요양신청서(별지 제1호의2서식)에 적는 값과 규칙. 화면, 인쇄, 서버가 같이 쓴다.
export const applicationChoices={
 kind:{new:'인정 신청',renewal:'갱신 신청',grade:'등급 변경',benefit:'급여종류·내용 변경'},
 hasGuardian:{yes:'있음',no:'없음'},
 agent:{guardian:'보호자',other:'다른 사람',none:'없음 (본인 신청)'},
 agentType:{family:'가족',relative:'친족',interested:'이해관계인'},
 mailTo:{self:'본인',guardian:'보호자'},
 mailAt:{registered:'주민등록지',actual:'실제 거주지',guardian:'보호자 주소지'},
 infectious:{yes:'예',no:'아니오'},
 mental:{yes:'예',no:'아니오'}
};
export const applicationTexts={reason:500,guardianAddress:500,agentName:100,agentAddress:500,agentPhone:60,agentRelation:100};
export const blankApplication=()=>({kind:'new',reason:'',hasGuardian:'yes',guardianAddress:'',agent:'guardian',agentName:'',agentResidentNumber:'',agentAddress:'',agentPhone:'',agentRelation:'',agentType:'family',mailTo:'self',mailAt:'registered',infectious:'',mental:'',date:''});
export const needsReason=kind=>kind==='grade'||kind==='benefit';
const complete=value=>/^\d{6}-\d{7}$/.test(value||'');

// 입력한 값을 종이에 찍힐 값으로 바꾼다.
export function applicationPrint(person,app){
 const guardianIsAgent=app.agent==='guardian',noAgent=app.agent==='none',showGuardian=app.hasGuardian==='yes'&&!guardianIsAgent;
 const agent=guardianIsAgent?{name:person.contactName,number:person.contactResidentRegistrationNumber,address:app.guardianAddress,phone:person.contactPhone,relation:person.contactRelation,type:app.agentType}
  :noAgent?{name:'',number:'',address:'',phone:'',relation:'',type:''}
  :{name:app.agentName,number:app.agentResidentNumber,address:app.agentAddress,phone:app.agentPhone,relation:app.agentRelation,type:app.agentType};
 const registered=person.registeredAddress||'';
 return {kind:app.kind,reason:needsReason(app.kind)?app.reason:'',name:person.name,number:person.residentRegistrationNumber,registered,
  // 실제 거주지는 주민등록지와 다를 때만 적는다.
  actual:person.address&&person.address!==registered?person.address:'',phone:person.phone,agent,hasGuardian:app.hasGuardian,
  // 보호자가 대리인과 같거나 없으면 ⑪~⑭를 비운다.
  guardian:showGuardian?{name:person.contactName,relation:person.contactRelation,address:app.guardianAddress,phone:person.contactPhone}:{name:'',relation:'',address:'',phone:''},
  mailTo:app.mailTo,mailAt:app.mailAt,infectious:app.infectious,mental:app.mental,date:app.date};
}
export function applicationMissing(person,app){
 const p=applicationPrint(person,app),missing=[],need=(value,label)=>{if(!value)missing.push(label);};
 need(p.kind,'신청 종류');need(p.name,'① 성명');need(complete(p.number),'② 주민등록번호');need(p.registered,'③ 주민등록지');need(person.address,'④ 실제 거주지');need(p.phone,'⑤ 전화번호');
 if(app.agent!=='none'){need(p.agent.name,'⑥ 대리인 성명');need(complete(p.agent.number),'⑦ 대리인 주민등록번호');need(p.agent.address,'⑧ 대리인 주소');need(p.agent.phone,'⑨ 대리인 전화번호');need(p.agent.type,'⑩ 대리인 유형');need(p.agent.relation,'⑩ 신청인과의 관계');}
 need(p.hasGuardian,'보호자 있음/없음');
 if(p.hasGuardian==='yes'&&app.agent!=='guardian'){need(p.guardian.name,'⑪ 보호자 성명');need(p.guardian.relation,'⑫ 보호자 관계');need(p.guardian.address,'⑬ 보호자 주소');need(p.guardian.phone,'⑭ 보호자 전화번호');}
 need(p.mailTo,'⑮ 우편물 받는 사람');need(p.mailAt,'⑯ 받는 곳');if(needsReason(p.kind))need(p.reason,'⑰ 변경 사유');
 need(p.infectious,'⑱ 전염성 질환');need(p.mental,'⑱ 정신 질환');need(p.date,'작성일');
 return missing;
}
export const applicationIdentity=app=>app.agent==='none'?'신청인 본인 신분증':app.agent==='guardian'?'대리인(보호자) 신분증':'대리인 신분증';

// 뒷자리 첫 숫자로 태어난 세기를 정한다. 실제 날짜가 아니면 빈 값.
export function residentBirthDate(value){
 const d=(value||'').replace(/\D/g,'');if(d.length!==13)return '';
 const century={1:19,2:19,5:19,6:19,3:20,4:20,7:20,8:20,9:18,0:18}[d[6]],text=`${century}${d.slice(0,2)}-${d.slice(2,4)}-${d.slice(4,6)}`,date=new Date(text+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===text?text:'';
}

// 신청서에서 수급자 기초정보로 넘기는 값
export const recipientFieldLabels={birthDate:'생년월일',phone:'전화번호',address:'주소',representativeName:'보호자 이름',representativeRelation:'보호자 관계',representativePhone:'보호자 전화번호'};
export const recipientFieldsFrom=person=>({birthDate:residentBirthDate(person.residentRegistrationNumber),phone:person.phone||'',address:person.address||person.registeredAddress||'',representativeName:person.contactName||'',representativeRelation:person.contactRelation||'',representativePhone:person.contactPhone||''});
const digits=value=>(value||'').replace(/\D/g,''),plain=value=>(value||'').replace(/\s/g,'');
// 같은 사람인지 볼 근거. 이름만 같으면 동명이인일 수 있어 strong이 아니다.
export function recipientMatch(person,recipient){
 const from=recipientFieldsFrom(person),reasons=[];
 const name=Boolean(plain(person.name))&&[recipient.name,recipient.operationalName].some(value=>plain(value)===plain(person.name));
 const birth=Boolean(from.birthDate)&&from.birthDate===recipient.birthDate,phones=[recipient.phone,recipient.representativePhone].map(digits).filter(value=>value.length>=9);
 const phone=[from.phone,from.representativePhone].map(digits).some(value=>value.length>=9&&phones.includes(value));
 if(name)reasons.push('이름 같음');if(birth)reasons.push('생년월일 같음');if(phone)reasons.push('전화번호 같음');
 const conflict=Boolean(from.birthDate&&recipient.birthDate&&!birth);if(name&&conflict)reasons.push('생년월일 다름');
 return {reasons,strong:name&&!conflict&&(birth||phone),matched:name||(birth&&phone)};
}
