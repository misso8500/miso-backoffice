import './WorkHub.css';
import './Inbox.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Archive, ArrowLeft, CircleHelp, ExternalLink, Paperclip, Trash2, X } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import DateInput from './DateInput';
import PageHeading from './PageHeading';
import { daysUntil, deadlineBucket, seoulToday } from '../shared/inbox-deadlines.mjs';
import { filterDescription, ruleBadge, suggestRule } from '../shared/inbox-filters.mjs';
import { portalBookmarklet } from '../shared/portal-bookmarklet.mjs';
import { receivePortalDetails } from './lib/portal-import';
import { loadWorkContext, type WorkAssignee } from './lib/work-tasks';
import {
  addInboxFilter, addInboxSender, canViewAttachment, collectInbox, deleteInboxFilter, deleteInboxSender, dismissInboxItems, downloadInboxAttachment, editInboxMemo, failureLabels,
  loadInboxFilters, loadInboxItem, loadInboxItems, loadInboxSenders, loadInboxSummary, markInboxNoDeadline, monthDay, reopenInboxItem, restoreInboxItems, scheduleInboxItem,
  senderName, seoulMonthDay, seoulMonthDayTime, viewInboxAttachment, takePortalRows, importPortalNotices,
  type InboxConnection, type InboxDetail, type InboxFilter, type InboxFilterField, type InboxItem, type InboxMemo, type InboxMemoInput, type InboxSender, type InboxSource,
  type InboxStatus, type InboxSummary
} from './lib/inbox';

type Tab = InboxStatus | 'all';
const tabs: { id: Tab; label: string }[] = [
  { id: 'unreviewed', label: '미확인' }, { id: 'scheduled', label: '마감 있음' }, { id: 'no_deadline', label: '마감 없음' }, { id: 'all', label: '전체' },
  { id: 'dismissed', label: '정리됨' }
];
const lockedReason = '포스트잇이 이어진 연락은 정리할 수 없습니다.';
/** A post-it keeps a scheduled item on the deadline track, so it is never dismissed. */
const canPick = (item: InboxItem) => item.status !== 'scheduled';
const fieldLabels: Record<InboxFilterField, string> = { subject: '제목에 들어간 말', sender: '보낸 주소·@도메인' };
const fieldHints: Record<InboxFilterField, string> = { subject: '예: (광고)', sender: '예: @shop.kr' };
const fail = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 200);
const safeLink = (url: string | null) => url && /^https?:\/\//i.test(url) ? url : null;

