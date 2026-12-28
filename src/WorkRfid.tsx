import RfidImport from './RfidImport';
import {compareRfid,day,time,tagLabel,checkRfid,type Tag} from './lib/rfid-check';
import RfidCheck from './RfidCheck';
import RfidBulkCheck from './RfidBulkCheck';
import PageHeading from './PageHeading';
import { viewTitles } from './lib/navigation';
import { useServiceMonth } from './lib/service-month';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react';
import { requestJson } from './storage';
import { workToday } from './lib/work-tasks';
import { moveWorkCalendar } from '../shared/work-calendar.mjs';
import { rfidMonthDates, rfidScheduled, type RfidDocument, type RfidRecipient, type RfidSettings } from '../shared/work-rfid.mjs';
import './WorkRfid.css';
import './design/rfid-flow.css';
import { StatusChip } from './design/StatusChip';
import { GuideSlide } from './design/GuideSlide';
import { MaterialLine } from './design/MaterialLine';
import { rfidSteps } from './lib/rfid-steps';
import { dayMarks, recipientCounts } from './lib/rfid-day-marks';
import { normalizeNumber } from '../shared/service-calendar.mjs';
import type { ClaimRecipient } from './lib/claim-prep-print';
import { statusMeta } from './design/status';
import type { ClaimPrep } from './lib/claim-prep-print';
import type { ViewId } from './lib/navigation';

type Month = { month: string; rows: RfidRecipient[] };
const emptyPeople:RfidRecipient[]=[];
type Transfers=ReturnType<typeof compareRfid>;
function TagBadge({label}:{label:string}){
  return <b className="rfid-tag" data-status={label}>{label}</b>
}
type Day = { checked: boolean; note: string };
const failure = (e: unknown) => e instanceof Error ? e.message : 'RFID 내역을 저장하지 못했습니다.';
const patternLabels = { weekdays: '평일', monSat: '월~토', custom: '지정일' };

