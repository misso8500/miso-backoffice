import PayrollRfidHours from "./PayrollRfidHours";
import PayrollDayCalendar from './PayrollDayCalendar';
import type { DayAdjust, DayBase } from '../shared/payroll-days.mjs';
import { useRef, useState } from 'react';
import { hourRowKey, resolveTerms, workerKeyOf } from './lib/payroll';
import { coversWorkPeriod, payrollBirth } from './lib/payroll-work';
import type { HourRow } from '../shared/payroll-rules.mjs';
import type { EmploymentContract, Recipient } from './types';

const pageSize = 100;
const won = (value: number) => value.toLocaleString('ko-KR');
const half = (value: number) => Math.round(value * 2) / 2;

/** 행의 연결 문제: 수급자·계약 미연결, 계약 금액 미확정. 없으면 ''. */
export function rowIssue(row: HourRow, recipients: Recipient[]) {
  if (!row.workerKey || !row.workerName) return '근로자 확인 필요';
  if (!row.fixed && !recipients.some(person => person.id === row.recipientId)) return '수급자 연결 필요';
  if (!row.contractId) return '근로계약 연결 필요';
  if (!row.terms) return '계약 확인 필요';
  return '';
}

/** 지난달보다 25% 이상 늘거나 줄었는지 */
export const bigChange = (hours: number | null, previous: number | null | undefined) =>
  hours != null && previous != null && previous > 0 && Math.abs(hours - previous) / previous >= 0.25;

const byWorker = (a: HourRow, b: HourRow) => a.workerName.localeCompare(b.workerName, 'ko') ||
  a.recipientName.localeCompare(b.recipientName, 'ko') || a.care.localeCompare(b.care, 'ko');
const byRecipient = (a: HourRow, b: HourRow) => Number(a.fixed) - Number(b.fixed) ||
  a.recipientName.localeCompare(b.recipientName, 'ko') || byWorker(a, b);

type Props = {
  month: string; rows: HourRow[]; previous: Map<string, number | null>; locked: boolean;
  dayAdjust: DayAdjust; dayBase: DayBase; onDayAdjust: (next: DayAdjust, base: DayBase) => void;
  contracts: EmploymentContract[]; recipients: Recipient[];
  onChange: (rows: HourRow[]) => void; onRefresh?: () => void;
  /** 확정·가져온 달의 안내. 저장 중처럼 잠시 잠긴 때는 비워 둔다. */
  lockMessage?: string;
  /** 연결 수정으로 근로자가 바뀌면 덮어쓴 값을 새 근로자로 옮긴다. */
  onRekey?: (oldKey: string, newKey: string) => void;
};

