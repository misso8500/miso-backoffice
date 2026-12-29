import {residentBirthDate} from '../shared/care-application.mjs';
import {holdReasons,type HoldReason} from '../shared/new-recipient-steps.mjs';
import {progressSummary,type Progress} from './ProspectSteps';

export type CardPerson={id:string;name:string;residentRegistrationNumber:string;address:string;registeredAddress:string;contactName:string;contactRelation:string;contactPhone:string;receivedDate:string;stage:string;issuedAt?:string;hold?:{reason:HoldReason}|null;progress?:Progress;linkedRecipient?:{grade:string;number:string}|null};
const dot=(ymd:string)=>ymd.replaceAll('-','.');
function age(birth:string,today:string){const [y,m,d]=birth.split('-').map(Number),[ty,tm,td]=today.split('-').map(Number);return ty-y-((tm<m||(tm===m&&td<d))?1:0);}

/** 센터용 계약자 카드. 주민번호는 생년월일로만 쓰고 카드에 보이지 않는다. */
export default function ProspectCard({person,ownerName,today}:{person:CardPerson;ownerName:string;today:string}){
 const birth=residentBirthDate(person.residentRegistrationNumber||''),grade=person.linkedRecipient?.grade?[person.linkedRecipient.grade,person.linkedRecipient.number].filter(Boolean).join(' · '):'판정 전';
 const guardian=person.contactName||person.contactPhone?<>{person.contactName}{person.contactName&&person.contactRelation?`(${person.contactRelation})`:''} <span className="prospect-nowrap">{person.contactPhone}</span></>:'미등록';
 const held=person.stage==='deferred'&&person.hold,progress=person.progress,missing=progress?.missing.length??0;
 let strip={cls:'',title:'',count:''};
 if(person.stage==='contracted')strip={cls:'is-ok',title:'수급자 카드 발급 완료',count:person.issuedAt?dot(person.issuedAt):''};
 else if(person.stage==='lost')strip={cls:'is-hold',title:'닫힘 · 종결',count:''};
 else if(held)strip={cls:'is-hold',title:`보류 · ${holdReasons[person.hold!.reason]}`,count:''};
 else if(progress){const s=progressSummary(progress);strip=s.wait?{cls:'is-wait',title:s.title,count:s.count}:progress.complete?{cls:'is-ok',title:s.title,count:s.count}:{cls:'',title:s.title,count:`${s.count} (전체 ${missing})`};}
 return <div className="prospect-idcard" role="group" aria-label="센터용 계약자 카드">
  <div className="prospect-idcard-head"><span>미소노인재가복지센터 · 계약자 카드</span><i>No. {person.receivedDate.slice(0,4)}-{person.id.replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase()}</i></div>
  <div className="prospect-idcard-body"><div><div className="prospect-idcard-photo"><img src="/brand/miso-logo.jpg" alt="미소 노인재가복지센터 로고"/></div><small>미소 노인재가복지센터</small></div>
   <div><h3 className="prospect-idcard-name">{person.name}<small>님</small></h3>
    <dl><dt>생년월일</dt><dd>{birth?`${dot(birth)} (만 ${age(birth,today)}세)`:'미등록'}</dd><dt>주소</dt><dd>{person.address||person.registeredAddress||'미등록'}</dd><dt>장기요양</dt><dd>{grade}</dd><dt>보호자</dt><dd>{guardian}</dd><dt>담당</dt><dd>{ownerName}</dd></dl></div></div>
  <div className="prospect-idcard-issue">{person.issuedAt?`발급일 ${dot(person.issuedAt)}`:'발급 전'} · 센터장 <span className={`prospect-seal ${person.issuedAt?'':'is-blank'}`}>직인</span></div>
  <div className={`prospect-idcard-strip ${strip.cls}`}><span>{strip.title}</span><b>{strip.count}</b></div>
  {held&&<div className="prospect-stamp" aria-label="보류 도장">보류</div>}
 </div>;
}
