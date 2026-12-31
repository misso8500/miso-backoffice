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
import { detectTransferFile, parseWorkerTransfers } from './lib/rfid-worker-import';
import { parseManagerVisits } from './lib/manager-rfid-import';
import { MANAGER_REASONS, MANAGER_RESULT_LABEL } from '../shared/manager-rfid.mjs';
import { CLAIM_FLAGS } from '../shared/calendar-comparison.mjs';
import type { ClaimManager, ClaimPrep as ClaimData } from './lib/claim-prep-print';
import { claimBox, claimTally, isDirect, isExcluded, kstStamp } from './lib/rfid-claim-view';
import RfidDirectEntryDialog, { type DirectDraft } from './RfidDirectEntryDialog';
import { compareRfid, parseRfid } from './lib/rfid-check';
import { entriesToTransfers } from './lib/rfid-recipient-replace';
import type { Comparison } from '../shared/calendar-comparison.mjs';
import type { RfidRecipient } from '../shared/work-rfid.mjs';
import type { ViewId } from './lib/navigation';
import { FileDrop } from './design/FileDrop';
import { useCalendarImport, type CalendarCandidate, type CalendarRow } from './ServiceCalendarImport';
import RfidCompareCalendar, { planText, sentText, ResultChip, type CompareFilter, type DirectMark, type ManagerMark } from './RfidCompareCalendar';
import RfidCompareList, { caseKey } from './RfidCompareList';
import RfidDayActions, { type Decision } from './RfidDayActions';
import { EXCLUDE_REASON, UNUSED_REASON, isUnused } from '../shared/calendar-exceptions.mjs';
import ManualRecordDialog from './ManualRecordDialog';
import RfidCheck from './RfidCheck';
import RfidBulkCheck from './RfidBulkCheck';
import ScheduleChangeDialog, { ChangeHistory, WARNING_TEXT, type ChangeDraft } from './ScheduleChangeDialog';
import ScheduleChangeImageDialog from './ScheduleChangeImageDialog';
import type { Share } from '../shared/schedule-change-image-layout.mjs';
import { activeChanges, canRevert, effectivePlan, type Change, type PlanVisit, type PlanWarning } from '../shared/schedule-changes.mjs';
import './design/rfid-compare.css';

