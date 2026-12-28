import ManualRecordLibrary from './ManualRecordLibrary';
import CalendarComparison from './CalendarComparison';
import type {RfidRecipient} from '../shared/work-rfid.mjs';
import { useEffect, useMemo, useState } from 'react';
import { compareTransfers, type Transfer } from '../shared/rfid-import.mjs';
import { parseTransfers } from './lib/rfid-import';
import { requestJson } from './storage';

type Batch = {addedAssignments?:number;staleAssignments?:number;through?:string;version:number; updatedAt:string|null; rows:Transfer[]};
type Props = {people?:RfidRecipient[];month:string; locked:boolean; onSaving:(busy:boolean)=>void; focus?:{name:string;date?:string}|null; onClearFocus?:()=>void};
const message = (error:unknown) => error instanceof Error ? error.message : '전송내용을 확인해 주세요.';

function TransferTable({rows}:{rows:Transfer[]}) {
  return <div className="transfer-scroll"><table>
    <thead><tr>{['수급자','요양요원','시작','종료','총시간','구분','사용여부'].map(title=><th key={title}>{title}</th>)}</tr></thead>
    <tbody>{rows.map((r,i)=><tr key={i}>
      <td>{r.name} · {r.number.slice(-4)}</td><td>{r.worker}</td><td>{r.start.slice(5)}</td>
      <td>{r.end?.slice(5) ?? <strong>종료 없음</strong>}</td><td>{r.minutes===null?'—':r.minutes+'분'}</td>
      <td>{r.kind}</td><td>{r.active?'사용':'미사용'}</td>
    </tr>)}</tbody>
  </table></div>;
}

