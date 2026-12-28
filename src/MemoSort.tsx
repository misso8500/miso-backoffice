import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { suggestMemo, type MemoDestination as SuggestedDestination } from '../shared/memo-suggest.mjs';
import { fixedWorkAssignees } from '../shared/work-assignees.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';
import type { AuthUser } from './auth';
import DateInput from './DateInput';
import PageHeading from './PageHeading';
import { viewTitles, type ViewId } from './lib/navigation';
import { listRecentTransfers, transferMemo, undoTransfer, type MemoDestination, type PublicTransfer, type TransferBody } from './lib/memo-transfer';
import { loadRecipients, requestJson } from './storage';
import { loadPayrollRequests, type PayrollRequestWorker } from './lib/payroll';
import { EmptyForm, type EmptyFormField } from './design/EmptyForm';
import { GuideSlide } from './design/GuideSlide';
import { PostitCard } from './design/PostitCard';
import { PanelLayout, SidePanel } from './design/SidePanel';
import { StatusChip } from './design/StatusChip';
import './design/memo-sort.css';

type Memo = { id: string; title: string; relatedName: string; createdAt: string; closedAt: string | null; dueDate?: string | null; assigneeId?: string | null };
type Person = { id: string; name: string };

const destinations: { id: MemoDestination; label: string }[] = [
  { id: 'task', label: '할 일' }, { id: 'journal', label: '업무일지' }, { id: 'rfid', label: 'RFID 사유' }, { id: 'payroll', label: '급여 적용 요청' },
];
const payrollItems = ['차량동행', '수당', '공제', '기타'];
// 아직 만들지 않은 보낼 곳. 추천되면 "★ 추천"만 붙이고 고를 수는 없다.
const pendingDestinations: { id: SuggestedDestination | 'inquiry' | 'counseling'; label: string }[] = [
  { id: 'visitPrep', label: '라운딩 준비물' }, { id: 'inquiry', label: '신규 문의' }, { id: 'counseling', label: '직원 상담' },
];
const destinationLabel = (id: MemoDestination) => destinations.find(item => item.id === id)?.label ?? id;
const FADE_MS = 1200;
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const shortDate = (date: string) => { const [, m, d] = date.split('-'); return `${+m}/${+d}`; };
const errorText = (error: unknown) => error instanceof Error ? error.message : '요청을 처리하지 못했습니다.';
const nameOf = (people: Person[], id: string) => people.find(person => person.id === id)?.name ?? '';