type Status = { text: string; tone: string; chip?: string };
type StatusSource = Pick<InboxItem, 'status' | 'memos'> & Partial<Pick<InboxItem, 'dismissedReason' | 'dismissedRule' | 'reviewedAt' | 'reviewedByName'>>;
/** Why an item is in 정리됨: the rule it matched (as saved, even if the rule is gone), or who put it there and when. */
function dismissedText(item: StatusSource): string {
  if (item.dismissedReason === 'rule') return ruleBadge(item.dismissedRule ?? '');
  return ['직접 정리 ·', item.reviewedAt ? seoulMonthDay(item.reviewedAt) : '', item.reviewedByName ?? ''].filter(Boolean).join(' ');
}
/** What the list row says about an item: not yet read, the next deadline, who finished it, or why it was put away. */
function statusOf(item: StatusSource, nameOf: (id: string | null) => string, today: string): Status {
  if (item.status === 'unreviewed') return { text: '미확인', tone: 'new' };
  if (item.status === 'dismissed') return { text: dismissedText(item), tone: 'dismissed' };
  if (item.status === 'no_deadline') return { text: '마감 없음', tone: 'none' };
  const open = item.memos.filter(memo => !memo.closedAt && memo.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  if (!open.length) {
    const done = item.memos.filter(memo => memo.closedAt).sort((a, b) => b.closedAt!.localeCompare(a.closedAt!))[0];
    return done ? { text: `완료 ${seoulMonthDay(done.closedAt!)} · ${done.closedByName ?? '이름 없음'}`, tone: 'done' } : { text: '연결된 포스트잇 없음', tone: 'none' };
  }
  const next = open[0], effective = next.dueKind === 'effective', days = daysUntil(next.dueDate!, today);
  const chip = effective ? undefined : days < 0 ? '마감 지남' : days === 0 ? '오늘 마감' : days <= 7 ? `D-${days}` : undefined;
  const more = open.length > 1 ? ` 외 ${open.length - 1}` : '';
  return { text: `${effective ? '시행' : '마감'} ${monthDay(next.dueDate!)} · ${nameOf(next.assigneeId)}${more}`, tone: deadlineBucket(next.dueDate!, today, next.dueKind ?? 'deadline'), chip };
}

function StatusBadge({ status }: { status: Status }) {
  return <span className={`inbox-status is-${status.tone}`}>{status.text}{status.chip && <b>{status.chip}</b>}</span>;
}

type FormProps = {
  item: InboxDetail; assignees: WorkAssignee[]; extra: boolean; busy: boolean; error: string;
  onSchedule: (memo: InboxMemoInput) => void; onNone: () => void; onDirty: (dirty: boolean) => void; onCancel?: () => void;
};
/** The decision area: 마감일 / 시행일 / 마감 없음 with a date, a task name and who does it. */
function ReviewForm({ item, assignees, extra, busy, error, onSchedule, onNone, onDirty, onCancel }: FormProps) {
  const initialTitle = oneLine(item.subject);
  const [mode, setMode] = useState<'deadline' | 'effective' | 'none'>('deadline');
  const [date, setDate] = useState(''), [title, setTitle] = useState(initialTitle), [assigneeId, setAssigneeId] = useState('');
  const [problem, setProblem] = useState('');
  const dirty = mode !== 'deadline' || date !== '' || title !== initialTitle || assigneeId !== '';
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  function submit() {
    if (mode === 'none') return onNone();
    if (!date) return setProblem('날짜를 입력해 주세요.');
    if (!title.trim()) return setProblem('할 일 이름을 입력해 주세요.');
    setProblem('');
    onSchedule({ title: title.trim(), dueDate: date, dueKind: mode, assigneeId });
  }
  const kinds = extra ? tabsForExtra : tabsForReview;
  return <form className="inbox-decision" aria-label={extra ? '포스트잇 더 만들기' : '마감 확인'} onSubmit={event => { event.preventDefault(); submit(); }}>
    <fieldset disabled={busy}>
      <legend>{extra ? '포스트잇 더 만들기' : '이 연락은 마감이 있나요?'}</legend>
      <div className="inbox-kinds">
        {kinds.map(kind => <label key={kind.id}><input type="radio" name={`kind-${extra ? 'more' : 'first'}`} checked={mode === kind.id} onChange={() => setMode(kind.id)}/>{kind.label}</label>)}
      </div>
      <label className="inbox-field">날짜<DateInput aria-label="날짜" value={date} disabled={mode === 'none'} onChange={event => setDate(event.target.value)}/></label>
      <label className="inbox-field">할 일 이름<input type="text" aria-label="할 일 이름" maxLength={200} value={title} disabled={mode === 'none'} onChange={event => setTitle(event.target.value.replace(/[\r\n]+/g, ' '))}/></label>
      <label className="inbox-field">담당자
        <select aria-label="담당자" value={assigneeId} disabled={mode === 'none'} onChange={event => setAssigneeId(event.target.value)}>
          <option value="">담당자 미정</option>
          {assignees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
      {(problem || error) && <p className="inbox-error" role="alert">{problem || error}</p>}
      <div className="inbox-actions">
        {onCancel && <button type="button" className="secondary-button" onClick={onCancel}>취소</button>}
        <button type="submit" className="primary-button">{busy ? '저장 중' : extra ? '포스트잇 추가' : '확인'}</button>
      </div>
    </fieldset>
  </form>;
}
const tabsForReview = [{ id: 'deadline', label: '마감일' }, { id: 'effective', label: '시행일' }, { id: 'none', label: '마감 없음' }] as const;
const tabsForExtra = tabsForReview.slice(0, 2);

function MemoRow({ memo, assignees, nameOf, today, busy, onSave }: {
  memo: InboxMemo; assignees: WorkAssignee[]; nameOf: (id: string | null) => string; today: string; busy: boolean;
  onSave: (fields: { dueDate: string; dueKind: 'deadline' | 'effective'; assigneeId: string }) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(memo.dueDate ?? ''), [kind, setKind] = useState<'deadline' | 'effective'>(memo.dueKind ?? 'deadline'), [assigneeId, setAssigneeId] = useState(memo.assigneeId ?? '');
  const [error, setError] = useState('');
  const status = statusOf({ status: 'scheduled', memos: [memo] }, nameOf, today);
  async function save() {
    if (!date) return setError('날짜를 입력해 주세요.');
    setError('');
    try { await onSave({ dueDate: date, dueKind: kind, assigneeId }); setEditing(false); } catch (cause) { setError(fail(cause, '저장하지 못했습니다.')); }
  }
  return <li className="inbox-memo">
    <div><strong>{memo.title}</strong><StatusBadge status={status}/></div>
    {!memo.closedAt && !editing && <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(true)}>마감일·담당자 고치기</button>}
    {editing && <div className="inbox-memo-edit">
      <select aria-label="종류" value={kind} onChange={event => setKind(event.target.value as 'deadline' | 'effective')}><option value="deadline">마감일</option><option value="effective">시행일</option></select>
      <DateInput aria-label="고칠 날짜" value={date} onChange={event => setDate(event.target.value)}/>
      <select aria-label="고칠 담당자" value={assigneeId} onChange={event => setAssigneeId(event.target.value)}>
        <option value="">담당자 미정</option>{assignees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>고침 저장</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(false)}>취소</button>
      {error && <p className="inbox-error" role="alert">{error}</p>}
    </div>}
  </li>;
}

type Props = { initialItemId?: string; onOpenBoard: () => void; onDirty?: (dirty: boolean) => void; onBusy?: (busy: boolean) => void; onSummary?: (unreviewed: number) => void };

export default function Inbox({ initialItemId, onOpenBoard, onDirty, onBusy, onSummary }: Props) {
  const today = useMemo(() => seoulToday(), []);
  const [tab, setTab] = useState<Tab>(initialItemId ? 'all' : 'unreviewed');
  const [label, setLabel] = useState(''), [query, setQuery] = useState('');
  const [items, setItems] = useState<InboxItem[] | null>(null), [listError, setListError] = useState('');
  const [summary, setSummary] = useState<InboxSummary | null>(null);
  const [assignees, setAssignees] = useState<WorkAssignee[]>([]);
  const [selectedId, setSelectedId] = useState(initialItemId ?? ''), [detail, setDetail] = useState<InboxDetail | null>(null), [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState(''), [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false), [formDirty, setFormDirty] = useState(false), [showSources, setShowSources] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set()), [dismissing, setDismissing] = useState(false), [dialogError, setDialogError] = useState('');
  const [batchError, setBatchError] = useState(''), [filtersKey, setFiltersKey] = useState(0);
  const loadSeq = useRef(0);

  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  useEffect(() => { onDirty?.(formDirty); return () => onDirty?.(false); }, [formDirty, onDirty]);
  const nameOf = useCallback((id: string | null) => id ? assignees.find(person => person.id === id)?.name ?? '이전 구성원' : '담당자 미정', [assignees]);

  const refreshSummary = useCallback(async () => {
    try { const value = await loadInboxSummary(); setSummary(value); onSummary?.(value.unreviewed); } catch { /* the list shows its own error */ }
  }, [onSummary]);
  const refreshList = useCallback(async (status: Tab) => {
    const seq = ++loadSeq.current;
    try { const rows = await loadInboxItems(status); if (seq === loadSeq.current) { setItems(rows); setListError(''); } }
    catch (cause) { if (seq === loadSeq.current) setListError(fail(cause, '받은 연락을 불러오지 못했습니다.')); }
  }, []);

  useEffect(() => { setItems(null); void refreshList(tab); }, [tab, refreshList]);
  useEffect(() => { void refreshSummary(); }, [refreshSummary]);
  // 장기요양정보시스템 북마크로 넘어온 공지를 한 번 넣는다(main.tsx가 주소에서 꺼내 둔 것).
  useEffect(() => {
    const rows = takePortalRows();
    if (!rows) return;
    setBusy(true);
    void (async () => {
      try {
        const result = await importPortalNotices(rows);
        const listed = result.kept ? `장기요양정보시스템 공지 ${result.kept}건을 읽어 새 글 ${result.saved}건을 넣었습니다.` : '장기요양정보시스템에서 넘어온 최근 60일 공지가 없습니다.';
        setNotice(listed);
        setTab('unreviewed'); void refreshList('unreviewed'); void refreshSummary();
        if (!result.needDetail.length) {
          if (result.unnumbered) setNotice(`${listed} 이 화면 목록에는 글 번호가 없어 본문·첨부는 받지 못했습니다. 정보시스템의 공지사항 게시판 화면에서 다시 눌러 주세요.`);
          return;
        }
        const got = await receivePortalDetails(result.needDetail, ({ done, total }) => setNotice(`${listed} 본문·첨부 받는 중 ${done}/${total}`));
        setNotice(`${listed} 본문 ${got.filled}건, 첨부 ${got.files}개를 받았습니다.`
          + (got.bigFiles ? ` 4MB가 넘는 첨부 ${got.bigFiles}개는 이름만 적어 두었습니다(정보시스템에서 엽니다).` : '')
          + (got.failed ? ` ${got.failed}건은 받지 못했습니다${got.error ? `(${got.error})` : ''}. 정보시스템에서 다시 누르면 그 글만 다시 받습니다.` : ''));
        void refreshList('unreviewed');
      } catch (cause) { setNotice(fail(cause, '장기요양정보시스템 공지를 넣지 못했습니다.')); }
      finally { setBusy(false); }
    })();
  }, [refreshList, refreshSummary]);
  useEffect(() => { void loadWorkContext().then(context => setAssignees(context.assignees)).catch(() => setAssignees([])); }, []);
  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let active = true; setDetailError(''); setAdding(false);
    void loadInboxItem(selectedId).then(value => { if (active) setDetail(value); }).catch(cause => { if (active) { setDetail(null); setDetailError(fail(cause, '연락을 불러오지 못했습니다.')); } });
    return () => { active = false; };
  }, [selectedId]);

  const leaveForm = () => !formDirty || window.confirm('저장하지 않은 확인 입력을 닫고 이동할까요?');
  function select(id: string) { if (id !== selectedId && leaveForm()) { setFormDirty(false); setActionError(''); setSelectedId(id); } }
  function changeTab(next: Tab) { if (next !== tab) { setTab(next); setPicked(new Set()); setBatchError(''); } }

  async function run(action: () => Promise<InboxDetail | void>) {
    setBusy(true); setActionError('');
    try {
      const result = await action();
      if (result) setDetail(result);
      await Promise.all([refreshList(tab), refreshSummary()]);
      return true;
    } catch (cause) { setActionError(fail(cause, '저장하지 못했습니다.')); return false; }
    finally { setBusy(false); }
  }
  const collect = () => { setNotice(''); void run(async () => {
    const result = await collectInbox();
    const saved = result.mail.saved + result.notices.saved;
    setNotice(`${saved ? `새 연락 ${saved}건을 가져왔습니다.` : '새 연락이 없습니다.'}${result.mail.remaining ? ' 아직 더 있으니 한 번 더 눌러 주세요.' : ''}`);
  }); };

  const labels = useMemo(() => [...new Set((items ?? []).map(item => item.label))].sort(), [items]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter(item => (!label || item.label === label) && (!needle || `${item.subject} ${item.sender}`.toLowerCase().includes(needle)));
  }, [items, label, query]);
  // Only rows on screen count, so a label or search filter never hides what is about to be dismissed.
  const pickable = shown.filter(canPick);
  const chosen = pickable.filter(item => picked.has(item.id));
  const allPicked = pickable.length > 0 && chosen.length === pickable.length;
  const toggle = (id: string) => setPicked(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(pickable.map(item => item.id)));
  async function afterBatch(ids: string[], message: string) {
    setPicked(new Set()); setNotice(message);
    await Promise.all([refreshList(tab), refreshSummary()]);
    if (selectedId && ids.includes(selectedId)) await loadInboxItem(selectedId).then(setDetail).catch(() => {});
  }
  async function dismissChosen(rule?: { field: InboxFilterField; pattern: string }) {
    setBusy(true); setDialogError(''); setNotice('');
    try {
      const result = await dismissInboxItems(chosen, rule);
      setDismissing(false);
      if (result.rule) setFiltersKey(key => key + 1);
      await afterBatch(chosen.map(item => item.id), `${result.dismissed}건을 정리했습니다.`);
    } catch (cause) { setDialogError(fail(cause, '정리하지 못했습니다.')); void refreshList(tab); } finally { setBusy(false); }
  }
  async function restoreChosen() {
    setBusy(true); setBatchError(''); setNotice('');
    try { const result = await restoreInboxItems(chosen); await afterBatch(chosen.map(item => item.id), `${result.restored}건을 되돌렸습니다.`); }
    catch (cause) { setBatchError(fail(cause, '되돌리지 못했습니다.')); void refreshList(tab); } finally { setBusy(false); }
  }
  const reloadDetail = () => { if (selectedId) void loadInboxItem(selectedId).then(setDetail).catch(() => {}); };
  const lastRun = [summary?.lastSuccessAt.mail, summary?.lastSuccessAt.notices].filter(Boolean).sort().pop();
  const unreviewed = summary?.unreviewed ?? (tab === 'unreviewed' ? items?.length : undefined);

  return <section className={`work-hub inbox${selectedId ? ' has-selection' : ''}`} aria-label="고시 확인">
    <PageHeading guide="inbox" title="고시 확인" description="공단 공지·고시와 등록한 기관의 메일을 모아 읽고, 마감이 있으면 할 일 포스트잇으로 이어갑니다."
      titleExtra={<button type="button" className="icon-button inbox-help-button" aria-label="가져오는 정보와 출처" aria-expanded={showSources} aria-controls="inbox-sources"
        title="가져오는 정보와 출처" onClick={() => setShowSources(value => !value)}><CircleHelp size={20} aria-hidden="true"/></button>}>
      <span className="inbox-last-run">{lastRun ? `마지막 수집 ${seoulMonthDayTime(lastRun)}` : '아직 수집한 기록이 없습니다.'}</span>
      <button type="button" className="primary-button" disabled={busy} onClick={collect}>{busy ? '가져오는 중' : '지금 가져오기'}</button>
    </PageHeading>
    {summary?.failures.map(failure => <p key={failure.source} className="inbox-warning" role="alert"><AlertTriangle size={17} aria-hidden="true"/>
      {failureLabels[failure.source] ?? failure.source} 실패 (마지막 성공: {failure.lastSuccessAt ? seoulMonthDay(failure.lastSuccessAt) : '없음'})</p>)}
    {notice && <p className="inbox-notice" role="status">{notice}</p>}
    {showSources && <SourcesHelp sources={summary?.sources ?? []} connection={summary?.connection} onClose={() => setShowSources(false)}/>}
    {summary?.connection && <Connection connection={summary.connection} lastSuccessAt={summary.lastSuccessAt}/>}

    <div className="inbox-toolbar">
      <div className="inbox-tabs" role="tablist" aria-label="받은 연락 구분">
        {tabs.map(entry => <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} onClick={() => changeTab(entry.id)}>
          {entry.id === 'unreviewed' && unreviewed !== undefined ? `미확인 ${unreviewed}` : entry.label}</button>)}
      </div>
      <label>이름표 고르기<select value={label} onChange={event => setLabel(event.target.value)}><option value="">전체</option>{labels.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
      <input type="search" aria-label="제목·보낸 사람 검색" placeholder="제목·보낸 사람 검색" value={query} onChange={event => setQuery(event.target.value)}/>
    </div>

    <div className="inbox-layout">
      <div className="inbox-list">
        {listError && <p className="inbox-error" role="alert">{listError} <button type="button" className="secondary-button" onClick={() => void refreshList(tab)}>다시 불러오기</button></p>}
        {!items && !listError && <p role="status">받은 연락을 불러오는 중입니다.</p>}
        {items && !shown.length && <p className="inbox-empty">{items.length ? '조건에 맞는 연락이 없습니다.' : tab === 'unreviewed' ? '확인할 새 연락이 없습니다.' : tab === 'dismissed' ? '정리된 연락이 없습니다.' : '연락이 없습니다.'}</p>}
        {pickable.length > 0 && <label className="inbox-pick-all"><input type="checkbox" checked={allPicked} disabled={busy} onChange={toggleAll}/>현재 목록 모두 선택</label>}
        {chosen.length > 0 && <section className="inbox-batch" aria-label="고른 연락">
          <strong>선택 {chosen.length}건</strong>
          {tab === 'dismissed'
            ? <button type="button" className="primary-button" disabled={busy} onClick={() => void restoreChosen()}>선택한 {chosen.length}건 되돌리기</button>
            : <button type="button" className="primary-button" disabled={busy} onClick={() => { setDialogError(''); setDismissing(true); }}>선택한 {chosen.length}건 정리</button>}
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { setPicked(new Set()); setBatchError(''); }}>선택 풀기</button>
          {batchError && <p className="inbox-error" role="alert">{batchError}</p>}
        </section>}
        <ul aria-label="받은 연락 목록">
          {shown.map(item => <li key={item.id} className="inbox-item">
            <input type="checkbox" className="inbox-pick" aria-label={`${item.subject} 선택`} checked={picked.has(item.id)} disabled={!canPick(item)}
              title={canPick(item) ? undefined : lockedReason} onChange={() => toggle(item.id)}/>
            <button type="button" className={`inbox-row${item.id === selectedId ? ' is-selected' : ''}`} aria-pressed={item.id === selectedId} onClick={() => select(item.id)}>
              <span className="inbox-row-meta"><time dateTime={item.receivedAt}>{seoulMonthDay(item.receivedAt)}</time><span className="inbox-label">{item.label}</span><span>{senderName(item.sender)}</span></span>
              <strong className="inbox-subject">{item.subject}</strong>
              <span className="inbox-row-foot">{item.attachmentCount > 0 && <span className="inbox-clips"><Paperclip size={14} aria-hidden="true"/>첨부 {item.attachmentCount}</span>}<StatusBadge status={statusOf(item, nameOf, today)}/></span>
            </button>
          </li>)}
        </ul>
      </div>

      <article className="inbox-detail" aria-label="선택한 연락">
        {!selectedId && <p className="inbox-empty">왼쪽에서 연락을 고르면 내용이 여기에 보입니다.</p>}
        {detailError && <p className="inbox-error" role="alert">{detailError}</p>}
        {detail && <Detail key={detail.id} detail={detail} assignees={assignees} nameOf={nameOf} today={today} busy={busy} error={actionError} adding={adding}
          onBack={() => { if (leaveForm()) { setFormDirty(false); setSelectedId(''); } }} onOpenBoard={onOpenBoard} onAdding={setAdding} onDirty={setFormDirty}
          onSchedule={memo => void run(() => scheduleInboxItem(detail, [memo])).then(ok => { if (ok) { setAdding(false); setFormDirty(false); } })}
          onNone={() => void run(() => markInboxNoDeadline(detail)).then(ok => { if (ok) setFormDirty(false); })}
          onReopen={() => void run(() => reopenInboxItem(detail))}
          onRestore={() => void run(async () => { await restoreInboxItems([detail]); return loadInboxItem(detail.id); })}
          onDeleteRule={() => run(async () => { await deleteInboxFilter(detail.dismissedRuleId ?? ''); setFiltersKey(key => key + 1); return loadInboxItem(detail.id); })}
          onEditMemo={async (id, fields) => { await editInboxMemo(id, fields); await run(() => loadInboxItem(detail.id)); }}
          onFileError={message => setActionError(message)}/>}
      </article>
    </div>

    <div className="inbox-manage">
      <Senders onChanged={() => void refreshList(tab)}/>
      <Filters reloadKey={filtersKey} onChanged={reloadDetail}/>
    </div>
    {dismissing && <DismissDialog items={chosen} busy={busy} error={dialogError} onCancel={() => setDismissing(false)} onConfirm={rule => void dismissChosen(rule)}/>}
  </section>;
}