type SourceInfo = { fileName: string; updatedAt: string; count: number };
type Source = 'worker' | 'realtime';
type Batch = { version: number; updatedAt: string | null; through?: string; rows: Transfer[]; replacements?: unknown[]; sources?: Partial<Record<Source, SourceInfo>>; replacedRecipientsDropped?: number };
const SOURCE_LABEL: Record<Source, [string, string]> = { worker: ['요양요원전송내역', '롱텀에서 고친 시간·전송수정일'], realtime: ['실시간전송내용', '계획 외 전송 확인용'] };
const hm = (stamp?: string | null) => stamp ? stamp.slice(11, 16) : '';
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
  const [prep, setPrep] = useState<ClaimData>();
  const [directInit, setDirectInit] = useState<{ date: string; start?: string; end?: string; kind?: '태그미전송' | '시작미전송' }>();
  const claimRules = claimRulesFor(month);
  // 대체 요양보호사·청구 입력의 요양보호사는 서비스 매칭과 같은 근로자 명부(사용 중인 사람)에서 고른다. 처음 필요할 때 한 번 읽는다.
  const [staffList, setStaffList] = useState<{ id: string; name: string }[]>();
  const needStaff = !!changeDate || (claimRules && (!!openDate || !!openKey || !!directInit));
  useEffect(() => {
    if (!needStaff || staffList) return;
    let live = true;
    requestJson<{ workers?: { id: string; name: string; enabled?: boolean; isDraft?: boolean }[] }>('/api/work/service-workers', { cache: 'no-store' })
      .then(v => { if (live) setStaffList((v?.workers ?? []).filter(w => w.enabled !== false && !w.isDraft).map(w => ({ id: w.id, name: w.name }))); })
      .catch(e => { if (live) { setStaffList([]); setError(failure(e)); } });
    return () => { live = false; };
  }, [needStaff, staffList]);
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
  // 서비스관리자 방문 판정은 청구 밑작업 자료에서 읽는다. 달력·일정 변경을 저장하면 판정이 바뀌므로 다시 읽는다.
  const [prepRevision, setPrepRevision] = useState(0);
  useEffect(() => {
    let live = true;
    const abort = new AbortController();
    setPrep(old => old?.month === month ? old : undefined);
    requestJson<ClaimData>(`/api/work/claim-prep?month=${month}`, { cache: 'no-store', signal: abort.signal })
      .then(v => { if (live) setPrep(v?.month === month ? v : undefined); }).catch(e => { if (live) setError(failure(e)); });
    return () => { live = false; abort.abort(); };
  }, [month, revision, prepRevision]);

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
  // 명단은 가나다순으로 둔다(QA). 열린 건이 많은 사람을 위로 올리지 않는다.
  const roster = useMemo(() => people.filter(r => r.selected || r.schedule?.length).map(row => {
    const number = normalizeNumber(row.careNumber ?? '');
    const all = byNumber.get(number) ?? [];
    // 일정 없는 날 직접 입력은 방문 판정과 따로 보인다.
    const own = all.filter(c => !isDirect(c) && !isUnused(c)), direct = all.filter(isDirect);
    return { row, number, unused: all.filter(isUnused), cases: own, direct, summary: recipientSummary(own), hasCalendar: !!row.schedule?.length };
  }).sort((a, b) => a.row.name.localeCompare(b.row.name, 'ko') || a.number.localeCompare(b.number)), [people, byNumber]);
  const shownRoster = roster.filter(r => r.row.name.includes(query.trim()));
  const current = roster.find(r => r.number === selectedNumber) ?? roster[0];
  // 처음 고른 사람을 붙잡아 둔다. 조치로 명단 순서가 바뀌어도 화면이 다른 사람으로 넘어가지 않게.
  useEffect(() => { if (!selectedNumber && roster[0]) setSelectedNumber(roster[0].number); }, [selectedNumber, roster]);
  const cells = useMemo(() => dayCells(current?.cases ?? []), [current]);
  const managerVisits = useMemo(() => current ? (prep?.recipients ?? []).find(r => normalizeNumber(r.careNumber ?? '') === current.number)?.manager ?? [] : [], [prep, current]);
  const managerMarks = useMemo(() => {
    const out = new Map<string, ManagerMark[]>();
    for (const v of managerVisits) out.set(v.date, [...out.get(v.date) ?? [], { key: v.key, start: v.start, end: v.end, open: v.mark === 'open', label: MANAGER_RESULT_LABEL[v.result] }]);
    return out;
  }, [managerVisits]);
  const directMarks = useMemo(() => {
    const out = new Map<string, DirectMark[]>();
    for (const c of current?.direct ?? []) { const claim = c.history.at(-1)?.claim; if (claim) out.set(c.item.date, [...out.get(c.item.date) ?? [], { key: String(c.history[0].id), start: claim.start, end: claim.end }]); }
    return out;
  }, [current]);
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
    if (claimRules) { uploadSources(files); return; }
    const source = files[0];
    if (source) void run(async () => { setFile(undefined); setReplaceOk(false); setFile(await parseTransfers(await source.arrayBuffer(), month)); });
  }
  // 청구 규칙 달: 요양요원전송내역·실시간전송내용을 형식으로 가려 출처별로 바꾼다(요양요원전송내역 먼저). 하나만 올려도 된다.
  function uploadSources(files: File[]) {
    if (!batch || !files.length) return;
    void run(async () => {
      const found = await Promise.all(files.map(async f => { const buf = await f.arrayBuffer(); return { f, buf, source: await detectTransferFile(buf) }; }));
      const known = found.filter((x): x is typeof x & { source: Source } => !!x.source);
      if (!known.length) { await parseTransfers(found[0].buf, month); throw Error('요양요원전송내역이나 실시간전송내용 엑셀을 선택해 주세요.'); }
      if (new Set(known.map(x => x.source)).size < known.length) throw Error('같은 종류의 파일이 두 개입니다. 요양요원전송내역과 실시간전송내용을 하나씩 골라 주세요.');
      const order: Source[] = ['worker', 'realtime'];
      const parsed = [];
      for (const source of order) {
        const x = known.find(k => k.source === source);
        if (x) parsed.push({ source, name: x.f.name, rows: source === 'worker' ? (await parseWorkerTransfers(x.buf, month)).rows : (await parseTransfers(x.buf, month)).rows });
      }
      let version = batch.version, dropped = 0;
      const done: string[] = [];
      for (const p of parsed) {
        let saved: Batch;
        try { saved = await requestJson<Batch>(`/api/work/rfid-imports?month=${month}`, { method: 'PUT', body: JSON.stringify({ version, source: p.source, rows: p.rows, fileName: p.name }) }); }
        catch (e) { throw done.length ? Error(`${done.join(' · ')}은(는) 등록했습니다. ${SOURCE_LABEL[p.source][0]}은(는) 등록하지 못했습니다: ${failure(e)}`) : e; }
        version = saved.version; dropped += saved.replacedRecipientsDropped ?? 0;
        setBatch(old => ({ ...saved, through: saved.through ?? old?.through }));
        done.push(`${SOURCE_LABEL[p.source][0]} ${p.rows.length.toLocaleString('ko-KR')}건`);
      }
      const skipped = found.length - known.length;
      setNotice([`${done.join(' · ')} 등록`, skipped ? `읽지 못한 파일 ${skipped}개는 뺐습니다.` : '',
        dropped ? `이 수급자 RFID 올리기로 바꾼 내용 ${dropped}건은 새 월 전체 자료로 바뀌었습니다.` : ''].filter(Boolean).join(' · '));
    });
  }
  function uploadManager(files: File[]) {
    const source = files[0];
    if (!source) return;
    void run(async () => {
      const rows = await parseManagerVisits(await source.arrayBuffer(), month);
      setPrep(await requestJson<ClaimData>(`/api/work/manager-rfid?month=${month}`, { method: 'PUT', body: JSON.stringify({ version: prep?.manager?.version ?? 0, fileName: source.name, rows }) }));
      setNotice(`서비스관리자 RFID ${rows.length}건 등록`);
    });
  }
  function saveManagerNote(v: ClaimManager, reason: string, note: string) {
    void run(async () => {
      setPrep(await requestJson<ClaimData>(`/api/work/claim-prep-notes?month=${month}`, { method: 'PUT', body: JSON.stringify({ key: v.noteKey, reason, note }) }));
      setNotice(reason ? '관리자 방문 사유를 저장했습니다.' : '관리자 방문 사유를 지웠습니다.');
    });
  }
  async function saveDirect(draft: DirectDraft) {
    if (!current) return;
    setSaving(true); setError(''); setNotice('');
    try { setEvents(await requestJson<ReviewEvent[]>(`/api/work/calendar-reviews/direct?month=${month}`, { method: 'POST', body: JSON.stringify({ number: current.number, ...draft }) })); }
    finally { setSaving(false); }
  }
  function cancelDirect(entry: ReviewCase) {
    if (!window.confirm('이 기입을 취소할까요? 취소한 기록도 남습니다.')) return;
    void run(async () => {
      setEvents(await requestJson<ReviewEvent[]>(`/api/work/calendar-reviews/direct/cancel?month=${month}`, { method: 'POST', body: JSON.stringify({ id: entry.history[0].id, previous: entry.history.at(-1)!.seq }) }));
    });
  }
  // 방문에 남긴 사유(·청구 입력)를 취소한다. 처음 기록하기 전 상태로 돌아가고, 취소 기록은 이력에 남는다.
  function cancelReview(entry: ReviewCase) {
    const last = entry.history.at(-1);
    if (!last || !window.confirm(isUnused(entry) ? `${sentText(entry)} 방문의 미사용 처리를 취소하고 일정을 복원할까요?` : `남긴 사유${last.claim ? '와 청구 입력' : ''}을 취소할까요? 취소한 기록도 남습니다.`)) return;
    void run(async () => {
      setEvents(await requestJson<ReviewEvent[]>(`/api/work/calendar-reviews/cancel?month=${month}`, { method: 'POST', body: JSON.stringify({ id: entry.history[0].id, previous: last.seq }) }));
    });
  }
  function markUnused(entry: ReviewCase) {
    if (!window.confirm(`${entry.item.date} ${sentText(entry)} 전송을 미사용 처리할까요?\n이 방문만 RFID 일정에서 비우고 청구·근무 근거에서 제외합니다. 같은 날짜에서 복원할 수 있습니다.`)) return;
    void run(async () => {
      await record(entry, { reason: UNUSED_REASON, note: '', done: true, excluded: true });
      setFilter('all');
      setOpenKey('');
      setNotice('미사용 처리했습니다. 해당 날짜를 선택하면 일정을 복원할 수 있습니다.');
    });
  }
  // 하나로 확정: 고른 전송만 남기고 같은 날 다른 전송에는 '다른 전송으로 확정'을 남긴다. [사유 취소]로 되돌린다.
  function confirmOne(keep: ReviewCase, others: ReviewCase[]) {
    const time = sentText(keep);
    if (!others.length || !window.confirm(`${time} 전송으로 확정할까요? 같은 날 다른 전송 ${others.length}건은 청구·근무 근거에서 뺍니다.`)) return;
    void run(async () => {
      for (const e of others) await record(e, { reason: EXCLUDE_REASON, note: `${time} 전송으로 확정`, done: true, excluded: true });
      setNotice(`${time} 전송으로 확정했습니다.`);
    });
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
  // 이 수급자 달력 올리기: 그 수급자 파일을 골랐으므로 확인 없이 바로 교체하고, 바뀐 날을 알려 준다(2026-12-31 QA).
  async function uploadOne(files: File[]) {
    if (!current) return;
    const who = current.row.name;
    const { candidates, errors } = await calendar.preview(files, { number: current.number });
    if (candidates.length !== 1 || errors.length) return; // 다른 사람 파일·읽기 오류·기존과 같음은 미리보기 안내 그대로.
    const [item] = candidates;
    const key = (e: { date: string; start: string; end: string; worker?: unknown }) => `${e.date} ${e.start}-${e.end} ${typeof e.worker === 'string' ? e.worker : ''}`;
    const before = new Set(item.before.map(key)), after = new Set(item.entries.map(key));
    const days = new Set([...item.entries.filter(e => !before.has(key(e))), ...item.before.filter(e => !after.has(key(e)))].map(e => e.date));
    if (await calendar.save(saveCalendars, candidates)) {
      const text = `${who} 달력을 교체했습니다 · 바뀐 날 ${days.size}일${days.size ? ` (${[...days].sort().map(d => Number(d.slice(8))).join(', ')}일)` : ''}`;
      calendar.setMessage(text); setNotice(text);
    }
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
  async function record(entry: ReviewCase, decision: Decision) {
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
  // 미전송 방문의 시작미전송 기본 시각: 같은 날 계획 외 전송(실시간전송내용)이 있으면 그 시각.
  const outsideFor = (entry: ReviewCase) => {
    const o = current?.cases.find(c => c.item.date === entry.item.date && !c.item.plan && c.item.actual?.end && c.item.flags.includes(CLAIM_FLAGS.outside))?.item.actual;
    return o ? { start: hm(o.start), end: hm(o.end) } : undefined;
  };
  const renderActions = (entry: ReviewCase, lead = true): ReactNode => <>
    {claimRules && !isExcluded(entry) && <ScheduleDifference entry={entry}/>}
    <RfidDayActions key={caseKey(entry)} entry={entry} disabled={busy} onManual={e => setManual(e.item)} onSave={d => record(entry, d)} onCancel={() => cancelReview(entry)} onDirty={draftFor(caseKey(entry))}
    claimRules={claimRules} workers={staffList} outside={claimRules ? outsideFor(entry) : undefined} sameDayLead={lead} onDirect={claimRules ? init => setDirectInit(init) : undefined}/>
    {claimRules && entry.item.actual && !entry.orphan && !isExcluded(entry) && entry.status !== '대기' &&
      <button type="button" className="rfid-cmp-btn" disabled={busy} onClick={() => markUnused(entry)}>미사용 처리</button>}
  </>;
  const selectDate = (date: string) => {
    if (!leaveDraft()) return;
    setOpenDate(date);
    // 휴대폰 폭에서는 패널이 달력 아래라 보이도록 내린다.
    if (date && window.matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => document.querySelector('.rfid-cmp-side')?.scrollIntoView({ block: 'nearest' }));
  };
  const toggleRow = (key: string) => { if (leaveDraft()) setOpenKey(key); };
  const dayVisits = openDate ? cells.get(openDate)?.visits ?? [] : [];
  const dayDirect = openDate ? (current?.direct ?? []).filter(c => c.item.date === openDate) : [];
  const dayManagers = openDate ? managerVisits.filter(v => v.date === openDate) : [];
  // 1일 2회는 그날 첫 미처리 방문에만 입력 칸을 둔다(한 번에 모두 저장).
  // 맞는 방문이 없으면 1일 2회 방문마다 자기 버튼을 둔다.
  const twiceLead = claimRules ? dayVisits.find(e => e.open && claimBox(e) === 'twice') : undefined;
  const changes = current ? changeMap?.get(current.row.id) ?? noChanges : noChanges;
  const shares = current && sharesBy.month === month ? sharesBy.map.get(current.row.id) ?? noShares : noShares;
  const active = useMemo(() => activeChanges(changes), [changes]);
  const currentPlan: PlanVisit[] = current ? (current.row.schedule ?? []).filter(plan => !current.unused.some(e => e.item.plan === plan)) : [];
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
    setPrepRevision(n => n + 1);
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
  const tally = useMemo(() => claimTally(current?.cases ?? []), [current]);
  type TallyKey = 'plan' | 'cancel' | Exclude<CompareFilter, 'all'>;
  const tallyItems: [TallyKey, string, string | number][] = !summary ? [] : claimRules
    ? [['plan', '계획', `${summary.planDays}일`], ['ok', '정상 전송', tally.ok], ['auto', '전송수정', tally.auto], ['reason', '사유 필요', tally.reason], ['miss', '미전송', tally.miss], ...(summary.cancel ? [['cancel', '취소', summary.cancel] as [TallyKey, string, number]] : [])]
    : [['plan', '계획', `${summary.planDays}일`], ['ok', '정상 전송', summary.ok], ['fixed', '수정 전송', summary.fixed], ['edit', '일정 수정', summary.edit], ['miss', '미전송', summary.miss], ...(summary.cancel ? [['cancel', '취소', summary.cancel] as [TallyKey, string, number]] : [])];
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
      {claimRules ? <FileDrop label="월 전체 전송내역" accept=".xlsx" multiple disabled={!batch || busy}
        done={!!batch && batch.version > 0}
        status={`${batch && batch.version > 0 ? '' : '등록 전 · '}두 파일을 함께 끌어 놓거나 함께 고르세요`}
        onFiles={readTransfers}>
        <ul className="rfid-cmp-files">{(['worker', 'realtime'] as const).map(k => { const info = batch?.sources?.[k]; return <li key={k} data-on={info ? '' : undefined}>
          <i>{info ? '✓' : '–'}</i><span>{SOURCE_LABEL[k][0]} <small>{SOURCE_LABEL[k][1]}</small></span>
          <em>{info ? `${kstStamp(info.updatedAt)} · ${info.count.toLocaleString('ko-KR')}건` : '없음'}</em>
        </li>; })}</ul>
        {!!batch && batch.version > 0 && !batch.sources?.worker && !batch.sources?.realtime && <p className="rfid-cmp-sub">예전 방식으로 올린 {batch.rows.length.toLocaleString('ko-KR')}건이 있습니다. 두 파일을 올리면 새 자료로 바뀝니다.</p>}
        {!!batch?.sources && !!batch.sources.worker !== !!batch.sources.realtime && <p className="rfid-cmp-hint" role="note">
          {batch.sources.worker ? '실시간전송내용을 함께 올리면 계획 외 전송도 확인합니다.' : '요양요원전송내역을 올리면 롱텀에서 고친 시간과 전송수정일을 함께 봅니다.'}</p>}
      </FileDrop>
      : <FileDrop label="월 전체 전송내역" accept=".xlsx" disabled={!batch || busy}
        done={!!batch && batch.version > 0}
        status={batch && batch.version > 0 ? `${batch.updatedAt ? shortDate(batch.updatedAt) + ' ' : ''}등록 · ${batch.rows.length}건` : '등록 전 · 여기로 끌어 놓기'}
        onFiles={readTransfers}/>}
      <FileDrop label="급여제공 달력" accept=".xlsx" multiple disabled={service?.month !== month || busy}
        done={roster.length > 0 && withCalendar === roster.length}
        status={`${roster.length}명 중 ${withCalendar}명 등록${withCalendar < roster.length ? ' · 여기로 끌어 놓기' : ''}`}
        onFiles={files => void calendar.preview(files)}/>
      <FileDrop label="서비스관리자 RFID" accept=".xlsx" disabled={!data || !prep || busy}
        done={!!prep?.manager}
        status={prep?.manager ? `${prep.manager.updatedAt ? shortDate(prep.manager.updatedAt) + ' ' : ''}등록 · ${prep.manager.counts.total}건` : '등록 전 · 여기로 끌어 놓기'}
        onFiles={uploadManager}>
        {prep?.manager && <p className="rfid-cmp-sub">{managerSummary(prep)}</p>}
      </FileDrop>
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
          {claimRules && <button type="button" className="rfid-cmp-direct-btn" disabled={busy || !batch} onClick={() => setDirectInit({ date: openDate || `${month}-01` })}>일정 없는 날 기입</button>}
          <button type="button" disabled={service?.month !== month || busy} onClick={() => calendarInput.current?.click()}>이 수급자 달력 올리기</button>
          <button type="button" disabled={!batch || busy} onClick={() => rfidInput.current?.click()}>이 수급자 RFID 올리기</button>
          <input ref={calendarInput} hidden type="file" accept=".xlsx" aria-label="이 수급자 달력 파일" onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void uploadOne(f); }}/>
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
            {tallyItems.map(([k, label, value]) =>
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
          : tab === 'calendar' ? <RfidCompareCalendar month={month} cells={cells} selected={openDate} onSelect={selectDate} filter={filter} changed={changedDates} warnings={warningsByDate} claim={claimRules} managers={managerMarks} direct={directMarks}>
            <aside className="rfid-cmp-side" aria-label="그날 패널">
              <h3>{m}월 {Number(openDate.slice(-2))}일</h3>
              {current.unused.filter(e => e.item.date === openDate).map(e =>
                <div className="rfid-cmp-actrow" key={caseKey(e)}>
                  <span>{sentText(e)} · 미사용</span>
                  <button type="button" className="rfid-cmp-btn" disabled={busy} onClick={() => cancelReview(e)}>일정 복원</button>
                </div>)}
              {claimRules && <ConfirmOne visits={dayVisits} busy={busy} onConfirm={confirmOne}/>}
              {dayVisits.map(entry => {
                const p = entry.item.plan as PlanVisit | null, o = p?.original;
                const moved = !!o && (o.start !== p!.start || o.end !== p!.end), swapped = !!o && !!o.worker && o.worker !== p!.worker;
                return <div className="rfid-cmp-visit" key={caseKey(entry)}>
                  <dl><dt>계획</dt><dd>{p?.cancelled ? <><s>{p.start}–{p.end}</s> → <b className="rfid-cmp-new">취소</b></> : moved ? <><s>{o!.start}–{o!.end}</s> → <b className="rfid-cmp-new">{planText(entry)}</b></> : planText(entry)}</dd>
                    <dt>전송</dt><dd>{sentText(entry)}</dd>
                    <dt>요원</dt><dd>{swapped && !entry.item.actual ? <><s>{o!.worker}</s> → <b className="rfid-cmp-new">{p!.worker}</b></> : entry.item.actual?.worker || p?.worker || '—'}</dd></dl>
                  <ResultChip entry={entry} claim={claimRules}/>
                  {renderActions(entry, !twiceLead || twiceLead === entry)}
                </div>;
              })}
              {dayDirect.map(entry => { const last = entry.history.at(-1)!, c = last.claim; return c && <div className="rfid-cmp-visit" key={entry.history[0].id}>
                <div className="rfid-cmp-box" data-tone="direct">
                  <p><b>급여청구 직접 입력</b> · {c.kind} · {c.start}–{c.end} · {c.worker.name}</p>
                  <p className="rfid-cmp-quiet">사유 {[last.reason, last.note].filter(Boolean).join(' · ')} · {shortDate(last.at)} {last.actor}</p>
                  <div className="rfid-cmp-actrow"><button type="button" disabled={busy} onClick={() => cancelDirect(entry)}>기입 취소</button></div>
                </div>
              </div>; })}
              {dayManagers.map(v => <ManagerBox key={v.key} visit={v} busy={busy} onDirty={draftFor('manager|' + v.key)} onSave={(reason, note) => saveManagerNote(v, reason, note)}/>)}
              {!dayVisits.length && !dayDirect.length && !dayManagers.length && <p className="rfid-cmp-quiet">방문 계획이 없는 날입니다. 방문 추가로 기록할 수 있어요.</p>}
              {/* 일정이 없는 날: 날짜를 누른 그 자리에서 태그미전송·시작미전송을 바로 기입한다(2026-12-31 QA). */}
              {claimRules && !dayVisits.some(e => e.item.plan) && <div className="rfid-cmp-box rfid-cmp-direct-day" data-tone="miss">
                <p><b>일정 없는 날 기입</b> · 서비스를 했는데 일정이 없던 날이면 구분을 고르세요.</p>
                <div className="rfid-cmp-actrow">
                  {(['태그미전송', '시작미전송'] as const).map(k => <button type="button" key={k} className="rfid-cmp-btn" disabled={busy} onClick={() => setDirectInit({ date: openDate, kind: k })}>{k}</button>)}
                </div>
              </div>}
              {(warningsByDate.get(openDate) ?? []).map((w, i) => <p className="rfid-cmp-warn" key={i} role="note">{WARNING_TEXT[w.kind]?.[1]}</p>)}
              <div><button type="button" className="rfid-cmp-btn rfid-cmp-primary" disabled={busy || !changeMap} onClick={() => setChangeDate(openDate)}>일정 변경</button></div>
              <ChangeHistory changes={changes} date={openDate} busy={busy} canRevert={id => canRevert(changes, id)} onRevert={revert}/>
            </aside>
          </RfidCompareCalendar>
          : <RfidCompareList cases={current.cases} openKey={openKey} onToggle={toggleRow} filter={filter} claim={claimRules} renderActions={renderActions}/>}
      </div>}
    </div>}
    {changeDate && current && <ScheduleChangeDialog key={changeDate + current.row.id} name={current.row.name} date={changeDate} plan={currentPlan} workers={staffList} onSave={saveChange} onClose={() => setChangeDate('')}/>}
    {imageOpen && current && imageRecipient && <ScheduleChangeImageDialog key={current.row.id + month} month={month} recipient={imageRecipient} calendar={rawSchedule} changes={changes} shares={shares} onShared={recordShare} onClose={() => setImageOpen(false)}/>}
    {directInit && current && <RfidDirectEntryDialog key={directInit.date + (directInit.start ?? '') + (directInit.kind ?? '')} name={current.row.name} month={month} init={directInit} workers={staffList} onSave={saveDirect} onClose={() => setDirectInit(undefined)}/>}
    {manual && <ManualRecordDialog item={manual} version={batch?.version ?? 0} onClose={() => setManual(undefined)}/>}
    <details className="rfid-cmp-fold"><summary>날짜 묶음 점검</summary>
      <RfidCheck onPlanned={setPlanned} onRows={setTransfers} key={month + ':' + revision} month={month} people={people} locked={busy || loading} onSaving={setCheckSaving}
        onSaved={(id, document) => setData(old => old && { ...old, rows: old.rows.map(row => row.id === id ? { ...row, document } : row) })}/>
      {data?.month === month && <RfidBulkCheck key={'bulk:' + month + ':' + revision} month={month} people={data.rows} transfers={transfers} planned={planned} disabled={busy || loading}
        onSaved={documents => setData(old => old && { ...old, rows: old.rows.map(row => documents[row.id] ? { ...row, document: documents[row.id] } : row) })}/>}
    </details>
  </section>;
}

