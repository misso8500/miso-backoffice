import {useState,useEffect,useRef,useMemo} from 'react';
import {paymentWorkbook,paymentIssueWorkbook,type FileProblem} from './lib/claim-payment-export';
import {downloadBlob} from './lib/payroll-export';
import type {Worksheet} from 'exceljs';
import {filterPayments,paymentFilters,type PaymentFilter,type PaymentSide,comparePayments,readRecords,RecordIssues,suggestColumns,suggestHeader,type Columns,type Entry} from './lib/claim-payment';

type Source={bytes:Uint8Array;sheet:Worksheet;header:number;columns:Columns};

const fields=[['key','대조 번호'],['month','귀속월'],['amount','금액']] as const;
const won=(n?:number|null)=>n==null?'—':n.toLocaleString('ko-KR')+'원';

function FileColumns({label,source,change}:{label:'청구자료'|'지급자료';source?:Source;change:(next?:Source)=>void}){
  const [sheets,setSheets]=useState<Worksheet[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const sheet=source?.sheet,header=source?.header;
  const suggested=useMemo(()=>sheet?suggestColumns(sheet,label,header??0):undefined,[sheet,label,header]);
  function choose(sheet:Worksheet,bytes:Uint8Array,header=suggestHeader(sheet,label)){
    change({sheet,bytes,header,columns:suggestColumns(sheet,label,header).columns});
  }
  async function load(file:File){
    change();setSheets([]);setError('');setBusy(true);
    try{
      if(file.size>5000000){setError('5MB 이하의 파일을 선택하세요.');return;}
      const {Workbook}=await import('exceljs');
      const book=new Workbook();
      const buffer=await file.arrayBuffer();
      await book.xlsx.load(buffer);
      if(!active.current)return;
      const visible=book.worksheets.filter(sheet=>sheet.state==='visible');
      if(!visible.length){setError('표시된 시트가 없습니다.');return;}
      setSheets(visible);
      choose(visible[0],new Uint8Array(buffer));
    }catch{setError('엑셀 파일을 읽지 못했습니다. 암호가 없는 .xlsx 파일을 확인하세요.');}
    finally{setBusy(false);}
  }
  return <fieldset>
    <legend>{label}</legend>
    <label>원본 엑셀 <input type="file" accept=".xlsx" aria-label={label+' 원본 엑셀'} disabled={busy}
      onChange={e=>{const file=e.target.files?.[0];if(file)void load(file);}}/></label>
    {busy&&<p role="status">시트를 읽는 중입니다.</p>}
    {error&&<p role="alert">{error}</p>}
    {source&&suggested&&<>
      <label>시트 <select aria-label={label+' 시트'} value={sheets.indexOf(source.sheet)} onChange={e=>choose(sheets[Number(e.target.value)],source.bytes)}>
        {sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}
      </select></label>
      {!source.sheet.columnCount&&<p role="alert">빈 시트입니다. 다른 시트나 파일을 선택하세요.</p>}
      {!source.header&&<p>열 제목 행 번호를 직접 입력하세요.</p>}
      <label>열 제목 행 <input type="number" min="1" max={source.sheet.rowCount} value={source.header||''}
        onChange={e=>choose(source.sheet,source.bytes,Number(e.target.value))}/></label>
      {fields.map(([key,title])=><label key={key}>{title} 열
        <select aria-label={label+' '+title+' 열'} value={source.columns[key]}
          onChange={e=>change({...source,columns:{...source.columns,[key]:Number(e.target.value)}})}>
          <option value={0}>{suggested.choices[key].length>1?'후보 여러 개 · 직접 선택':'직접 선택'}</option>
          {source.sheet.columns?.map((col,i)=><option value={i+1} key={i}>
            {col.letter}열{suggested.labels.has(i+1)?' · '+suggested.labels.get(i+1):''}{suggested.columns[key]===i+1?' (추천)':''}
          </option>)}
        </select>
      </label>)}
    </>}
  </fieldset>;
}

function RepeatedNumbers({groups,expand}:{expand:boolean;groups:ReturnType<typeof comparePayments>['duplicates']}){
  const [limit,setLimit]=useState(20);
  const entries=(label:string,items:Entry[])=><div>
    <strong>{label} {items.length}행</strong>
    <ul>{items.map(item=><li key={item.row}>{item.row}행 · {won(item.amount)}</li>)}</ul>
  </div>;
  return <section aria-label="중복 번호 확인">
    <p>같은 번호가 여러 행에 있습니다. 해당 번호의 청구·지급 양쪽을 합계와 차액에서 제외했습니다. 분할 지급이나 정정 여부를 원본에서 확인하세요.</p>
    {groups.slice(0,limit).map(({claims,payments,index})=><details key={index} open={expand}>
      <summary>중복 {index} · 청구 {claims.length}행 · 지급 {payments.length}행</summary>
      <div className="payment-files">{entries('청구',claims)}{entries('지급',payments)}</div>
    </details>)}
    {limit<groups.length&&<button type="button" className="secondary-button" onClick={()=>setLimit(n=>n+20)}>중복 번호 더 보기</button>}
  </section>;
}

function ExportButton({create,filename,label,count}:{
  create:()=>ReturnType<typeof paymentWorkbook>;filename:string;label:string;count:number;
}){
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  async function save(){
    setBusy(true);setFailed(false);
    try{
      const bytes=await create();
      if(active.current)downloadBlob(new Blob([bytes]),filename);
    }catch{
      if(active.current)setFailed(true);
    }finally{
      if(active.current)setBusy(false);
    }
  }
  return <>
    <button type="button" className="secondary-button" disabled={!count||busy} onClick={save}>
      {busy?'엑셀 준비 중…':label+' · '+count+'건'}
    </button>
    {failed&&<p role="alert">엑셀 파일을 만들지 못했습니다. 잠시 후 다시 시도하세요.</p>}
  </>;
}

function FileProblems({month,problems}:{month:string;problems:FileProblem[]}){
  const count=problems.reduce((sum,p)=>sum+p.issues.length,0);
  const [limit,setLimit]=useState(10);
  return <section aria-label="원본 오류 목록">
    <p className="error-banner" role="alert">
      {problems.map(p=>p.label+' '+(p.error?'설정 확인':p.issues.length+'건')).join(' · ')}을 확인하세요. 오류를 수정한 뒤 다시 비교해 주세요.
      {problems.map(p=>p.error?' '+p.label+' · '+p.error:'')}
    </p>
    {count>0&&<>
      <ExportButton create={()=>paymentIssueWorkbook(month,problems)} filename={month+'-청구지급-셀오류.xlsx'}
        label="셀 오류 엑셀 다운로드" count={count}/>
      <p>현재 검사한 셀 오류를 모두 담습니다. 파일과 열 설정 오류는 화면에서 먼저 해결하세요.</p>
    </>}
    {problems.map(({label,issues})=>issues.length>0&&<div key={label}>
      <strong>{label} · {issues.length}개 셀</strong>
      <ul>{issues.slice(0,limit).map(issue=><li key={issue.address}><b>{issue.address}</b> · {issue.message}</li>)}</ul>
    </div>)}
    {problems.some(p=>p.issues.length>limit)&&<button type="button" className="secondary-button"
      onClick={()=>setLimit(n=>n+50)}>오류 더 보기</button>}
  </section>;
}

export default function ClaimPaymentComparison({month}:{month:string}){
  const [claim,setClaim]=useState<Source>();
  const [payment,setPayment]=useState<Source>();
  const [result,setResult]=useState<ReturnType<typeof comparePayments>>();
  const [error,setError]=useState('');
  const [problems,setProblems]=useState<FileProblem[]>([]);
  const [filter,setFilter]=useState<PaymentFilter>('확인 필요');
  const [query,setQuery]=useState('');
  const [side,setSide]=useState<PaymentSide>('양쪽');
  const [limit,setLimit]=useState(50);
  const [revision,setRevision]=useState(0);
  function clear(){setError('');setProblems([]);setResult(undefined);resetFilters();}
  function resetFilters(){setFilter('확인 필요');setSide('양쪽');setQuery('');setLimit(50);}
  function compare(){
    if(!claim||!payment)return;
    if(claim.sheet.name===payment.sheet.name&&claim.bytes.length===payment.bytes.length&&
      claim.bytes.every((byte,i)=>payment.bytes[i]===byte)){
      setError('두 자료가 같은 파일의 같은 시트입니다. 파일과 시트를 다시 선택하세요.');
      return;
    }
    const errors:FileProblem[]=[];
    function inspect(label:FileProblem['label'],source:Source){
      try{return readRecords(source.sheet,source.header,source.columns,month);}
      catch(e){
        errors.push(e instanceof RecordIssues?{label,issues:e.issues}:
          {label,issues:[],error:e instanceof Error?e.message:'자료를 확인하세요.'});
      }
    }
    const first=inspect('청구자료',claim);
    const second=inspect('지급자료',payment);
    setProblems(errors);
    if(!first||!second)return;
    try{setResult(comparePayments(first,second));}
    catch(e){setError(e instanceof Error?e.message:'금액을 확인하세요.');}
  }
  const visible=useMemo(()=>result&&filterPayments(result,filter,side,query),[result,filter,side,query]);
  const rows=visible?.rows??[];
  const listKey=[filter,side,query].join('/');
  return <details className="payment-comparison">
    <summary>청구·지급 원본 금액 비교 · 수동</summary>
    <p>{month} 한 달의 두 파일을 이 브라우저에서만 비교합니다. 월별 청구 자료와 급여대장에 저장하지 않습니다.</p>
    <p>두 파일에서 같은 건을 가리키는 고유 번호와 같은 기준의 금액(원)을 선택하세요. 귀속월은 제공월 또는 제공일 열입니다. 지급일을 사용하지 마세요.</p>
    <p>첫 20행에서 제목을 찾고 후보가 하나인 열을 추천합니다. 두 파일의 제목 행과 추천 열을 확인한 뒤 비교하세요. 모르는 제목은 열 문자만 표시합니다.</p>
    <p>열 제목 다음 행부터 숨긴 행까지 읽습니다. 합계 행과 다른 달은 제외하고, 앞에 0이 붙는 번호는 텍스트로 준비하세요.</p>
    <div className="payment-files" key={revision}>
      <FileColumns label="청구자료" source={claim} change={s=>{clear();setClaim(s);}}/>
      <FileColumns label="지급자료" source={payment} change={s=>{clear();setPayment(s);}}/>
    </div>
    <div className="payroll-list-tools">
      <button type="button" className="primary-button" disabled={!claim?.sheet.columnCount||!payment?.sheet.columnCount} onClick={compare}>금액 비교</button>
      <button type="button" className="secondary-button" onClick={()=>{clear();setClaim(undefined);setPayment(undefined);setRevision(n=>n+1);}}>파일과 결과 지우기</button>
    </div>
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {!!problems.length&&<FileProblems month={month} problems={problems}/>}
    {result&&visible&&<>
      {result.rows.length?<p>{result.duplicates.length?'중복 번호 제외 · ':''}청구 합계 {won(result.claimed)} · 지급 합계 {won(result.paid)}</p>
        :<p>모든 번호가 중복되어 합계와 차액을 계산할 수 없습니다.</p>}
      <p>합계는 필터와 관계없이 중복 번호를 제외한 전체 기준입니다. 한쪽에만 있는 행은 차액을 계산하지 않습니다. 실제 지급 여부는 원본에서 확인하세요.</p>
      <div className="payment-filters">
        <label>비교 결과
          <select aria-label="비교 결과" value={filter} onChange={e=>{setFilter(e.target.value as PaymentFilter);setLimit(50);}}>
            {paymentFilters.map(label=><option key={label} value={label}>{label} ({visible.counts[label]}건)</option>)}
          </select>
        </label>
        <label>원본 파일
          <select aria-label="원본 파일" value={side} onChange={e=>{setSide(e.target.value as PaymentSide);setLimit(50);}}>
            {['양쪽','청구','지급'].map(label=><option key={label}>{label}</option>)}
          </select>
        </label>
        <label>원본 행 번호
          <input type="search" inputMode="numeric" placeholder="예) 12" value={query}
            onChange={e=>{setQuery(e.target.value);setLimit(50);}}/>
        </label>
        <button type="button" className="secondary-button" onClick={resetFilters}>검색·필터 초기화</button>
        <ExportButton key={listKey} create={()=>paymentWorkbook({month,filter,side,query,visible})}
          filename={month+'-청구지급-검토.xlsx'} label="검색 결과 엑셀 다운로드" count={visible.counts[filter]}/>
      </div>
      <p>엑셀에는 더 보기 전에도 검색 결과 전체가 담깁니다. 이름과 대조 번호는 제외하며, 원본 행 번호와 금액이 포함되므로 보관에 주의하세요.</p>
      <p role="status">{visible.invalid?'행 번호는 1 이상의 정수로 입력하세요.':
        visible.counts[filter]?'표시 대상 '+visible.counts[filter]+'건 · 중복 번호 '+visible.duplicates.length+'건 포함':
        filter==='확인 필요'&&visible.counts['전체']?'검색 범위의 금액이 모두 일치합니다.':
        visible.counts['전체']?'선택한 조건에 맞는 결과가 없습니다. 다른 필터를 선택하세요.':'해당 원본 행이 없습니다.'}</p>
      {!!visible.duplicates.length&&<RepeatedNumbers key={listKey} groups={visible.duplicates} expand={!!query}/>}
      {!!rows.length&&<div className="payment-rows" key={'rows'+listKey} tabIndex={0}>
        <table aria-label="청구 지급 금액 비교"><thead><tr>{['결과','청구 행','지급 행','청구액','지급액','지급액 − 청구액'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.slice(0,limit).map(r=><tr key={r.claim?'c'+r.claim.row:'p'+r.payment?.row}>
            <th scope="row">{r.status}</th><td>{r.claim?.row??'—'}</td><td>{r.payment?.row??'—'}</td>
            <td>{won(r.claim?.amount)}</td><td>{won(r.payment?.amount)}</td><td>{won(r.difference)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {rows.length>limit&&<button type="button" className="secondary-button" onClick={()=>setLimit(n=>n+50)}>더 보기</button>}
    </>}
  </details>;
}
