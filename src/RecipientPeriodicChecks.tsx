import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Printer, RefreshCw } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { isDialogBackdropClick } from './lib/modal';
import { printSheet } from './lib/print-sheet';
import { cellStatus, halfRange, itemDeadline, itemKey, periodicItems, type CheckEntry, type Half, type PeriodicItem } from './lib/periodic-checks';
import { currentRecognition, recognitionPeriods, renewalDate } from '../shared/recipient-validity.mjs';
import type { Recipient } from './types';
import './RecipientPeriodicChecks.css';

type Row = { recipientId: string; name: string; careGrade: string; serviceStartDate: string; months: string[]; record: { version: number; items: Record<string, CheckEntry> } };
type Meeting = { version: number; meetingDate: string; appliedDate: string };
type HalfData = { year: number; half: Half; rows: Row[]; meeting: Meeting };
type Auto = { text: string; warn: boolean };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

// The plan and renewal columns only show what is already on the recipient record (no entry here).
function planColumn(recipient: Recipient | undefined): Auto {
  if (!recipient) return { text: '—', warn: false };
  const requirement = recipient?.planSummary?.regularRequirement;
  if (!requirement) return { text: recipient?.planSummary?.executionCurrent ? `실행 중 ~${recipient.planSummary.executionCurrent.executionEndDate ?? ''}` : '계획 정보 없음', warn: false };
  if (requirement.status === 'completed') return { text: `완료 (마감 ${requirement.deadline})`, warn: false };
  return { text: `${requirement.deadlinePassed ? '마감 지남' : '통보 필요'} ${requirement.deadline}`, warn: requirement.deadlinePassed };
}
function renewalColumn(recipient: Recipient | undefined, date: string): Auto {
  if (!recipient) return { text: '—', warn: false };
  const recognition = currentRecognition(recognitionPeriods(recipient), date);
  if (!recognition?.endDate) return { text: '인정기간 미등록', warn: false };
  const renewal = renewalDate(recognition.endDate);
  return renewal ? { text: renewal, warn: date >= renewal } : { text: '인정기간 미등록', warn: false };
}

function Modal({ label, open, onClose, children }: { label: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open && !ref.current?.open) ref.current?.showModal(); if (!open && ref.current?.open) ref.current.close(); }, [open]);
  return <dialog ref={ref} className="periodic-dialog" aria-label={label} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (isDialogBackdropClick(event)) onClose(); }}>{open && children}</dialog>;
}

