import { useEffect, useState } from 'react';
import { requestJson } from './storage';
import { useServiceMonth } from './lib/service-month';

export type MonthView = 'recipientServices' | 'staffServiceConnections' | 'visits' | 'rfid' | 'copay';
type HistoryMonth = {
  month: string;
  selected: boolean;
  workers: { name: string; serviceType: string }[];
  rounding: { status: string; date: string; plannedDate: string } | null;
  rfid: { scheduled: number; checked: number } | null;
  copay: { due: number; paid: number | null; paidDate: string } | null;
};
type History = { recipientId: string; name: string; months: HistoryMonth[] };

const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;
const roundingText = (rounding: HistoryMonth['rounding']) => {
  if (!rounding) return '기록 없음';
  if (rounding.status === 'visited') return `방문 완료${rounding.date ? ` · ${rounding.date.slice(5)}` : ''}`;
  if (rounding.status === 'paperwork') return '서류 정리 중';
  if (rounding.status === 'coordinating') return `방문 계획${rounding.plannedDate ? ` · ${rounding.plannedDate.slice(5)}` : ''}`;
  return '미계획';
};
const copayText = (copay: HistoryMonth['copay']) => {
  if (!copay) return '자료 없음';
  if (copay.paid === null) return `미수납 · ${won(copay.due)}`;
  if (copay.paid < copay.due) return `일부 수납 · ${won(copay.paid)} / ${won(copay.due)}`;
  return `수납 완료 · ${won(copay.paid)}`;
};

// Recent months of one recipient in one table; each cell opens that month's screen.
export default function RecipientMonthHistory({ recipientId, onOpen }: { recipientId: string; onOpen: (view: MonthView, month: string) => void }) {
  const [month, setMonth] = useServiceMonth();
  const [history, setHistory] = useState<History | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    requestJson<History>(`/api/work/recipients/${encodeURIComponent(recipientId)}/months?to=${month}&count=6`)
      .then(value => { if (current) setHistory(value); })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '월별 현황을 불러오지 못했습니다.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [recipientId, month]);
  const cell = (view: MonthView, row: HistoryMonth, label: string, text: string, muted = false) =>
    <td><button type="button" className={`month-history-link${muted ? ' is-muted' : ''}`} aria-label={`${row.month} ${label}: ${text}. ${label} 화면 열기`} onClick={() => onOpen(view, row.month)}>{text}</button></td>;
  return <section className="recipient-overview-card recipient-month-history" aria-label="월별 서비스 현황">
    <div className="month-history-heading">
      <h3>월별 서비스 현황</h3>
      <label>기준 월<input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
    </div>
    <p className="month-history-help">기준 월부터 최근 6개월입니다. 항목을 누르면 해당 월의 업무 화면으로 이동합니다.</p>
    {error && <p role="alert" className="error-banner">{error}</p>}
    {loading && !history && <p role="status">월별 현황을 불러오는 중입니다.</p>}
    {history && <div className="month-history-scroll"><table className="month-history-table">
      <thead><tr><th scope="col">월</th><th scope="col">서비스 대상</th><th scope="col">요양보호사</th><th scope="col">라운딩</th><th scope="col">RFID</th><th scope="col">본인부담금</th></tr></thead>
      <tbody>{history.months.map(row => <tr key={row.month} aria-busy={loading || undefined}>
        <th scope="row">{row.month}</th>
        {cell('recipientServices', row, '서비스 대상', row.selected ? '대상' : '대상 아님', !row.selected)}
        {cell('staffServiceConnections', row, '요양보호사', row.workers.length ? row.workers.map(worker => worker.name).join(', ') : (row.selected ? '미매칭' : '—'), !row.workers.length)}
        {cell('visits', row, '라운딩', roundingText(row.rounding), !row.rounding)}
        {cell('rfid', row, 'RFID', row.rfid ? `${row.rfid.checked}/${row.rfid.scheduled}일 확인` : '미설정', !row.rfid)}
        {cell('copay', row, '본인부담금', copayText(row.copay), !row.copay)}
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
