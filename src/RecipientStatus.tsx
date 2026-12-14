import { useCallback, useState } from 'react';
import { CalendarDays, CalendarRange } from 'lucide-react';
import PageHeading from './PageHeading';
import RecipientYearStatus from './RecipientYearStatus';
import RecipientMonthStatus from './RecipientMonthStatus';
// Toolbar, tabs, preview and review list share the 연도별 근무자 명단 look.
import './StaffYearRoster.css';
import './RecipientYearStatus.css';

const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()).slice(0, 7);

// 수급자 현황: 연도별 (editable year × month table) and 월별 (one month's recipients) on one screen.
export default function RecipientStatus({ onOpenMatching, onOpenServices, onDirty }: { onOpenMatching: () => void; onOpenServices: () => void; onDirty: (dirty: boolean) => void }) {
  const [view, setView] = useState<'year' | 'month'>('year');
  const [year, setYear] = useState(() => Number(thisMonth().slice(0, 4))), [month, setMonth] = useState(thisMonth);
  const [dirty, setDirty] = useState(false);
  const report = useCallback((value: boolean) => { setDirty(value); onDirty(value); }, [onDirty]);
  const leaveYear = () => !dirty || window.confirm('저장하지 않은 현황표 변경을 버리고 이동할까요?');
  const openMonth = (value: string) => { if (!leaveYear()) return; setMonth(value); setView('month'); };

  return <section className="year-roster year-status" aria-label="수급자 현황">
    <PageHeading guide="recipientStatus" title="수급자 현황" description="연도별 표에서 달마다 선정·요양보호사 매칭 여부를 보고 바로 고칩니다. 월별 현황은 한 달의 수급자를 인정번호·계약 기간·라운딩과 함께 봅니다. 요양보호사 이름은 표에 적지 않습니다." />
    <nav className="year-status-views" aria-label="현황 종류">
      <button type="button" className={view === 'year' ? 'primary-button' : 'secondary-button'} aria-pressed={view === 'year'} onClick={() => setView('year')}><CalendarRange size={16} />연도별</button>
      <button type="button" className={view === 'month' ? 'primary-button' : 'secondary-button'} aria-pressed={view === 'month'} onClick={() => { if (view !== 'month' && leaveYear()) setView('month'); }}><CalendarDays size={16} />월별</button>
    </nav>
    {view === 'year'
      ? <RecipientYearStatus year={year} onYearChange={setYear} onOpenMonth={openMonth} onOpenMatching={onOpenMatching} onDirty={report} />
      : <RecipientMonthStatus month={month} onMonthChange={value => { setMonth(value); setYear(Number(value.slice(0, 4))); }} onOpenServices={onOpenServices} />}
  </section>;
}
