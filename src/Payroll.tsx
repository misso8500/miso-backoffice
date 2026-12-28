import {useContext} from 'react';
import {MonthNavigation} from './lib/month-jump';
import PayrollAudit from './PayrollAudit';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { employmentEvents, monthEvents } from '../shared/employment-events.mjs';
import { loadEmploymentContracts, loadRecipients, requestJson } from './storage';
import {
  buildMonthRows, confirmPayrollMonth, headerIssues, loadPreviousHours, loadPayrollMonth, loadPayrollProfiles, loadPayrollSettings, migrateLegacyRows, previousHours,
  reopenPayrollMonth, resolveTerms, savePayrollMonth, savePayrollProfile,
  type PayrollMonthV2, type PayrollOverrides, type PayrollProfileEntry, type ServiceRosterRow
} from './lib/payroll';
import { defaultPayrollSettings, defaultWorkerProfile, workerLedger, type HourRow, type PayrollSettings, type WorkerProfile } from '../shared/payroll-rules.mjs';
import type { EmploymentContract, Recipient } from './types';
import PayrollHours from './PayrollHours';
import type { DayAdjust, DayBase } from '../shared/payroll-days.mjs';
import PayrollLedger, { type FixedKey } from './PayrollLedger';
import PayrollWorkerProfile from './PayrollWorkerProfile';
import PayrollSettingsDialog from './PayrollSettings';
import PayrollSlips from './PayrollSlips';
import PayrollCorrections from './PayrollCorrections';
import PayrollHistoryImport from './PayrollHistoryImport';
import PayrollRequests from './PayrollRequests';
import { isAdjustCorrection, loadPayrollRequests, type PayrollRequest } from './lib/payroll';
import { slipPayDate } from './lib/payroll-slip';
import './Payroll.css';
import PageHeading from './PageHeading';
import { viewTitles } from './lib/navigation';

type Step = 'hours' | 'ledger' | 'slips' | 'audit';
const steps: [Step, string][] = [['hours', '1 근무시간'], ['ledger', '2 급여대장'], ['slips', '3 명세서'], ['audit', '4 누락 점검']];
const statusLabels: Record<PayrollMonthV2['status'], string> = { draft: '작성 중', confirmed: '확정', imported: '지난 지급 가져옴' };

/** YYYY-MM에서 delta개월 이동 */
function shiftMonth(month: string, delta: number) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
/** 귀속월 급여는 다음 달 25일에 지급한다. */
const payDay = slipPayDate;
const thisMonth = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(new Date());
const half = (value: number) => Math.round(value * 2) / 2;
/** 키 순서와 무관하게 비교하려고 객체 키를 정렬해 직렬화한다. */
const stable = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

const hasLegacyRows = (saved: PayrollMonthV2) => Boolean(saved.legacy && typeof saved.legacy === 'object' &&
  Array.isArray((saved.legacy as { workRows?: unknown }).workRows) && (saved.legacy as { workRows: unknown[] }).workRows.length);

function prepareRows(saved: PayrollMonthV2, month: string, roster: ServiceRosterRow[] | null, contracts: EmploymentContract[], recipients: Recipient[]) {
  if (saved.status !== 'draft') return saved.rows;
  const byId = new Map(contracts.map(contract => [contract.id, contract]));
  // 작성 중인 달은 열 때마다 계약 값을 다시 찾는다(입력값은 그대로).
  if (saved.rows.length) return saved.rows.map(row => ({ ...row, terms: resolveTerms(row, byId.get(row.contractId), month) }));
  const legacy = saved.legacy && typeof saved.legacy === 'object' && !Array.isArray(saved.legacy) ? saved.legacy as { workRows?: unknown[] } : null;
  const migrated = migrateLegacyRows(legacy, month, contracts, recipients);
  if (migrated.length) return migrated;
  return buildMonthRows(month, roster ?? [], contracts, recipients, []);
}

type CopayRow = { copay?: unknown; recipientId?: string | null };
/** 본인부담금 관리의 같은 서비스월 금액: 수급자 id → 본인부담금. 서버 확정과 같이 저장된 행의 recipientId를 쓴다. 못 불러오면 null. */
const loadCopays = (month: string) => requestJson<{ rows?: CopayRow[] }>('/api/work/copay?month=' + month + '&view=payroll')
  .then(value => {
    const copays: Record<string, number> = {};
    for (const row of value.rows ?? []) if (row?.recipientId) copays[row.recipientId] = Number(row.copay) || 0;
    return copays;
  }).catch(() => null);
