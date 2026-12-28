import { useEffect, useState } from 'react';
import PageHeading from './PageHeading';
import { StatusChip } from './design/StatusChip';
import { MaterialLine } from './design/MaterialLine';
import { loadPayrollReconcile, type PayrollReconcileResult } from './lib/payroll';
import type { ReconcileCell } from '../shared/payroll-reconcile.mjs';
import './design/payroll-reconcile.css';

const won = (n: number) => n.toLocaleString('ko-KR');
const signed = (n: number) => (n > 0 ? '+' : '') + won(n);

function Cell({ cell }: { cell: ReconcileCell }) {
  return <td>
    <span className="payroll-reconcile-amount">{won(cell.imported)}</span>
    {cell.diff === null ? <span className="payroll-reconcile-none">—</span>
      : cell.diff === 0 ? <StatusChip tone="done" label="일치" />
      : <StatusChip tone="warn" label={signed(cell.diff)} title={`앱 계산 ${won(cell.computed ?? 0)}`} />}
  </td>;
}

/** 급여 계산 대조(개발자): 가져온 지난 급여를 앱 계산과 맞춰 본다. 읽기 전용. */
export default function PayrollReconcile() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [data, setData] = useState<PayrollReconcileResult | null>(null);
  const [error, setError] = useState('');
  const [month, setMonth] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    loadPayrollReconcile(year).then(d => { if (!live) return; setData(d); setMonth(m => d.months.some(x => x.month === m) ? m : d.months[0]?.month ?? ''); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : '불러오지 못했습니다.'); });
    return () => { live = false; };
  }, [year]);
  const current = data?.months.find(m => m.month === month);
  const columns = current?.totals ?? [];
  return <div className="payroll-reconcile">
    <PageHeading guide="payrollReconcile" title="급여 계산 대조">
      <label className="payroll-reconcile-year">연도
        <select value={year} onChange={e => setYear(Number(e.target.value))}>
          {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map(y => <option key={y} value={y}>{y}년</option>)}
        </select>
      </label>
    </PageHeading>
    <MaterialLine missing="가져올 때 연도 설정" enables="현재 연도 설정으로 계산" />
    {error && <p role="alert">{error}</p>}
    {!data && !error && <StatusChip tone="pending" label="불러오는 중" />}
    {data && !data.months.length && <StatusChip tone="todo" label="가져온 달 없음" />}
    {data && data.months.length > 0 && <>
      <div className="payroll-reconcile-months" role="group" aria-label="귀속월">
        {data.months.map(m => <button key={m.month} type="button" className="secondary-button" aria-pressed={m.month === month} onClick={() => setMonth(m.month)}>
          {Number(m.month.slice(5))}월 <StatusChip tone={m.mismatches ? 'warn' : 'done'} label={m.mismatches ? `차이 ${m.mismatches}` : '일치'} />
        </button>)}
        {!data.taxTable && <StatusChip tone="warn" label="간이세액표 없음" />}
      </div>
      {current && <div className="payroll-reconcile-scroll">
        <table className="payroll-reconcile-table" aria-label={`${current.month} 급여 계산 대조`}>
          <thead><tr><th scope="col">성명</th>{columns.map(c => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
          <tbody>
            {current.people.map((p, i) => <tr key={i}>
              <th scope="row">{p.workerName}{p.noInput && <StatusChip tone="pending" label="입력값 없음 · 대조 불가" />}</th>
              {p.cells.map(c => <Cell key={c.key} cell={c} />)}
            </tr>)}
          </tbody>
          <tfoot><tr><th scope="row">합계</th>{current.totals.map(c => <Cell key={c.key} cell={c} />)}</tr></tfoot>
        </table>
      </div>}
    </>}
  </div>;
}