/** 선택한 N건 정리: says it can be undone, and can also keep such mail out from now on. */
function DismissDialog({ items, busy, error, onCancel, onConfirm }: {
  items: InboxItem[]; busy: boolean; error: string; onCancel: () => void; onConfirm: (rule?: { field: InboxFilterField; pattern: string }) => void;
}) {
  const [suggested] = useState(() => suggestRule(items));
  const [auto, setAuto] = useState(false), [field, setField] = useState<InboxFilterField>(suggested.field), [pattern, setPattern] = useState(suggested.pattern);
  const [problem, setProblem] = useState('');
  function confirm() {
    if (!auto) return onConfirm();
    if (!pattern.trim()) return setProblem('규칙에 쓸 말을 입력해 주세요.');
    setProblem('');
    onConfirm({ field, pattern: pattern.trim() });
  }
  return <ConfirmDialog id="inbox-dismiss" title="선택한 연락을 정리할까요?" icon={<Archive size={24}/>} error={problem || error || null} busy={busy}
    description={<>{items.length}건을 정리합니다. 정리됨 탭에서 언제든 되돌릴 수 있습니다.</>}
    confirmLabel="정리" busyLabel="정리 중" confirmClassName="primary-button" confirmIcon={<Archive size={17}/>} onCancel={onCancel} onConfirm={confirm}>
    <div className="inbox-dismiss-rule">
      <label className="inbox-check"><input type="checkbox" checked={auto} disabled={busy} onChange={event => setAuto(event.target.checked)}/>앞으로도 자동 정리</label>
      {auto && <div role="group" aria-label="자동 정리 규칙">
        <div className="inbox-kinds">
          {(['subject', 'sender'] as const).map(kind => <label key={kind}><input type="radio" name="inbox-dismiss-field" checked={field === kind} disabled={busy}
            onChange={() => setField(kind)}/>{fieldLabels[kind]}</label>)}
        </div>
        <input type="text" aria-label="규칙에 쓸 말" placeholder={fieldHints[field]} maxLength={100} value={pattern} disabled={busy} onChange={event => setPattern(event.target.value)}/>
      </div>}
    </div>
  </ConfirmDialog>;
}

