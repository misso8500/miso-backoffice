import DriveBackupStatus from "./DriveBackupStatus";
import DocumentBundle from './DocumentBundle';
import type {BundleTarget} from './lib/document-bundle';
import {useEffect,useRef,useState} from 'react';
import {requestJson} from './storage';
import PageHeading from './PageHeading';
import DateInput from './DateInput';
import RecipientDocuments from './RecipientDocuments';
import RosterDocumentDialog,{docColumns} from './RosterDocumentDialog';
import {loadYearDocuments,type RosterData,type RosterRow,type YearDocuments,type DocColumn} from './lib/staff-year-roster';
import {recipientChecks,staffChecks,type RecipientFiles,type Check} from './lib/document-register';
import {seoulToday} from '../shared/inbox-deadlines.mjs';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import './StaffYearRoster.css';
import './DocumentRegister.css';

const filters=['전체','누락','만료','만료 임박','확인 필요','정상'];
const states=['전체','수급자','직원'];
const risk=(checks:Check[])=>Math.min(...checks.map(c=>c.status==='참고'?5:filters.indexOf(c.status)));
type Entry={key:string;name:string;label:string;info:string;checks:Check[];recipient?:RecipientFiles;worker?:RosterRow};
type Opened={row:RosterRow;column:DocColumn};

