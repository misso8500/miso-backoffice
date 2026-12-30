import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requestJson } from './storage';
import { useServiceMonth } from './lib/service-month';
import { moveWorkCalendar } from '../shared/work-calendar.mjs';
import { claimRulesFor, compareCalendar } from './lib/calendar-comparison';
import { evidence, reviewCases, type ReviewCase, type ReviewEvent } from '../shared/calendar-exceptions.mjs';
import { casesByRecipient, dayCells, recipientSummary } from '../shared/rfid-compare-view.mjs';
import { compareTransfers, type Transfer } from '../shared/rfid-import.mjs';
import { normalizeNumber } from '../shared/service-calendar.mjs';
import { parseTransfers } from './lib/rfid-import';
import { compareRfid, parseRfid } from './lib/rfid-check';
import { entriesToTransfers } from './lib/rfid-recipient-replace';
import type { Comparison } from '../shared/calendar-comparison.mjs';
import type { RfidRecipient } from '../shared/work-rfid.mjs';
import type { ViewId } from './lib/navigation';
import { FileDrop } from './design/FileDrop';
import { useCalendarImport, type CalendarCandidate, type CalendarRow } from './ServiceCalendarImport';
import RfidCompareCalendar, { planText, sentText, ResultChip, type CompareFilter } from './RfidCompareCalendar';
import RfidCompareList, { caseKey } from './RfidCompareList';
import RfidDayActions from './RfidDayActions';
import ManualRecordDialog from './ManualRecordDialog';
import RfidCheck from './RfidCheck';
import RfidBulkCheck from './RfidBulkCheck';
import ScheduleChangeDialog, { ChangeHistory, WARNING_TEXT, type ChangeDraft } from './ScheduleChangeDialog';
import ScheduleChangeImageDialog from './ScheduleChangeImageDialog';
import type { Share } from '../shared/schedule-change-image-layout.mjs';
import { activeChanges, canRevert, effectivePlan, type Change, type PlanVisit, type PlanWarning } from '../shared/schedule-changes.mjs';
import './design/rfid-compare.css';

