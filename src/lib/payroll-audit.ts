import type {Claim} from '../../shared/claim-rows.mjs';
import type {HourRow,LedgerLine} from '../../shared/payroll-rules.mjs';
import type {EmploymentContract,Recipient} from '../types';
import {workerKeyOf} from './payroll.ts';

type Visit=Omit<Claim,'count'> & {flag:string};
export type AuditSource={visits:Visit[];claims:Claim[];version:number;updated?:string;pending:number;through:string;rfidVersion:number};
const compact=(s:string)=>s.replace(/\s/g,'');
type Day={date:string;visits:Visit[];claim?:Claim};
type Pair=Pick<Claim,'name'|'worker'|'number'> & {days:Map<string,Day>};

export function auditPayroll(source:AuditSource,rows:HourRow[],lines:LedgerLine[],contracts:EmploymentContract[],people:Recipient[]) {
  const pairs=new Map<string,Pair>();
  function day(record:Visit|Claim) {
    const {number,date}=record,name=compact(record.name),worker=compact(record.worker);
    const key=JSON.stringify([number,name,worker]);
    const pair:Pair=pairs.get(key)??{number,name,worker,days:new Map()};
    pairs.set(key,pair);
    const entry:Day=pair.days.get(date)??{date,visits:[]};
    pair.days.set(date,entry);
    return entry;
  }
  for(const v of source.visits)day(v).visits.push(v);
  for(const c of source.claims)day(c).claim=c;
  return [...pairs.values()].map(({number,name,worker,days})=>{
    const details=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(({date,visits,claim})=>{
      const minutes=visits.some(v=>!v.minutes)?null:visits.reduce((sum,v)=>sum+Number(v.minutes),0);
      const status=!source.version?'자료 없음':!claim?'청구 미대조':!visits.length?'제공 근거 확인':
        visits.length!==claim.count?'횟수 차이':minutes===null?'제공시간 확인':
        claim.minutes===null?'횟수 일치':minutes!==claim.minutes?'시간 차이':'일치';
      return {date,minutes,count:visits.length,claim,status,flags:[...new Set(visits.map(v=>v.flag).filter(Boolean))]};
    });
    const worked=details.filter(d=>d.count);
    const count=worked.reduce((sum,d)=>sum+d.count,0);
    const candidates=lines.filter(l=>compact(l.workerName)===worker);
    const agreements=contracts.filter(c=>!c.isDraft&&compact(c.workerName)===worker);
    const identities=new Set(worked.flatMap(d=>{
      const active=agreements.filter(c=>c.contractStartDate<=d.date&&(!c.contractEndDate||c.contractEndDate>=d.date));
      return active.length?active.map(c=>workerKeyOf(worker,c.workerBirthDate)):[''];
    }));
    const persons=people.filter(p=>p.longTermCareNumber?.replace(/[\s-]/g,'').toUpperCase()===number);
    const person=persons.length===1&&compact(persons[0].name)===name?persons[0]:null;
    const line=candidates[0];
    const matched=person&&line?rows.filter(r=>r.workerKey===line.workerKey&&r.recipientId===person.id):[];
    const hours=matched.reduce((sum,r)=>sum+(r.hours??0),0);
    const minutes=worked.reduce((sum,d)=>sum+(d.minutes??0),0);
    const payroll=!count?'제공 근거 확인':!line?'대장 미등재':identities.has('')?'계약기간 확인':candidates.length>1||identities.size>1?'동명이인 확인':
      !line.birth||!identities.has(workerKeyOf(worker,line.birth))?'근로자 확인':
      !(line.gross>0&&line.net>0)?'지급액 확인':!person?'수급자 확인':
      !matched.length?(!rows.length&&line.recipients.some(r=>compact(r)===name)?'대장 등재 · 상세 확인':'수급자별 근무 확인'):
      matched.some(r=>r.fixed)?'고정급 확인':matched.some(r=>!r.hours)?'근무시간 확인':
      worked.some(d=>!d.minutes)||Math.abs(hours*60-minutes)>=1?'근무시간 차이':
      matched.every(r=>r.visits!=null)&&matched.reduce((s,r)=>s+Number(r.visits),0)!==count?'방문횟수 차이':'대장 일치';
    const issues=[...new Set(details.map(d=>d.status).filter(s=>!['일치','횟수 일치'].includes(s)))];
    const claim=issues.join(' · ')||(details.some(d=>d.status==='횟수 일치')?'횟수 일치':'일치');
    return {name,number,worker,details,days:worked.length,count,hours,minutes:worked.some(d=>!d.minutes)?null:minutes,claim,payroll,
      check:!!issues.length||payroll!=='대장 일치'||details.some(d=>d.flags.length)};
  }).sort((a,b)=>Number(b.check)-Number(a.check)||a.days-b.days||a.worker.localeCompare(b.worker,'ko'));
}
