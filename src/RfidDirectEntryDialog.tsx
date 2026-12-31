import { useEffect, useRef, useState } from 'react';
import { plainReasons as reasons } from '../shared/calendar-exceptions.mjs';
import type { ClaimInput, Worker } from './RfidDayActions';

export type DirectDraft = { date: string; claim: ClaimInput; reason: string; note: string; requestId: string };
const lastDay = (month: string) => { const d = new Date(Date.parse(month + '-01T00:00Z')); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };

// 달력에 일정이 없지만 서비스를 한 날을 롱텀 급여청구용으로 적는 창.
// requestId는 같은 내용을 다시 보낼 때(응답을 못 받은 재시도)만 그대로 쓰고, 내용이 바뀌면 새로 만든다.
export default function RfidDirectEntryDialog({ name, month, init, workers, onSave, onClose }: {
  name: string; month: string; init: { date: string; start?: string; end?: string; kind?: ClaimInput['kind'] }; workers?: Worker[];
  onSave: (draft: DirectDraft) => Promise<void>; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(init.date);
  const firstKind = init.kind ?? '태그미전송';
  const [kind, setKind] = useState<ClaimInput['kind']>(firstKind);
  const [start, setStart] = useState(init.start ?? '09:00'), [end, setEnd] = useState(init.end ?? '12:00');
  const [workerId, setWorkerId] = useState('');
  const [reason, setReason] = useState(''), [note, setNote] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const touched = date !== init.date || kind !== firstKind || start !== (init.start ?? '09:00') || end !== (init.end ?? '12:00') || !!workerId || !!reason || !!note.trim();
  const close = () => { if (!touched || window.confirm('적은 내용을 버리고 닫을까요?')) onClose(); };
  // 요양보호사는 미리 고르지 않는다. 골라야 저장된다.
  const picked = workers?.some(w => w.id === workerId) ? workerId : '';
  const inMonth = date >= month + '-01' && date <= lastDay(month);
  const ready = !busy && inMonth && !!start && !!end && start < end && !!picked && !!reason && (reason !== '기타' || !!note.trim());

  async function save() {
    const claim = { kind, start, end, workerId: picked };
    const key = JSON.stringify([date, claim, reason, note.trim()]);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setBusy(true); setError('');
    try { await onSave({ date, claim, reason, note: note.trim(), requestId: attempt.current.id }); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }

  return <dialog ref={ref} className="sc-dlg rfid-cmp-direct" aria-labelledby="direct-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <h3 id="direct-title">일정 없는 날 기입</h3>
    <p className="sc-sub">{name} · 달력에 일정이 없지만 서비스를 한 날입니다. 롱텀 급여청구에 직접 넣을 시간을 적어 두세요.</p>
    <div className="rfid-cmp-row2">
      <label className="rfid-cmp-f">날짜<input aria-label="날짜" type="date" value={date} min={month + '-01'} max={lastDay(month)} disabled={busy} onChange={e => setDate(e.target.value)}/></label>
      <label className="rfid-cmp-f">구분<select aria-label="구분" value={kind} disabled={busy} onChange={e => setKind(e.target.value as ClaimInput['kind'])}>
        <option>태그미전송</option><option>시작미전송</option>
      </select></label>
    </div>
    <div className="rfid-cmp-row2">
      <label className="rfid-cmp-f">시작<input aria-label="시작" type="time" value={start} disabled={busy} onChange={e => setStart(e.target.value)}/></label>
      <label className="rfid-cmp-f">종료<input aria-label="종료" type="time" value={end} disabled={busy} onChange={e => setEnd(e.target.value)}/></label>
    </div>
    <label className="rfid-cmp-f">요양보호사<select aria-label="요양보호사" value={picked} disabled={busy || !workers?.length} onChange={e => setWorkerId(e.target.value)}>
      {workers ? workers.length ? <><option value="">요양보호사 선택</option>{workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</> : <option value="">근로자 명부에 고를 사람이 없습니다</option> : <option value="">근로자 명부를 불러오는 중</option>}
    </select></label>
    <div className="rfid-cmp-row2">
      <label className="rfid-cmp-f">사유<select aria-label="사유" value={reason} disabled={busy} onChange={e => setReason(e.target.value)}>
        <option value="">사유 선택</option>
        {reasons.map(v => <option key={v}>{v}</option>)}
      </select></label>
      <label className="rfid-cmp-f">메모<input aria-label="메모" placeholder={reason === '기타' ? '메모 (필수)' : '메모'} value={note} maxLength={500} disabled={busy} onChange={e => setNote(e.target.value)}/></label>
    </div>
    {!inMonth && <p className="sc-error" role="alert">{Number(month.slice(5))}월 안의 날짜를 골라 주세요.</p>}
    {start && end && start >= end && <p className="sc-error" role="alert">시작이 종료보다 앞이어야 합니다.</p>}
    {error && <p className="sc-error" role="alert">{error}</p>}
    <div className="sc-act">
      <button type="button" className="sc-btn" disabled={busy} onClick={close}>닫기</button>
      <button type="button" className="sc-btn sc-primary" disabled={!ready} onClick={() => void save()}>{workers?.length && !picked ? '요양보호사를 골라 주세요' : '기입 저장'}</button>
    </div>
  </dialog>;
}