function Detail({ detail, assignees, nameOf, today, busy, error, adding, onBack, onOpenBoard, onAdding, onDirty, onSchedule, onNone, onReopen, onRestore, onDeleteRule, onEditMemo, onFileError }: {
  detail: InboxDetail; assignees: WorkAssignee[]; nameOf: (id: string | null) => string; today: string; busy: boolean; error: string; adding: boolean;
  onBack: () => void; onOpenBoard: () => void; onAdding: (value: boolean) => void; onDirty: (dirty: boolean) => void;
  onSchedule: (memo: InboxMemoInput) => void; onNone: () => void; onReopen: () => void; onRestore: () => void; onDeleteRule: () => Promise<boolean>;
  onEditMemo: (id: string, fields: { dueDate: string; dueKind: 'deadline' | 'effective'; assigneeId: string }) => Promise<void>; onFileError: (message: string) => void;
}) {
  const link = safeLink(detail.linkUrl);
  const [askRule, setAskRule] = useState(false);
  const guard = (promise: Promise<void>) => promise.catch(cause => onFileError(fail(cause, '첨부 파일을 열지 못했습니다.')));
  return <>
    <button type="button" className="secondary-button inbox-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>목록으로</button>
    <header className="inbox-detail-head">
      <h2>{detail.subject}</h2>
      <p>{senderName(detail.sender)} · {seoulMonthDayTime(detail.receivedAt)} <span className="inbox-label">{detail.label}</span> <StatusBadge status={statusOf(detail, nameOf, today)}/></p>
      {link && <a href={link} target="_blank" rel="noopener noreferrer">원문 열기</a>}
    </header>
    <pre className="inbox-body" aria-label="본문">{detail.bodyText || '(본문 없음)'}</pre>
    {detail.attachments.length > 0 && <section className="inbox-files" aria-label="첨부">
      <h3>첨부</h3>
      <ul>{detail.attachments.map(file => <li key={file.id}>
        <span>{file.filename} <small>{Math.max(1, Math.round(file.size / 1024))}KB</small></span>
        {!file.hasContent ? <small>{file.skippedReason === 'too_large' ? '용량이 커서 내용을 가져오지 못했습니다.' : '내용이 없습니다.'}</small>
          : canViewAttachment(file.mimeType)
            ? <button type="button" className="secondary-button" aria-label={`${file.filename} 보기`} onClick={() => void guard(viewInboxAttachment(file))}>보기</button>
            : <button type="button" className="secondary-button" aria-label={`${file.filename} 내려받기`} onClick={() => void guard(downloadInboxAttachment(file))}>내려받기</button>}
      </li>)}</ul>
    </section>}

    {detail.status === 'unreviewed' && <ReviewForm item={detail} assignees={assignees} extra={false} busy={busy} error={error} onSchedule={onSchedule} onNone={onNone} onDirty={onDirty}/>}
    {detail.status === 'no_deadline' && <section className="inbox-decision"><p>마감 없음으로 확인한 연락입니다.</p>
      <button type="button" className="secondary-button" disabled={busy} onClick={onReopen}>미확인으로 되돌리기</button>{error && <p className="inbox-error" role="alert">{error}</p>}</section>}
    {detail.status === 'dismissed' && <section className="inbox-decision" aria-label="정리한 이유">
      <h3>정리한 이유</h3>
      <p className="inbox-reason"><StatusBadge status={statusOf(detail, nameOf, today)}/></p>
      <div className="inbox-actions">
        {detail.dismissedReason === 'rule' && detail.dismissedRuleActive && <button type="button" className="secondary-button" disabled={busy} onClick={() => setAskRule(true)}>이 규칙 지우기</button>}
        <button type="button" className="secondary-button" disabled={busy} onClick={onRestore}>미확인으로 되돌리기</button>
      </div>
      {error && !askRule && <p className="inbox-error" role="alert">{error}</p>}
      {askRule && <ConfirmDialog id="inbox-rule-delete" title="이 규칙을 지울까요?" icon={<AlertTriangle size={24}/>} error={error || null} busy={busy}
        description={<>{detail.dismissedRule} 규칙을 지우면 앞으로 새 연락을 이 규칙으로 정리하지 않습니다. 이미 정리된 연락은 그대로 정리됨에 남습니다.</>}
        confirmLabel="지우기" busyLabel="지우는 중" confirmClassName="danger-button" confirmIcon={<Trash2 size={17}/>} onCancel={() => setAskRule(false)}
        onConfirm={() => void onDeleteRule().then(ok => { if (ok) setAskRule(false); })}/>}
    </section>}
    {detail.status === 'scheduled' && <section className="inbox-decision" aria-label="연결된 포스트잇">
      <h3>연결된 포스트잇</h3>
      <ul className="inbox-memos">{detail.memos.map(memo => <MemoRow key={`${memo.id}-${memo.dueDate}-${memo.assigneeId}`} memo={memo} assignees={assignees} nameOf={nameOf} today={today} busy={busy} onSave={fields => onEditMemo(memo.id, fields)}/>)}</ul>
      {!adding && <div className="inbox-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => onAdding(true)}>포스트잇 더 만들기</button>
        <button type="button" className="secondary-button" onClick={onOpenBoard}>할 일 보드 열기</button></div>}
      {adding && <ReviewForm item={detail} assignees={assignees} extra busy={busy} error={error} onSchedule={onSchedule} onNone={onNone} onDirty={onDirty} onCancel={() => onAdding(false)}/>}
      {!adding && error && <p className="inbox-error" role="alert">{error}</p>}
    </section>}
  </>;
}

