import {GridBoard} from './design/GridBoard';
import {counselingGrid} from '../shared/counseling-grid.mjs';
import type {CounselingContext,CounselingSummary,Subject} from './lib/staff-counseling';

export type CounselingPreset={employeeContractId:string;subject:Subject;date:string};
const columns=['1','2','3','4'].map(id=>({id,label:`${id}분기`}));

/** 직원 × 분기 정기 상담 현황. 칸을 누르면 그 분기 일지를 열거나 미리 채운 새 서식을 연다. */
export function CounselingGrid({context,records,year,today,onOpen,onNew}:{context:CounselingContext;records:CounselingSummary[];year:number;today:string;onOpen:(recordId:string)=>void;onNew:(preset:CounselingPreset)=>void}){
 const grid=counselingGrid({workers:context.workers,records,year,today});
 const contracts=new Map(context.workers.flatMap(w=>w.contracts.map(c=>[c.id,c] as const)));
 const left=today.startsWith(String(year))?grid.remaining(Math.ceil(Number(today.slice(5,7))/3)).length:0;
 return <section className="counseling-grid" aria-label="직원 정기 상담 현황">
  <h2>직원 정기 상담 현황 <small>{year}년{left?` · 이번 분기 남은 ${left}명`:''}</small></h2>
  {grid.rows.length?<GridBoard rows={grid.rows.map(r=>({id:r.workerId,label:`${r.name}${r.jobTitle?` · ${r.jobTitle}`:''}`}))} columns={columns}
   cell={(rowId,q)=>{const v=grid.cells[rowId]?.[q as '1'];if(!v)return {tone:'pending',text:'',disabled:true};
    return v.tone==='done'?{tone:'done',text:`${v.date!.slice(5)} ${v.counselorName}`.trim(),title:v.hasContent?'상담일지 열기':'내용 미입력'}:{tone:v.tone,text:v.tone==='late'?'안 함':'이번 분기',title:'새 상담일지 쓰기'};}}
   onCellClick={(rowId,q)=>{const v=grid.cells[rowId]?.[q as '1'];if(!v)return;if(v.recordId){onOpen(v.recordId);return;}const c=contracts.get(v.contractId);if(!c)return;
    onNew({employeeContractId:c.id,subject:{contractId:c.id,name:c.name,birthDate:c.birthDate,jobTitle:c.jobTitle,contractStartDate:c.contractStartDate,contractEndDate:c.contractEndDate},date:v.defaultDate});}}/>
  :<p className="counseling-empty">{year}년에 근로계약이 걸친 직원이 없습니다.</p>}
 </section>;
}
