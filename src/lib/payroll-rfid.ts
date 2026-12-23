import type {HourRow} from '../../shared/payroll-rules.mjs';
import type {EmploymentContract,Recipient} from '../types';
import {careLabel,workerKeyOf} from './payroll.ts';

type RecordItem={number:string;name:string;date:string;worker:string;minutes:number|null;care:string;service:string;flag:string};
export type HourEvidence={rfidVersion:number;through:string;records:RecordItem[]};
const compact=(s:string)=>s.normalize('NFC').replace(/\s/g,'');
export function proposeHours(month:string,source:HourEvidence,rows:HourRow[],contracts:EmploymentContract[],people:Recipient[]) {
  const groups=new Map<string,RecordItem[]>();
  for(const item of source.records) {
    const key=JSON.stringify([item.number,compact(item.name),compact(item.worker)]);
    const list=groups.get(key)??[];
    list.push(item);
    groups.set(key,list);
  }
  return [...groups].map(([key,items])=>{
    const {number,name,worker}=items[0];
    const persons=people.filter(p=>p.longTermCareNumber?.replace(/[\s-]/g,'').toUpperCase()===number);
    const person=persons.length===1&&compact(persons[0].name)===compact(name)?persons[0]:undefined;
    const staff=contracts.filter(c=>!c.isDraft&&compact(c.workerName)===compact(worker));
    const days=[...new Set(items.map(i=>i.date))].sort();
    const matches=days.map(day=>staff.filter(c=>c.contractStartDate&&c.contractStartDate<=day&&(!c.contractEndDate||day<=c.contractEndDate)));
    const contract=matches[0][0];
    const candidates=rows.filter(r=>!r.fixed&&r.recipientId===person?.id&&r.contractId===contract?.id);
    const row=candidates.length===1?candidates[0]:undefined;
    const minutes=items.reduce((total,i)=>total+(i.minutes??0),0);
    const hours=minutes/60,visits=items.length;
    const flags=[...new Set(items.map(i=>i.flag).filter(Boolean))];
    const reason=flags.length?flags.join(' · '):
      !source.rfidVersion||items.some(i=>!i.date.startsWith(month+'-')||!i.minutes||i.minutes<0)?'제공시간 확인':
      !person||person.isDraft?'수급자 확인':
      !contract?.workerBirthDate||matches.some(list=>list.length!==1||list[0].id!==contract.id)?'동명이인·계약기간 확인':
      !row?'시급 행·서비스 배정 확인':
      !row.terms||row.workerKey!==workerKeyOf(worker,contract.workerBirthDate)?'계약 연결 확인':
      !['방문','가족'].includes(careLabel(row.care))||items.some(i=>!['방문요양','가족요양'].includes(i.service)||
        (i.care&&careLabel(i.care)!==careLabel(row.care))||
        (i.service==='가족요양'&&careLabel(row.care)!=='가족'))?'급여 구분 확인':
      minutes%30!==0||hours>744?'30분 단위·상한 확인':'';
    const status=reason?'확인 필요':row?.hours===hours&&row.visits===visits?'일치':
      (row?.hours!=null&&row.hours!==hours)||(row?.visits!=null&&row.visits!==visits)?'기존 값 차이':'빈칸';
    return {key,name,worker,number,days,row,reason,status,minutes,hours,visits,items};
  });
}