export default function RecipientPeriodicChecks({ recipients, onDirty, onBusy }: { recipients: Recipient[]; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void }) {
  const now = today();
  const [year, setYear] = useState(() => Number(now.slice(0, 4))), [half, setHalf] = useState<Half>(() => (Number(now.slice(5, 7)) <= 6 ? 1 : 2));
  const [data, setData] = useState<HalfData | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [query, setQuery] = useState('');
  // Unsaved checks: recipient id → storage key → entry (null = remove).
  const [pending, setPending] = useState<Record<string, Record<string, CheckEntry | null>>>({});
  const [editing, setEditing] = useState<{ row: Row; item: PeriodicItem } | null>(null);
  const [meeting, setMeeting] = useState({ meetingDate: '', appliedDate: '' });
  const request = useRef(0);
  const pendingCount = Object.values(pending).reduce((sum, items) => sum + Object.keys(items).length, 0);
  const meetingDirty = Boolean(data && (meeting.meetingDate !== data.meeting.meetingDate || meeting.appliedDate !== data.meeting.appliedDate));
  const dirty = pendingCount > 0 || meetingDirty;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);

  // keep: on refresh, unsaved checks stay for recipients nobody else changed meanwhile; the rest are dropped.
  async function load(targetYear = year, targetHalf = half, keep = false) {
    const run = ++request.current; setLoading(true); setError('');
    try {
      const value = await requestJson<HalfData>(`/api/work/periodic-checks/${targetYear}/${targetHalf}`);
      if (run !== request.current) return;
      const versions = new Map((data?.rows ?? []).map(r => [r.recipientId, r.record.version]));
      const kept = keep ? Object.fromEntries(Object.entries(pending).filter(([id]) => value.rows.find(r => r.recipientId === id)?.record.version === versions.get(id))) : {};
      const dropped = Object.keys(pending).length - Object.keys(kept).length;
      const keepMeeting = keep && meetingDirty && value.meeting.version === data?.meeting.version;
      setData(value); setPending(kept);
      setMeeting(keepMeeting ? meeting : { meetingDate: value.meeting.meetingDate, appliedDate: value.meeting.appliedDate });
      if (keep && meetingDirty && !keepMeeting) setNotice('회의 기록이 다른 화면에서 변경되어 최신 내용으로 갱신했습니다. 날짜를 다시 확인해 주세요.');
      else if (keep && dropped) setNotice(`다른 화면에서 바뀐 ${dropped}명의 저장 전 체크를 버리고 최신 내용을 불러왔습니다. 다시 확인해 주세요.`);
    } catch (cause) { if (run === request.current) setError(failure(cause, '정기 평가 현황을 불러오지 못했습니다.')); }
    finally { if (run === request.current) setLoading(false); }
  }
  function refresh() {
    if (busy || (dirty && !window.confirm('새로고침합니다. 다른 화면에서 바뀐 수급자의 저장 전 체크는 버려지고, 나머지는 유지됩니다. 계속할까요?'))) return;
    setNotice(''); void load(year, half, true);
  }
  useEffect(() => { void load(year, half); }, [year, half]); // eslint-disable-line react-hooks/exhaustive-deps

  function move(nextYear: number, nextHalf: Half) {
    if (busy || loading || (nextYear === year && nextHalf === half)) return;
    if (dirty && !window.confirm('저장하지 않은 평가 체크·사례관리 회의 입력을 버리고 이동할까요?')) return;
    setNotice(''); setData(null); setPending({}); setLoading(true); setYear(nextYear); setHalf(nextHalf);
  }
  const entryOf = (row: Row, key: string) => { const change = pending[row.recipientId]; return change && key in change ? change[key] : row.record.items[key] ?? null; };
  function stage(row: Row, key: string, entry: CheckEntry | null) {
    setNotice('');
    setPending(old => {
      const next = { ...(old[row.recipientId] ?? {}) };
      if (JSON.stringify(row.record.items[key] ?? null) === JSON.stringify(entry)) delete next[key]; else next[key] = entry;
      const copy = { ...old }; if (Object.keys(next).length) copy[row.recipientId] = next; else delete copy[row.recipientId]; return copy;
    });
  }
  async function saveAll() {
    if (!data || !pendingCount || busy || loading) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const changes = Object.entries(pending).map(([recipientId, items]) => ({ recipientId, version: data.rows.find(r => r.recipientId === recipientId)?.record.version ?? 0, items }));
      const result = await requestJson<{ saved: { recipientId: string; record: Row['record'] }[] }>(`/api/work/periodic-checks/${year}/records`, { method: 'PUT', body: JSON.stringify({ changes }) });
      const byId = new Map(result.saved.map(s => [s.recipientId, s.record]));
      setData(old => old && { ...old, rows: old.rows.map(r => byId.has(r.recipientId) ? { ...r, record: byId.get(r.recipientId)! } : r) });
      setPending({}); setNotice(`${changes.length}명의 평가 체크 ${pendingCount}건을 한 번에 저장했습니다.`);
    } catch (cause) { setError(failure(cause, '평가 체크를 저장하지 못했습니다. 입력은 유지됩니다.')); }
    finally { setBusy(false); }
  }
  async function saveMeeting() {
    if (!data || busy || loading) return;
    setBusy(true); setError(''); setNotice('');
    try { const saved = await requestJson<Meeting>(`/api/work/periodic-checks/${year}/${half}/meeting`, { method: 'PUT', body: JSON.stringify({ version: data.meeting.version, ...meeting }) }); setData(old => old && { ...old, meeting: saved }); setNotice('사례관리 회의를 저장했습니다.'); }
    catch (cause) { setError(failure(cause, '사례관리 회의를 저장하지 못했습니다.')); }
    finally { setBusy(false); }
  }

  const byId = useMemo(() => new Map(recipients.map(r => [r.id, r])), [recipients]);
  const rows = useMemo(() => (data?.rows ?? []).filter(r => r.name.includes(query.trim())), [data, query]);
  const cellOf = (row: Row, item: PeriodicItem) => { const entry = entryOf(row, itemKey(item.id, half)); return { entry, status: cellStatus(entry, itemDeadline(item, year, half, row.serviceStartDate), now) }; };
  const counts = (data?.rows ?? []).flatMap(row => periodicItems.map(item => cellOf(row, item).status.kind));
  const range = halfRange(year, half), halfLabel = half === 1 ? '상반기' : '하반기';
  const meetingDue = data?.meeting.meetingDate ? addDays(data.meeting.meetingDate, 30) : '';
  const thisYear = Number(now.slice(0, 4)), firstYear = Math.min(thisYear - 2, year), lastYear = Math.max(thisYear + 1, year);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);

  return <section className="periodic-checks" aria-label="정기 평가 현황">
    <PageHeading guide="periodicChecks" title="정기 평가 현황" description="롱텀케어에서 실시한 정기 평가의 실시일만 체크해, 누가 아직 안 했고 언제까지인지 한눈에 봅니다.">
      <button type="button" className="secondary-button" disabled={busy || loading} onClick={refresh}><RefreshCw size={16} />새로고침</button>
      <button type="button" className="secondary-button" disabled={busy || loading || !rows.length || pendingCount > 0} title={pendingCount ? '저장 후 인쇄해 주세요.' : undefined}
        onClick={() => void printChecks(year, halfLabel, rows, half, now, byId, data?.meeting)}><Printer size={16} />현황 인쇄</button>
    </PageHeading>
    <div className="periodic-toolbar">
      <div className="periodic-period">
        <button type="button" className="secondary-button" aria-label="이전 반기" disabled={busy || loading} onClick={() => half === 2 ? move(year, 1) : move(year - 1, 2)}><ChevronLeft size={18} /></button>
        <label className="sr-only" htmlFor="periodic-year">조회 연도</label>
        <select id="periodic-year" aria-label="조회 연도" value={year} disabled={busy || loading} onChange={event => move(Number(event.target.value), half)}>{years.map(y => <option key={y} value={y}>{y}년</option>)}</select>
        {([1, 2] as Half[]).map(h => <button key={h} type="button" className={h === half ? 'primary-button' : 'secondary-button'} aria-pressed={h === half} disabled={busy || loading} onClick={() => move(year, h)}>{h === 1 ? '상반기' : '하반기'}</button>)}
        <button type="button" className="secondary-button" aria-label="다음 반기" disabled={busy || loading} onClick={() => half === 1 ? move(year, 2) : move(year + 1, 1)}><ChevronRight size={18} /></button>
        <small>{range.start} ~ {range.end}</small>
      </div>
      <label>이름 검색<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="수급자 이름" /></label>
      <div className="periodic-summary" aria-label="정기 평가 요약">
        <span>대상 <strong>{data?.rows.length ?? 0}</strong>명</span>
        <span className="is-done">완료 <strong>{counts.filter(k => k === 'done' || k === 'na').length}</strong>/{counts.length}</span>
        <span className="is-overdue">기한 지남 <strong>{counts.filter(k => k === 'overdue').length}</strong>건</span>
      </div>
    </div>
    {data && <fieldset className="periodic-meeting" aria-label="사례관리 회의">
      <legend>사례관리 회의 <small>기관 단위 · 반기 1회 · 회의 다음 날부터 30일 안에 반영</small></legend>
      <label>회의일<input type="date" min={range.start} max={range.end} value={meeting.meetingDate} disabled={busy || loading} onChange={event => { const value = event.target.value; setMeeting(m => ({ meetingDate: value, appliedDate: value ? m.appliedDate : '' })); }} /></label>
      <label>반영일<input type="date" min={meeting.meetingDate ? addDays(meeting.meetingDate, 1) : undefined} max={meeting.meetingDate ? addDays(meeting.meetingDate, 30) : undefined} value={meeting.appliedDate} disabled={busy || loading || !meeting.meetingDate} onChange={event => setMeeting(m => ({ ...m, appliedDate: event.target.value }))} /></label>
      <span className={!data.meeting.meetingDate ? 'is-overdue' : data.meeting.appliedDate ? 'is-done' : ''}>{!data.meeting.meetingDate ? `${halfLabel} 회의 미실시` : data.meeting.appliedDate ? '반영 완료' : `반영 기한 ${meetingDue}`}</span>
      <button type="button" className="secondary-button" disabled={busy || loading || (meeting.meetingDate === data.meeting.meetingDate && meeting.appliedDate === data.meeting.appliedDate)} onClick={() => void saveMeeting()}>회의 저장</button>
    </fieldset>}
    {error && <p role="alert" className="work-day-error">{error}</p>}
    {notice && <p role="status" className="work-notice">{notice}</p>}
    {pendingCount > 0 && <div className="periodic-batch-bar" role="region" aria-label="저장하지 않은 평가 체크">
      <span>저장하지 않은 평가 체크 {pendingCount}건</span>
      <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => { if (window.confirm('저장하지 않은 평가 체크를 모두 취소할까요?')) setPending({}); }}>모두 취소</button>
      <button type="button" className="primary-button" disabled={busy || loading} onClick={() => void saveAll()}>{busy ? '저장 중…' : `${pendingCount}건 한 번에 저장`}</button>
    </div>}
    {loading && !data ? <p role="status">정기 평가 현황을 불러오는 중입니다.</p> : data && <div className="periodic-table-scroll wide-table-scroll">
      <table className="periodic-table">
        <caption className="sr-only">{year}년 {halfLabel} 수급자 정기 평가 현황</caption>
        <thead><tr>
          <th scope="col" className="periodic-name-col">수급자</th>
          {periodicItems.map(item => <th scope="col" key={item.id}><span>{item.label}</span><small>{item.cycle === 'year' ? '연 1회' : '반기 1회'}</small></th>)}
          <th scope="col" className="periodic-auto"><span>계획 통보</span><small>자동 표시</small></th>
          <th scope="col" className="periodic-auto"><span>인정 갱신</span><small>자동 표시</small></th>
        </tr></thead>
        <tbody>{rows.map(row => {
          const recipient = byId.get(row.recipientId), plan = planColumn(recipient), renewal = renewalColumn(recipient, now);
          const isNew = row.serviceStartDate >= range.start && row.serviceStartDate <= range.end;
          return <tr key={row.recipientId}>
            <th scope="row" className="periodic-name-col"><strong>{row.name}</strong><small>{row.careGrade}{isNew ? ` · 신규 ${row.serviceStartDate.slice(5).replace('-', '.')} 시작` : ''}</small></th>
            {periodicItems.map(item => {
              const { entry, status } = cellOf(row, item), key = itemKey(item.id, half), unsaved = Boolean(pending[row.recipientId] && key in pending[row.recipientId]);
              return <td key={item.id} className={`periodic-cell is-${status.kind}${unsaved ? ' is-pending' : ''}`}>
                <button type="button" disabled={busy || loading} title={entry && 'na' in entry && entry.reason ? entry.reason : undefined} aria-label={`${row.name} ${item.label}: ${status.text}${unsaved ? ' 저장 전' : ''}. 실시일 체크`} onClick={() => setEditing({ row, item })}>
                  <span>{status.text}</span>{unsaved && <small>저장 전</small>}
                </button>
              </td>;
            })}
            <td className={`periodic-auto${plan.warn ? ' is-overdue' : ''}`}>{plan.text}</td>
            <td className={`periodic-auto${renewal.warn ? ' is-overdue' : ''}`}>{renewal.text}</td>
          </tr>;
        })}</tbody>
      </table>
      {!rows.length && <p className="periodic-empty">{data.rows.length ? '검색에 맞는 수급자가 없습니다.' : `${year}년 ${halfLabel}에 서비스 대상으로 지정된 수급자가 없습니다. 서비스 관리·매칭에서 월별 대상을 확인해 주세요.`}</p>}
    </div>}
    <Modal label="정기 평가 체크" open={Boolean(editing)} onClose={() => setEditing(null)}>
      {editing && <CheckEditor key={`${editing.row.recipientId}:${editing.item.id}`} row={editing.row} item={editing.item} year={year} half={half}
        entry={entryOf(editing.row, itemKey(editing.item.id, half))} onClose={() => setEditing(null)}
        onApply={entry => { stage(editing.row, itemKey(editing.item.id, half), entry); setEditing(null); }} />}
    </Modal>
  </section>;
}

