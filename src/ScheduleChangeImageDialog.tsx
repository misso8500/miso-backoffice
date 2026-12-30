import { useEffect, useMemo, useRef, useState } from 'react';
import { buildImageLayout, imageCandidates, type Share } from '../shared/schedule-change-image-layout.mjs';
import { resolveHolidays } from '../shared/care-rates.mjs';
import type { Change } from '../shared/schedule-changes.mjs';
import type { ScheduleEntry } from '../shared/service-calendar.mjs';
import { renderScheduleChangePng, scheduleImageFileName } from './lib/schedule-change-image';
import { requestJson } from './storage';

const span = (v: { start: string; end: string } | null) => v ? `${v.start}–${v.end}` : '';
const who = (v: Change['before']) => v?.worker?.name ?? '';
function summary(c: Change, all: Change[]): string {
  if (c.kind === 'revert') { const t = all.find(x => x.id === c.targetId); return t ? `되돌림 · ${summary(t, all)}` : '되돌림'; }
  if (c.kind === 'cancel') return `${span(c.before)} → 취소`;
  if (c.kind === 'add') return `방문 추가 ${span(c.after)}`;
  if (c.kind === 'substitute') return `${who(c.before) || '원래 요양보호사'} → ${who(c.after)}`;
  return `${span(c.before)} → ${span(c.after)}`;
}
const seoulNow = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16);

// 카톡용 변경 일정표. 지난번 보낸 뒤의 변경만 기본으로 강조하고, 내려받거나 공유하면 '보냄'으로 남긴다.
export default function ScheduleChangeImageDialog({ month, recipient, calendar, changes, shares, onShared, onClose }: {
  month: string; recipient: { id: string; name: string; grade?: string; reductionType?: string };
  calendar: ScheduleEntry[]; changes: Change[]; shares: Share[];
  onShared: (changeIds: string[]) => Promise<void>; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const candidates = useMemo(() => imageCandidates(changes, shares), [changes, shares]);
  const [picked, setPicked] = useState(() => new Set(candidates.filter(c => !c.sent).map(c => c.id)));
  // 그린 이미지는 어떤 체크로 그렸는지(key)와 함께 둔다. 체크가 바뀌면 새 이미지가 나올 때까지 내려받기·공유를 막는다.
  const [rendered, setRendered] = useState<{ key: string; url: string; blob: Blob }>();
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [printedAt] = useState(seoulNow);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const idKey = candidates.filter(c => picked.has(c.id)).map(c => c.id).join('\n');
  const ids = useMemo(() => idKey ? idKey.split('\n') : [], [idKey]);
  // 센터 설정에서 고친 공휴일이 있으면 그것을, 못 읽으면 코드 기본값을 쓴다.
  const [holidays, setHolidays] = useState(() => resolveHolidays(Number(month.slice(0, 4))));
  useEffect(() => {
    let live = true;
    requestJson<{ holidays?: { dates?: string[] } }>(`/api/work/care-settings/${month.slice(0, 4)}`, { cache: 'no-store' })
      .then(v => { if (live && Array.isArray(v?.holidays?.dates)) setHolidays(v.holidays.dates); }).catch(() => undefined);
    return () => { live = false; };
  }, [month]);
  useEffect(() => {
    let live = true, made = '';
    setRendered(undefined); setError('');
    const layout = buildImageLayout({ month, recipient, calendar, changes, fresh: ids, holidays, printedAt });
    renderScheduleChangePng(layout).then(b => { if (!live) return; made = URL.createObjectURL(b); setRendered({ key: idKey, url: made, blob: b }); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : '이미지를 만들지 못했어요.'); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [month, recipient, calendar, changes, ids, idKey, holidays, printedAt]);
  const ready = rendered?.key === idKey ? rendered : undefined;
  const url = ready?.url ?? '', blob = ready?.blob;

  const fileName = scheduleImageFileName(month, recipient.name);
  const file = () => new File([blob!], fileName, { type: 'image/png' });
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare && !!blob && navigator.canShare({ files: [file()] });
  async function done(how: string) {
    try { await onShared(ids); setNotice(`${how} · 변경 ${ids.length}건을 보냄으로 기록했어요`); }
    catch (e) { setError(`${how}은 됐지만 보냄 기록을 남기지 못했어요: ${e instanceof Error ? e.message : ''}`); }
  }
  async function download() {
    if (!url) return;
    setBusy(true); setError(''); setNotice('');
    const a = document.createElement('a'); a.href = url; a.download = fileName; a.click();
    await done('내려받기'); setBusy(false);
  }
  async function share() {
    if (!blob) return;
    setBusy(true); setError(''); setNotice('');
    try { await navigator.share({ files: [file()], title: `${recipient.name} ${Number(month.slice(5))}월 일정 변경` }); await done('공유'); }
    catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) setError('공유하지 못했어요. 내려받아 보내 주세요.'); }
    finally { setBusy(false); }
  }
  const toggle = (id: string) => setPicked(old => { const n = new Set(old); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return <dialog ref={ref} className="sc-dlg sc-img-dlg" aria-labelledby="sci-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <h3 id="sci-title">카톡용 이미지</h3>
    <div className="sc-sub">{recipient.name} · {Number(month.slice(5))}월 · 체크한 변경만 빨갛게 표시돼요</div>
    <div className="sc-img-body">
      <div className="sc-img-preview">{url ? <img src={url} alt={`${recipient.name} ${Number(month.slice(5))}월 변경 일정표`}/> : <p className="sc-quiet">이미지를 만드는 중</p>}</div>
      <fieldset className="sc-img-pick" disabled={busy}>
        <legend>이번에 알릴 변경</legend>
        {candidates.length ? <ul>{candidates.map(c => <li key={c.id}><label>
          <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)}/>
          <span><b>{Number(c.date.slice(5, 7))}/{Number(c.date.slice(8))}</b> {summary(c, changes)}{c.sent && <i>보냄</i>}</span>
        </label></li>)}</ul> : <p className="sc-quiet">이번 달 변경이 없어요.</p>}
      </fieldset>
    </div>
    {!ids.length && candidates.length > 0 && <p className="sc-note">알릴 변경을 하나 이상 골라 주세요.</p>}
    {error && <p className="sc-error" role="alert">{error}</p>}
    {notice && <p className="sc-note" role="status">{notice}</p>}
    <div className="sc-act">
      <button type="button" className="sc-btn" disabled={busy} onClick={onClose}>닫기</button>
      {canShare && <button type="button" className="sc-btn" disabled={busy || !ids.length} onClick={() => void share()}>공유</button>}
      <button type="button" className="sc-btn sc-primary" disabled={busy || !url || !ids.length} onClick={() => void download()}>내려받기</button>
    </div>
  </dialog>;
}