const sourceNotes: Record<string, string> = {
  'ltc-notice': '공지 목록 첫 페이지의 글 제목·날짜·원문 링크. 처음 연결할 때는 최근 14일 글만 가져옵니다.',
  'nhis-law': '법령·고시 개정 목록의 제목·개정일·원문 링크. 처음 연결한 날 14일 전보다 오래된 개정은 가져오지 않습니다.',
};
/** The ? beside the title: what this screen can bring in, from where, and when. */
function SourcesHelp({ sources, connection, onClose }: { sources: InboxSource[]; connection?: InboxConnection; onClose: () => void }) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return <section id="inbox-sources" className="inbox-sources" aria-labelledby="inbox-sources-title">
    <header><h2 id="inbox-sources-title">가져오는 정보와 출처</h2>
      <button type="button" className="icon-button" aria-label="출처 안내 닫기" onClick={onClose}><X size={18}/></button></header>
    <ul>
      {sources.map(source => <li key={source.key}>
        <strong>{source.name}</strong> <span className="inbox-label">{source.label}</span>
        <p>{sourceNotes[source.key] ?? '목록의 제목·날짜·원문 링크.'} 매일 새벽 4시 20분.</p>
        <a href={source.url} target="_blank" rel="noopener noreferrer">출처 열기 <ExternalLink size={14} aria-hidden="true"/></a>
      </li>)}
      <PortalBookmark/>
      <li>
        <strong>센터 공용 메일(네이버)</strong> <span className="inbox-label">메일</span>
        <p>발신처 관리에 등록한 주소·도메인에서 온 메일의 보낸 사람·제목·본문·첨부(파일당 15MB까지). 매일 새벽 4시, 한 번에 30통까지. 메일함은 읽기만 하고 읽음 표시·삭제·이동은 하지 않습니다.</p>
        <p className="inbox-sources-state">{connection?.mail.configured ? `연결된 계정: ${connection.mail.account}` : '아직 연결되지 않았습니다. 아래 메일 연동을 확인해 주세요.'}</p>
      </li>
      <li>
        <strong>아침 요약 메일</strong>
        <p>매일 새벽 4시 50분, 미확인 연락과 가까운 마감·수집 실패를 공용 메일로 보냅니다.</p>
      </li>
    </ul>
    <p className="inbox-sources-out"><strong>가져오지 않는 것:</strong> 등록하지 않은 발신처의 메일, 공단 글의 첨부 파일(원문에서 엽니다), 15MB가 넘는 첨부의 내용, 공단 목록 두 번째 페이지부터의 글, 장기요양정보시스템 공지 중 4MB가 넘는 첨부(이름만 적어 둡니다).</p>
    <p className="inbox-sources-out">자동 정리 규칙에 맞는 연락은 지우지 않고 정리됨 탭으로 보냅니다.</p>
  </section>;
}

