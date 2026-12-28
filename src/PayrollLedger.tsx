import { useState } from 'react';
import { ledgerColumns, payRow, type HourRow, type LedgerLine, type PayrollSettings, type WorkerProfile } from '../shared/payroll-rules.mjs';
import { downloadBlob, exportLedgerWorkbook, ledgerFileName, ledgerTotals, ledgerValue, ledgerWages, wageText } from './lib/payroll-export';
import type { PayrollStatus } from './lib/payroll';
import { personKey } from '../shared/employment-events.mjs';
import { StatusChip } from './design/StatusChip';
import './design/payroll-ledger-events.css';

const won = (value: number) => value.toLocaleString('ko-KR');
const pct = (rate: number) => `${Number((rate * 100).toFixed(4))}%`;
/** 고칠 수 있는 칸: 지급 항목, 공제 항목, 본인부담금 */
const editablePath = (key: string) => key.startsWith('items.') || key.startsWith('deductions.') || key === 'copay';
const insuranceKeys = ['pension', 'health', 'care', 'employment'] as const;
export type FixedKey = typeof insuranceKeys[number];
const fixedKeyOf = (path: string) => insuranceKeys.find(key => path === `deductions.${key}`);
/** 돈이 아닌 칸: 천 단위 쉼표 대신 그대로 */
const plainNumber = new Set(['hours', 'items.weeklyHolidayHours']);
const textCell = (key: string, value: number | string | undefined) =>
  value === undefined ? '' : typeof value === 'number' ? (plainNumber.has(key) ? String(value) : won(value)) : value;

/** 칸의 계산 근거: 계약 시급·시간·요율·세액표 조회값 */
export function cellBasis(path: string, line: LedgerLine, rows: HourRow[], profile: WorkerProfile, s: PayrollSettings, copays: Record<string, number>): string[] {
  const who = (row: HourRow) => row.fixed ? '월급' : `${row.recipientName || '수급자 미선택'} ${row.care}`;
  const time = (row: HourRow) => row.fixed ? s.baseHours : row.hours ?? 0;
  const per = (text: (row: HourRow, terms: NonNullable<HourRow['terms']>) => string) =>
    rows.length ? rows.map(row => `${who(row)}: ${row.terms ? text(row, row.terms) : '계약 확인 필요'}`) : ['행별 자료가 없습니다(가져온 기록).'];
  const prorate = (row: HourRow) => row.fullAttendance === false && row.expectedVisits && row.visits != null
    ? ` ÷ 기준 ${row.expectedVisits}회 × 실제 ${row.visits}회(10원 단위 반올림)` : '';
  const fixed = profile.fixedDeductions ?? {};
  const insurance = (key: FixedKey, insured: boolean, calc: string) => !insured ? ['미가입 (근로자 급여 정보)']
    : fixed[key] != null ? [`고정 공제액 ${won(fixed[key]!)}원 (근로자 급여 정보, 다음 달에도 이 금액)`] : [calc];
  switch (path) {
    case 'items.base': return per(row => `최저시급 ${won(s.minimumWage)}원 × ${time(row)}시간`);
    case 'items.annualLeave': return per(row => `연차단가 ${won(s.annualLeaveRate)}원 × ${time(row)}시간`);
    case 'items.weeklyHoliday': return per((row, terms) => row.fixed
      ? `계약 월급 ${won(terms.wage + terms.taxableExtra)}원 − 기본급 − 연차수당`
      : `계약 시급 ${won(terms.wage)}원 × ${row.hours ?? 0}시간 − 기본급 − 연차수당`);
    case 'items.weeklyHolidayHours': return per(row => `${time(row)}시간 ÷ 4 ÷ 5`);
    case 'items.holiday': return per(row => `최저시급 ${won(s.minimumWage)}원 × 휴일 ${row.holidayHours}시간 × 0.5 (가산분)`);
    case 'items.laborDay': return per(row => `최저시급 ${won(s.minimumWage)}원 × 근로자의날 ${row.laborDayHours}시간`);
    case 'items.longevity': return profile.longevity ? per(row => `연차비율 ${row.longevityRatio} × ${won(s.longevityUnit)}원`) : ['장기근속 대상 아님 (근로자 급여 정보)'];
    case 'items.severe': return per(row => `회당 ${won(profile.severe?.[row.recipientId] || 0)}원 × 근무 ${row.visits ?? 0}회`);
    case 'items.education': return per(row => `보수교육 입력 ${won(row.educationPay)}원`);
    case 'items.vehicle': return per((row, terms) => `차량 ${row.vehicleTrips}회 × 회당 ${won(terms.vehiclePerVisit)}원 + 월 차량수당 ${won(terms.vehicleMonthly)}원`);
    case 'items.meal': return per((row, terms) => `계약 식대 ${won(terms.meal)}원${prorate(row)}`);
    case 'items.otherNonTaxable': return per((row, terms) => `계약 기타 ${won(terms.otherNonTaxable)}원 + 교통비 ${won(terms.travel)}원${prorate(row)}`);
    case 'deductions.incomeTax': {
      const thousand = line.taxable / 1000;
      if (thousand < 770) return [`과세대상 ${won(line.taxable)}원: 77만 원 미만이라 0원`];
      const found = s.taxTable.find(item => thousand >= item.from && thousand < item.to);
      return found ? [`간이세액표 ${won(found.from)}~${won(found.to)}천원 구간 (과세대상 ${won(line.taxable)}원), 공제가족 ${profile.dependents}명 → ${won(found.amounts[Math.min(Math.max(profile.dependents, 1), found.amounts.length) - 1] ?? 0)}원`]
        : [`과세대상 ${won(line.taxable)}원이 간이세액표 범위 밖입니다. 연도 설정에서 간이세액표를 확인해 주세요.`];
    }
    case 'deductions.localTax': return [`소득세 ${won(line.deductions.incomeTax)}원 × 10%, 10원 미만 절사`];
    case 'deductions.pension': return insurance('pension', profile.insured.pension, `과세대상 ${won(line.taxable)}원 × ${pct(s.pension)}, 10원 미만 절사`);
    case 'deductions.health': return insurance('health', profile.insured.health, `과세대상 ${won(line.taxable)}원 × ${pct(s.health)}, 10원 미만 절사`);
    case 'deductions.care': return insurance('care', profile.insured.health, `건강보험 ${won(line.deductions.health)}원 × 장기요양 ${pct(s.careRatio)}, 10원 미만 절사`);
    case 'deductions.employment': return insurance('employment', profile.insured.employment, `과세대상 ${won(line.taxable)}원 × ${pct(s.employment)}, 10원 미만 절사`);
    case 'copay': {
      const family = [...new Map(rows.filter(row => row.care.startsWith('가족')).map(row => [row.recipientId, row.recipientName])).entries()];
      return family.length ? family.map(([id, name]) => `가족요양 ${name || '수급자'}: ${won(copays[id] || 0)}원 (본인부담금 관리, 같은 서비스월)`) : ['가족요양 수급자가 없습니다.'];
    }
    default: return [];
  }
}