export default function MemoSort({ authUser, navigate }: { authUser: AuthUser; navigate: (view: ViewId) => void }) {
  const today = seoulToday();
  // 명단 이름과 구글 표시 이름이 다를 수 있어, 맞는 이름이 없으면 이 화면에서 마지막으로 고른 담당자를 쓴다.
  const assigneeKey = `miso:memo-sort-assignee:${authUser.id}`;
  const [me] = useState(() => {
    const byName = fixedWorkAssignees.find(person => person.name === authUser.name)?.id;
    if (byName) return byName;
    try { const saved = window.localStorage.getItem(assigneeKey) ?? ''; return fixedWorkAssignees.some(person => person.id === saved) ? saved : ''; } catch { return ''; }
  });
  const recipientTouched = useRef(false);
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [recent, setRecent] = useState<PublicTransfer[]>([]);
  const [recipients, setRecipients] = useState<Person[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [leaving, setLeaving] = useState<Record<string, MemoDestination>>({});
  const [destination, setDestination] = useState<MemoDestination | ''>('');
  const [assigneeId, setAssigneeId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [rfidDate, setRfidDate] = useState('');
  const [payMonth, setPayMonth] = useState(today.slice(0, 7));
  const [workerKey, setWorkerKey] = useState('');
  const [payItem, setPayItem] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [workers, setWorkers] = useState<PayrollRequestWorker[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const timers = useRef(new Map<string, number>());
  useEffect(() => () => timers.current.forEach(id => window.clearTimeout(id)), []);
  // 되돌리거나 다시 열린 포스트잇은 사라지기 예약을 지우고 흐림도 푼다.
  const cancelLeave = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) { window.clearTimeout(timer); timers.current.delete(id); }
    setLeaving(old => { if (!(id in old)) return old; const next = { ...old }; delete next[id]; return next; });
  }, []);

  const loadMemos = useCallback(async () => {
    try {
      // 지난 달 것까지 모두 정리하므로 month 없이 열린 포스트잇 전체를 쪽마다 이어 읽는다(최대 10쪽).
      const all: Memo[] = [];
      let before: string | null = null;
      for (let pageNo = 0; pageNo < 10; pageNo++) {
        const page: { items: Memo[]; next: string | null } = await requestJson(`/api/work/quick-memos${before ? `?before=${encodeURIComponent(before)}` : ''}`, { cache: 'no-store' });
        all.push(...page.items.filter(item => !item.closedAt && !all.some(old => old.id === item.id)));
        before = page.next;
        if (!before) break;
      }
      all.forEach(item => cancelLeave(item.id));
      setMemos(all);
    } catch (error) { setMessage(errorText(error)); setMemos(old => old ?? []); }
  }, [cancelLeave]);
  const loadRecent = useCallback(async () => {
    try { setRecent((await listRecentTransfers()).slice(0, 5)); } catch (error) { setMessage(errorText(error)); }
  }, []);
  useEffect(() => { void loadMemos(); void loadRecent(); }, [loadMemos, loadRecent]);
  useEffect(() => {
    loadRecipients(true).then(list => setRecipients(list.filter(item => !item.isDraft).map(item => ({ id: item.id, name: item.name }))))
      .catch(error => setMessage(errorText(error)));
  }, []);

  const memo = memos?.find(item => item.id === selectedId) ?? null;
  const suggestion = useMemo(() => memo ? suggestMemo(memo.title, memo.relatedName ?? '', today) : null, [memo, today]);
  const orderedRecipients = useMemo(() => {
    const names = suggestion?.names ?? [];
    return [...recipients].sort((a, b) => Number(names.includes(b.name)) - Number(names.includes(a.name)) || a.name.localeCompare(b.name, 'ko'));
  }, [recipients, suggestion]);

  // 포스트잇을 고르면 추천 값으로 오른쪽을 채운다. 준비 중인 곳이 추천되면 아무것도 고르지 않는다.
  useEffect(() => {
    recipientTouched.current = false;
    if (!memo || !suggestion) return;
    const pick = suggestion.destination;
    setDestination(pick === 'task' || pick === 'journal' || pick === 'rfid' || pick === 'payroll' ? pick : '');
    setPayMonth((suggestion.date ?? today).slice(0, 7)); setWorkerKey(''); setPayItem(''); setPayAmount('');
    setAssigneeId(pick === 'task' ? memo.assigneeId ?? '' : me);
    setDueDate(suggestion.date ?? memo.dueDate ?? '');
    setRfidDate(suggestion.date ?? '');
    setRecipientId(recipients.find(person => suggestion.names.includes(person.name))?.id ?? '');
    // 포스트잇이 바뀔 때만 채운다. 같은 포스트잇을 다시 읽어도 고친 값은 그대로 둔다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memo?.id]);
  // 수급자 목록이 늦게 오면, 아직 고르지 않았을 때만 이름이 같은 사람을 채운다.
  useEffect(() => {
    if (!suggestion || !recipients.length || recipientTouched.current) return;
    setRecipientId(old => old || (recipients.find(person => suggestion.names.includes(person.name))?.id ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipients]);
  // 급여 적용 요청의 직원은 그 귀속월 급여대장 인원에서 고른다.
  useEffect(() => {
    if (destination !== 'payroll' || !/^\d{4}-\d{2}$/.test(payMonth)) return;
    let ignore = false;
    setWorkers(null);
    loadPayrollRequests(payMonth).then(value => { if (!ignore) setWorkers(value.workers ?? []); })
      .catch(error => { if (!ignore) { setWorkers([]); setMessage(errorText(error)); } });
    return () => { ignore = true; };
  }, [destination, payMonth]);
  const worker = workers?.find(person => person.key === workerKey);
  const amountValue = payAmount.trim() === '' ? undefined : Number(payAmount);
  const amountOk = amountValue === undefined || (Number.isSafeInteger(amountValue) && amountValue >= 0);
  const pickAssignee = (id: string) => {
    setAssigneeId(id);
    if (id) try { window.localStorage.setItem(assigneeKey, id); } catch { /* 저장 못 해도 화면은 그대로 쓴다 */ }
  };

  const visible = (memos ?? []);
  const body: TransferBody | null = destination === 'task' ? { destination, ...(assigneeId ? { assigneeId } : {}), ...(dueDate ? { dueDate } : {}) }
    : destination === 'journal' ? (assigneeId ? { destination, assigneeId } : null)
    : destination === 'rfid' ? (recipientId && rfidDate && assigneeId ? { destination, recipientId, date: rfidDate, assigneeId } : null)
    : destination === 'payroll' ? (worker && payItem.trim() && amountOk && assigneeId
      ? { destination, month: payMonth, workerKey: worker.key, item: payItem.trim(), ...(amountValue !== undefined ? { amount: amountValue } : {}), assigneeId } : null)
    : null;

  const removeLater = (id: string) => {
    const remove = () => {
      setMemos(old => old?.filter(item => item.id !== id) ?? old);
      setLeaving(old => { const next = { ...old }; delete next[id]; return next; });
    };
    if (reducedMotion()) remove(); else timers.current.set(id, window.setTimeout(() => { timers.current.delete(id); remove(); }, FADE_MS));
  };

  async function move() {
    if (!memo || !body || busy) return;
    setBusy(true); setMessage('');
    try {
      await transferMemo(memo.id, body);
      const rest = visible.filter(item => item.id !== memo.id && !leaving[item.id]);
      const at = visible.findIndex(item => item.id === memo.id);
      const next = visible.slice(at + 1).find(item => !leaving[item.id]) ?? rest[0];
      setLeaving(old => ({ ...old, [memo.id]: body.destination }));
      removeLater(memo.id);
      setSelectedId(next?.id ?? '');
      void loadRecent();
    } catch (error) {
      // 409(동료가 이미 옮김)도 여기로 온다. 서버 문장을 그대로 보여주고 목록을 새로 읽는다.
      setMessage(errorText(error));
      void loadMemos();
    } finally { setBusy(false); }
  }

  async function undo(transfer: PublicTransfer) {
    if (busy) return;
    setBusy(true); setMessage('');
    cancelLeave(transfer.memoId);
    try { await undoTransfer(transfer.id); } catch (error) { setMessage(errorText(error)); }
    await Promise.all([loadMemos(), loadRecent()]);
    setBusy(false);
  }

  const people = fixedWorkAssignees.map(person => ({ id: person.id, name: person.name }));
  const fields: EmptyFormField[] = destination === 'task' ? [{ label: '담당자', value: nameOf(people, assigneeId) }, { label: '기한', value: dueDate }]
    : destination === 'journal' ? [{ label: '담당자', value: nameOf(people, assigneeId) }]
    : destination === 'rfid' ? [{ label: '수급자', value: nameOf(recipients, recipientId) }, { label: '날짜', value: rfidDate }, { label: '담당자', value: nameOf(people, assigneeId) }]
    : destination === 'payroll' ? [{ label: '직원', value: worker?.name ?? '' }, { label: '귀속월', value: payMonth }, { label: '항목', value: payItem.trim() }, { label: '금액', value: payAmount.trim() }]
    : [];
  const effects = destination === 'task' ? ['할 일 목록에 1건']
    : destination === 'journal' ? ['오늘 업무일지에 1줄']
    : destination === 'rfid' ? [`${nameOf(recipients, recipientId) || '수급자'} ${rfidDate ? shortDate(rfidDate) : '날짜'} RFID 비고에 1줄 · 오늘 업무일지에 1줄`]
    : destination === 'payroll' ? ['급여 적용 요청 1건 · 오늘 업무일지에 1줄']
    : [];
  const recommended = suggestion?.destination;

  const panel = <SidePanel open={!!memo} title={memo?.title ?? ''} onClose={() => setSelectedId('')}>
    {memo && <div className="memo-sort-panel">
      <section aria-label="보낼 곳">
        <h3 className="memo-sort-heading">보낼 곳</h3>
        <div className="memo-sort-destinations" role="group" aria-label="보낼 곳">
          {destinations.map(item => <button key={item.id} type="button" className="secondary-button" aria-pressed={destination === item.id}
            onClick={() => { setDestination(item.id); if (item.id !== 'task' && !assigneeId) setAssigneeId(me); }}>
            {item.label}{recommended === item.id ? ' ★ 추천' : ''}</button>)}
          {pendingDestinations.map(item => <span key={item.id} className="memo-sort-pending" aria-disabled="true">
            {item.label}{recommended === item.id ? ' ★ 추천' : ''} <StatusChip tone="pending" label="준비 중"/></span>)}
        </div>
      </section>
      {destination && <section aria-label="읽어낸 값">
        <h3 className="memo-sort-heading">읽어낸 값</h3>
        <EmptyForm fields={fields}/>
        <div className="memo-sort-inputs">
          {destination === 'rfid' && <label>수급자<select value={recipientId} onChange={event => { recipientTouched.current = true; setRecipientId(event.target.value); }}>
            <option value="">고르기</option>
            {orderedRecipients.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>}
          {destination === 'rfid' && <label>날짜<DateInput value={rfidDate} onChange={event => setRfidDate(event.target.value)}/></label>}
          {destination === 'payroll' && <label>귀속월<input type="month" value={payMonth} onChange={event => { setPayMonth(event.target.value); setWorkerKey(''); }}/></label>}
          {destination === 'payroll' && <label>직원<select value={workerKey} disabled={!workers?.length} onChange={event => setWorkerKey(event.target.value)}>
            <option value="">{workers === null ? '불러오는 중' : workers.length ? '고르기' : '급여대장 인원 없음'}</option>
            {workers?.map(person => <option key={person.key} value={person.key}>{person.name}</option>)}
          </select></label>}
          {destination === 'payroll' && <label>항목<input list="memo-sort-payroll-items" value={payItem} maxLength={50} onChange={event => setPayItem(event.target.value)}/>
            <datalist id="memo-sort-payroll-items">{payrollItems.map(item => <option key={item} value={item}/>)}</datalist></label>}
          {destination === 'payroll' && <label>금액<input type="number" inputMode="numeric" min={0} step={1} value={payAmount} onChange={event => setPayAmount(event.target.value)}/></label>}
          <label>담당자<select value={assigneeId} onChange={event => pickAssignee(event.target.value)}>
            <option value="">{destination === 'task' ? '정하지 않음' : '고르기'}</option>
            {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          {destination === 'task' && <label>기한<DateInput value={dueDate} onChange={event => setDueDate(event.target.value)}/></label>}
        </div>
      </section>}
      {effects.length > 0 && <section aria-label="함께 생기는 것">
        <h3 className="memo-sort-heading">함께 생기는 것</h3>
        <ul className="memo-sort-effects">{effects.map(text => <li key={text}>{text}</li>)}</ul>
      </section>}
      <button type="button" className="primary-button" disabled={!body || busy} onClick={() => void move()}>옮기기</button>
    </div>}
  </SidePanel>;

  return <section className="memo-sort">
    <PageHeading title={viewTitles.memoSort} description="포스트잇을 할 일·업무일지·RFID 사유·급여 적용 요청으로 옮깁니다."/>
    <GuideSlide view="memoSort" userId={authUser.id} onOpenManual={() => navigate('userManual')}/>
    {message && <p className="memo-sort-message" role="alert">{message}</p>}
    {memos && <p className="memo-sort-count">열린 포스트잇 <strong>{memos.length - Object.keys(leaving).length}장</strong></p>}
    <PanelLayout panel={panel}>
      {!memos ? <p role="status">포스트잇을 불러오는 중입니다.</p>
        : !visible.length ? <p className="empty-state">옮길 포스트잇이 없습니다.</p>
        : <ul className="memo-sort-board">{visible.map(item => <li key={item.id}>
          <PostitCard title={item.title} meta={item.relatedName || undefined} selected={item.id === selectedId}
            dimmed={!!leaving[item.id]} badge={leaving[item.id] ? `→ ${destinationLabel(leaving[item.id])}` : undefined}
            onClick={leaving[item.id] ? undefined : () => setSelectedId(item.id)}/>
        </li>)}</ul>}
    </PanelLayout>
    <section className="memo-sort-recent" aria-label="방금 옮긴 것">
      <h3 className="memo-sort-heading">방금 옮긴 것</h3>
      {!recent.length ? <p className="empty-state">아직 옮긴 포스트잇이 없습니다.</p>
        : <ul>{recent.map(item => <li key={item.id}>
          <span>{item.memoTitle} → {destinationLabel(item.destination)}</span>
          {item.undoneAt ? <small>되돌림</small>
            : <button type="button" className="secondary-button" disabled={busy} onClick={() => void undo(item)}>되돌리기</button>}
        </li>)}</ul>}
    </section>
  </section>;
}