export default function PayrollHours({ month, rows, previous, locked, dayAdjust, dayBase, onDayAdjust, contracts, recipients, onChange, onRefresh, lockMessage, onRekey }: Props) {
  const [sort, setSort] = useState<'worker' | 'recipient'>('worker');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [byDay, setByDay] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const [editing, setEditing] = useState('');
  const [page, setPage] = useState(0);
  const table = useRef<HTMLTableElement>(null);
  const patch = (id: string, value: Partial<HourRow>) => onChange(rows.map(row => row.id === id ? { ...row, ...value } : row));
  const issues = new Map(rows.map(row => [row.id, rowIssue(row, recipients)]));
  const hourly = rows.filter(row => !row.fixed);
  const entered = hourly.filter(row => row.hours != null).length;
  const changed = hourly.filter(row => bigChange(row.hours, previous.get(hourRowKey(row)))).length;
  const pending = rows.filter(row => issues.get(row.id)).length;
  const shown = rows.filter(row => !onlyIssues || issues.get(row.id)).sort(sort === 'worker' ? byWorker : byRecipient);
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const firstIndex = currentPage * pageSize;
  const editor = rows.find(row => row.id === editing);
  const label = (row: HourRow) => `${row.workerName || '근로자 미확인'} ${row.fixed ? '월급' : row.recipientName || '수급자 미선택'}`;

  function nextHours(input: HTMLInputElement) {
    const inputs = [...(table.current?.querySelectorAll<HTMLInputElement>('[data-payroll-hours]') ?? [])];
    const next = inputs[inputs.indexOf(input) + 1];
    next?.focus();
    next?.select();
  }
  function numeric(row: HourRow, name: string, value: number | null, change: (value: number | null) => void,
    { step = 1, max = 9999999999, blank = 0 as number | null } = {}) {
    return <label>{name}<input type="number" min={0} max={max} step={step} disabled={locked} value={value ?? ''}
      aria-label={`${label(row)} ${name}`} onChange={event => {
        const amount = event.target.valueAsNumber;
        if (event.target.value === '') change(blank);
        else if (Number.isFinite(amount) && amount >= 0 && amount <= max) change(amount);
      }} onBlur={() => { if (step === 0.5 && value != null && half(value) !== value) change(half(value)); }} /></label>;
  }

  return <section className="payroll-hours" aria-labelledby="payroll-hours-title">
    <header className="payroll-stage-heading">
      <h2 id="payroll-hours-title">1 근무시간</h2>
      <div className="payroll-hours-counts" aria-live="polite">
        <span>입력 {entered} / {hourly.length}</span>
        <span className={changed ? 'is-warning' : undefined}>지난달과 차이 큰 행 {changed}</span>
        {!!pending && <span className="is-warning">확인 필요 {pending}행</span>}
      </div>
    </header>
    <PayrollRfidHours dayAdjust={dayAdjust} month={month} rows={rows} contracts={contracts} recipients={recipients} locked={locked} onChange={onChange} />
    <div className="payroll-list-tools">
      <label className="payroll-inline"><input type="checkbox" checked={onlyIssues}
        onChange={event => { setOnlyIssues(event.target.checked); setPage(0); }} />확인 필요만</label>
      <button type="button" className="secondary-button" onClick={() => setSort(sort === 'worker' ? 'recipient' : 'worker')}>
        {sort === 'worker' ? '수급자순으로 보기' : '요양보호사순으로 보기'}</button>
      <button type="button" className="secondary-button" aria-pressed={byDay} onClick={() => setByDay(!byDay)}>날짜별 보기</button>
      {onRefresh && !locked && <button type="button" className="secondary-button" onClick={onRefresh}>서비스 대상 다시 확인</button>}
      {lockMessage && <span>{lockMessage}</span>}
    </div>
    {byDay && <PayrollDayCalendar month={month} rows={rows} contracts={contracts} recipients={recipients} locked={locked}
      dayAdjust={dayAdjust} dayBase={dayBase} onDayAdjust={onDayAdjust} onChange={onChange} />}
    {!byDay && <div className="payroll-table payroll-compact"><table ref={table}>
      <caption className="payroll-visually-hidden">{month} 근무시간</caption>
      <thead><tr>{['요양보호사', '수급자', '구분', '근무시간', '지난달', '더보기'].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
      <tbody>{shown.slice(firstIndex, firstIndex + pageSize).flatMap(row => {
        const issue = issues.get(row.id);
        const before = previous.get(hourRowKey(row));
        const big = !row.fixed && bigChange(row.hours, before);
        const expanded = open.includes(row.id);
        const cells = <tr key={row.id} data-row className={[issue && 'has-issue', big && 'is-changed'].filter(Boolean).join(' ') || undefined}>
          <th scope="row">{row.workerName || '근로자 미확인'}
            {issue && (locked ? <span className="payroll-status is-pending">{issue}</span>
              : <button type="button" className="payroll-status is-pending" onClick={() => setEditing(row.id)}>{issue}</button>)}</th>
          <td>{row.fixed ? '-' : row.recipientName || '미선택'}</td>
          <td>{row.care || '미정'}</td>
          <td>{row.fixed ? '월급' : <input data-payroll-hours type="number" min={0} max={744} step={0.5} placeholder="미입력" disabled={locked || Object.keys(dayAdjust[row.id] ?? {}).length > 0}
            title={Object.keys(dayAdjust[row.id] ?? {}).length ? '날짜별 조정의 합계입니다' : undefined}
            aria-label={`${label(row)} 근무시간`} value={row.hours ?? ''}
            onKeyDown={event => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              nextHours(event.currentTarget);
            }}
            onChange={event => {
              const value = event.target.valueAsNumber;
              if (event.target.value === '') patch(row.id, { hours: null });
              else if (Number.isFinite(value) && value >= 0 && value <= 744) patch(row.id, { hours: value });
            }}
            onBlur={() => { if (row.hours != null && half(row.hours) !== row.hours) patch(row.id, { hours: half(row.hours) }); }} />}</td>
          <td>{row.fixed || before == null ? '-' : before}{big && <small className="payroll-change">차이 큼</small>}</td>
          <td><button type="button" className="secondary-button" aria-expanded={expanded} aria-label={`${label(row)} 더보기`}
            onClick={() => setOpen(expanded ? open.filter(id => id !== row.id) : [...open, row.id])}>{expanded ? '▾' : '▸'}</button></td>
        </tr>;
        if (!expanded) return [cells];
        return [cells, <tr key={row.id + ':more'} className="payroll-more-row"><td colSpan={6}><div className="payroll-grid">
          {numeric(row, '휴일 시간', row.holidayHours, value => patch(row.id, { holidayHours: value ?? 0 }), { step: 0.5, max: 744 })}
          {numeric(row, '근로자의날 시간', row.laborDayHours, value => patch(row.id, { laborDayHours: value ?? 0 }), { step: 0.5, max: 744 })}
          <label>만근 여부<select disabled={locked} aria-label={`${label(row)} 만근 여부`} value={row.fullAttendance == null ? '' : String(row.fullAttendance)}
            onChange={event => patch(row.id, { fullAttendance: event.target.value === '' ? null : event.target.value === 'true' })}>
            <option value="">해당 없음</option><option value="true">예</option><option value="false">아니요</option>
          </select></label>
          {row.fullAttendance === false && <>
            {numeric(row, '기준 횟수', row.expectedVisits, value => patch(row.id, { expectedVisits: value }), { blank: null })}
            {numeric(row, '실제 횟수', row.visits, value => patch(row.id, { visits: value }), { blank: null })}
          </>}
          {numeric(row, '차량 횟수', row.vehicleTrips, value => patch(row.id, { vehicleTrips: value ?? 0 }))}
          {numeric(row, '장기근속 연차비율', row.longevityRatio, value => patch(row.id, { longevityRatio: value ?? 0 }), { step: 0.01, max: 100 })}
          {numeric(row, '보수교육 금액', row.educationPay, value => patch(row.id, { educationPay: value ?? 0 }))}
          <div className="payroll-more-actions">
            {row.terms && <span>계약 {row.fixed ? `월급 ${won(row.terms.wage)}원` : `시급 ${won(row.terms.wage)}원`}</span>}
            {!locked && <button type="button" className="secondary-button" onClick={() => setEditing(row.id)}>연결 수정</button>}
          </div>
        </div></td></tr>];
      })}{!shown.length && <tr><td colSpan={6}>{rows.length ? '확인이 필요한 행이 없습니다.' : '이 달의 서비스 대상·근로계약에서 준비할 행이 없습니다.'}</td></tr>}</tbody>
    </table></div>}
    {!byDay && pageCount > 1 && <div className="payroll-actions">
      <button type="button" className="secondary-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>이전</button>
      <span>{firstIndex + 1}–{Math.min(firstIndex + pageSize, shown.length)} / {shown.length}행</span>
      <button type="button" className="secondary-button" disabled={currentPage === pageCount - 1} onClick={() => setPage(currentPage + 1)}>다음</button>
    </div>}
    {editor && !locked && <LinkDialog key={editor.id} month={month} row={editor} rows={rows} contracts={contracts} recipients={recipients}
      onApply={next => {
        const oldKey = editor.workerKey;
        patch(editor.id, next); setEditing('');
        // 다른 행이 아직 옛 근로자를 쓰면 덮어쓴 값은 그대로 둔다.
        if (next.workerKey !== oldKey && !rows.some(item => item.id !== editor.id && item.workerKey === oldKey)) onRekey?.(oldKey, next.workerKey);
      }} onClose={() => setEditing('')}
      onRemove={() => { onChange(rows.filter(row => row.id !== editor.id)); setEditing(''); }} />}
  </section>;
}

