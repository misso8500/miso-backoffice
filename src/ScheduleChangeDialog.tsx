import { useEffect, useRef, useState } from 'react';
import { validateChange, type Change, type ChangeKind, type PlanVisit, type Visit } from '../shared/schedule-changes.mjs';

export type ChangeDraft = { date: string; kind: ChangeKind; before: Visit | null; after: Visit | null; reason: string };
const KINDS: [Exclude<ChangeKind, 'revert'>, string][] = [['time', '시간 변경'], ['cancel', '방문 취소'], ['add', '방문 추가'], ['substitute', '요양보호사 대체']];
const span = (v: { start: string; end: string }) => `${v.start}–${v.end}`;

// 그날 방문 하나를 고쳐 기록하는 창. 저장 전에 같은 규칙(validateChange)으로 먼저 걸러 본다.
// workers: 근로자 명부(서비스 매칭과 같은 목록). 불러오는 중이면 undefined.
export default function ScheduleChangeDialog({ name, date, plan, workers, onSave, onClose }: {
  name: string; date: string; plan: PlanVisit[]; workers?: { id: string; name: string }[];
  onSave: (draft: ChangeDraft) => Promise<void>; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const day = plan.filter(v => v.date === date && !v.cancelled);
  const [kind, setKind] = useState<Exclude<ChangeKind, 'revert'>>(day.length ? 'time' : 'add');
  const [pick, setPick] = useState(0);
  const target = day[pick];
  const [start, setStart] = useState(target?.start ?? '09:00'), [end, setEnd] = useState(target?.end ?? '12:00');
  const [staff, setStaff] = useState('');
  const choices = (workers ?? []).filter(w => w.name !== target?.worker);
  const picked = choices.some(w => w.id === staff) ? staff : choices[0]?.id ?? '';
  const [reason, setReason] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const choose = (i: number) => { setPick(i); setStart(day[i].start); setEnd(day[i].end); setError(''); };
  const m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  const needsTime = kind === 'time' || kind === 'add';

  async function save() {
    const before: Visit | null = kind === 'add' || !target ? null : { date, start: target.start, end: target.end, ...(target.worker ? { worker: { ...(target.workerId ? { id: target.workerId } : {}), name: target.worker } } : {}) };
    let after: Visit | null = null;
    if (needsTime) {
      if (!start || !end || start >= end) { setError('시작 시간이 끝 시간보다 앞이어야 해요.'); return; }
      after = { date, start, end };
    } else if (kind === 'substitute' && target) {
      const who = choices.find(a => a.id === picked);
      if (!who) { setError('대신할 요양보호사를 골라 주세요.'); return; }
      after = { date, start: target.start, end: target.end, worker: { id: who.id, name: who.name } };
    }
    if (kind !== 'add' && !target) { setError('바꿀 방문이 없어요.'); return; }
    const draft = { date, kind, before, after, reason: reason.trim() };
    const verdict = validateChange(plan, { ...draft, id: 'draft', month: date.slice(0, 7), recipientId: '', actorId: '', createdAt: '' } as Change);
    if (!verdict.ok) { setError(verdict.reason ?? '이 변경은 저장할 수 없어요.'); return; }
    setBusy(true); setError('');
    try { await onSave(draft); onClose(); } catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했어요.'); } finally { setBusy(false); }
  }

  return <dialog ref={ref} className="sc-dlg" aria-labelledby="sc-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <h3 id="sc-title">일정 변경</h3>
    <div className="sc-sub">{name} · {m}월 {d}일{target ? ` · 지금 ${span(target)}` : ' · 계획 없음'}</div>
    <div className="sc-fld"><span className="sc-label" id="sc-kind">종류</span>
      <div className="sc-seg" role="radiogroup" aria-labelledby="sc-kind">{KINDS.map(([k, label]) =>
        <button type="button" role="radio" key={k} aria-checked={kind === k} disabled={busy || (k !== 'add' && !day.length)} onClick={() => { setKind(k); setError(''); if (k === 'add') { setStart('09:00'); setEnd('12:00'); } else if (target) { setStart(target.start); setEnd(target.end); } }}>{label}</button>)}
      </div>
    </div>
    {kind !== 'add' && day.length > 1 && <div className="sc-fld"><label htmlFor="sc-visit">방문</label>
      <select id="sc-visit" value={pick} disabled={busy} onChange={e => choose(Number(e.target.value))}>{day.map((v, i) => <option key={i} value={i}>{span(v)}{v.worker ? ` · ${v.worker}` : ''}</option>)}</select>
    </div>}
    {needsTime && <div className="sc-fld"><span className="sc-label">시간</span>
      <div className="sc-tm"><input type="time" aria-label="시작" value={start} disabled={busy} onChange={e => { setStart(e.target.value); setError(''); }}/><span>–</span><input type="time" aria-label="끝" value={end} disabled={busy} onChange={e => { setEnd(e.target.value); setError(''); }}/></div>
    </div>}
    {kind === 'substitute' && <div className="sc-fld"><label htmlFor="sc-staff">요양보호사</label>
      <select id="sc-staff" value={picked} disabled={busy || !choices.length} onChange={e => setStaff(e.target.value)}>{workers ? choices.length ? choices.map(a => <option key={a.id} value={a.id}>{a.name}</option>) : <option value="">근로자 명부에 고를 사람이 없어요</option> : <option value="">근로자 명부를 불러오는 중</option>}</select>
    </div>}
    <div className="sc-fld"><label htmlFor="sc-reason">사유 <span className="sc-req">필수</span></label>
      <input id="sc-reason" placeholder="예: 보호자 병원 동행" value={reason} disabled={busy} onChange={e => { setReason(e.target.value); setError(''); }}/>
    </div>
    <div className="sc-note">지난 날짜도 기록할 수 있어요 · 기록한 시각이 함께 남습니다</div>
    {error && <p className="sc-error" role="alert">{error}</p>}
    <div className="sc-act">
      <button type="button" className="sc-btn" disabled={busy} onClick={onClose}>취소</button>
      <button type="button" className="sc-btn sc-primary" disabled={busy || !reason.trim()} onClick={() => void save()}>저장</button>
    </div>
  </dialog>;
}

const KIND_LABEL: Record<string, string> = { time: '시간 변경', cancel: '방문 취소', add: '방문 추가', substitute: '요양보호사 대체' };
// 저장 시각은 UTC ISO. 화면은 한국 시각 M/D HH:MM.
export const stampText = (iso: string) => { const t = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))} ${t.slice(11, 16)}`; };
const who = (v: Visit | null) => v?.worker?.name ?? '';
export function changeText(c: Change) {
  if (c.kind === 'cancel') return `${c.before ? span(c.before) : ''} → 취소`;
  if (c.kind === 'add') return `추가 → ${c.after ? span(c.after) : ''}`;
  if (c.kind === 'substitute') return `${who(c.before) || '원래 요원'} → ${who(c.after)}${c.after ? ` (${span(c.after)})` : ''}`;
  return `${c.before ? span(c.before) : ''} → ${c.after ? span(c.after) : ''}`;
}
export const WARNING_TEXT: Record<string, [string, string]> = {
  'calendar-differs': ['달력 다름', '새 달력의 시간이 기록과 달라, 그날 남은 방문에 변경을 적용했어요.'],
  'visit-missing': ['방문 없음', '새 달력에 바꿀 방문이 없어, 변경한 내용으로 넣었어요.'],
  'applied-in-calendar': ['달력 반영됨', '새 달력에 이미 같은 내용이 들어 있어 한 번만 적용했어요.'],
};

// 그날 변경 이력. 되돌림 기록은 따로 보이지 않고 대상 항목에 표시한다.
export function ChangeHistory({ changes, date, canRevert, busy, onRevert }: {
  changes: Change[]; date: string; busy: boolean;
  canRevert: (id: string) => { ok: boolean; reason?: string };
  onRevert: (c: Change) => void;
}) {
  const reverts = new Map(changes.filter(c => c.kind === 'revert' && c.targetId).map(c => [c.targetId!, c]));
  const list = changes.filter(c => c.date === date && c.kind !== 'revert').sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return <section className="sc-hist-wrap" aria-label="변경 이력">
    <h4>변경 이력 {list.length}건</h4>
    {list.length ? <ul className="sc-hist">{list.map(c => {
      const rev = reverts.get(c.id), verdict = rev ? null : canRevert(c.id);
      return <li key={c.id} className={rev ? 'is-rev' : undefined}>
        <div className="sc-k">{KIND_LABEL[c.kind] ?? c.kind}<i>{rev ? '되돌림' : '적용 중'}</i></div>
        <div className="sc-ba">{changeText(c)}</div>
        <div>사유 {c.reason}</div>
        <div className="sc-meta">바꾼 사람 {c.actorName || '—'} · 기록 {stampText(c.createdAt)}{rev && <> · <em>되돌림 {stampText(rev.createdAt)}</em></>}</div>
        {verdict && <button type="button" className="sc-link" disabled={busy || !verdict.ok} title={verdict.ok ? undefined : verdict.reason} onClick={() => onRevert(c)}>되돌리기</button>}
      </li>;
    })}</ul> : <p className="sc-quiet">이 날의 변경 기록은 없습니다.</p>}
  </section>;
}
