import ClaimPaymentComparison from './ClaimPaymentComparison';
import {missingPayroll} from '../shared/month-overview.mjs';
import {useMonthTarget} from './lib/month-jump';
import type {PayrollMonthV2} from './lib/payroll';
import {useEffect,useMemo,useState} from 'react';
import {claimRows,type Claim} from '../shared/claim-rows.mjs';
import {auditPayroll,type AuditSource} from './lib/payroll-audit';
import {requestJson} from './storage';

const headers=['인정번호','수급자명','요양보호사','제공일자','청구횟수','청구시간(분)'];
async function template(month:string) {
  const {Workbook}=await import('exceljs');
  const book=new Workbook();
  const sheet=book.addWorksheet('청구내역');
  sheet.addRow(headers);
  sheet.getRow(1).font={bold:true};
  sheet.columns.forEach(c=>{c.width=20;});
  sheet.getColumn(4).numFmt='yyyy-mm-dd';
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  link.download=month+'-청구대조.xlsx';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
async function readClaims(month:string,file:File) {
  if(file.size>5000000)throw Error('5MB 이하의 엑셀 파일을 선택해 주세요.');
  const {Workbook}=await import('exceljs');
  const book=new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet=book.worksheets[0];
  if(!sheet||book.worksheets.length!==1||headers.some((h,i)=>sheet.getCell(1,i+1).text.trim()!==h))
    throw Error('청구 대조 양식의 시트와 열 제목을 확인해 주세요.');
  const records:unknown[]=[];
  sheet.eachRow((r,index)=>{
    if(index===1)return;
    const text=(i:number)=>r.getCell(i).text.trim();
    const date=r.getCell(4).value;
    records.push({number:text(1),name:text(2),worker:text(3),date:date instanceof Date?date.toISOString().slice(0,10):text(4),
      count:Number(text(5)),minutes:text(6)?Number(text(6)):null});
  });
  return claimRows(month,records);
}

type Inputs=Parameters<typeof auditPayroll>;
type Props={saved:PayrollMonthV2;month:string;rows:Inputs[1];lines:Inputs[2];contracts:Inputs[3];people:Inputs[4];draft:boolean};
export default function PayrollAudit({saved,month,rows,lines,contracts,people,draft}:Props) {
  const url='/api/work/payroll-audit?month='+month;
  const [source,setSource]=useState<AuditSource>();
  const [preview,setPreview]=useState<Claim[]>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const target=useMonthTarget(month);
  const hasLedger=!!saved.version&&!saved.legacy;
  const [filter,setFilter]=useState(target==='저장 대장 미반영'&&hasLedger?'저장 대장 미반영':'전체');
  const [query,setQuery]=useState('');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    requestJson<AuditSource>(url,{cache:'reload'}).then(data=>{if(active)setSource(data);})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[url,refresh]);
  async function run(action:()=>Promise<void>) {
    setBusy(true);setError('');
    try{await action();}catch(e){setError(e instanceof Error?e.message:'파일을 확인해 주세요.');}
    finally{setBusy(false);}
  }
  const pairs=useMemo(()=>source?auditPayroll(preview?{...source,claims:preview,version:source.version+1}:source,
    rows,lines,contracts,people):[],[source,preview,rows,lines,contracts,people]);
  if(!source)return <p role="status">{error||'점검 자료를 불러오는 중입니다.'}</p>;
  const missing=missingPayroll(saved);
  const visible=pairs.filter(p=>(filter==='전체'||(filter==='하루 근무'?p.days===1:filter==='저장 대장 미반영'?p.count>0&&missing(p.worker):p.check))&&
    [p.worker,p.name,p.number].some(v=>v.includes(query.trim())));
  return <section className="payroll-audit">
    <h3>{month} 청구·급여 누락 점검</h3>
    <p>RFID {source.rfidVersion?'v'+source.rfidVersion+' · '+(source.through||'조회 범위 미확인'):'자료 없음'} ·
      청구 {source.version?'v'+source.version+' · '+source.claims.length+'행':'자료 없음'} ·
      제공 여부 별도 확인 {source.pending}건</p>
    <p>{draft?'작성 중인 화면 값으로 계산합니다. ':''}급여는 대장 등재와 근무시간을 대조합니다. 실제 이체 여부는 별도 확인해 주세요.</p>
    <details open={target==='청구 대조'&&!source.version}>
      <summary>월별 청구 자료 등록</summary>
      <p>한 달 전체 청구 내역을 수급자·요양보호사·제공일자별 한 행으로 합쳐 주세요. 날짜는 YYYY-MM-DD, 청구시간은 선택 입력입니다.</p>
      <button className="secondary-button" disabled={busy} onClick={()=>run(()=>template(month))}>청구 대조 양식 다운로드</button>
      <label> 청구 엑셀 선택 <input type="file" accept=".xlsx" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';
        if(file){setPreview(undefined);void run(async()=>{setPreview(await readClaims(month,file));setQuery('');setFilter('전체');});}
      }}/></label>
    </details>
    {error&&<p role="alert">{error}</p>}
    <ClaimPaymentComparison month={month} key={month}/>
    {preview&&<div role="status"><strong>미리보기 · {preview.length}행 · 청구 {preview.reduce((n,c)=>n+c.count,0)}회 </strong>
      <button className="secondary-button" disabled={busy} onClick={()=>run(async()=>{
        await requestJson(url,{method:'PUT',body:JSON.stringify({version:source.version,rows:preview})});
        setPreview(undefined);setSource(undefined);setRefresh(i=>i+1);
      })}>{source.version?'이번 달 청구 자료 교체':'청구 자료 등록'}</button>
      <button className="secondary-button" disabled={busy} onClick={()=>setPreview(undefined)}>취소</button></div>}
    <p>수급자별 근무 조합 {pairs.length}건 · 하루 근무 {pairs.filter(p=>p.days===1).length}건 · 확인 필요 {pairs.filter(p=>p.check).length}건</p>
    <div className="payroll-tabs">
      {['전체','확인 필요','하루 근무',...(hasLedger?['저장 대장 미반영']:[])].map(f=><button className="secondary-button" key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}
      <input type="search" aria-label="점검 검색" placeholder="요양보호사, 수급자, 인정번호" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {filter==='저장 대장 미반영'&&<p>저장한 대장에 같은 이름의 근로자가 없는 조합입니다. 작성 중인 달은 근무시간을 입력했거나 고정급으로 저장한 행을 기준으로 합니다.</p>}
    {!visible.length?<p>표시할 제공·청구 내역이 없습니다.</p>:<div style={{overflowX:'auto'}}>
      <table aria-label="청구 급여 대조"><thead><tr><th>요양보호사</th><th>수급자</th><th>제공 근거</th><th>청구</th><th>급여대장</th></tr></thead>
      <tbody>{visible.map(p=><tr key={JSON.stringify([p.number,p.name,p.worker])}>
        <td>{p.worker}</td><td>{p.name}<br/>{p.number&&'•••• '+p.number.slice(-4)}</td>
        <td><details><summary>{p.days}일 · {p.count}회 · {p.minutes===null?'시간 확인':p.minutes+'분'} {p.details.some(d=>d.flags.length)&&'· 기록 확인'}</summary>
          {p.details.map(d=><p key={d.date}>{d.date.slice(5)} 제공 {d.count}회 {d.minutes??'?'}분 / 청구 {d.claim?d.claim.count+'회 '+(d.claim.minutes??'?')+'분':'—'} · {d.status} {d.flags.join(' · ')}</p>)}
        </details></td><td>{p.claim}</td><td>{p.payroll}{p.hours>0&&' · '+p.hours+'시간'}</td>
      </tr>)}</tbody></table></div>}
  </section>;
}