function CheckEditor({ row, item, year, half, entry, onApply, onClose }: { row: Row; item: PeriodicItem; year: number; half: Half; entry: CheckEntry | null; onApply: (entry: CheckEntry | null) => void; onClose: () => void }) {
  const period = item.cycle === 'year' ? { start: `${year}-01-01`, end: `${year}-12-31` } : halfRange(year, half);
  const [na, setNa] = useState(Boolean(entry && 'na' in entry)), [date, setDate] = useState(entry && 'date' in entry ? entry.date : ''), [reason, setReason] = useState(entry && 'na' in entry ? entry.reason : ''), [error, setError] = useState('');
  function apply() {
    if (na) { if (reason.trim().length > 100) { setError('사유는 100자 이내로 적어 주세요.'); return; } onApply({ na: true, reason: reason.trim() }); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < period.start || date > period.end) { setError(`${period.start}부터 ${period.end} 사이의 실시일을 입력해 주세요.`); return; }
    onApply({ date });
  }
  return <form className="periodic-form" onSubmit={event => { event.preventDefault(); apply(); }}>
    <header><h2>{row.name} · {item.label}</h2><small>롱텀케어에 입력한 뒤 실시한 날짜만 체크합니다. {item.cycle === 'year' ? '연 1회' : '반기 1회'} · {period.start} ~ {period.end}</small></header>
    <label>실시일<input type="date" min={period.start} max={period.end} value={date} disabled={na} onChange={event => { setDate(event.target.value); setError(''); }} /></label>
    <label className="periodic-check"><input type="checkbox" checked={na} onChange={event => { setNa(event.target.checked); setError(''); }} />해당 없음</label>
    {na && <label>사유<input value={reason} maxLength={100} onChange={event => setReason(event.target.value)} placeholder="예: 입원, 반기 중 계약 종료" /></label>}
    {error && <p role="alert" className="work-day-error">{error}</p>}
    <small>적용한 내용은 상단의 ‘한 번에 저장’으로 저장됩니다.</small>
    <div className="periodic-actions">
      {entry && <button type="button" className="danger-button" onClick={() => onApply(null)}>체크 취소</button>}
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button>
      <button type="submit" className="primary-button">적용</button>
    </div>
  </form>;
}