// 서비스관리자 RFID 칸 요약: 확인이 필요한 판정별 건수와 방문 없는 수급자.
function managerSummary(prep: ClaimData) {
  const counts = new Map<string, number>();
  for (const r of prep.recipients ?? []) for (const v of r.manager ?? []) if (v.mark === 'open') counts.set(MANAGER_RESULT_LABEL[v.result], (counts.get(MANAGER_RESULT_LABEL[v.result]) ?? 0) + 1);
  const parts = [...counts].map(([label, n]) => `${label} ${n}`);
  if (prep.missingManager?.length) parts.push(`방문 없음 ${prep.missingManager.length}명`);
  return parts.length ? parts.join(' · ') : '확인할 것 없음';
}

// 그날 패널의 서비스관리자 방문. 달력 시간 밖·요양요원 다름·그날 달력 없음이면 사유를 남긴다.
function ManagerBox({ visit, busy, onSave, onDirty }: { visit: ClaimManager; busy: boolean; onSave: (reason: string, note: string) => void; onDirty?: (dirty: boolean) => void }) {
  const [reason, setReason] = useState(visit.reason || MANAGER_REASONS[0]), [note, setNote] = useState(visit.note);
  useEffect(() => { setReason(visit.reason || MANAGER_REASONS[0]); setNote(visit.note); }, [visit.reason, visit.note]);
  const dirty = visit.result !== 'ok' && (reason !== (visit.reason || MANAGER_REASONS[0]) || note !== visit.note);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const plans = visit.plans.length ? `그날 달력 ${visit.plans.map(p => `${p.start}–${p.end} · 요양보호사 ${p.worker}`).join(', ')}` : '그날 달력 없음';
  return <div className="rfid-cmp-visit">
    <div className="rfid-cmp-box" data-tone="mgr">
      <p><b>서비스관리자 방문</b> · {visit.start}–{visit.end} · {visit.manager}</p>
      <p className="rfid-cmp-quiet">{plans}</p>
      <span className="rfid-cmp-chip" data-tone={visit.result === 'ok' ? 'ok' : visit.mark === 'reason' ? 'resolved' : 'mgr'}>{MANAGER_RESULT_LABEL[visit.result]}{visit.mark === 'reason' ? ' · 사유 있음' : ''}</span>
      {visit.result !== 'ok' && <>
        {visit.reason && <p className="rfid-cmp-quiet">사유: {visit.reason}{visit.note ? ' · ' + visit.note : ''}</p>}
        <div className="rfid-cmp-row2">
          <label className="rfid-cmp-f">사유<select aria-label="관리자 방문 사유" value={reason} disabled={busy} onChange={e => setReason(e.target.value)}>{MANAGER_REASONS.map(o => <option key={o}>{o}</option>)}</select></label>
          <label className="rfid-cmp-f">메모<input aria-label="관리자 방문 메모" placeholder={reason === '기타' ? '메모 (필수)' : '메모'} value={note} maxLength={500} disabled={busy} onChange={e => setNote(e.target.value)}/></label>
        </div>
        <div className="rfid-cmp-actrow"><button type="button" className="rfid-cmp-primary" disabled={busy || (reason === '기타' && !note.trim())} onClick={() => onSave(reason, note)}>사유 저장</button>
          {visit.reason && <button type="button" disabled={busy} onClick={() => onSave('', '')}>사유 지우기</button>}</div>
      </>}
    </div>
  </div>;
}