type Batch = { version: number; updatedAt: string | null; through?: string; rows: Transfer[]; replacements?: unknown[] };
type Month = { month: string; rows: RfidRecipient[] };
type ServiceMonth = { month: string; version: number; rows: CalendarRow[] };
const seoulNow = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19);
const failure = (e: unknown) => e instanceof Error ? e.message : '자료를 불러오지 못했습니다.';
const shortDate = (iso: string) => { const d = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${d.slice(5, 7)}/${d.slice(8, 10)}`; };
const emptyPeople: RfidRecipient[] = [];
const noChanges: Change[] = [];
const noShares: Share[] = [];
type Effective = { visits: PlanVisit[]; warnings: PlanWarning[] };

export default function RfidCompareView({ onBusy }: { onBusy: (busy: boolean) => void; navigate?: (view: ViewId) => void; userId?: string }) {
  const [month, setMonth] = useServiceMonth();
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Month | null>(null);
  const [batch, setBatch] = useState<Batch>();
  const [events, setEvents] = useState<ReviewEvent[]>();
  const [service, setService] = useState<ServiceMonth>();
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false), [checkSaving, setCheckSaving] = useState(false), [calendarBusy, setCalendarBusy] = useState(false);
  const [selectedNumber, setSelectedNumber] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'calendar' | 'list'>('calendar');
  const [filter, setFilter] = useState<CompareFilter>('all');
  const [openDate, setOpenDate] = useState('');
  const [openKey, setOpenKey] = useState('');
  const [file, setFile] = useState<Awaited<ReturnType<typeof parseTransfers>>>();
  const [replaceOk, setReplaceOk] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false), [timeInput, setTimeInput] = useState('');
  const [now, setNow] = useState(seoulNow);
  const [transfers, setTransfers] = useState<ReturnType<typeof compareRfid>>([]);
  const [planned, setPlanned] = useState(false);
  const [manual, setManual] = useState<Comparison>();
  const [changesBy, setChangesBy] = useState<{ month: string; map: Map<string, Change[]> }>({ month: '', map: new Map() });
  const [sharesBy, setSharesBy] = useState<{ month: string; map: Map<string, Share[]> }>({ month: '', map: new Map() });
  const [changeDate, setChangeDate] = useState('');
  const [imageOpen, setImageOpen] = useState(false);
  // 대체 요양보호사는 서비스 매칭과 같은 근로자 명부(사용 중인 사람)에서 고른다. 처음 창을 열 때 한 번 읽는다.
  const [staffList, setStaffList] = useState<{ id: string; name: string }[]>();
  useEffect(() => {
    if (!changeDate || staffList) return;
    let live = true;
    requestJson<{ workers?: { id: string; name: string; enabled?: boolean; isDraft?: boolean }[] }>('/api/work/service-workers', { cache: 'no-store' })
      .then(v => { if (live) setStaffList((v?.workers ?? []).filter(w => w.enabled !== false && !w.isDraft).map(w => ({ id: w.id, name: w.name }))); })
      .catch(e => { if (live) { setStaffList([]); setError(failure(e)); } });
    return () => { live = false; };
  }, [changeDate, staffList]);
  const [drafts, setDrafts] = useState<Set<string>>(() => new Set());
  const draftSetters = useRef(new Map<string, (d: boolean) => void>());
  const draftFor = useCallback((key: string) => {
    let set = draftSetters.current.get(key);
    if (!set) {
      set = (d: boolean) => setDrafts(old => old.has(key) === d ? old : (n => (d ? n.add(key) : n.delete(key), n))(new Set(old)));
      draftSetters.current.set(key, set);
    }
    return set;
  }, []);
  const calendarInput = useRef<HTMLInputElement>(null), rfidInput = useRef<HTMLInputElement>(null);
  const calendar = useCalendarImport(month, service?.month === month ? service.rows : [], service?.version ?? 0, setCalendarBusy);
  const dirty = !!file || calendar.pending.length > 0 || drafts.size > 0;
  const busy = saving || checkSaving || calendarBusy;
  useEffect(() => { onBusy(busy || dirty); return () => onBusy(false); }, [busy, dirty, onBusy]);
  useEffect(() => { const t = window.setInterval(() => setNow(seoulNow()), 60000); return () => window.clearInterval(t); }, []);

  useEffect(() => {
    // 다시 불러오기·달 이동 때 앞 요청을 취소한다. 결과만 버리면 서버에는 같은 조회가 겹쳐 쌓인다.
    let live = true;
    const abort = new AbortController();
    setError(''); setData(null); setBatch(undefined); setEvents(undefined);
    const opt = { cache: 'no-store' as RequestCache, signal: abort.signal };
    Promise.all([
      requestJson<Month>(`/api/work/rfid?month=${month}`, opt),
      requestJson<Batch>(`/api/work/rfid-imports?month=${month}`, opt),
      requestJson<ReviewEvent[]>(`/api/work/calendar-reviews?month=${month}`, opt),
    ]).then(([rfid, imported, reviews]) => { if (live) { setData(rfid); setBatch(imported); setEvents(reviews); setTimeInput(imported.through ?? ''); } })
      .catch(e => { if (live) setError(failure(e)); });
    requestJson<ServiceMonth>(`/api/work/service-month?month=${month}`, opt).then(v => { if (live) setService(v); }).catch(e => { if (live) { setService(undefined); setError(failure(e)); } });
    return () => { live = false; abort.abort(); };
  }, [month, revision]);

  const rawPeople = data?.month === month ? data.rows : emptyPeople;
  // 수급자마다 일정 변경 기록을 읽는다. 기록이 있으면 달력 대신 변경을 합친 계획으로 대조한다.
  useEffect(() => {
    if (data?.month !== month) return;
    let live = true;
    // 그 달 전체를 한 번에 받는다. 수급자마다 따로 부르면 서버의 DB 연결 하나에 요청이 몰려 500·503이 난다.
    const abort = new AbortController();
    const ids = data.rows.filter(r => r.selected || r.schedule?.length).map(r => r.id);
    requestJson<{ changes?: Change[]; shares?: (Share & { recipientId: string })[] }>(`/api/work/schedule-changes?month=${month}`, { cache: 'no-store', signal: abort.signal })
      .then(v => {
        if (!live) return;
        const changes = new Map<string, Change[]>(ids.map(id => [id, []])), shares = new Map<string, Share[]>(ids.map(id => [id, []]));
        for (const c of Array.isArray(v?.changes) ? v.changes : []) changes.get(c.recipientId)?.push(c);
        for (const s of Array.isArray(v?.shares) ? v.shares : []) shares.get(s.recipientId)?.push(s);
        setChangesBy({ month, map: changes }); setSharesBy({ month, map: shares });
      })
      .catch(e => { if (live) setError(failure(e)); });
    return () => { live = false; abort.abort(); };
  }, [data, month]);
  const changeMap = changesBy.month === month ? changesBy.map : undefined;
  const plans = useMemo(() => {
    const out = new Map<string, Effective>();
    for (const row of rawPeople) { const list = changeMap?.get(row.id); if (list?.length) out.set(row.id, effectivePlan(row.schedule ?? [], list)); }
    return out;
  }, [rawPeople, changeMap]);
  const people = useMemo(() => plans.size ? rawPeople.map(row => { const p = plans.get(row.id); return p ? { ...row, schedule: p.visits } : row; }) : rawPeople, [rawPeople, plans]);
  const through = batch?.through ?? '';
  const report = useMemo(() => batch ? compareCalendar(people, batch.rows, now, through, { claimRules: claimRulesFor(month) }) : [], [people, batch, now, through, month]);
  const cases = useMemo(() => reviewCases(report, events ?? [], { claimRules: claimRulesFor(month) }), [report, events, month]);
  const byNumber = useMemo(() => casesByRecipient(cases) as unknown as Map<string, ReviewCase[]>, [cases]);
  const roster = useMemo(() => people.filter(r => r.selected || r.schedule?.length).map(row => {
    const number = normalizeNumber(row.careNumber ?? '');
    const own = byNumber.get(number) ?? [];
    return { row, number, cases: own, summary: recipientSummary(own), hasCalendar: !!row.schedule?.length };
  }).sort((a, b) => b.summary.open - a.summary.open || Number(b.hasCalendar) - Number(a.hasCalendar) || a.row.name.localeCompare(b.row.name, 'ko')), [people, byNumber]);
  const shownRoster = roster.filter(r => r.row.name.includes(query.trim()));
  const current = roster.find(r => r.number === selectedNumber) ?? roster[0];
  // 처음 고른 사람을 붙잡아 둔다. 조치로 명단 순서가 바뀌어도 화면이 다른 사람으로 넘어가지 않게.
  useEffect(() => { if (!selectedNumber && roster[0]) setSelectedNumber(roster[0].number); }, [selectedNumber, roster]);
  const cells = useMemo(() => dayCells(current?.cases ?? []), [current]);
  const withCalendar = roster.filter(r => r.hasCalendar).length;
  const m = Number(month.slice(5));

  function leave() { return !dirty || window.confirm('저장하지 않은 변경을 버리고 이동할까요?'); }
  function changeMonth(step: number) {
    if (busy || !leave()) return;
    setFile(undefined); calendar.clear(); setSelectedNumber(''); setOpenDate(''); setOpenKey(''); setFilter('all'); setNotice(''); setTimeOpen(false);
    setMonth(moveWorkCalendar(`${month}-01`, 'month', step).slice(0, 7));
  }
  function pick(number: string) { if (!leaveDraft()) return; setSelectedNumber(number); setFilter('all'); setOpenDate(''); setOpenKey(''); }
  function leaveDraft() { return !drafts.size || window.confirm('저장하지 않은 변경을 버리고 이동할까요?'); }
  async function run(action: () => Promise<void>) {
    setSaving(true); setError(''); setNotice('');
    try { await action(); } catch (e) { setError(failure(e)); } finally { setSaving(false); }
  }
  function readTransfers(files: File[]) {
    const source = files[0];
    if (source) void run(async () => { setFile(undefined); setReplaceOk(false); setFile(await parseTransfers(await source.arrayBuffer(), month)); });
  }
  const diff = useMemo(() => batch && file && compareTransfers(batch.rows, file.rows), [batch, file]);
  function saveTransfers() {
    if (!batch || !file) return;
    void run(async () => {
      const saved = await requestJson<Batch>(`/api/work/rfid-imports?month=${month}`, { method: 'PUT', body: JSON.stringify({ version: batch.version, rows: file.rows, confirmChanges: replaceOk }) });
      setBatch(old => ({ ...saved, through: saved.through ?? old?.through })); setFile(undefined);
      setNotice(`전송내역 ${saved.rows.length}건 등록`);
    });
  }
  async function saveCalendars(items: CalendarCandidate[], version: number) {
    const calendars = items.map(({ recipientId, entries, name, number, before }) => ({ recipientId, entries, name, number, replace: !!before.length }));
    await requestJson(`/api/work/service-month?month=${month}`, { method: 'PUT', body: JSON.stringify({ version, calendars }) });
    setRevision(n => n + 1);
  }
  const monthEnd = (() => { const d = new Date(Date.parse(month + '-01T00:00Z')); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10) + 'T23:59'; })();
  const maxTime = now.slice(0, 16) < monthEnd ? now.slice(0, 16) : monthEnd;
  function applyThrough() {
    if (!batch) return;
    void run(async () => {
      const saved = await requestJson<{ through: string }>(`/api/work/rfid-coverage?month=${month}`, { method: 'PUT', body: JSON.stringify({ version: batch.version, previous: batch.through ?? '', through: timeInput }) });
      setBatch({ ...batch, through: saved.through }); setTimeOpen(false);
    });
  }
  async function record(entry: ReviewCase, decision: { reason: string; note: string; done: boolean }) {
    setSaving(true); setError(''); setNotice('');
    try {
      const body = { ...decision, version: batch?.version ?? 0, previous: entry.history.at(-1)?.seq ?? 0, signature: evidence(entry.item), orphan: entry.orphan };
      setEvents(await requestJson<ReviewEvent[]>(`/api/work/calendar-reviews?month=${month}`, { method: 'PUT', body: JSON.stringify(body) }));
    } catch (e) { setError(failure(e)); throw e; } finally { setSaving(false); }
  }
  function uploadRfid(files: File[]) {
    const source = files[0], who = current;
    if (!source || !who || !batch) return;
    void run(async () => {
      const { entries, errors } = await parseRfid(await source.arrayBuffer());
      const { rows, skipped } = entriesToTransfers(entries, month, who.number, batch.rows);
      if (!rows.length && errors.length) throw Error(`읽지 못한 행 ${errors.length}건뿐이라 바꾸지 않았습니다(${errors[0]}).`);
      if (!rows.length && !window.confirm(`파일에 읽을 전송 행이 없습니다. ${who.row.name}의 ${m}월 전송내역을 비울까요?`)) return;
      if (rows.length && errors.length && !window.confirm(`${errors.length}행을 읽지 못했습니다(${errors[0]}). 나머지 ${rows.length}건으로 바꿀까요?`)) return;
      const saved = await requestJson<Batch & { replaced: { before: number; after: number } }>(`/api/work/rfid-imports/recipient?month=${month}`, { method: 'PUT', body: JSON.stringify({ number: who.number, rows, version: batch.version, fileName: source.name }) });
      setBatch(old => ({ ...old, version: saved.version, updatedAt: saved.updatedAt, rows: saved.rows }));
      const result = saved.version === batch.version ? `${who.row.name} 전송내역 바뀐 내용 없음` : `${who.row.name} 전송내역 ${saved.replaced.before}건 → ${saved.replaced.after}건`;
      setNotice(skipped ? `${result} · ${skipped}건 미전송 행 제외` : result);
    });
  }
  const renderActions = (entry: ReviewCase): ReactNode => <RfidDayActions key={caseKey(entry)} entry={entry} disabled={busy} onManual={e => setManual(e.item)} onSave={d => record(entry, d)} onDirty={draftFor(caseKey(entry))}/>;
  const selectDate = (date: string) => {
    if (!leaveDraft()) return;
    setOpenDate(date);
    // 휴대폰 폭에서는 패널이 달력 아래라 보이도록 내린다.
    if (date && window.matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => document.querySelector('.rfid-cmp-side')?.scrollIntoView({ block: 'nearest' }));
  };
  const toggleRow = (key: string) => { if (leaveDraft()) setOpenKey(key); };
  const dayVisits = openDate ? cells.get(openDate)?.visits ?? [] : [];
  const changes = current ? changeMap?.get(current.row.id) ?? noChanges : noChanges;
  const shares = current && sharesBy.month === month ? sharesBy.map.get(current.row.id) ?? noShares : noShares;
  const active = useMemo(() => activeChanges(changes), [changes]);
  const currentPlan: PlanVisit[] = current ? plans.get(current.row.id)?.visits ?? current.row.schedule ?? [] : [];
  // 경고는 날짜별로 모은다(달력 칸 메모와 그날 패널).
  const warningsByDate = useMemo(() => {
    const out = new Map<string, PlanWarning[]>();
    const byId = new Map(changes.map(c => [c.id, c]));
    for (const w of (current && plans.get(current.row.id)?.warnings) || []) { const date = byId.get(w.changeId)?.date; if (date) out.set(date, [...out.get(date) ?? [], w]); }
    return out;
  }, [changes, current, plans]);
  const changedDates = useMemo(() => new Set(active.map(c => c.date)), [active]);
  function addChange(change: Change) {
    const id = change.recipientId;
    setChangesBy(old => old.month !== month ? old : { month, map: new Map(old.map).set(id, [...(old.map.get(id) ?? []).filter(c => c.id !== change.id), change]) });
  }
  async function postChange(body: Record<string, unknown>) {
    const { change } = await requestJson<{ change: Change }>('/api/work/schedule-changes', { method: 'POST', body: JSON.stringify({ month, recipientId: current!.row.id, requestId: crypto.randomUUID(), ...body }) });
    addChange(change);
  }
  const saveChange = (draft: ChangeDraft) => postChange(draft);
  async function recordShare(changeIds: string[]) {
    const id = current!.row.id;
    const { share } = await requestJson<{ share: Share }>('/api/work/schedule-change-shares', { method: 'POST', body: JSON.stringify({ month, recipientId: id, changeIds, requestId: crypto.randomUUID() }) });
    setSharesBy(old => old.month !== month ? old : { month, map: new Map(old.map).set(id, [...(old.map.get(id) ?? []), share]) });
  }
  function revert(c: Change) {
    if (!window.confirm('이 변경을 되돌릴까요? 되돌린 기록도 함께 남습니다.')) return;
    void run(() => postChange({ date: c.date, kind: 'revert', before: null, after: null, targetId: c.id, reason: '' }));
  }
  const summary = current?.summary;
  // 머리 줄의 요양보호사는 달력 원본 기준(대체 기록은 이력에서 본다).
  const rawSchedule = useMemo(() => (current ? rawPeople.find(r => r.id === current.row.id)?.schedule : undefined) ?? [], [current, rawPeople]);
  const workers = [...new Set(rawSchedule.map(e => e.worker).filter(Boolean))];
  const kinds = [...new Set(rawSchedule.map(e => e.kind).filter(Boolean))];
  const loading = !data && !error;
  const imageRecipient = useMemo(() => current && { id: current.row.id, name: current.row.name, grade: current.row.careGrade, reductionType: current.row.reductionType }, [current?.row.id, current?.row.name, current?.row.careGrade, current?.row.reductionType]);

  return <section className="rfid-cmp" aria-label="RFID 대조">
    <div className="rfid-cmp-top">
      <h1>RFID 확인</h1>
      <div className="rfid-cmp-month">
        <button type="button" aria-label="이전 달" disabled={busy || loading} onClick={() => changeMonth(-1)}><ChevronLeft size={16}/></button>
        <b>{month.slice(0, 4)}년 {m}월</b>
        <button type="button" aria-label="다음 달" disabled={busy || loading} onClick={() => changeMonth(1)}><ChevronRight size={16}/></button>
      </div>
    </div>
    {error && <p className="rfid-cmp-alert" role="alert">{error}<button type="button" onClick={() => setRevision(n => n + 1)}>다시 불러오기</button></p>}
    {notice && <p className="rfid-cmp-notice" role="status">{notice}</p>}
    <div className="rfid-cmp-materials">
      <FileDrop label="월 전체 전송내역" accept=".xlsx" disabled={!batch || busy}
        done={!!batch && batch.version > 0}
        status={batch && batch.version > 0 ? `${batch.updatedAt ? shortDate(batch.updatedAt) + ' ' : ''}등록 · ${batch.rows.length}건` : '등록 전 · 여기로 끌어 놓기'}
        onFiles={readTransfers}/>
      <FileDrop label="급여제공 달력" accept=".xlsx" multiple disabled={service?.month !== month || busy}
        done={roster.length > 0 && withCalendar === roster.length}
        status={`${roster.length}명 중 ${withCalendar}명 등록${withCalendar < roster.length ? ' · 여기로 끌어 놓기' : ''}`}
        onFiles={files => void calendar.preview(files)}/>
    </div>
    {file && diff && <div className="rfid-cmp-preview" role="region" aria-label="전송내역 등록 전 확인">
      <span>신규 {diff.added.length} · 동일 {diff.same} · 교체 {diff.removed.length}</span>
      {!!diff.removed.length && <label><input type="checkbox" checked={replaceOk} onChange={e => setReplaceOk(e.target.checked)}/> 교체 확인</label>}
      {diff.added.length + diff.replacements.length > 0
        ? <button type="button" className="rfid-cmp-primary" disabled={busy || (!!diff.removed.length && !replaceOk)} onClick={saveTransfers}>전송내용 등록</button>
        : <span role="status">바뀐 내용 없음</span>}
      <button type="button" disabled={busy} onClick={() => setFile(undefined)}>닫기</button>
    </div>}
    {(calendar.message || calendar.error || calendar.pending.length > 0) && <div className="rfid-cmp-preview" role="region" aria-label="달력 등록 전 확인">
      {calendar.message && <span role="status">{calendar.message}</span>}
      {calendar.error && <span role="alert">{calendar.error}</span>}
      {!!calendar.issues.length && <details><summary>등록 제외 {calendar.issues.length}건</summary><ul>{calendar.issues.map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
      {!!calendar.changes.length && <label><input type="checkbox" checked={calendar.confirmed} onChange={e => calendar.setConfirmed(e.target.checked)}/> {calendar.changes.length}명 교체 확인</label>}
      {!!calendar.pending.length && <button type="button" className="rfid-cmp-primary" disabled={busy || (!!calendar.changes.length && !calendar.confirmed)} onClick={() => void calendar.save(saveCalendars)}>달력 {calendar.pending.length}명 등록</button>}
      <button type="button" disabled={busy} onClick={calendar.clear}>닫기</button>
    </div>}
    {loading ? <p className="rfid-cmp-empty" role="status">불러오는 중</p> : <div className="rfid-cmp-wrap">
      <nav className="rfid-cmp-roster" aria-label="수급자 명단">
        <input type="search" placeholder="이름 검색" aria-label="이름 검색" value={query} onChange={e => setQuery(e.target.value)}/>
        <ul>{shownRoster.map(r => <li key={r.row.id}><button type="button" aria-current={r === current ? 'true' : undefined} onClick={() => pick(r.number)}>
          <span className="rfid-cmp-name">{r.row.name}</span>
          <span className="rfid-cmp-badge" data-tone={!r.hasCalendar ? 'none' : r.summary.open ? 'bad' : 'ok'}>{!r.hasCalendar ? '달력 없음' : r.summary.open || '✓'}</span>
        </button></li>)}</ul>
        {!shownRoster.length && <p className="rfid-cmp-empty">{roster.length ? '찾는 이름이 없습니다.' : '이 달 서비스 수급자가 없습니다.'}</p>}
        {current && <div className="rfid-cmp-up">
          <button type="button" disabled={service?.month !== month || busy} onClick={() => calendarInput.current?.click()}>이 수급자 달력 올리기</button>
          <button type="button" disabled={!batch || busy} onClick={() => rfidInput.current?.click()}>이 수급자 RFID 올리기</button>
          <input ref={calendarInput} hidden type="file" accept=".xlsx" aria-label="이 수급자 달력 파일" onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void calendar.preview(f, current ? { number: current.number } : undefined); }}/>
          <input ref={rfidInput} hidden type="file" accept=".xlsx" aria-label="이 수급자 RFID 파일" onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; uploadRfid(f); }}/>
        </div>}
      </nav>
      {current && summary && <div className="rfid-cmp-main" aria-live="polite">
        <div className="rfid-cmp-head">
          <h2>{current.row.name}</h2>
          {(workers.length > 0 || kinds.length > 0) && <small>{workers.length ? `요양보호사 ${workers.join(', ')}` : ''}{workers.length && kinds.length ? ' · ' : ''}{kinds.join(', ')}</small>}
          {current.hasCalendar && <div className="rfid-cmp-hchg">
            <span className="rfid-cmp-cnt" data-zero={active.length ? undefined : 'true'}>이번 달 변경 {active.length}건</span>
            <button type="button" className="rfid-cmp-btn" disabled={!changes.length} onClick={() => setImageOpen(true)}>카톡용 이미지</button>
          </div>}
          <div className="rfid-cmp-tabs" role="tablist" aria-label="보기">
            <button type="button" role="tab" aria-selected={tab === 'calendar'} onClick={() => setTab('calendar')}>달력</button>
            <button type="button" role="tab" aria-selected={tab === 'list'} onClick={() => setTab('list')}>목록</button>
          </div>
        </div>
        <div className="rfid-cmp-tallyline">
          <div className="rfid-cmp-tally" role="group" aria-label="결과 숫자">
            {([['plan', '계획', `${summary.planDays}일`], ['ok', '정상 전송', summary.ok], ['fixed', '수정 전송', summary.fixed], ['edit', '일정 수정', summary.edit], ['miss', '미전송', summary.miss], ...(summary.cancel ? [['cancel', '취소', summary.cancel]] as const : [])] as const).map(([k, label, value]) =>
              <button type="button" key={k} data-k={k} aria-pressed={k !== 'plan' && filter === k} onClick={() => { setFilter(k === 'plan' || k === 'cancel' || filter === k ? 'all' : k); setOpenDate(''); setOpenKey(''); }}>
                <strong>{value}</strong><span>{label}</span>
              </button>)}
          </div>
          <div className="rfid-cmp-through">
            <button type="button" aria-expanded={timeOpen} disabled={!batch || batch.version === 0} onClick={() => setTimeOpen(o => !o)}>기준 시각</button>
            {timeOpen && <div className="rfid-cmp-pop" role="dialog" aria-label="자료 기준 시각">
              <label>자료 기준 시각<input type="datetime-local" min={month + '-01T00:00'} max={maxTime} value={timeInput} disabled={busy} onChange={e => setTimeInput(e.target.value)}/></label>
              <small>{through ? `적용 중 ${through.replace('T', ' ')}` : '기준 시각 없음'}</small>
              <div>
                {monthEnd <= now && <button type="button" disabled={busy} onClick={() => setTimeInput(monthEnd)}>월말까지</button>}
                <button type="button" className="rfid-cmp-primary" disabled={busy || timeInput === through || timeInput < month + '-01T00:00' || timeInput > maxTime} onClick={applyThrough}>적용</button>
              </div>
            </div>}
          </div>
        </div>
        {!current.hasCalendar ? <p className="rfid-cmp-empty">이 수급자의 {m}월 달력이 없습니다.</p>
          : tab === 'calendar' ? <RfidCompareCalendar month={month} cells={cells} selected={openDate} onSelect={selectDate} filter={filter} changed={changedDates} warnings={warningsByDate}>
            <aside className="rfid-cmp-side" aria-label="그날 패널">
              <h3>{m}월 {Number(openDate.slice(-2))}일</h3>
              {dayVisits.map(entry => {
                const p = entry.item.plan as PlanVisit | null, o = p?.original;
                const moved = !!o && (o.start !== p!.start || o.end !== p!.end), swapped = !!o && !!o.worker && o.worker !== p!.worker;
                return <div className="rfid-cmp-visit" key={caseKey(entry)}>
                  <dl><dt>계획</dt><dd>{p?.cancelled ? <><s>{p.start}–{p.end}</s> → <b className="rfid-cmp-new">취소</b></> : moved ? <><s>{o!.start}–{o!.end}</s> → <b className="rfid-cmp-new">{planText(entry)}</b></> : planText(entry)}</dd>
                    <dt>전송</dt><dd>{sentText(entry)}</dd>
                    <dt>요원</dt><dd>{swapped && !entry.item.actual ? <><s>{o!.worker}</s> → <b className="rfid-cmp-new">{p!.worker}</b></> : entry.item.actual?.worker || p?.worker || '—'}</dd></dl>
                  <ResultChip entry={entry}/>
                  {renderActions(entry)}
                </div>;
              })}
              {!dayVisits.length && <p className="rfid-cmp-quiet">방문 계획이 없는 날입니다. 방문 추가로 기록할 수 있어요.</p>}
              {(warningsByDate.get(openDate) ?? []).map((w, i) => <p className="rfid-cmp-warn" key={i} role="note">{WARNING_TEXT[w.kind]?.[1]}</p>)}
              <div><button type="button" className="rfid-cmp-btn rfid-cmp-primary" disabled={busy || !changeMap} onClick={() => setChangeDate(openDate)}>일정 변경</button></div>
              <ChangeHistory changes={changes} date={openDate} busy={busy} canRevert={id => canRevert(changes, id)} onRevert={revert}/>
            </aside>
          </RfidCompareCalendar>
          : <RfidCompareList cases={current.cases} openKey={openKey} onToggle={toggleRow} filter={filter} renderActions={renderActions}/>}
      </div>}
    </div>}
    {changeDate && current && <ScheduleChangeDialog key={changeDate + current.row.id} name={current.row.name} date={changeDate} plan={currentPlan} workers={staffList} onSave={saveChange} onClose={() => setChangeDate('')}/>}
    {imageOpen && current && imageRecipient && <ScheduleChangeImageDialog key={current.row.id + month} month={month} recipient={imageRecipient} calendar={rawSchedule} changes={changes} shares={shares} onShared={recordShare} onClose={() => setImageOpen(false)}/>}
    {manual && <ManualRecordDialog item={manual} version={batch?.version ?? 0} onClose={() => setManual(undefined)}/>}
    <details className="rfid-cmp-fold"><summary>날짜 묶음 점검</summary>
      <RfidCheck onPlanned={setPlanned} onRows={setTransfers} key={month + ':' + revision} month={month} people={people} locked={busy || loading} onSaving={setCheckSaving}
        onSaved={(id, document) => setData(old => old && { ...old, rows: old.rows.map(row => row.id === id ? { ...row, document } : row) })}/>
      {data?.month === month && <RfidBulkCheck key={'bulk:' + month + ':' + revision} month={month} people={data.rows} transfers={transfers} planned={planned} disabled={busy || loading}
        onSaved={documents => setData(old => old && { ...old, rows: old.rows.map(row => documents[row.id] ? { ...row, document: documents[row.id] } : row) })}/>}
    </details>
  </section>;
}
