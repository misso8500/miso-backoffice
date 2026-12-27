import {checkDocuments,type DocFile} from '../../shared/roster-documents.mjs';

export const presets={
  recipient:[
    {name:'이용계약 준비',kinds:['identity','recognition','plan']},
    {name:'인정 갱신 확인',kinds:['recognition','plan']},
    {name:'복지용구 상담',kinds:['recognition','equipment']},
  ],
  staff:[
    {name:'입사 서류 점검',kinds:['certificate','health','criminal','contract']},
    {name:'연도별 서류 점검',kinds:['health','criminal','contract']},
    {name:'범죄조회 서류',kinds:['criminal']},
  ],
};
export type BundleTarget={type:keyof typeof presets;id:string;name:string;date:string};
export type BundleFile={id:string;name:string;kind:string;endpoint:string};
export type BundleGroup={kind:string;label:string;warning:string;files:BundleFile[]};
export type RecipientSource={
  version:string|null;periods:{id:string;startDate:string;endDate:string}[];
  pages:{fileId:string;kind:string;periodId:string;order:number;name?:string}[];
};
export type StaffSource={files:DocFile[]};
export function sourcePath(target:BundleTarget){
  const id=encodeURIComponent(target.id);
  return target.type==='staff'?'/api/work/staff-directory/'+id+'/documents':'/api/recipients/'+id+'/documents';
}
export function activePeriod(source:RecipientSource,date:string){
  const active=source.periods.filter(p=>p.startDate<=date&&date<=p.endDate);
  return active.length===1?active[0].id:'';
}
const recipientKinds={identity:'신분증',recognition:'장기요양인정서',plan:'개인별장기요양이용계획서',equipment:'복지용구확인서'};
const staffKinds={certificate:'자격증',health:'건강검진',criminal:'범죄조회',contract:'근로계약서'};
export function bundleGroups(target:BundleTarget,source:RecipientSource|StaffSource,period:string):BundleGroup[]{
  const path=sourcePath(target);
  if('pages' in source){
    const valid=source.periods.some(p=>p.id===period);
    return Object.entries(recipientKinds).map(([kind,label])=>{
      const files=source.pages.filter(p=>p.kind===kind&&(kind==='identity'||valid&&p.periodId===period))
        .sort((a,b)=>a.order-b.order).map(p=>({id:p.fileId,name:p.name||label+' '+p.order+'쪽',kind,endpoint:path+'/images/'+encodeURIComponent(p.fileId)}));
      const warning=kind!=='identity'&&!valid?'인정기간 선택 필요':files.length?'':'미등록';
      return {kind,label,files,warning};
    });
  }
  const docs=checkDocuments(source.files,Number(target.date.slice(0,4)));
  return (Object.keys(staffKinds) as (keyof typeof staffKinds)[]).map(kind=>{
    const cell=docs[kind];
    const files=[...cell.files].sort((a,b)=>a.kind.localeCompare(b.kind)||a.name.localeCompare(b.name,'ko',{numeric:true}))
      .map(f=>({id:f.id,name:f.name,kind,endpoint:path+'/'+encodeURIComponent(f.id)}));
    return {kind,label:staffKinds[kind],files,warning:cell.ok&&!cell.unassigned?'':cell.label};
  });
}
export function presetFiles(groups:BundleGroup[],kinds:string[]){
  return kinds.flatMap(kind=>groups.find(g=>g.kind===kind)?.files??[]);
}
export function bundleWarnings(groups:BundleGroup[],kinds:string[],selected:BundleFile[]){
  return groups.flatMap(g=>{
    if(!kinds.includes(g.kind)&&!selected.some(f=>f.kind===g.kind))return [];
    const omitted=g.files.filter(file=>!selected.some(f=>f.id===file.id)).length;
    return [g.warning,omitted?omitted+'개 제외':''].filter(Boolean).map(s=>g.label+' · '+s);
  });
}