/** 장기요양정보시스템 needs the center's certificate, so nothing reads it on a schedule: a bookmark sends what the logged-in screen shows. */
function PortalBookmark() {
  const code = useMemo(() => portalBookmarklet(window.location.origin), []);
  const [copied, setCopied] = useState('');
  // React refuses javascript: in href, so the address is set on the element itself.
  const link = useCallback((element: HTMLAnchorElement | null) => { element?.setAttribute('href', code); }, [code]);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied('복사했습니다. 새 북마크의 주소(URL) 칸에 붙여 넣으세요.'); }
    catch { setCopied('복사하지 못했습니다. 아래 버튼을 북마크바로 끌어다 놓아 주세요.'); }
  }
  return <li className="inbox-portal">
    <strong>장기요양정보시스템 공지</strong> <span className="inbox-label">기관 안내</span> <span className="inbox-label">오류지정일</span>
    <p>공인인증서로 로그인해야 보이는 곳이라 자동으로 가져오지 않습니다. 로그인한 뒤 공지사항 목록이 보일 때 아래 버튼(북마크)을 한 번 누르면,
      보이는 공지가 미확인으로 쌓이고, 이어서 본문과 첨부파일(4MB까지)도 하나씩 받아 옵니다. 받는 동안 정보시스템 창은 닫지 마세요. 최근 60일 글만 받고, 본문을 이미 받은 글은 다시 받지 않습니다.
      스마트장기요양 오류 지정·장애·중단 안내에는 ‘오류지정일’ 이름표가 붙습니다. 인증서·로그인 정보는 넘기지 않습니다.</p>
    <p className="inbox-portal-actions">
      <a ref={link} className="secondary-button" draggable onClick={event => { event.preventDefault(); setCopied('이 버튼은 여기서 누르지 않습니다. 북마크바로 끌어다 놓은 뒤 장기요양정보시스템에서 눌러 주세요.'); }}>고시 확인으로 보내기</a>
      <button type="button" className="secondary-button" onClick={() => void copy()}>북마크 주소 복사</button>
    </p>
    <p className="inbox-sources-state">버튼을 브라우저 북마크바로 끌어다 놓아 한 번만 등록하면 됩니다.</p>
    {copied && <p className="inbox-sources-state" role="status">{copied}</p>}
  </li>;
}