function RfidWorkspace({ transfers, row, month, onSaved, onBusy, claim, onCompare }: { transfers:Transfers; row: RfidRecipient; month: string; onSaved: (doc: RfidDocument) => void; onBusy: (busy: boolean) => void; claim?: ClaimRecipient; onCompare?: (name: string, date: string) => void }) {
  const marks = dayMarks(claim);
  const [settings, setSettings] = useState(row.document.settings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [date, setDate] = useState('');
  // Checks and notes across dates are kept here until saved together in one request.
  const [pending, setPending] = useState<Record<string, Day>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const lock = useRef(false);
  const dates = rfidMonthDates(month), today = workToday();
  const imported:Record<string,Tag[]>={};
  for(const t of transfers){
    if(t.recipientId!==row.id||!day(t.from).startsWith(month+'-'))continue;
    const {from,to,start,end,worker,kind,line}=t;
    (imported[day(from)]??=[]).push({from,to,start,end,worker,kind,line,edited:t.tag==='전송수정'||t.edited});
  }
  const reviews=row.document.reviews??[];
  function tags(d:string){
    if(imported[d])return imported[d];
    const saved=[...(row.document.records[d]?.tags??[])];
    for(const review of reviews){
      const {before,completion}=review;
      if(day(before.from)!==d)continue;
      const index=saved.findIndex(t=>t.from===before.from&&t.to===before.to);
      const current=completion?.after??before;
      if(index<0){
        if(!saved.some(t=>t.from===current.from&&t.to===current.to))saved.push(current);
      }else if(completion && (row.document.records[d]?.updatedAt??'')<completion.updatedAt)saved[index]=current;
    }
    return saved;
  }
  const label=(tag:Tag)=>tagLabel(tag,reviews);
  const savedRecord = (d: string): Day => ({ checked: Boolean(row.document.records[d]?.checked), note: row.document.records[d]?.note ?? '' });
  const record = (d: string): Day => pending[d] ?? savedRecord(d);
  const draft = date ? record(date) : { checked: false, note: '' };
  const pendingDates = Object.keys(pending).sort();
  const settingsDirty = JSON.stringify(settings) !== JSON.stringify(row.document.settings);
  const dayDirty = pendingDates.length > 0;
  const dirty = settingsDirty || dayDirty;
  useEffect(() => { onBusy(busy || dirty); return () => onBusy(false); }, [busy, dirty, onBusy]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const scheduled = dates.filter(d => rfidScheduled(d, row.document.settings, row));
  const checked = scheduled.filter(d => record(d).checked).length;
  const extra = dates.filter(d => !scheduled.includes(d) && record(d).checked).length;
  function selectDate(next: string) {
    if (busy || next === date) return;
    setDate(next); setError('');
  }
  function editDay(d: string, change: Partial<Day>) {
    setNotice('');
    setPending(old => {
      const next = { ...(old[d] ?? savedRecord(d)), ...change }, saved = savedRecord(d), copy = { ...old };
      if (next.checked === saved.checked && next.note === saved.note) delete copy[d]; else copy[d] = next;
      return copy;
    });
  }
  function discardDay(d: string) { setPending(old => { const copy = { ...old }; delete copy[d]; return copy; }); }
  async function saveDays() {
    if (lock.current || !pendingDates.length) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const value = await requestJson<{ document: RfidDocument }>(`/api/work/rfid?month=${month}`, { method: 'PUT', body: JSON.stringify({ kind: 'days', recipientId: row.id, version: row.document.version, days: pendingDates.map(d => ({ date: d, ...pending[d], tags: imported[d] })) }) });
      onSaved(value.document); setPending({});
      setNotice(`${pendingDates.length}일 RFID 내역을 한 번에 저장했습니다.`);
    } catch (e) { setError(failure(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function save(kind: 'settings') {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const value = await requestJson<{ document: RfidDocument }>(`/api/work/rfid?month=${month}`, { method: 'PUT', body: JSON.stringify({ kind, recipientId: row.id, version: row.document.version, settings }) });
      onSaved(value.document);
      setSettings(value.document.settings);
      setNotice('이 달의 서비스 정보를 저장했습니다.');
    } catch (e) { setError(failure(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function reloadLatest() {
    if (lock.current || !window.confirm('저장하지 않은 변경을 버리고 최신 RFID 내역을 불러올까요?')) return;
    lock.current = true; setBusy(true);
    try {
      const value = await requestJson<Month>(`/api/work/rfid?month=${month}`, {cache: 'reload'});
      const latest = value.rows.find(r => r.id === row.id)?.document;
      if (!latest) throw new Error('수급자 내역을 찾을 수 없습니다.');
      onSaved(latest); setSettings(latest.settings); setPending({}); setError(''); setNotice('최신 내역을 불러왔습니다.');
    } catch (e) { setError(failure(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  function updateSettings<K extends keyof RfidSettings>(key: K, value: RfidSettings[K]) { setSettings(old => ({ ...old, [key]: value })); }
  const offset = new Date(`${month}-01T12:00:00Z`).getUTCDay();
  return <div className="rfid-workspace">
    <button className="rfid-settings-toggle" type="button" disabled={busy} aria-expanded={settingsOpen} aria-controls={`rfid-settings-${row.id}`} onClick={() => setSettingsOpen(open => !open)}><span>서비스 정보 <small>{patternLabels[row.document.settings.pattern]} · 총 {row.document.settings.totalDays ?? '—'}일 / {row.document.settings.totalHours ?? '—'}시간{settingsDirty ? ' · 변경됨' : ''}</small></span><ChevronDown size={18} className={settingsOpen ? 'is-open' : ''}/></button>
    <div id={`rfid-settings-${row.id}`} className={`rfid-collapse ${settingsOpen ? 'is-open' : ''}`} inert={!settingsOpen}><div className="rfid-collapse-clip"><form className="rfid-settings" onSubmit={e => { e.preventDefault(); void save('settings'); }}>
      <p>수급자별·월별 서비스 정보입니다. 근무 유형으로 달력의 예정일을 표시합니다.</p>
      <fieldset disabled={busy}><div className="rfid-settings-fields"><label>총 근무일<input type="number" min="0" max={dates.length} step="1" value={settings.totalDays ?? ''} onChange={e => updateSettings('totalDays', e.target.value === '' ? null : Number(e.target.value))} placeholder="일"/></label><label>총 근무시간<input type="number" min="0" max={dates.length * 24} step="0.25" value={settings.totalHours ?? ''} onChange={e => updateSettings('totalHours', e.target.value === '' ? null : Number(e.target.value))} placeholder="시간"/></label><label>근무 유형<select value={settings.pattern} onChange={e => updateSettings('pattern', e.target.value as RfidSettings['pattern'])}>{Object.entries(patternLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
      {settings.pattern === 'custom' && <div className="rfid-custom-dates" role="group" aria-label="지정 근무일 선택">{dates.map(d => <button type="button" aria-pressed={settings.dates.includes(d)} key={d} onClick={() => updateSettings('dates', settings.dates.includes(d) ? settings.dates.filter(x => x !== d) : [...settings.dates, d])}>{Number(d.slice(-2))}</button>)}</div>}
      <label>서비스 내용<textarea aria-label="서비스 내용" maxLength={5000} rows={2} value={settings.notes} onChange={e => updateSettings('notes', e.target.value)} placeholder="예: 오전 방문, 월·수·금 3시간 / 특이사항"/></label>
      </fieldset><div className="rfid-actions"><button type="button" className="secondary-button" disabled={busy || !settingsDirty} onClick={() => setSettings(row.document.settings)}>변경 취소</button><button type="submit" className="primary-button" disabled={busy || !settingsDirty}>{busy ? '저장 중…' : '서비스 정보 저장'}</button></div>
    </form></div></div>
    <div className="rfid-month-summary"><strong>예정 {scheduled.length}일</strong><span className="is-done">확인 {checked}일</span><span>남음 {scheduled.length - checked}일</span>{extra > 0 && <span>예정 외 확인 {extra}일</span>}{dayDirty && <span className="is-pending">저장 전 {pendingDates.length}일</span>}<small>예정일은 근무 유형과 서비스 계약 기간 기준</small></div>
    {dayDirty && <div className="rfid-batch-bar" role="region" aria-label="저장하지 않은 RFID 변경"><span>저장하지 않은 날짜 {pendingDates.length}일 · {pendingDates.map(d => Number(d.slice(-2))).join(', ')}일</span><button type="button" className="secondary-button" disabled={busy} onClick={() => { if (window.confirm('저장하지 않은 RFID 변경을 모두 취소할까요?')) setPending({}); }}>모두 취소</button><button type="button" className="primary-button" disabled={busy} onClick={() => void saveDays()}>{busy ? '저장 중…' : `${pendingDates.length}일 한 번에 저장`}</button></div>}
    {error && <div className="work-day-error" role="alert">{error}<button type="button" className="secondary-button" disabled={busy} onClick={() => void reloadLatest()}>최신 내역 불러오기</button></div>}{notice && <p className="rfid-notice" role="status">{notice}</p>}
    <div className={`rfid-calendar-layout ${date ? 'has-editor' : ''}`}>
      <section className="rfid-calendar" aria-label={`${row.name} ${month} RFID 달력`}><div className="rfid-calendar-heading"><h3>{Number(month.slice(5))}월 RFID 체크</h3><small>날짜를 눌러 확인·비고 작성 · 여러 날짜를 고친 뒤 한 번에 저장</small></div><div className="rfid-calendar-grid">
        {['일', '월', '화', '수', '목', '금', '토'].map((label, i) => <span className={`rfid-weekday day-${i}`} key={label}>{label}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`empty-${i}`} aria-hidden="true"/>)}
        {dates.map(d => { const value = record(d), unsaved = Boolean(pending[d]), planned = scheduled.includes(d); return <button type="button" key={d} disabled={busy} className={`rfid-date ${planned ? 'is-scheduled' : ''} ${value.checked ? 'is-checked' : ''} ${unsaved ? 'is-pending' : ''} ${d === date ? 'is-selected' : ''} ${d === today ? 'is-today' : ''}`} aria-pressed={d === date} aria-label={`${d} ${marks.get(d)?marks.get(d)!.text+' ':''}${tags(d).map(label).join(' ')} ${value.checked ? '확인 완료' : planned ? '확인 전' : '예정 없음'}${value.note ? ' 비고 있음' : ''}${unsaved ? ' 저장 전' : ''}`} onClick={() => selectDate(d)}><span>{Number(d.slice(-2))}{d === today && <small>오늘</small>}</span>{marks.get(d)&&<span className="rfid-mark" data-date={d} data-tone={marks.get(d)!.tone}>{statusMeta(marks.get(d)!.tone).symbol} {marks.get(d)!.text}</span>}{tags(d).map((tag,i)=><TagBadge key={i} label={label(tag)}/>)}<strong>{value.checked ? <><Check size={14}/>확인</> : planned ? '확인 전' : '—'}</strong>{(value.note || unsaved) && <small className="rfid-note-dot">{unsaved ? '저장 전' : '비고'}</small>}</button>; })}
      </div><div className="rfid-calendar-legend"><span>보라 · 예정</span><span>초록 · 확인 완료</span><span>비고 · 작성 내역 있음</span><span>저장 전 · 아직 저장하지 않은 변경</span></div></section>
      <div className="rfid-editor-slide" inert={!date}><div className="rfid-editor-clip"><aside className="rfid-day-editor" aria-label="RFID 업무내역 작성"><header><div><small>{row.name} · RFID 업무내역</small><h3>{date || '날짜 선택'}</h3></div><button className="icon-button" type="button" disabled={busy} aria-label="RFID 업무내역 닫기" onClick={() => selectDate('')}><X size={18}/></button></header>{date && <form onSubmit={e => { e.preventDefault(); void saveDays(); }}>
        <p className="rfid-day-hint">{scheduled.includes(date) ? '서비스 예정일입니다.' : '서비스 예정 외 날짜입니다. 필요하면 확인 내역을 남길 수 있습니다.'}</p>
        {claim&&claim.days.some(v=>v.date===date)&&<section className="rfid-day-compare" aria-label="그날 대조"><h4>그날 대조</h4><ul>{claim.days.filter(v=>v.date===date).map((v,i)=><li key={i} data-tone={v.mark==='open'?'late':v.mark==='reason'?'warn':v.actual?'done':'todo'}>
          <span>계획 {v.plan?`${v.plan.start}–${v.plan.end}`:'—'}</span><span>실제 {v.actual?`${v.actual.start}–${v.actual.end||'종료 없음'}`:'—'}</span>{v.flags.length>0&&<span>{v.flags.join(' · ')}</span>}{v.reason&&<span>사유 {v.reason}</span>}
        </li>)}</ul>{claim.days.some(v=>v.date===date&&v.mark==='open')&&onCompare&&<button type="button" className="secondary-button" onClick={()=>onCompare(claim.name,date)}>대조 결과에서 처리</button>}</section>}
        {tags(date).map((tag,i)=>{
          const result=checkRfid(tag);
          const stamp=(n:number|null)=>n!==null&&day(n)!==date?day(n)+' '+time(n):time(n);
          return <div className="rfid-tag-detail" key={i}>
            <div><TagBadge label={label(tag)}/> {tag.worker} · {tag.kind} · {tag.line}행</div>
            <div>계획 {time(tag.from)} – {stamp(tag.to)}</div>
            <div>실제 {stamp(tag.start)} – {stamp(tag.end)}</div>
            {result!=='정상'&&result!==label(tag)&&<strong>{result}</strong>}
          </div>
        })}
        <label className={`rfid-check-action ${draft.checked ? 'is-checked' : ''}`}><input type="checkbox" checked={draft.checked} disabled={busy || date > today} onChange={e => editDay(date, { checked: e.target.checked })}/><span><strong>RFID 확인 완료</strong><small>{busy ? '저장 중…' : '다른 날짜 변경과 함께 한 번에 저장'}</small></span></label>
        {date > today && <p className="rfid-day-hint">미래 날짜는 비고만 작성할 수 있습니다.</p>}
        <label className="rfid-note-label">비고 <small>선택</small><textarea value={draft.note} disabled={busy} maxLength={5000} rows={6} placeholder="누락, 시간 차이 등 확인이 필요한 내용을 적어 주세요." onChange={e => editDay(date, { note: e.target.value })} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void saveDays(); } }}/></label>
        <div className="rfid-actions"><button type="button" className="secondary-button" disabled={busy || !pending[date]} onClick={() => discardDay(date)}>이 날짜 변경 취소</button><button type="submit" className="primary-button" disabled={busy || !dayDirty}>{busy ? '저장 중…' : dayDirty ? `${pendingDates.length}일 한 번에 저장` : '저장할 변경 없음'}</button></div><small className="rfid-save-hint">{dayDirty ? `저장하지 않은 날짜 ${pendingDates.length}일` : '저장된 내역입니다.'} · Ctrl+Enter로 저장</small>
      </form>}</aside></div></div>
    </div>
  </div>;
}

export default function WorkRfid({ onBusy, userId = '', onOpenManual, navigate }: { onBusy: (busy: boolean) => void; userId?: string; onOpenManual?: () => void; navigate?: (view: ViewId) => void }) {
  const [claim, setClaim] = useState<ClaimPrep | null>(null), [claimTick, setClaimTick] = useState(0);
  const [focus, setFocus] = useState<{ name: string; date?: string } | null>(null);
  const claimOf = (row: RfidRecipient) => claim?.month === month ? claim.recipients.find(c => c.key === (normalizeNumber(row.careNumber ?? "") || `name:${row.name}`)) : undefined;
  const [month, setMonth] = useServiceMonth(), [data, setData] = useState<Month | null>(null);
  const [selected, setSelected] = useState(''), [query, setQuery] = useState(''), [filter, setFilter] = useState('all');
  const [transfers,setTransfers]=useState<Transfers>([]);
  const [planned,setPlanned]=useState(false);
  const [reviewSaving,setReviewSavingState]=useState(false);
  // After an upload or a review is saved, the stored comparison is read again.
  const savingWas=useRef(false);
  const setReviewSaving=(value:boolean)=>{if(savingWas.current&&!value)setClaimTick(n=>n+1);savingWas.current=value;setReviewSavingState(value);};
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  useEffect(() => { onBusy(busy||reviewSaving); return () => onBusy(false); }, [busy, reviewSaving, onBusy]);
  useEffect(() => {
    const reset = () => { setData(null); setSelected(''); setVisited(new Set()); setBusy(false); setRevision(n => n + 1); };
    window.addEventListener('miso-work-session-change', reset);
    return () => window.removeEventListener('miso-work-session-change', reset);
  }, []);
  useEffect(() => {
    let live = true;
    requestJson<ClaimPrep>(`/api/work/claim-prep?month=${month}`, { cache: 'no-store' }).then(v => { if (live) setClaim(v); }).catch(() => { if (live) setClaim(null); });
    return () => { live = false; };
  }, [month, revision, claimTick]);
  const lastRevision = useRef(revision);
  useEffect(() => {
    const reload = revision !== lastRevision.current;
    lastRevision.current = revision;
    let active = true; setLoading(true); setError(''); setData(null);
    void requestJson<Month>(`/api/work/rfid?month=${month}`, reload ? {cache:'reload'} : undefined).then(value => { if (active) setData(value); }).catch(e => { if (active) setError(failure(e)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [month, revision]);
  function leave() { return !busy || window.confirm('저장하지 않은 변경을 버리고 이동할까요?'); }
  function changeMonth(value: string) { if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value) && value !== month && leave()) { setMonth(value); setFocus(null); setSelected(''); setVisited(new Set()); setBusy(false); } }
  const rows = (data?.rows ?? []).filter(r => `${r.name} ${r.identityLabel}`.includes(query.trim()) && (filter === 'all' || r.selected));
  return <section className="work-rfid" aria-label="RFID 업무 관리"><PageHeading title={viewTitles.rfid} description="수급자별 서비스 일정과 한 달의 확인 내역을 함께 관리합니다."><button type="button" className="secondary-button" disabled={loading || busy || reviewSaving} onClick={() => setRevision(n => n + 1)}><RefreshCw size={16}/>새로고침</button></PageHeading>

    <div className="rfid-toolbar"><div className="rfid-month-picker"><button className="secondary-button" aria-label="RFID 이전 달" disabled={busy || reviewSaving || loading || month === '1000-01'} onClick={() => changeMonth(moveWorkCalendar(`${month}-01`, 'month', -1).slice(0, 7))}><ChevronLeft size={18}/></button><label>조회 월<input type="month" min="1000-01" max="9999-12" value={month} disabled={busy || reviewSaving || loading} onChange={e => changeMonth(e.target.value)}/></label><button className="secondary-button" aria-label="RFID 다음 달" disabled={busy || reviewSaving || loading || month === '9999-12'} onClick={() => changeMonth(moveWorkCalendar(`${month}-01`, 'month', 1).slice(0, 7))}><ChevronRight size={18}/></button></div><label>수급자 검색<input type="search" placeholder="이름·운영상 표기" value={query} disabled={busy} onChange={e => setQuery(e.target.value)}/></label><label>대상<select value={filter} disabled={busy} onChange={e => setFilter(e.target.value)}><option value="all">전체 수급자</option><option value="service">이 달의 서비스 수급자</option></select></label></div>
    {claim?.month===month&&(()=>{const steps=rfidSteps({transferVersion:claim.rfidVersion,calendarCount:claim.recipients.filter(r=>r.hasCalendar).length,open:claim.recipients.reduce((n,r)=>n+r.open,0)});return <div className="rfid-flow">
      <ol className="rfid-flow-steps" aria-label="RFID 진행">{steps.map(s=><li key={s.id} data-tone={s.tone}><span className="rfid-flow-label">{s.label}</span><StatusChip tone={s.tone} label={s.text}/></li>)}</ol>
      {steps[0].tone!=='done'?<MaterialLine missing="RFID 전송내역" enables="대조 시작" action={{label:'월 전체 파일 올리기',onClick:()=>(document.getElementById('rfid-month-file') as HTMLInputElement|null)?.click()}}/>
        :steps[1].tone!=='done'?<MaterialLine missing="급여제공 달력" enables="전송내역과 대조" action={{label:'서비스 관리에서 달력 올리기',onClick:()=>navigate?.('recipientServices')}}/>:null}
    </div>;})()}
    {userId&&<GuideSlide view="rfid" item="flow" userId={userId} onOpenManual={onOpenManual}/>}
    <RfidImport focus={focus} onClearFocus={()=>setFocus(null)} people={data?.month===month?data.rows:undefined} key={month+':'+revision} month={month} locked={busy||loading||reviewSaving} onSaving={setReviewSaving}/>

    {error && <p className="work-day-error" role="alert">{error}<button className="secondary-button" onClick={() => setRevision(n => n + 1)}>다시 불러오기</button></p>}
    {loading ? <p role="status">RFID 월간 내역을 불러오는 중입니다.</p> : <div className="rfid-recipients">{rows.map(row => { const open = selected === row.id, count = Object.values(row.document.records).filter(r => r.checked).length; return <section key={row.id} className={`rfid-recipient ${open ? 'is-open' : ''}`}><button type="button" className="rfid-recipient-toggle" aria-expanded={open} aria-controls={`rfid-recipient-${row.id}`} disabled={busy||reviewSaving} onClick={() => { if (leave()) { setVisited(old => new Set([...old, row.id])); setSelected(open ? '' : row.id); setBusy(false); } }}><span className="rfid-avatar">{row.name.slice(0, 1)}</span><span><strong>{row.name}</strong><small>{row.identityLabel || '방문요양'} · {row.selected ? '이 달 서비스 대상' : '서비스 대상 미선택'}{!row.enabled ? ' · 비활성' : ''}</small></span><span className="rfid-recipient-count">{(()=>{const c=recipientCounts(claimOf(row));return <>{c.open>0&&<StatusChip tone="late" label={`미해결 ${c.open}`}/>}{c.reason>0&&<StatusChip tone="warn" label={`사유 ${c.reason}`}/>}{c.sent>0&&<StatusChip tone="done" label={`전송 ${c.sent}일`}/>}</>;})()}확인 {count}일</span><ChevronDown size={20} className={open ? 'is-open' : ''}/></button><div id={`rfid-recipient-${row.id}`} className={`rfid-collapse ${open ? 'is-open' : ''}`} inert={!open}><div className="rfid-collapse-clip">{visited.has(row.id) && <RfidWorkspace claim={claimOf(row)} onCompare={(name,date)=>setFocus({name,date})} transfers={transfers} key={`${month}:${row.id}:${revision}`} row={row} month={month} onBusy={setBusy} onSaved={doc => setData(old => old ? { ...old, rows: old.rows.map(r => r.id === row.id ? { ...r, document: doc } : r) } : old)}/>}</div></div></section>; })}{!rows.length && <p className="empty-state">{data?.rows.length ? '조건에 맞는 수급자가 없습니다.' : '등록된 수급자가 없습니다.'}</p>}</div>}
    <details className="rfid-bulk-fold"><summary>날짜 묶음 점검</summary>
    <RfidCheck onPlanned={setPlanned} onRows={setTransfers} key={revision} month={month} people={data?.month===month?data.rows:emptyPeople} locked={busy||loading} onSaving={setReviewSaving}
      onSaved={(id,document)=>setData(old=>old&&{...old,rows:old.rows.map(row=>row.id===id?{...row,document}:row)})}/>
    {data?.month===month&&<RfidBulkCheck key={'bulk:'+month+':'+revision} month={month} people={data.rows} transfers={transfers} planned={planned} disabled={busy||loading||reviewSaving}
      onSaved={documents=>setData(old=>old&&{...old,rows:old.rows.map(row=>documents[row.id]?{...row,document:documents[row.id]}:row)})}/>}
    </details>
  </section>;
}