// 같은 날 전송이 둘 이상이면 실제 방문 하나를 골라 확정한다(2026-12-31). 이미 확정에서 뺀 전송은 목록에 넣지 않는다.
function ConfirmOne({ visits, busy, onConfirm }: { visits: ReviewCase[]; busy: boolean; onConfirm: (keep: ReviewCase, others: ReviewCase[]) => void }) {
  const sent = visits.filter(e => e.item.actual && !isExcluded(e));
  const [pick, setPick] = useState(-1);
  if (sent.length < 2) return null;
  const incompleteDuplicate = (e: ReviewCase) => e.item.flags.includes(CLAIM_FLAGS.dup) && !e.item.actual?.end;
  const chosen = sent[pick] && !incompleteDuplicate(sent[pick]) ? sent[pick] : undefined;
  return <div className="rfid-cmp-box rfid-cmp-confirm" data-tone="confirm">
    <p className="rfid-cmp-confirm-title"><b>하나로 확정</b> · 이 날 전송이 {sent.length}건입니다</p>
    <p>실제 방문 하나를 고르면 나머지는 청구·근무 근거에서 빼고, 달력에는 고른 전송으로 보입니다.</p>
    <div className="rfid-cmp-confirm-list" role="radiogroup" aria-label="확정할 전송">
      {sent.map((e, i) => <label key={i}><input type="radio" name="rfid-confirm-one" checked={pick === i} disabled={busy || incompleteDuplicate(e)} onChange={() => setPick(i)}/>
        <span>{sentText(e)}{incompleteDuplicate(e) ? ' · 종료 시각 없는 중복 태그 (선택 불가)' : e.item.actual?.kind && e.item.actual.kind !== '자동전송' ? ` · ${e.item.actual.kind}` : ''}{e.item.plan ? ` · 계획 ${planText(e)}` : ' · 계획 없음'}</span></label>)}
    </div>
    <div className="rfid-cmp-actrow"><button type="button" className="rfid-cmp-primary" disabled={busy || !chosen} onClick={() => chosen && onConfirm(chosen, sent.filter(e => e !== chosen))}>이 전송으로 확정</button></div>
  </div>;
}