/** 연결 수정 창: 수급자·근로계약·구분을 고르고 계약 값을 다시 찾는다. */
function LinkDialog({ month, row, rows, contracts, recipients, onApply, onClose, onRemove }: {
  month: string; row: HourRow; rows: HourRow[]; contracts: EmploymentContract[]; recipients: Recipient[];
  onApply: (row: HourRow) => void; onClose: () => void; onRemove: () => void;
}) {
  const [recipientId, setRecipientId] = useState(row.recipientId);
  const [contractId, setContractId] = useState(row.contractId);
  const [care, setCare] = useState(row.care);
  const [message, setMessage] = useState('');
  const sameWorker = (item: EmploymentContract) => workerKeyOf(item.workerName, item.workerBirthDate ?? '') === row.workerKey;
  const choices = contracts.filter(item => !item.isDraft && item.contractStartDate && coversWorkPeriod(item.contractStartDate, item.contractEndDate, month))
    .sort((a, b) => Number(sameWorker(b)) - Number(sameWorker(a)) || a.workerName.localeCompare(b.workerName, 'ko'));
  const contract = contracts.find(item => item.id === contractId);
  const recipient = recipients.find(item => item.id === recipientId);
  const draft: HourRow = {
    ...row, recipientId: row.fixed ? '' : recipientId, recipientName: row.fixed ? '' : recipient?.name ?? row.recipientName, contractId, care,
    ...(contract ? { workerName: contract.workerName, birth: payrollBirth(contract.workerBirthDate ?? ''),
      workerKey: workerKeyOf(contract.workerName, contract.workerBirthDate ?? '') } : {})
  };
  const terms = resolveTerms(draft, contract, month);
  function apply() {
    const next = { ...draft, terms };
    if (rows.some(item => item.id !== row.id && hourRowKey(item) === hourRowKey(next))) {
      setMessage('같은 근로자·수급자·구분 행이 이미 있습니다. 그 행에 시간을 적거나 이 행을 삭제해 주세요.');
      return;
    }
    onApply(next);
  }
  return <dialog className="payroll-detail-dialog" ref={node => { if (node && !node.open) node.showModal(); }}
    aria-labelledby="payroll-link-title" onCancel={onClose}>
    <div className="payroll-stage-heading"><h3 id="payroll-link-title">{row.workerName || '근로자 미확인'} · {row.fixed ? '월급' : row.recipientName || '수급자 미선택'} 연결</h3>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button></div>
    <div className="payroll-grid">
      {!row.fixed && <label>수급자<select aria-label="수급자" value={recipientId} onChange={event => setRecipientId(event.target.value)}>
        <option value="">수급자 선택</option>
        {recipients.filter(item => !item.isDraft || item.id === recipientId || item.id === row.recipientId).map(item =>
          <option key={item.id} value={item.id}>{item.name}{item.birthDate ? ` · ${item.birthDate}` : ''}{item.enabled ? '' : ' · 비활성'}</option>)}
      </select></label>}
      <label>근로계약<select aria-label="근로계약" value={contractId} onChange={event => setContractId(event.target.value)}>
        <option value="">계약 선택</option>
        {contract && !choices.includes(contract) && <option value={contract.id}>{contract.workerName} · 이 달 계약 아님</option>}
        {choices.map(item => <option key={item.id} value={item.id}>{item.workerName} · {item.contractStartDate} · {item.contractTerms.map(t => t.wageType).join('/') || item.wageType}</option>)}
      </select></label>
      {!row.fixed && <label>구분<select aria-label="구분" value={care} onChange={event => setCare(event.target.value)}>
        {!['방문', '가족'].includes(care) && <option value={care}>{care || '미정'}</option>}
        <option value="방문">방문</option><option value="가족">가족</option>
      </select></label>}
    </div>
    <p role="status">{terms ? `계약 ${row.fixed ? '월급' : '시급'} ${won(terms.wage)}원을 씁니다.`
      : '계약 확인 필요: 이 달·수급자·구분에 맞는 근로조건이 하나로 정해지지 않습니다. 근로계약서 화면에서 근로조건을 확인해 주세요.'}</p>
    {message && <p role="alert">{message}</p>}
    <footer className="payroll-actions">
      <button type="button" className="primary-button" onClick={apply}>적용</button>
      <button type="button" className="secondary-button" onClick={() => { if (window.confirm('이 행을 삭제할까요?')) onRemove(); }}>행 삭제</button>
    </footer>
  </dialog>;
}