const rowItems: [keyof ReturnType<typeof emptyPay>, string][] = [['base', '기본급'], ['weeklyHoliday', '주휴수당'], ['annualLeave', '연차수당'], ['holiday', '휴일수당'],
  ['laborDay', '근로자의날'], ['longevity', '장기근속'], ['severe', '중증 가산'], ['education', '보수교육'], ['vehicle', '차량'], ['meal', '식대'], ['otherNonTaxable', '기타']];
function emptyPay() { return { base: 0, weeklyHoliday: 0, annualLeave: 0, holiday: 0, laborDay: 0, longevity: 0, severe: 0, education: 0, vehicle: 0, meal: 0, otherNonTaxable: 0 }; }

type Props = {
  /** 귀속월 안의 입사·퇴사(사람별) */
  staffEvents?: Map<string, ('hire' | 'leave')[]>;
  month: string; status: PayrollStatus; lines: LedgerLine[]; rows: HourRow[]; settings: PayrollSettings; copays: Record<string, number>;
  profileOf: (key: string) => WorkerProfile; missingProfile: (key: string) => boolean;
  /** "다음 달에도 이 금액": 저장한 급여 정보가 있고 그 보험에 가입한 사람만 */
  canFix: (key: string, field: FixedKey) => boolean;
  /** 작성 중이고 저장 중이 아니면 칸을 고칠 수 있다. */
  editable: boolean; busy: boolean; confirmBlock: string;
  /** 확정은 막지 않고 알리기만 한다(반영 안 한 급여 적용 요청 등). */
  confirmWarn?: string;
  onOverride: (key: string, path: string, value: number | null) => void;
  onFixed: (key: string, field: FixedKey, value: number | null) => Promise<boolean>;
  onProfile: (key: string) => void; onConfirm: () => void; onReopen: (reason: string) => Promise<boolean>; reopenBlock?: string;
};

