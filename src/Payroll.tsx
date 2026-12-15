import { useEffect, useState } from 'react';
import { loadEmploymentContracts, loadRecipients, requestJson } from './storage';
import {
  buildMonthRows, headerIssues, loadPayrollMonth, loadPayrollProfiles, loadPayrollSettings, migrateLegacyRows, previousHours, resolveTerms, savePayrollMonth,
  type PayrollMonthV2, type PayrollOverrides, type PayrollProfileEntry, type ServiceRosterRow
} from './lib/payroll';
import { defaultPayrollSettings, defaultWorkerProfile, workerLedger, type HourRow, type PayrollSettings } from '../shared/payroll-rules.mjs';
import type { EmploymentContract, Recipient } from './types';
import PayrollHours from './PayrollHours';
import './Payroll.css';
import PageHeading from './PageHeading';
import { viewTitles } from './lib/navigation';

type Step = 'hours' | 'ledger' | 'slips';
const steps: [Step, string][] = [['hours', '1 근무시간'], ['ledger', '2 급여대장'], ['slips', '3 명세서']];
const statusLabels: Record<PayrollMonthV2['status'], string> = { draft: '작성 중', confirmed: '확정', imported: '지난 지급 가져옴' };

/** YYYY-MM에서 delta개월 이동 */
function shiftMonth(month: string, delta: number) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
/** 귀속월 급여는 다음 달 25일에 지급한다. */
const payDay = (month: string) => `${shiftMonth(month, 1)}-25`;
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