/** 메일 연동: is the shared mailbox connected, and how to connect it. Secrets stay in the server's environment. */
function Connection({ connection, lastSuccessAt }: { connection: InboxConnection; lastSuccessAt: InboxSummary['lastSuccessAt'] }) {
  const [open, setOpen] = useState(!connection.mail.configured);
  const when = (value: string | null) => value ? seoulMonthDayTime(value) : '기록 없음';
  const rows: { label: string; ok: boolean; text: string }[] = [
    { label: '공용 메일 계정', ok: connection.mail.configured, text: connection.mail.configured ? `연결됨 · ${connection.mail.account}` : '연결 안 됨' },
    { label: '등록한 발신처', ok: connection.senders > 0, text: connection.senders ? `${connection.senders}곳` : '없음 · 아래 발신처 관리에서 추가' },
    { label: '매일 자동 가져오기', ok: connection.cron, text: connection.cron ? '켜짐 · 새벽 4시·4시 20분·4시 50분' : '꺼짐 · 지금 가져오기로만 수집' },
    { label: '요약 메일의 화면 링크', ok: connection.appUrl, text: connection.appUrl ? '켜짐' : '꺼짐 · 링크 없이 보냄' },
  ];
  return <details className="inbox-connection" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>메일 연동 <span className={`inbox-connection-chip is-${connection.mail.configured ? 'on' : 'off'}`}>{connection.mail.configured ? '연결됨' : '연결 안 됨'}</span></summary>
    <dl>{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd className={row.ok ? 'is-on' : 'is-off'}>{row.text}</dd></div>)}
      <div><dt>마지막 성공</dt><dd>메일 {when(lastSuccessAt.mail)} · 공단 {when(lastSuccessAt.notices)} · 요약 {when(lastSuccessAt.digest)}</dd></div></dl>
    <h3>연결하는 방법</h3>
    <ol>
      <li>센터 공용 네이버 메일에 로그인해 환경설정 → POP3/IMAP 설정에서 IMAP/SMTP 사용을 ‘사용함’으로 바꿉니다.</li>
      <li>네이버 2단계 인증을 쓰고 있으면 애플리케이션 비밀번호를 하나 만듭니다. 일반 비밀번호 대신 이 비밀번호를 씁니다.</li>
      <li>시스템 관리자에게 서버 환경변수 등록을 요청합니다: NAVER_MAIL_USER(메일 주소), NAVER_MAIL_PASSWORD(애플리케이션 비밀번호), CRON_SECRET(자동 실행 비밀값), MISO_APP_URL(이 화면 주소). 비밀번호는 보안을 위해 이 화면에서 입력받지 않습니다.</li>
      <li>아래 발신처 관리에서 메일을 받을 기관 주소나 @도메인을 등록하고, 지금 가져오기로 연결을 확인합니다.</li>
    </ol>
  </details>;
}