export default function RfidImport({people,month,locked,onSaving,focus,onClearFocus}:Props) {
  const url = '/api/work/rfid-imports?month='+month;
  const [batch,setBatch] = useState<Batch>();
  const [history,setHistory] = useState<Batch>();
  const [file,setFile] = useState<Awaited<ReturnType<typeof parseTransfers>>>();
  const [confirmed,setConfirmed] = useState(false);
  const [pending,setPending] = useState(false);
  const [notice,setNotice] = useState(''), [error,setError] = useState('');
  const [query,setQuery] = useState(''), [filter,setFilter] = useState('전체');
  const [expanded,setExpanded] = useState(false);
  useEffect(()=>{
    let active=true;
    requestJson<Batch>(url,{cache:'no-store'}).then(value=>{if(active)setBatch(value);})
      .catch(e=>{if(active)setError(message(e));});
    return ()=>{active=false;};
  },[url]);
  const diff = useMemo(()=>batch && file && compareTransfers(batch.rows,file.rows),[batch,file]);
  const current = history ?? batch;
  const rows = current?.rows ?? [];
  const used = rows.filter(r=>r.active);
  const visible = rows.filter(r=>(filter==='전체'||(filter==='종료 없음'?r.active&&!r.end:filter==='미사용'?!r.active:r.kind==='전송수정')) &&
    [r.name,r.worker,r.number.slice(-4)].some(v=>v.includes(query.trim())));
  async function run(action:()=>Promise<void>) {
    setPending(true); onSaving(true); setError(''); setNotice('');
    try { await action(); } catch(e) { setError(message(e)); }
    finally { setPending(false); onSaving(false); }
  }
  function save() {
    if(!batch || !file) return;
    void run(async()=>{
      const saved=await requestJson<Batch>(url,{method:'PUT',body:JSON.stringify({version:batch.version,rows:file.rows,confirmChanges:confirmed})});
      setBatch(saved); setFile(undefined); setNotice(month+' 전체 전송내용을 등록했습니다. 월별 배정 '+(saved.addedAssignments??0)+'건 자동 추가'+
        (saved.staleAssignments?' · 정정 후 기존 배정 확인 '+saved.staleAssignments+'건':'')+' · 서비스 매칭에서 확인하세요.');
      setQuery(''); setFilter('전체');
    });
  }
  return <><section className="transfer-import" aria-label="전체 RFID 전송내용">
    <h2>① 전체 RFID 전송내용</h2>
    <p>등록 시 제공일의 계약과 확정 근무조건이 일치하는 요양보호사를 월별 배정에 자동 추가합니다. 기존 배정과 직접 해제한 연결은 유지합니다.</p>
    <p>공단의 월별 실시간전송내용 엑셀을 선택하세요. 서비스 관리에서 등록한 달력과 저장된 최신 전송내용을 대조합니다.</p>
    <div className="transfer-line">
      <label>월 전체 파일 <input id="rfid-month-file" type="file" accept=".xlsx" disabled={!batch||!!history||pending||locked}
        onChange={e=>{
          const source=e.target.files?.[0]; e.target.value='';
          if(source) void run(async()=>{
            setFile(undefined); setConfirmed(false);
            setFile(await parseTransfers(await source.arrayBuffer(),month));
          });
        }}/></label>
      {pending&&<span role="status">처리 중…</span>}
    </div>
    {error&&<p role="alert" className="work-day-error">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {file&&diff&&<div className="transfer-preview">
      <strong>등록 전 확인 · 신규 {diff.added.length}건 · 동일 {diff.same}건 · 정정 후보 {diff.replacements.length}건</strong>
      <p>파일 내 중복 {file.duplicates}건 제외 · 이번 파일에 없는 기존 기록 {diff.retained.length}건 유지</p>
      {!!diff.removed.length&&<>
        <p>같은 수급자의 같은 날 기록이 달라졌습니다. 별도 방문이라면 두 기록이 모두 있는 파일을 선택하세요.</p>
        <h4>교체할 기존 기록</h4><TransferTable rows={diff.removed}/>
        <h4>새 기록</h4><TransferTable rows={diff.replacements}/>
        <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 위 기록의 교체를 확인했습니다.</label>
      </>}
      {!!diff.added.length&&<details><summary>신규 기록 보기</summary><TransferTable rows={diff.added}/></details>}
      <div className="transfer-line">
        {diff.added.length+diff.replacements.length>0
          ? <button className="primary-button" disabled={pending||locked||!!diff.removed.length&&!confirmed} onClick={save}>전송내용 등록</button>
          : <span role="status">새로 반영할 기록이 없습니다.</span>}
        <button className="secondary-button" disabled={pending} onClick={()=>setFile(undefined)}>닫기</button>
      </div>
    </div>}
    {current && (current.version===0 ? <p>이달 등록한 전송내용이 없습니다.</p> : <>
      <div className="transfer-line">
        <strong>{history?'이전 기록':'최근 등록'} · {current.version}회차</strong>
        {current.updatedAt&&new Date(current.updatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}
        {current.version>1&&<button className="secondary-button" disabled={pending||!!file||locked} onClick={()=>void run(async()=>{
          setHistory(await requestJson<Batch>(url+'&version='+(current.version-1)));
        })}>이전 회차</button>}
        {history&&<button className="secondary-button" disabled={pending} onClick={()=>setHistory(undefined)}>최신으로</button>}
      </div>
      <p>사용 {used.length}건 · 수급자 {new Set(used.map(r=>r.number)).size}명 · 사용 중 종료 없음 {used.filter(r=>!r.end).length}건 · 미사용 {rows.length-used.length}건</p>
      <details onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary>등록 내역 조회 ({rows.length}건)</summary>
        {expanded&&<>
          <div className="transfer-line">
            <input aria-label="전송내용 검색" placeholder="수급자·요양요원·인정번호 끝 4자리" value={query} onChange={e=>setQuery(e.target.value)}/>
            <select aria-label="전송내용 필터" value={filter} onChange={e=>setFilter(e.target.value)}>
              {['전체','종료 없음','전송수정','미사용'].map(label=><option key={label}>{label}</option>)}
            </select>{visible.length}건
          </div>
          <TransferTable rows={visible}/>
        </>}
      </details>
    </>)}
    {!history&&!file&&<ManualRecordLibrary key={month} month={month} disabled={pending||locked}/>}
  </section>
  <section className="rfid-compare" aria-label="대조 결과"><h2>③ 대조 결과</h2>
    {batch&&people&&!history&&!file&&<CalendarComparison focus={focus} onClearFocus={onClearFocus} key={batch.version} version={batch.version} onSaving={onSaving} month={month} rows={batch.rows} people={people}
      through={batch.through??''} disabled={pending||locked} onConfirm={through=>void run(async()=>{
        const saved=await requestJson<{through:string}>('/api/work/rfid-coverage?month='+month,{
          method:'PUT',body:JSON.stringify({version:batch.version,previous:batch.through??'',through})
        });
        setBatch({...batch,through:saved.through});
      })}/>}
  </section></>;
}