export default function Payroll({ onDirty, onBusy }: { onDirty: (value: boolean) => void; onBusy: (value: boolean) => void }) {
  const [month, setMonth] = useState(() => shiftMonth(thisMonth(), -1));
  const [step, setStep] = useState<Step>('hours');
  const [data, setData] = useState<PayrollMonthV2 | null>(null);
  const [rows, setRows] = useState<HourRow[]>([]);
  const [overrides, setOverrides] = useState<PayrollOverrides>({});
  const [profiles, setProfiles] = useState<Record<string, PayrollProfileEntry>>({});
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [contracts, setContracts] = useState<EmploymentContract[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [roster, setRoster] = useState<ServiceRosterRow[] | null>(null);
  const [previous, setPrevious] = useState(() => previousHours([]));
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // 불러올 때 준비한 행(자동 준비·옛 자료 옮김·계약 값 갱신)이 기준이다. 준비만 한 것은 "저장 안 한 입력"이 아니다.
  const [baseline, setBaseline] = useState<{ rows: HourRow[]; overrides: PayrollOverrides }>({ rows: [], overrides: {} });
  const locked = data !== null && data.status !== 'draft';
  const lockMessage = data?.status === 'confirmed' ? '확정한 달이라 고칠 수 없습니다.'
    : data?.status === 'imported' ? '지난 지급 기록(가져옴)이라 고칠 수 없습니다.' : '';
  const dirty = data !== null && (stable(rows) !== stable(baseline.rows) || stable(overrides) !== stable(baseline.overrides));
  // 준비한 행이 서버 자료와 다르면(처음 연 달, 계약 값이 바뀐 달) 저장은 할 수 있다.
  const savable = data !== null && !locked && (dirty || stable(baseline.rows) !== stable(data.rows) ||
    stable(baseline.overrides) !== stable(data.overrides ?? {}));

  useEffect(() => {
    let ignore = false;
    const year = Number(month.slice(0, 4));
    setData(null); setError(''); setNotice('');
    Promise.all([loadPayrollMonth(month), loadEmploymentContracts(), loadRecipients(),
      requestJson<{ rows: ServiceRosterRow[] }>('/api/work/service-month?month=' + month)
        .then(value => Array.isArray(value.rows) ? value.rows : null).catch(() => null),
      loadPayrollMonth(shiftMonth(month, -1)).then(value => value.rows ?? []).catch(() => [] as HourRow[]),
      loadPayrollProfiles().then(value => value.profiles ?? {}).catch(() => ({})),
      loadPayrollSettings(year).then(value => value.settings).catch(() => defaultPayrollSettings(year))])
      .then(([saved, contracts, recipients, roster, last, profiles, settings]) => {
        if (ignore) return;
        setContracts(contracts); setRecipients(recipients); setRoster(roster); setPrevious(previousHours(last));
        setProfiles(profiles); setSettings(settings);
        const prepared = prepareRows(saved, month, roster, contracts, recipients), savedOverrides = saved.overrides ?? {};
        setRows(prepared); setOverrides(savedOverrides); setBaseline({ rows: prepared, overrides: savedOverrides }); setData(saved);
        if (saved.status === 'draft' && !saved.rows.length && hasLegacyRows(saved) && prepared.length)
          setNotice('옛 급여 자료에서 행을 옮겼습니다. 이 달 서비스 대상의 행은 [서비스 대상 다시 확인]으로 더할 수 있습니다.');
        else if (saved.status === 'draft' && !saved.rows.length && roster === null) setNotice('월 서비스 대상 목록을 불러오지 못해 월급제 행만 준비했습니다. [다시 조회]로 다시 불러와 주세요.');
      }).catch(cause => { if (!ignore) setError(cause instanceof Error ? cause.message : '급여 자료를 불러오지 못했습니다.'); });
    return () => { ignore = true; };
  }, [month, retry]);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);

  // 머리의 "확인 필요": 사람별로 계산해 문제가 있는 사람 수
  const year = Number(month.slice(0, 4));
  const workers = new Map<string, HourRow[]>();
  for (const row of rows) workers.set(row.workerKey, [...(workers.get(row.workerKey) ?? []), row]);
  const yearSettings = settings ?? defaultPayrollSettings(year);
  const noTaxTable = !yearSettings.taxTable.length;
  const issueWorkers = headerIssues([...workers].map(([key, list]) =>
    workerLedger(list, profiles[key]?.profile ?? defaultWorkerProfile(), yearSettings, {}, overrides[key] ?? {})), noTaxTable);
  function rekey(oldKey: string, newKey: string) {
    if (!Object.hasOwn(overrides, oldKey)) return;
    const { [oldKey]: moved, ...rest } = overrides;
    setOverrides({ ...rest, [newKey]: { ...moved, ...(rest[newKey] ?? {}) } });
  }

  async function save() {
    if (!data) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const clean = rows.map(row => ({ ...row, hours: row.hours == null ? null : half(row.hours),
        holidayHours: half(row.holidayHours || 0), laborDayHours: half(row.laborDayHours || 0) }));
      const saved = await savePayrollMonth(month, data.version, clean, overrides);
      setData(saved); setRows(saved.rows); setOverrides(saved.overrides ?? {});
      setBaseline({ rows: saved.rows, overrides: saved.overrides ?? {} }); setNotice('저장했습니다.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '저장에 실패했습니다.'); }
    finally { setBusy(false); }
  }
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
      {data && !!issueWorkers.length && <span className="payroll-state is-warning"
        title={[...new Set(issueWorkers.flatMap(line => line.issues))].join(', ')}>확인 필요 {issueWorkers.length}명</span>}
      {data && noTaxTable && <span className="payroll-state is-warning">간이세액표가 비어 있습니다 — 연도 설정에서 채워 주세요</span>}
      <button type="button" className="secondary-button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm('저장하지 않은 급여 입력을 닫고 다시 조회할까요?')) setRetry(value => value + 1);
      }}>다시 조회</button>
      <button type="button" className="primary-button" disabled={!savable || busy} onClick={() => void save()}>저장</button>
    </div>
    {error && <p role="alert" className="error-banner">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!data && !error && <p role="status">급여 자료를 불러오는 중입니다.</p>}
    {data && <div className="payroll-content">
      <nav className="payroll-tabs payroll-stages" aria-label="급여 단계">
        {steps.map(([key, name]) => <button key={key} type="button" className="secondary-button" aria-pressed={step === key}
          onClick={() => setStep(key)}>{name}</button>)}
      </nav>
      {step === 'hours' && <PayrollHours key={month} month={month} rows={rows} previous={previous} locked={locked || busy} lockMessage={lockMessage} onRekey={rekey}
        contracts={contracts} recipients={recipients} onChange={next => { setRows(next); setNotice(''); }}
        onRefresh={data.status === 'draft' ? refreshFromRoster : undefined} />}
      {step !== 'hours' && <p className="payroll-placeholder">{steps.find(([key]) => key === step)?.[1]}: 다음 작업에서 연결합니다.</p>}
    </div>}
  </section>;
}
