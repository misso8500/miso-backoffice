import './NavigationTabs.css';
import './WorkHub.css';
import './CenterWork.css';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Settings2 } from 'lucide-react';
import LocationBar from './LocationBar';
import WorkTaskMap from './WorkTaskMap';
import WorkQuickMemos from './WorkQuickMemos';
import WorkRecurrenceSettings from './WorkRecurrenceSettings';
import { loadWorkContext, workToday, type WorkContext } from './lib/work-tasks';

// Day-to-day the hub is only "이 달의 할 일". The task map and the recurring-work designers are
// set up rarely, so they sit behind one "업무 지도·설계" button instead of sharing the main tabs.
const setupViews = [
  { id: 'map', label: '업무전체지도' },
  { id: 'monthly', label: '월간·사건형 업무 설계' },
  { id: 'daily', label: '매일 반복업무' },
  { id: 'legacy', label: '기존 반복 규칙' }
] as const;
type SetupView = typeof setupViews[number]['id'];

export default function WorkHub({ onOpenInbox,onOpenMemoSort,children }: { children?:React.ReactNode;onOpenInbox?: (id: string) => void;onOpenMemoSort?: () => void }) {
  const [setup, setSetup] = useState<SetupView | null>(null);
  const [context, setContext] = useState<WorkContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [month, setMonth] = useState(() => workToday().slice(0, 7));
  const [draft, setDraft] = useState({ title: '', relatedName: '', category: 'unclassified', dueDate: '', assigneeId: '' });
  const memoRequest = useRef<{ title: string; relatedName: string; category: string; dueDate: string; assigneeId: string; id: string } | null>(null);
  const inSetup = setup !== null;

  useEffect(() => {
    if (!inSetup) return;
    let active = true;
    setError('');
    void loadWorkContext(attempt > 0).then(value => { if (active) setContext(value); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : '업무 정보를 불러오지 못했습니다.'); });
    return () => { active = false; };
  }, [inSetup, attempt]);

  function open(next: SetupView | null) {
    if (dirty && !window.confirm('작성 중인 설정을 닫고 이동할까요?')) return;
    setDirty(false);
    setSetup(next);
  }

  return <section className="work-hub" aria-label="공동 업무">
    <LocationBar view="work" className="work-day-navigation">
      <nav className="work-view-tabs work-primary-tabs app-navigation-tabs" aria-label="센터 업무">
        {inSetup
          ? <>
            <button type="button" disabled={busy} onClick={() => open(null)}><ArrowLeft size={15} aria-hidden="true" />이 달의 할 일</button>
            {setupViews.map(item => <button key={item.id} type="button" disabled={busy} aria-current={setup === item.id ? 'page' : undefined} onClick={() => open(item.id)}>{item.label}</button>)}
          </>
          : <>
            <button type="button" aria-current="page">이 달의 할 일</button>
            <button type="button" className="work-setup-button" disabled={busy} onClick={() => open('map')}><Settings2 size={15} aria-hidden="true" />업무 지도·설계</button>
          </>}
      </nav>
    </LocationBar>

    {!inSetup&&children}
    <WorkQuickMemos key={month} active={!inSetup} month={month} onMonthChange={setMonth}
      draft={draft} setDraft={setDraft} request={memoRequest} onBusy={setBusy} onOpenInbox={onOpenInbox} onOpenMemoSort={onOpenMemoSort}/>

    {inSetup && error && <p role="alert">{error} <button type="button" className="secondary-button"
      onClick={() => setAttempt(value => value + 1)}>다시 불러오기</button></p>}
    {inSetup && !context && !error && <p role="status">업무 정보를 불러오는 중입니다.</p>}
    {context && setup === 'map' && <WorkTaskMap onBusy={setBusy} context={context} date={workToday()} onChanged={() => {}}/>}
    {context && setup === 'legacy' && <WorkRecurrenceSettings context={context} onChanged={() => setAttempt(value => value + 1)} onBusy={setBusy} onDirty={setDirty}/>}
    {context && (setup === 'monthly' || setup === 'daily') && <WorkTaskMap key={setup} mode="design" initialKind={setup}
      context={context} date={workToday()} onChanged={() => {}} onBusy={setBusy} onDirty={setDirty}/>}
  </section>;
}