const familyDuplicate = '가족요양 수급자 중복';

export default function Payroll({ onDirty, onBusy }: { onDirty: (value: boolean) => void; onBusy: (value: boolean) => void }) {
  const {jump}=useContext(MonthNavigation);
  const auditMonth=jump?.target==='저장 대장 미반영'||jump?.target==='청구 대조'?jump.month:undefined;
  const [month, setMonth] = useState(() => jump?.target==='근무시간'?jump.month:auditMonth??shiftMonth(thisMonth(), -1));
  const [step, setStep] = useState<Step>(auditMonth?'audit':'hours');
  const [data, setData] = useState<PayrollMonthV2 | null>(null);
  const [rows, setRows] = useState<HourRow[]>([]);
  const [overrides, setOverrides] = useState<PayrollOverrides>({});
  const [dayAdjust, setDayAdjust] = useState<DayAdjust>({});
  const [dayBase, setDayBase] = useState<DayBase>({});
  const [profiles, setProfiles] = useState<Record<string, PayrollProfileEntry>>({});
  const [settingsEntry, setSettingsEntry] = useState<{ version: number; settings: PayrollSettings } | null>(null);
  const settings = settingsEntry?.settings ?? null;
  const [copays, setCopays] = useState<Record<string, number>>({});
  // 불러오지 못한 자료: 기본값으로 계산·저장하지 않도록 확정, 연도 설정·근로자 급여 정보 저장을 막는다.
  const [loadFailures, setLoadFailures] = useState<{ copay: boolean; settings: boolean; profiles: boolean }>({ copay: false, settings: false, profiles: false });
  const [dialog, setDialog] = useState<{ kind: 'profile'; key: string } | { kind: 'settings' } | { kind: 'history' } | null>(null);
  // 명세서의 기관명: 월 조회 응답에만 온다(저장·확정 응답에는 없다).
  const [institution, setInstitution] = useState<string | null>(null);
  const [contracts, setContracts] = useState<EmploymentContract[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [roster, setRoster] = useState<ServiceRosterRow[] | null>(null);
  const [previous, setPrevious] = useState(() => previousHours([]));
  const [retry, setRetry] = useState(0);
  const [requests, setRequests] = useState<PayrollRequest[]>([]);
  const lastRetry = useRef(retry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // 불러올 때 준비한 행(자동 준비·옛 자료 옮김·계약 값 갱신)이 기준이다. 준비만 한 것은 "저장 안 한 입력"이 아니다.
  const [baseline, setBaseline] = useState<{ rows: HourRow[]; overrides: PayrollOverrides; dayAdjust: DayAdjust; dayBase: DayBase }>({ rows: [], overrides: {}, dayAdjust: {}, dayBase: {} });
  const locked = data !== null && data.status !== 'draft';
  const lockMessage = data?.status === 'confirmed' ? '확정한 달이라 고칠 수 없습니다.'
    : data?.status === 'imported' ? '지난 지급 기록(가져옴)이라 고칠 수 없습니다.' : '';
  const dirty = data !== null && (stable(rows) !== stable(baseline.rows) || stable(overrides) !== stable(baseline.overrides) || stable(dayAdjust) !== stable(baseline.dayAdjust) || stable(dayBase) !== stable(baseline.dayBase));
  // 준비한 행이 서버 자료와 다르면(처음 연 달, 계약 값이 바뀐 달) 저장은 할 수 있다.
  const savable = data !== null && !locked && (dirty || stable(baseline.rows) !== stable(data.rows) ||
    stable(baseline.overrides) !== stable(data.overrides ?? {}) || stable(baseline.dayAdjust) !== stable(data.dayAdjust ?? {}) || stable(baseline.dayBase) !== stable(data.dayAdjustBase ?? {}));

  useEffect(() => {
    let ignore = false;
    const year = Number(month.slice(0, 4));
    setData(null); setError(''); setNotice(''); setInstitution(null);
    const reload = lastRetry.current !== retry;
    lastRetry.current = retry;
    Promise.all([loadPayrollMonth(month), loadEmploymentContracts(false, reload), loadRecipients(false, reload),
      requestJson<{ rows: ServiceRosterRow[] }>('/api/work/service-month?month=' + month, reload ? {cache:'reload'} : undefined)
        .then(value => Array.isArray(value.rows) ? value.rows : null).catch(() => null),
      loadPreviousHours(shiftMonth(month, -1)).then(value => value.rows ?? []).catch(() => [] as HourRow[]),
      loadPayrollProfiles(reload).then(value => value.profiles ?? {}).catch(() => null),
      loadPayrollSettings(year, reload).catch(() => null), loadCopays(month)])
      .then(([saved, contracts, recipients, roster, last, profiles, settings, copays]) => {
        if (ignore) return;
        setContracts(contracts); setRecipients(recipients); setRoster(roster); setPrevious(previousHours(last));
        setProfiles(profiles ?? {}); setSettingsEntry(settings); setCopays(copays ?? {});
        setLoadFailures({ copay: copays === null, settings: settings === null, profiles: profiles === null });
        const prepared = prepareRows(saved, month, roster, contracts, recipients), savedOverrides = saved.overrides ?? {}, savedDays = saved.dayAdjust ?? {}, savedBase = saved.dayAdjustBase ?? {};
        setRows(prepared); setOverrides(savedOverrides); setDayAdjust(savedDays); setDayBase(savedBase); setBaseline({ rows: prepared, overrides: savedOverrides, dayAdjust: savedDays, dayBase: savedBase }); setData(saved);
        setInstitution(typeof saved.institution?.name === 'string' ? saved.institution.name : null);
        if (saved.status === 'draft' && !saved.rows.length && hasLegacyRows(saved) && prepared.length)
          setNotice('옛 급여 자료에서 행을 옮겼습니다. 이 달 서비스 대상의 행은 [서비스 대상 다시 확인]으로 더할 수 있습니다.');
        else if (saved.status === 'draft' && !saved.rows.length && roster === null) setNotice('월 서비스 대상 목록을 불러오지 못해 월급제 행만 준비했습니다. [다시 조회]로 다시 불러와 주세요.');
      }).catch(cause => { if (!ignore) setError(cause instanceof Error ? cause.message : '급여 자료를 불러오지 못했습니다.'); });
    return () => { ignore = true; };
  }, [month, retry]);
  useEffect(() => {
    let ignore = false;
    setRequests([]);
    loadPayrollRequests(month).then(value => { if (!ignore) setRequests(value.requests ?? []); }).catch(() => { /* 목록이 없어도 급여 작성은 이어 간다 */ });
    return () => { ignore = true; };
  }, [month, retry]);
  const unapplied = requests.filter(item => item.status === 'requested').length;
  const confirmWarn = unapplied ? `반영 안 한 급여 적용 요청 ${unapplied}건` : '';
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);

  // 머리의 "확인 필요": 사람별로 계산해 문제가 있는 사람 수
  const year = Number(month.slice(0, 4));
  const workers = new Map<string, HourRow[]>();
  for (const row of rows) workers.set(row.workerKey, [...(workers.get(row.workerKey) ?? []), row]);
  const yearSettings = settings ?? defaultPayrollSettings(year);
  const noTaxTable = !yearSettings.taxTable.length;
  // 작성 중이면 브라우저에서 바로 계산하고, 확정·가져온 달은 스냅샷의 줄을 보여 준다.
  const snapshot = data && data.status !== 'draft' ? data.snapshot : null;
  const adjustCount = data?.corrections?.filter(isAdjustCorrection).length ?? 0;
  const openCorrections = data?.corrections?.filter(item => isAdjustCorrection(item) && item.status !== 'checked').length ?? 0;
  const profileOf = (key: string): WorkerProfile => (snapshot ? snapshot.profiles[key] : undefined) ?? profiles[key]?.profile ?? defaultWorkerProfile();
  // 서버 확정과 같은 검사: 한 가족요양 수급자가 여러 근로자에 걸리면 본인부담금이 중복 공제된다.
  const familyWorkers = new Map<string, Set<string>>();
  for (const row of rows) if (row.care.startsWith('가족') && row.recipientId)
    familyWorkers.set(row.recipientId, (familyWorkers.get(row.recipientId) ?? new Set()).add(row.workerKey));
  const sharedFamily = new Set([...familyWorkers.values()].filter(set => set.size > 1).flatMap(set => [...set]));
  const liveLines = [...workers].map(([key, list]) => {
    const line = workerLedger(list, profileOf(key), yearSettings, copays, overrides[key] ?? {});
    return sharedFamily.has(key) ? { ...line, issues: [...line.issues, familyDuplicate] } : line;
  });
  const loadProblem = [loadFailures.copay && '본인부담금', loadFailures.settings && '연도 설정', loadFailures.profiles && '근로자 급여 정보'].filter(Boolean).join('·');
  const loadMessage = loadProblem ? `${loadProblem}${loadFailures.profiles ? '를' : '을'} 불러오지 못했습니다 — 다시 조회해 주세요.` : '';
  const profilesBlocked = loadFailures.profiles ? '근로자 급여 정보를 불러오지 못했습니다 — 다시 조회해 주세요. 불러오기 전에는 저장할 수 없습니다.' : '';
  const lines = snapshot?.lines ?? liveLines;
  const staffEvents = useMemo(() => monthEvents(employmentEvents(contracts.filter(c => !c.isDraft && (c as { enabled?: boolean }).enabled !== false)
    .map(c => ({ name: c.workerName, birth: c.workerBirthDate, start: c.contractStartDate, end: c.contractEndDate }))), month), [contracts, month]);
  const issueWorkers = headerIssues(lines, noTaxTable);
  const missingProfiles = [...workers.keys()].filter(key => !profiles[key]).length;
  const issueCount = lines.filter(line => line.issues.length).length;
  const confirmBlock = loadMessage ? loadMessage : !rows.length ? '확정할 근무시간 행이 없습니다.'
    : issueCount || missingProfiles ? [issueCount && `확인 필요 ${issueCount}명`, missingProfiles && `급여 정보 필요 ${missingProfiles}명`].filter(Boolean).join(' · ') + ' — 해결하면 확정할 수 있습니다.' : '';
  function rekey(oldKey: string, newKey: string) {
    if (!Object.hasOwn(overrides, oldKey)) return;
    const { [oldKey]: moved, ...rest } = overrides;
    setOverrides({ ...rest, [newKey]: { ...moved, ...(rest[newKey] ?? {}) } });
  }

  function accept(saved: PayrollMonthV2) {
    const prepared = prepareRows(saved, month, roster, contracts, recipients), savedOverrides = saved.overrides ?? {}, savedDays = saved.dayAdjust ?? {}, savedBase = saved.dayAdjustBase ?? {};
    setData(saved); setRows(prepared); setOverrides(savedOverrides); setDayAdjust(savedDays); setDayBase(savedBase); setBaseline({ rows: prepared, overrides: savedOverrides, dayAdjust: savedDays, dayBase: savedBase });
  }
  async function persist() {
    const clean = rows.map(row => ({ ...row, hours: row.hours == null ? null : half(row.hours),
      holidayHours: half(row.holidayHours || 0), laborDayHours: half(row.laborDayHours || 0) }));
    const saved = await savePayrollMonth(month, data!.version, clean, overrides, dayAdjust, dayBase);
    setData(saved); setRows(saved.rows); setOverrides(saved.overrides ?? {}); setDayAdjust(saved.dayAdjust ?? {}); setDayBase(saved.dayAdjustBase ?? {});
    setBaseline({ rows: saved.rows, overrides: saved.overrides ?? {}, dayAdjust: saved.dayAdjust ?? {}, dayBase: saved.dayAdjustBase ?? {} });
    return saved;
  }
  async function save() {
    if (!data) return;
    setBusy(true); setError(''); setNotice('');
    try { await persist(); setNotice('저장했습니다.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '저장에 실패했습니다.'); }
    finally { setBusy(false); }
  }
  async function confirmMonth() {
    if (!data || !window.confirm(`${confirmWarn ? confirmWarn + ' — ' : ''}${month} 급여를 확정할까요? 확정하면 근무시간과 금액을 고칠 수 없습니다.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      // 서버는 저장된 행으로 다시 계산하므로 저장 안 한 입력이 있으면 먼저 저장한다.
      const version = savable ? (await persist()).version : data.version;
      accept(await confirmPayrollMonth(month, version)); setNotice('확정했습니다.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '확정하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function reopenMonth(reason: string) {
    if (!data) return false;
    setBusy(true); setError(''); setNotice('');
    try { accept(await reopenPayrollMonth(month, data.version, reason)); setNotice('확정을 해제했습니다. 고친 뒤 다시 확정해 주세요.'); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : '확정을 해제하지 못했습니다.'); return false; }
    finally { setBusy(false); }
  }
  /** 칸 덮어쓰기: null이면 계산값으로 되돌린다. 빈 사람 항목은 지워 저장 기준과 비교가 맞게 한다. */
  function setOverride(key: string, path: string, value: number | null) {
    const { [path]: _removed, ...rest } = overrides[key] ?? {};
    const next = value === null ? rest : { ...rest, [path]: value };
    const { [key]: _old, ...others } = overrides;
    setOverrides(Object.keys(next).length ? { ...others, [key]: next } : others);
    setNotice('');
  }
  /** 다음 달에도 이 금액: 근로자 급여 정보의 고정 공제액을 바로 저장한다. */
  async function setFixed(key: string, field: FixedKey, value: number | null) {
    const entry = profiles[key], profile = entry?.profile ?? defaultWorkerProfile();
    const { [field]: _removed, ...rest } = profile.fixedDeductions;
    if (profilesBlocked) { setError(profilesBlocked); return false; }
    if (!entry) { setError('근로자 급여 정보를 먼저 저장해 주세요.'); return false; }
    setBusy(true); setError('');
    try {
      const saved = await savePayrollProfile(key, entry?.version ?? 0, { ...profile, fixedDeductions: value === null ? rest : { ...rest, [field]: value } });
      setProfiles(current => ({ ...current, [key]: saved })); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : '근로자 급여 정보를 저장하지 못했습니다.'); return false; }
    finally { setBusy(false); }
  }
  const closeDialog = useCallback(() => setDialog(null), []);
  const profileRows = dialog?.kind === 'profile' ? rows.filter(row => row.workerKey === dialog.key) : [];
  function refreshFromRoster() {
    const next = buildMonthRows(month, roster ?? [], contracts, recipients, rows);
    const added = next.length - rows.length;
    setRows(next);
    setNotice(roster === null ? '월 서비스 대상 목록을 불러오지 못했습니다.' : added ? `${added}행을 더했습니다. 저장해 주세요.` : '더할 행이 없습니다. 계약 값은 다시 찾았습니다.');
  }

  return <section className="payroll">
    <PageHeading guide="payroll" title={viewTitles.payroll} description="귀속월의 근무시간을 적으면 급여대장과 명세서가 이어서 만들어집니다." />
    <div className="payroll-actions payroll-head">
      <label>귀속월<input type="month" value={month} disabled={busy} onChange={event => {
        if (event.target.value && (!dirty || window.confirm('저장하지 않은 급여 입력을 닫고 월을 이동할까요?'))) setMonth(event.target.value);
      }} /></label>
      <span>지급일 {payDay(month)}</span>
      {data && <span className={`payroll-state is-${data.status}`}>상태 {statusLabels[data.status]}</span>}
      {data && !!adjustCount && <span className="payroll-state is-warning"
        title={`확인 전 ${openCorrections}건`}>정정 {adjustCount}건</span>}
      {data && !!issueWorkers.length && <span className="payroll-state is-warning"
        title={[...new Set(issueWorkers.flatMap(line => line.issues))].join(', ')}>확인 필요 {issueWorkers.length}명</span>}
      {data && noTaxTable && !loadFailures.settings && <span className="payroll-state is-warning">간이세액표가 비어 있습니다 — 연도 설정에서 채워 주세요</span>}
      <button type="button" className="secondary-button" disabled={busy || !data} onClick={() => setDialog({ kind: 'settings' })}>연도 설정</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm('저장하지 않은 급여 입력을 닫고 다시 조회할까요?')) setRetry(value => value + 1);
      }}>다시 조회</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm('저장하지 않은 급여 입력을 닫고 지난 급여 가져오기를 열까요?')) setDialog({ kind: 'history' });
      }}>지난 급여 가져오기</button>
      <button type="button" className="primary-button" disabled={!savable || busy} onClick={() => void save()}>저장</button>
    </div>
    {error && <p role="alert" className="error-banner">{error}</p>}
    {data && loadMessage && <p role="alert" className="error-banner">{loadMessage}</p>}
    {notice && <p role="status">{notice}</p>}
    {!data && !error && <p role="status">급여 자료를 불러오는 중입니다.</p>}
    {data && <div className="payroll-content">
      <nav className="payroll-tabs payroll-stages" aria-label="급여 단계">
        {steps.map(([key, name]) => <button key={key} type="button" className="secondary-button" aria-pressed={step === key}
          onClick={() => setStep(key)}>{name}</button>)}
      </nav>
      {step === 'audit' && <PayrollAudit saved={data} key={month} month={month} rows={rows} lines={lines} contracts={contracts} people={recipients} draft={!locked} />}
      {step === 'hours' && <PayrollHours key={month} month={month} rows={rows} previous={previous} dayAdjust={dayAdjust} dayBase={dayBase} onDayAdjust={(next, base) => { setDayAdjust(next); setDayBase(base); }} locked={locked || busy} lockMessage={lockMessage} onRekey={rekey}
        contracts={contracts} recipients={recipients} onChange={next => { setRows(next); setNotice(''); }}
        onRefresh={data.status === 'draft' ? refreshFromRoster : undefined} />}
      {step === 'ledger' && <PayrollRequests requests={requests} busy={busy} onError={text => { setError(text); loadPayrollRequests(month).then(value => setRequests(value.requests ?? [])).catch(() => {}); }}
        onChange={next => setRequests(old => old.map(item => item.id === next.id ? next : item))} />}
      {step === 'ledger' && <PayrollLedger staffEvents={staffEvents} month={month} status={data.status} lines={lines} rows={rows}
        settings={snapshot?.settings ?? yearSettings} copays={snapshot?.copays ?? copays} profileOf={profileOf} missingProfile={key => !profiles[key]}
        canFix={(key, field) => { const saved = profiles[key]?.profile; return Boolean(saved && (field === 'care' ? saved.insured.health : saved.insured[field])); }}
        editable={!locked && !busy} busy={busy} confirmBlock={confirmBlock} confirmWarn={confirmWarn} onOverride={setOverride} onFixed={setFixed}
        onProfile={key => setDialog({ kind: 'profile', key })} onConfirm={() => void confirmMonth()} onReopen={reopenMonth}
        reopenBlock={openCorrections ? '정정 처리 중인 건이 있습니다.' : ''} />}
      {step === 'slips' && snapshot && <PayrollCorrections month={month} data={data} lines={snapshot.lines} busy={busy}
        onSaved={next => { setData(old => ({ ...next, institution: old?.institution ?? next.institution })); setError(''); setNotice('정정을 저장했습니다.'); }}
        onError={text => { setError(text); setNotice(''); }} />}
      {step === 'slips' && (snapshot
        ? <PayrollSlips corrections={data.corrections} month={month} lines={snapshot.lines} payDate={payDay(month)} institution={institution}
          notes={settings?.slipNotes ?? snapshot.settings?.slipNotes ?? yearSettings.slipNotes} />
        : <p className="payroll-placeholder">3 명세서: 확정 후 만들 수 있습니다. 2 급여대장에서 확정해 주세요.</p>)}
    </div>}
    {dialog?.kind === 'profile' && <PayrollWorkerProfile key={dialog.key} workerKey={dialog.key} entry={profiles[dialog.key]}
      workerName={profileRows[0]?.workerName ?? lines.find(line => line.workerKey === dialog.key)?.workerName ?? ''}
      recipients={[...new Map(profileRows.filter(row => !row.fixed && row.recipientId).map(row => [row.recipientId, { id: row.recipientId, name: row.recipientName }])).values()]}
      insuranceNotes={[...new Set(profileRows.map(row => contracts.find(item => item.id === row.contractId)?.insuranceStatus?.trim()).filter((note): note is string => Boolean(note)))]}
      onSaved={entry => { setProfiles(current => ({ ...current, [dialog.key]: entry })); setDialog(null); setNotice('근로자 급여 정보를 저장했습니다.'); }}
      onClose={closeDialog} readOnly={locked} snapshotProfile={snapshot?.profiles[dialog.key]} blocked={profilesBlocked} />}
    {dialog?.kind === 'settings' && <PayrollSettingsDialog year={year} entry={settingsEntry ?? { version: 0, settings: yearSettings }}
      blocked={loadFailures.settings ? '연도 설정을 불러오지 못했습니다 — 다시 조회해 주세요. 불러오기 전에는 저장할 수 없습니다.' : ''}
      onSaved={entry => { setSettingsEntry(entry); setDialog(null); setNotice(`${year}년 급여 설정을 저장했습니다.`); }} onClose={closeDialog} />}
    {/* 가져온 뒤에는 보던 달을 다시 불러온다(그 달이 "가져옴"이 되었을 수 있다). */}
    {dialog?.kind === 'history' && <PayrollHistoryImport onImported={() => setRetry(value => value + 1)} onClose={closeDialog} />}
  </section>;
}