export default function PayrollLedger({ staffEvents, month, status, lines, rows, settings, copays, profileOf, missingProfile, canFix, editable, busy, confirmBlock, confirmWarn,
  onOverride, onFixed, onProfile, onConfirm, onReopen, reopenBlock = '' }: Props) {
  const [open, setOpen] = useState<string[]>([]);
  const [cell, setCell] = useState<{ key: string; path: string } | null>(null);
  const [reopening, setReopening] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const sorted = [...lines].sort((a, b) => a.workerName.localeCompare(b.workerName, 'ko') || a.birth.localeCompare(b.birth));
  const wages = ledgerWages(rows);
  const rowsOf = (key: string) => rows.filter(row => row.workerKey === key);
  const width = ledgerColumns.length + 1;
  const total = sorted.reduce((sum, line) => sum + line.net, 0);
  const editing = cell && sorted.find(line => line.workerKey === cell.key);

  async function download() {
    setExporting(true); setError('');
    try { downloadBlob(await exportLedgerWorkbook(month, sorted, wages), ledgerFileName(month)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '엑셀 파일을 만들지 못했습니다.'); }
    finally { setExporting(false); }
  }

  return <section className="payroll-hours" aria-labelledby="payroll-ledger-title">
    <header className="payroll-stage-heading">
      <h2 id="payroll-ledger-title">2 급여대장</h2>
      <div className="payroll-hours-counts" aria-live="polite">
        <span>{sorted.length}명 · 실지급 합계 {won(total)}원</span>
        {status === 'draft' && confirmBlock && <span className="is-warning">{confirmBlock}</span>}
        {status === 'draft' && confirmWarn && <span className="is-warning">{confirmWarn}</span>}
      </div>
    </header>
    <div className="payroll-list-tools">
      <button type="button" className="secondary-button" disabled={exporting || !sorted.length} onClick={() => void download()}>엑셀 내려받기</button>
      {status === 'draft' && <button type="button" className="primary-button" disabled={busy || Boolean(confirmBlock)} onClick={onConfirm}>확정</button>}
      {status === 'confirmed' && <button type="button" className="secondary-button" disabled={busy || Boolean(reopenBlock)} onClick={() => setReopening(true)}>확정 해제</button>}
      {status === 'confirmed' && reopenBlock && <span className="is-warning">{reopenBlock}</span>}
      {status === 'imported' && <span>가져온 지난 지급 기록입니다. 송금한 금액 그대로이며 확정 해제할 수 없습니다.</span>}
      {status === 'draft' && <span>금액 칸을 누르면 계산 근거를 보고 고칠 수 있습니다.</span>}
    </div>
    {error && <p role="alert" className="error-banner">{error}</p>}
    <div className="ledger-context">
      <strong>귀속월 {month} · {{draft:'작성 중',confirmed:'확정',imported:'가져온 기록'}[status]}</strong>
      {status !== 'imported' && <span>표시 없는 지급·공제 항목은 자동 계산 · 직접 입력 {sorted.reduce((n,line)=>n+line.overridden.length,0)}건</span>}
    </div>
    <div className="payroll-table payroll-compact payroll-ledger"><table>
      <caption className="payroll-visually-hidden">{month} 급여대장</caption>
      <thead><tr>{ledgerColumns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}<th scope="col">상태</th></tr></thead>
      <tbody>{sorted.flatMap((line, index) => {
        const expanded = open.includes(line.workerKey);
        const missing = status === 'draft' && missingProfile(line.workerKey);
        const own = rowsOf(line.workerKey);
        const state = [...line.issues, ...(missing ? ['급여 정보 필요'] : [])];
        const main = <tr key={line.workerKey} data-worker className={state.length ? 'has-issue' : undefined}>
          {ledgerColumns.map(({ key, label }) => {
            if (key === 'no') return <td key={key}><button type="button" className="secondary-button" aria-expanded={expanded}
              aria-label={`${line.workerName} 행별 내역`} onClick={() => setOpen(expanded ? open.filter(item => item !== line.workerKey) : [...open, line.workerKey])}>
              {index + 1} {expanded ? '▾' : '▸'}</button></td>;
            if (key === 'workerName') return <th scope="row" key={key}>
              <button type="button" className="payroll-name" aria-label={`${line.workerName} 급여 정보`} onClick={() => onProfile(line.workerKey)}>{line.workerName}</button>
              {(missing || staffEvents?.has(personKey(line.workerName, line.birth))) && <span className="payroll-name-chips">
                {missing && <span className="payroll-status">급여 정보 필요</span>}
                {staffEvents?.get(personKey(line.workerName, line.birth))?.map(kind => kind === 'hire'
                  ? <StatusChip key={kind} tone="todo" label="입사" /> : <StatusChip key={kind} tone="warn" label="퇴사" />)}</span>}</th>;
            if (key === 'wage') return <td key={key}>{wageText(line, wages)}</td>;
            const value = ledgerValue(line, key);
            const overridden = line.overridden.includes(key);
            const fixed = fixedKeyOf(key);
            const isFixed = Boolean(fixed && profileOf(line.workerKey).fixedDeductions?.[fixed] != null && status === 'draft');
            const content = <>{textCell(key, value)}
              {overridden && <small className="payroll-override">직접 입력</small>}
              {overridden && <small className="payroll-original">원래 {won(line.computed[key] ?? 0)}</small>}
              {isFixed && <small className="payroll-override">고정 공제</small>}</>;
            if (!editablePath(key) || !editable) return <td key={key} className={typeof value === 'number' ? 'is-number' : undefined}>{content}</td>;
            return <td key={key} className="is-number"><button type="button" className="payroll-amount" aria-label={`${line.workerName} ${label}`}
              onClick={() => setCell({ key: line.workerKey, path: key })}>{content}</button></td>;
          })}
          <td>{state.length ? <span className="is-warning">{state.join(', ')}</span> : '확인'}
            {!!line.overridden.length && <small className="payroll-override">직접 입력 {line.overridden.length}</small>}</td>
        </tr>;
        if (!expanded) return [main];
        const profile = profileOf(line.workerKey);
        return [main, <tr key={line.workerKey + ':rows'} className="payroll-more-row"><td colSpan={width}>
          {own.length ? <table className="payroll-breakdown">
            <caption className="payroll-visually-hidden">{line.workerName} 행별 내역</caption>
            <thead><tr>{['수급자', '구분', '근무시간', '계약', ...rowItems.map(([, name]) => name)].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody>{own.map(row => {
              const pay = payRow(row, profile, settings);
              return <tr key={row.id}>
                <th scope="row">{row.fixed ? '-' : row.recipientName || '미선택'}</th><td>{row.care}</td>
                <td>{row.fixed ? `월급(${settings.baseHours})` : row.hours ?? '미입력'}</td>
                <td>{row.terms ? `${row.fixed ? '월급' : '시급'} ${won(row.terms.wage)}` : '-'}</td>
                {'issue' in pay ? <td colSpan={rowItems.length} className="is-warning">{pay.issue}</td>
                  : rowItems.map(([item]) => <td key={item} className="is-number">{won(pay[item])}</td>)}
              </tr>;
            })}</tbody>
          </table> : <p>행별 내역이 없습니다(가져온 지난 지급 기록).</p>}
        </td></tr>];
      })}{!sorted.length && <tr><td colSpan={width}>이 달의 근무시간 행이 없습니다. 1단계에서 행을 준비해 주세요.</td></tr>}</tbody>
      <tfoot><tr>{ledgerTotals(sorted).map((value,index) => {
        const {key} = ledgerColumns[index];
        return key === 'workerName' ? <th scope="row" key={key}>{value}</th>
          : <td key={key} data-total={key} className="is-number">{textCell(key,value)}</td>;
      })}<td>{sorted.length}명</td></tr></tfoot>
    </table></div>
    {editing && cell && <CellDialog key={cell.key + cell.path} line={editing} path={cell.path}
      label={ledgerColumns.find(column => column.key === cell.path)?.label ?? cell.path}
      basis={cellBasis(cell.path, editing, rowsOf(cell.key), profileOf(cell.key), settings, copays)}
      fixed={fixedKeyOf(cell.path) ? profileOf(cell.key).fixedDeductions?.[fixedKeyOf(cell.path)!] ?? null : null}
      canKeep={fixedKeyOf(cell.path) ? canFix(cell.key, fixedKeyOf(cell.path)!) : false}
      onClose={() => setCell(null)}
      onApply={async (value, keep) => {
        const field = fixedKeyOf(cell.path);
        const wasFixed = field != null && profileOf(cell.key).fixedDeductions?.[field] != null;
        if (field && (keep || wasFixed)) {
          // 다음 달에도 이 금액: 근로자 급여 정보의 고정 공제액으로 저장하고, 그달만의 덮어쓰기는 지운다.
          if (!await onFixed(cell.key, field, keep ? value : null)) return;
          onOverride(cell.key, cell.path, keep ? null : value);
        } else onOverride(cell.key, cell.path, value);
        setCell(null);
      }}
      onReset={async () => {
        const field = fixedKeyOf(cell.path);
        if (field && profileOf(cell.key).fixedDeductions?.[field] != null && !await onFixed(cell.key, field, null)) return;
        onOverride(cell.key, cell.path, null); setCell(null);
      }} />}
    {reopening && <ReopenDialog month={month} onClose={() => setReopening(false)}
      onReopen={async reason => { if (await onReopen(reason)) setReopening(false); }} />}
  </section>;
}

function CellDialog({ line, path, label, basis, fixed, canKeep, onApply, onReset, onClose }: {
  line: LedgerLine; path: string; label: string; basis: string[]; fixed: number | null; canKeep: boolean;
  onApply: (value: number, keep: boolean) => Promise<void>; onReset: () => Promise<void>; onClose: () => void;
}) {
  const current = Number(ledgerValue(line, path) ?? 0);
  const overridden = line.overridden.includes(path);
  const [text, setText] = useState(String(current));
  const [keep, setKeep] = useState(canKeep && fixed != null);
  const [working, setWorking] = useState(false);
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(value) && Math.abs(value) <= 9999999999;
  const insurance = canKeep;
  const run = async (action: () => Promise<void>) => { setWorking(true); try { await action(); } finally { setWorking(false); } };
  return <dialog className="payroll-detail-dialog" ref={node => { if (node && !node.open) node.showModal(); }} aria-labelledby="payroll-cell-title" onCancel={onClose}>
    <div className="payroll-stage-heading"><h3 id="payroll-cell-title">{line.workerName} · {label}</h3>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button></div>
    <div className="payroll-basis">
      <strong>계산 근거</strong>
      <ul>{basis.map(item => <li key={item}>{item}</li>)}</ul>
      {overridden && <p>직접 입력한 값입니다. 계산값은 {(line.computed[path] ?? 0).toLocaleString('ko-KR')}원입니다.</p>}
    </div>
    <form className="payroll-cell-form" onSubmit={event => { event.preventDefault(); if (valid) void run(() => onApply(value, insurance && keep)); }}>
      <label>금액<input type="number" step={path === 'items.weeklyHolidayHours' ? 0.001 : 1} value={text} autoFocus
        aria-label="금액" onChange={event => setText(event.target.value)} /></label>
      {insurance && <label className="payroll-inline"><input type="checkbox" checked={keep} onChange={event => setKeep(event.target.checked)} />
        다음 달에도 이 금액</label>}
      <footer className="payroll-actions">
        <button type="submit" className="primary-button" disabled={!valid || working}>적용</button>
        {(overridden || fixed != null) && <button type="button" className="secondary-button" disabled={working}
          onClick={() => void run(onReset)}>계산값으로 되돌리기</button>}
      </footer>
    </form>
    {insurance && <p className="payroll-help">[다음 달에도 이 금액]을 켜면 근로자 급여 정보의 고정 공제액으로 저장되어 다음 달에도 이 금액을 공제합니다. 끄면 이 달만 바꿉니다.</p>}
  </dialog>;
}

function ReopenDialog({ month, onReopen, onClose }: { month: string; onReopen: (reason: string) => Promise<void>; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);
  return <dialog className="payroll-detail-dialog" ref={node => { if (node && !node.open) node.showModal(); }} aria-labelledby="payroll-reopen-title" onCancel={onClose}>
    <div className="payroll-stage-heading"><h3 id="payroll-reopen-title">확정 해제</h3>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button></div>
    <p>{month} 급여를 다시 작성 중으로 돌립니다. 확정 스냅샷은 이력에 남습니다.</p>
    <label>사유<textarea maxLength={500} rows={3} value={reason} aria-label="사유" onChange={event => setReason(event.target.value)} /></label>
    <footer className="payroll-actions">
      <button type="button" className="primary-button" disabled={!reason.trim() || working}
        onClick={async () => { setWorking(true); try { await onReopen(reason.trim()); } finally { setWorking(false); } }}>해제</button>
    </footer>
  </dialog>;
}
