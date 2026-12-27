import {validBasicDate} from '../../shared/recipient-basic-info.mjs';
import {renewalDate} from '../../shared/recipient-validity.mjs';
import {getRecipientStatus} from '../../shared/recipient-directory.mjs';
import type {DocColumn,PersonDocs,RosterRow} from './staff-year-roster';

export type RecipientFiles={
  id:string;name:string;label:string;enabled:boolean;draft:boolean;
  state:'등록 기준'|'폴더 미연결'|'원본 확인'|'조회 실패';
  periods:{id:string|null;startDate:string;endDate:string}[];
  pages:{kind:string;periodId:string;missing:boolean}[];
};
export type Status='누락'|'만료'|'만료 임박'|'확인 필요'|'정상'|'참고';
export type Check={title:string;status:Status;detail:string;periodId?:string|null;column?:DocColumn};

function periodCheck(title:string,dates:{start:string;end:string}[],today:string,recognition=false):Check {
  const current=dates.filter(d=>d.start<=today&&today<=d.end);
  const past=dates.filter(d=>d.end<today).sort((a,b)=>b.end.localeCompare(a.end));
  const future=dates.filter(d=>d.start>today).sort((a,b)=>a.start.localeCompare(b.start));
  if(current.length>1)return {title,status:'확인 필요',detail:'유효기간 중복'};
  if(!current.length){
    const next=future.length?' · 다음 시작 '+future[0].start:'';
    return past.length?{title,status:'만료',detail:past[0].end+next}:
      {title,status:'확인 필요',detail:future.length?'시작 전 '+future[0].start:'기간 미등록'};
  }
  const {start,end}=current[0];
  const status=getRecipientStatus({serviceStartDate:start,serviceEndDate:end},new Date(today+'T12:00:00'));
  const near=recognition?today>=(renewalDate(end)??end):['급여갱신필요','계약종료예정'].includes(status);
  return {title,status:near?'만료 임박':'정상',
    detail:end+(future.length?' · 다음 시작 '+future[0].start:'')};
}
export function recipientChecks(row:RecipientFiles,today:string):Check[] {
  const periods=row.periods.filter(p=>validBasicDate(p.startDate)&&validBasicDate(p.endDate)&&p.startDate<=p.endDate);
  const active=periods.filter(p=>p.startDate<=today&&today<=p.endDate);
  const checks:Check[]=[periodCheck('인정기간',periods.map(p=>({start:p.startDate,end:p.endDate})),today,true)];
  const latest=periods.filter(p=>p.endDate<today).sort((a,b)=>b.endDate.localeCompare(a.endDate))[0];
  const next=periods.filter(p=>p.startDate>today).sort((a,b)=>a.startDate.localeCompare(b.startDate))[0];
  checks[0].periodId=active.length>1?null:(active[0]??latest??next)?.id??null;
  if(row.state==='폴더 미연결'||row.state==='조회 실패'){
    checks.push({title:'수급자 서류',status:'확인 필요',detail:row.state});
    return checks;
  }
  for(const [kind,title] of [['identity','신분증'],['recognition','장기요양인정서'],['plan','개인별장기요양이용계획서'],['equipment','복지용구확인서']]){
    if(kind!=='identity'&&active.length!==1)continue;
    const pages=row.pages.filter(p=>p.kind===kind&&(kind==='identity'||p.periodId===active[0].id));
    const missing=pages.filter(p=>p.missing).length;
    const status=missing?'누락':pages.length?'정상':kind==='equipment'?'참고':'누락';
    checks.push({title,status,periodId:kind==='identity'?undefined:active[0].id,detail:missing?'원본 '+missing+'장 없음':pages.length?pages.length+'장':'미등록'});
  }
  return checks;
}
export function staffChecks(row:RosterRow,docs:PersonDocs|undefined,today:string,columns:{id:DocColumn;label:string}[]):Check[]{
  const periods=(row.contractPeriods??[]).filter(p=>validBasicDate(p.start)&&validBasicDate(p.end)&&p.start<=p.end);
  const checks:Check[]=[periodCheck('근로계약 기간',periods,today)];
  checks[0].column='contract';
  if(row.contractPeriods?.some(p=>validBasicDate(p.start)&&p.start<=today&&!validBasicDate(p.end)))
    checks[0]={title:'근로계약 기간',status:'확인 필요',detail:'종료일 미확인'};
  if(!docs||docs.status!=='ok'){
    checks.push({title:'직원 서류',column:'contract',status:'확인 필요',
      detail:!docs?'조회 미완료':docs.status==='error'?'조회 실패':'폴더 미연결'});
    return checks;
  }
  for(const {id,label} of columns){
    const cell=docs[id];
    const status=cell.unassigned?'확인 필요':cell.ok?'정상':
      cell.files.length===0||id==='criminal'||id==='contract'&&cell.files.length<3?'누락':'확인 필요';
    const linked=row.documentLinks?.some(l=>l.type===id)&&status==='누락';
    checks.push({title:label,column:id,status:linked?'확인 필요':status,
      detail:linked?'개별 링크 대조':status==='정상'?cell.files.length+'장':cell.label});
  }
  if(docs.unclassified)checks.push({title:'미분류',column:'contract',status:'확인 필요',detail:docs.unclassified+'개'});
  return checks;
}