function Senders({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false), [senders, setSenders] = useState<InboxSender[] | null>(null), [error, setError] = useState('');
  const [pattern, setPattern] = useState(''), [label, setLabel] = useState(''), [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<InboxSender | null>(null);
  const load = useCallback(() => loadInboxSenders().then(rows => { setSenders(rows); setError(''); }).catch(cause => setError(fail(cause, '발신처를 불러오지 못했습니다.'))), []);
  useEffect(() => { if (open && !senders) void load(); }, [open, senders, load]);
  async function add() {
    setBusy(true); setError('');
    try { await addInboxSender(pattern.trim(), label.trim()); setPattern(''); setLabel(''); await load(); onChanged(); }
    catch (cause) { setError(fail(cause, '추가하지 못했습니다.')); } finally { setBusy(false); }
  }
  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    try { await deleteInboxSender(toDelete.id); setToDelete(null); await load(); onChanged(); }
    catch (cause) { setError(fail(cause, '삭제하지 못했습니다.')); } finally { setBusy(false); }
  }
  return <details className="inbox-senders" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>발신처 관리</summary>
    <p>여기 등록한 주소나 도메인에서 온 메일만 가져옵니다. 이미 가져온 연락은 삭제해도 남습니다.</p>
    {senders && <ul aria-label="등록한 발신처">{senders.map(sender => <li key={sender.id}><span><strong>{sender.label}</strong> {sender.pattern}</span>
      <button type="button" className="secondary-button" aria-label={`${sender.pattern} 삭제`} onClick={() => setToDelete(sender)}>삭제</button></li>)}
      {!senders.length && <li>등록한 발신처가 없습니다.</li>}</ul>}
    <form className="inbox-sender-form" onSubmit={event => { event.preventDefault(); void add(); }}>
      <input type="text" aria-label="주소 또는 @도메인" placeholder="주소 또는 @도메인" value={pattern} onChange={event => setPattern(event.target.value)}/>
      <input type="text" aria-label="이름표" placeholder="이름표 (예: 구청)" maxLength={80} value={label} onChange={event => setLabel(event.target.value)}/>
      <button type="submit" className="primary-button" disabled={busy || !pattern.trim() || !label.trim()}>추가</button>
    </form>
    {error && <p className="inbox-error" role="alert">{error}</p>}
    {toDelete && <ConfirmDialog id="inbox-sender-delete" title="발신처를 삭제할까요?" icon={<AlertTriangle size={24}/>} error={null} busy={busy}
      description={<>{toDelete.label} ({toDelete.pattern}) 발신처를 삭제하면 앞으로 이 주소의 메일은 가져오지 않습니다.</>}
      confirmLabel="삭제" busyLabel="삭제 중" confirmClassName="danger-button" confirmIcon={<Trash2 size={17}/>} onCancel={() => setToDelete(null)} onConfirm={() => void remove()}/>}
  </details>;
}

/** 자동 정리 규칙: new mail or notices that match go to 정리됨 instead of 미확인. */
function Filters({ reloadKey, onChanged }: { reloadKey: number; onChanged: () => void }) {
  const [open, setOpen] = useState(false), [filters, setFilters] = useState<InboxFilter[] | null>(null), [error, setError] = useState('');
  const [field, setField] = useState<InboxFilterField>('subject'), [pattern, setPattern] = useState(''), [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<InboxFilter | null>(null);
  const load = useCallback(() => loadInboxFilters().then(rows => { setFilters(rows); setError(''); }).catch(cause => setError(fail(cause, '규칙을 불러오지 못했습니다.'))), []);
  useEffect(() => { setFilters(null); }, [reloadKey]);
  useEffect(() => { if (open && !filters) void load(); }, [open, filters, load]);
  async function add() {
    setBusy(true); setError('');
    try { await addInboxFilter(field, pattern.trim()); setPattern(''); await load(); onChanged(); }
    catch (cause) { setError(fail(cause, '추가하지 못했습니다.')); } finally { setBusy(false); }
  }
  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    try { await deleteInboxFilter(toDelete.id); setToDelete(null); await load(); onChanged(); }
    catch (cause) { setError(fail(cause, '삭제하지 못했습니다.')); } finally { setBusy(false); }
  }
  return <details className="inbox-senders inbox-filters" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>자동 정리 규칙</summary>
    <p>규칙에 맞는 새 연락은 미확인 대신 정리됨으로 들어갑니다. 이미 들어온 연락에는 적용하지 않습니다.</p>
    {filters && <ul aria-label="자동 정리 규칙 목록">{filters.map(filter => <li key={filter.id}><span>{filterDescription(filter)}</span>
      <button type="button" className="secondary-button" aria-label={`${filterDescription(filter)} 삭제`} onClick={() => setToDelete(filter)}>삭제</button></li>)}
      {!filters.length && <li>자동 정리 규칙이 없습니다.</li>}</ul>}
    <form className="inbox-sender-form" onSubmit={event => { event.preventDefault(); void add(); }}>
      <select aria-label="규칙 종류" value={field} onChange={event => setField(event.target.value as InboxFilterField)}>
        {(['subject', 'sender'] as const).map(kind => <option key={kind} value={kind}>{fieldLabels[kind]}</option>)}
      </select>
      <input type="text" aria-label="규칙에 쓸 말" placeholder={fieldHints[field]} maxLength={100} value={pattern} onChange={event => setPattern(event.target.value)}/>
      <button type="submit" className="primary-button" disabled={busy || !pattern.trim()}>추가</button>
    </form>
    {error && <p className="inbox-error" role="alert">{error}</p>}
    {toDelete && <ConfirmDialog id="inbox-filter-delete" title="규칙을 삭제할까요?" icon={<AlertTriangle size={24}/>} error={null} busy={busy}
      description={<>{filterDescription(toDelete)} 규칙을 삭제하면 앞으로 새 연락을 이 규칙으로 정리하지 않습니다. 이미 정리된 연락은 그대로 남습니다.</>}
      confirmLabel="삭제" busyLabel="삭제 중" confirmClassName="danger-button" confirmIcon={<Trash2 size={17}/>} onCancel={() => setToDelete(null)} onConfirm={() => void remove()}/>}
  </details>;
}