const paperCss = `@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11px}h1{margin:0 0 4px;font-size:18px;color:#1f2d4d}p{margin:0 0 6px;font-size:10px;color:#444}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th,td{border:1px solid #555;padding:5px 3px;text-align:center;vertical-align:middle;font-size:10.5px;word-break:keep-all;overflow-wrap:anywhere}thead th{background:#e8ecf4;color:#1f2d4d}tbody th{text-align:left;padding-left:5px}tr{break-inside:avoid}.no{width:4%}.name{width:11%}.overdue{color:#a3261b;font-weight:700;background:#fbe1de}.soon{color:#7a5200;background:#fff3d1}.done{color:#1f5d2e}.na,.due{color:#666}`;

async function printChecks(year: number, halfLabel: string, rows: Row[], half: Half, today: string, byId: Map<string, Recipient>, meeting?: Meeting) {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const title = `${year}년 ${halfLabel} 정기 평가 현황`;
  const markup = renderToStaticMarkup(<>
    <h1>{title}</h1>
    <p>출력일 {today} · 대상 {rows.length}명 · 사례관리 회의 {meeting?.meetingDate || '미실시'}{meeting?.appliedDate ? ` (반영 ${meeting.appliedDate})` : ''} · 칸은 롱텀케어 실시일입니다.</p>
    <table>
      <thead><tr><th className="no">No</th><th className="name">수급자</th>{periodicItems.map(item => <th key={item.id}>{item.label}</th>)}<th>계획 통보</th><th>인정 갱신</th></tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.recipientId}>
        <td className="no">{index + 1}</td><th className="name">{row.name}</th>
        {periodicItems.map(item => { const status = cellStatus(row.record.items[itemKey(item.id, half)] ?? null, itemDeadline(item, year, half, row.serviceStartDate), today); return <td key={item.id} className={status.kind}>{status.text}</td>; })}
        <td>{planColumn(byId.get(row.recipientId)).text}</td><td>{renewalColumn(byId.get(row.recipientId), today).text}</td>
      </tr>)}</tbody>
    </table>
  </>);
  printSheet(title, paperCss, markup);
}