function RecipientDialog({row,check,date,close}:{row:RecipientFiles;check?:Check;date:string;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  function dismiss(){
    if(!busy&&(!dirty||window.confirm('저장하지 않은 서류 연결 변경을 닫을까요?')))close();
  }
  return <dialog className="register-dialog" ref={ref} aria-label="수급자 서류 확인" onCancel={e=>{e.preventDefault();dismiss();}}>
    <header><strong>{row.name} {row.label}</strong><button className="secondary-button" disabled={busy} onClick={dismiss}>닫기</button></header>
    {check&&<p>{date} 기준 · {check.title} · {check.status} · {check.detail}</p>}
    {check?.periodId===null&&<p>대장에 일치하는 서류 기간이 없습니다. 인정기간과 연결 정보를 확인하세요.</p>}
    <RecipientDocuments targetPeriod={check?.periodId} recipientId={row.id} recipientName={row.name} onDirty={setDirty} onBusy={setBusy}/>
  </dialog>;
}

export default function DocumentRegister({expiring}:{expiring?:'수급자'|'직원'}){
  const [date,setDate]=useState(()=>seoulToday());
  const year=Number(date.slice(0,4));
  const [group,setGroup]=useState<string>(expiring??'전체'),[filter,setFilter]=useState(expiring?'만료 임박':'전체'),[query,setQuery]=useState('');
  const [ended,setEnded]=useState(false);
  const [reload,setReload]=useState(0),[scan,setScan]=useState({verify:false,tick:0});
  const [people,setPeople]=useState<RecipientFiles[]>(),[staff,setStaff]=useState<RosterData>(),[docs,setDocs]=useState<YearDocuments>();
  const [personError,setPersonError]=useState(''),[staffError,setStaffError]=useState('');
  const [bundle,setBundle]=useState<BundleTarget>();
  const [person,setPerson]=useState<{row:RecipientFiles;check?:Check}>(),[opened,setOpened]=useState<Opened>();
  useEffect(()=>{
    const ctrl=new AbortController();
    if(scan.verify)setPeople(undefined);
    setPersonError('');
    requestJson<RecipientFiles[]>('/api/work/recipient-document-register'+(scan.verify?'?verify=1':''),{signal:ctrl.signal,cache:'no-store'},true)
      .then(value=>{if(!ctrl.signal.aborted)setPeople(value);})
      .catch(e=>{if(!ctrl.signal.aborted){setPeople(undefined);setPersonError(e.message);}});
    return ()=>ctrl.abort();
  },[scan]);
  useEffect(()=>{
    const ctrl=new AbortController();
    setStaff(undefined);setDocs(undefined);setStaffError('');
    const options={signal:ctrl.signal};
    requestJson<RosterData>('/api/work/staff-year-roster/'+year+'?register=1',options,true).then(value=>{
      if(!ctrl.signal.aborted)setStaff(value);
    }).catch(e=>{if(!ctrl.signal.aborted)setStaffError(e.message);});
    loadYearDocuments(year,reload>0,ctrl.signal).then(value=>{
      if(!ctrl.signal.aborted)setDocs(value);
    }).catch(e=>{if(!ctrl.signal.aborted)setStaffError(e.message);});
    return ()=>ctrl.abort();
  },[year,reload]);
  const entries:Entry[]=[];
  if(group!=='직원')for(const r of people??[]){
    if(!ended&&!r.enabled)continue;
    entries.push({key:'r'+r.id,name:r.name,label:r.label,recipient:r,checks:recipientChecks(r,date),
      info:['수급자',r.draft?'임시등록':'',!r.enabled?'계약 종료':'',r.state].filter(Boolean).join(' · ')});
  }
  if(group!=='수급자'&&staff?.year===year){
    const labels=recipientLabels(staff.rows.map(r=>({...r,id:r.key})));
    for(const row of staff.rows){
      entries.push({key:row.key,name:row.name,label:labels.get(row.key)??'',worker:row,info:'직원 · '+row.job,
        checks:staffChecks(row,docs?.year===year?docs.people[row.key]:undefined,date,docColumns)});
    }
    for(const r of staff.needsReview.filter(r=>!r.inRoster)){
      entries.push({key:r.key,name:r.name,label:r.birthDate?.slice(0,4)??'',info:'직원 · 명단 확인',
        checks:[{title:'근무기간',status:'확인 필요',detail:r.reason}]});
    }
  }
  const search=query.trim().replace(/\s/g,'');
  const found=entries.filter(r=>[r.name,r.label,r.info,...r.checks.map(c=>c.title+' '+c.detail)].some(s=>s.replace(/\s/g,'').includes(search)));
  const matches=(r:Entry,f:string)=>f==='전체'||(f==='정상'?risk(r.checks)===5:r.checks.some(c=>c.status===f));
  const visible=found.filter(r=>matches(r,filter)).sort((a,b)=>risk(a.checks)-risk(b.checks)||a.name.localeCompare(b.name,'ko'));
  const activeDocs=opened&&docs?.people[opened.row.key];
  return <section className="document-register">
    <PageHeading title="통합 문서대장" guide="documentRegister" description="수급자는 기준일의 인정기간, 직원은 해당 연도 근무자 명단을 기준으로 확인합니다."/>
    <div className="register-tools">
      <label>기준일 <DateInput min="2000-01-01" max="2999-12-31" value={date} onChange={e=>{if(/^2\d{3}-\d\d-\d\d$/.test(e.target.value))setDate(e.target.value);}}/></label>
      <select aria-label="대상 구분" value={group} onChange={e=>setGroup(e.target.value)}>{states.map(g=><option key={g}>{g}</option>)}</select>
      <input type="search" aria-label="문서대장 검색" placeholder="이름·직종·서류명" value={query} onChange={e=>setQuery(e.target.value)}/>
      {group!=='직원'&&<label><input type="checkbox" checked={ended} onChange={e=>setEnded(e.target.checked)}/> 종료 수급자 포함</label>}
      <button className="secondary-button" onClick={()=>{setReload(n=>n+1);setScan({verify:false,tick:scan.tick+1});}}>새로 확인</button>
      {group!=='직원'&&<button className="primary-button" disabled={!people} onClick={()=>setScan({verify:true,tick:scan.tick+1})}>원본 확인</button>}
    </div>
    <DriveBackupStatus/>
    <details><summary>점검 기준과 조회 범위</summary>
      <p>수급자는 신분증과 현재 인정기간의 장기요양인정서·개인별장기요양이용계획서를 점검합니다. 복지용구확인서는 참고 항목입니다. 기간이 중복되면 먼저 기간을 확인하세요.</p>
      <p>수급자 원본 확인은 연결한 파일이 Drive 폴더에 있는지 대조합니다. 파일 내용은 서류를 열어 확인하세요. 새로 확인은 등록 정보와 직원 폴더를 다시 불러옵니다.</p>
      <p>직원은 연도별 명단과 같은 기준입니다. {docColumns.map(c=>c.label+' '+c.rule).join(' · ')}. 연도 미지정 파일과 개별 링크는 별도 확인이 필요합니다.</p>
      <p>만료 임박은 인정기간 종료 한 달 전, 근로계약 종료 3개월 전부터 표시합니다. 종료일 당일은 유효합니다. 여러 상태에 해당하는 사람은 각각의 집계에 포함됩니다.</p>
    </details>
    {group!=='직원'&&(personError?<p role="alert">수급자 조회 실패 · {personError}</p>:!people&&<p role="status">{scan.verify?'수급자 원본 확인 중…':'수급자 조회 중…'}</p>)}
    {group!=='수급자'&&(staffError?<p role="alert">직원 조회 실패 · {staffError}</p>:!docs||!staff?<p role="status">직원 서류 확인 중…</p>:<small>직원 폴더 확인 · {new Date(docs.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</small>)}
    <div className="register-filters">{filters.map(f=><button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f} <b>{found.filter(r=>matches(r,f)).length}명</b></button>)}</div>
    {!visible.length&&(group==='직원'||people)&&(group==='수급자'||staff)&&<p>조회한 자료 중 조건에 해당하는 사람이 없습니다.</p>}
    {visible.map(r=><article key={r.key}>
      <header><h3>{r.name} {r.label}</h3><small>{r.info}</small>
        {r.recipient&&<button className="secondary-button" onClick={()=>setPerson({row:r.recipient!})}>서류 확인·연결</button>}
        {(r.recipient||r.worker?.profileId)&&<button className="secondary-button" onClick={()=>setBundle({
          type:r.recipient?'recipient':'staff',id:r.recipient?.id??r.worker!.profileId!,name:[r.name,r.label].filter(Boolean).join(' '),date
        })}>업무별 묶음 출력</button>}
        {!!r.worker?.documentLinks?.length&&<details><summary>개별 링크 {r.worker.documentLinks.length}건</summary>
          {r.worker.documentLinks.map((link,i)=><p key={link.id}><a href={link.url} target="_blank" rel="noreferrer">
            {i+1}. {docColumns.find(c=>c.id===link.type)?.label} {link.pages?link.pages+'쪽':''}</a></p>)}
        </details>}
      </header>
      <div className="register-checks">{r.checks.map(c=>{
        const body=<><strong>{c.title}</strong><span>{c.status} · {c.detail}</span></>;
        if(r.recipient)return <button key={c.title} data-state={c.status}
          onClick={()=>setPerson({row:r.recipient!,check:c})}>{body}<small>서류 열기</small></button>;
        return c.column&&r.worker&&docs?.people[r.worker.key]?
          <button data-state={c.status} key={c.title} onClick={()=>setOpened({row:r.worker!,column:c.column!})}>{body}</button>:
          <div data-state={c.status} key={c.title}>{body}</div>;
      })}</div>
    </article>)}
    {bundle&&<DocumentBundle target={bundle} close={()=>setBundle(undefined)}/>}
    {person&&<RecipientDialog {...person} date={date} close={()=>{setPerson(undefined);setScan({...scan,tick:scan.tick+1});}}/>}
    {opened&&activeDocs&&<RosterDocumentDialog person={opened.row} year={year} docs={activeDocs} column={opened.column} onClose={()=>setOpened(undefined)}/>}
  </section>;
}