function ScheduleDifference({ entry }: { entry: ReviewCase }) {
  const { plan, actual, startDelta, endDelta, flags } = entry.item;
  if (!plan || !actual || !flags.some(f => f === '시간 차이' || f === CLAIM_FLAGS.over || f === CLAIM_FLAGS.endMissing || f === '수정 전송')) return null;
  function delta(label: string, seconds?: number | null, later = '늦음', earlier = '빠름') {
    if (!seconds) return '';
    const n = Math.abs(seconds);
    const time = [Math.floor(n / 60) && `${Math.floor(n / 60)}분`, n % 60 && `${n % 60}초`].filter(Boolean).join(' ');
    return `${label} ${time} ${seconds > 0 ? later : earlier}`;
  }
  const parts = [delta('시작', startDelta), actual.end && delta('종료', endDelta)];
  if (actual.end) {
    const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
    const planned = minutes(plan.end) - minutes(plan.start);
    const diff = actual.minutes != null ? (actual.minutes - planned) * 60 : (endDelta ?? 0) - (startDelta ?? 0);
    if (diff) parts.push(delta('제공', diff, '초과', '부족'));
  }
  const text = parts.filter(Boolean).join(' · ');
  return text ? <p className="rfid-cmp-note">계획 대비 {text}</p> : null;
}
