import { useEffect, useState } from 'react';
import { requestJson } from './storage';
import { CopyButton, copyText } from './design/CopyButton';
import { StatusChip } from './design/StatusChip';
import { recruitFacts, goyong24Fields, daangnText, type RecruitProfile } from '../shared/recruit-copy.mjs';
import { workToday } from './lib/work-tasks';
import type { Recipient } from './types';
import './design/recruit.css';

type Recruit = { profile: RecruitProfile | null; version: number; defaults: { days: string; hours: string; requirements: string };
  history: { site: 'goyong24' | 'daangn'; day: string; copiedAt: string; copiedBy: string }[]; hired: { worker: string; firstDate: string } | null };
const SITE = { goyong24: '고용24', daangn: '당근' } as const;
const blank: RecruitProfile = { days: '', hours: '', wage: null, transport: '', requirements: '', contact: '', note: '' };
const FIELDS: [keyof RecruitProfile, string][] = [['days', '근무요일'], ['hours', '근무시간'], ['wage', '시급'], ['transport', '교통비'], ['requirements', '자격·우대'], ['contact', '문의'], ['note', '메모']];

// 수급자 카드의 구인 조건 영역(§7.7): 조건 저장, 고용24 칸별 복사, 당근 전체 복사, 구인 이력.
export default function RecruitArea({ recipient, onDirty, onBusy }: { recipient: Recipient; onDirty: (v: boolean) => void; onBusy: (v: boolean) => void }) {
  const [data, setData] = useState<Recruit | null>(null), [draft, setDraft] = useState<RecruitProfile>(blank);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [daangn, setDaangn] = useState(''), [daangnEdited, setDaangnEdited] = useState(false), [showHistory, setShowHistory] = useState(false);
  const path = `/api/work/recruit/${encodeURIComponent(recipient.id)}`;
  const base = data?.profile ?? (data ? { ...blank, ...data.defaults } : blank);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  async function load() {
    const d = await requestJson<Recruit>(path, { cache: 'no-store' });
    setData(d); setDraft(d.profile ?? { ...blank, ...d.defaults });
  }
  useEffect(() => { void load().catch(e => setError(e instanceof Error ? e.message : '구인 조건을 불러오지 못했습니다.')); }, [path]);
  const facts = recruitFacts(recipient, draft, workToday());
  useEffect(() => { if (!daangnEdited) setDaangn(daangnText(facts)); }, [JSON.stringify(facts), daangnEdited]);
  async function save() {
    if (!data) return;
    setBusy(true); setError(''); setNotice('');
    try { const saved = await requestJson<{ profile: RecruitProfile; version: number }>(path, { method: 'PUT', body: JSON.stringify({ version: data.version, profile: draft }) });
      setData({ ...data, profile: saved.profile, version: saved.version }); setDraft(saved.profile); setNotice('저장했습니다.'); }
    catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function logged(site: 'goyong24' | 'daangn') {
    try {
      await requestJson(`${path}/copies`, { method: 'POST', body: JSON.stringify({ site }) });
      // 이력과 채용 표시만 새로 읽는다. 저장하지 않은 조건 입력은 건드리지 않는다.
      const d = await requestJson<Recruit>(path, { cache: 'no-store' });
      setData(old => old && { ...old, history: d.history, hired: d.hired });
    } catch { /* 이력 기록 실패는 복사를 막지 않는다 */ }
  }
  if (!data) return error ? <p role="alert">{error}</p> : <StatusChip tone="pending" label="불러오는 중" />;
  const set = (k: keyof RecruitProfile, v: string) => setDraft(d => ({ ...d, [k]: k === 'wage' ? (v.trim() === '' ? null : Number(v.replace(/[^\d]/g, ''))) : v }));
  return <div className="recruit-area">
    <form className="recruit-form" onSubmit={e => { e.preventDefault(); void save(); }}>
      {FIELDS.map(([k, label]) => <label key={k}>{label}{k === 'requirements' || k === 'note'
        ? <textarea aria-label={label} rows={2} value={String(draft[k] ?? '')} disabled={busy} onChange={e => set(k, e.target.value)} />
        : <input aria-label={label} inputMode={k === 'wage' ? 'numeric' : undefined} value={draft[k] === null ? '' : String(draft[k])} disabled={busy} onChange={e => set(k, e.target.value)} />}</label>)}
      <div className="recruit-actions"><button type="submit" className="primary-button" disabled={busy || !dirty} aria-label="구인 조건 저장">저장</button>
        {notice && <span role="status">{notice}</span>}{error && <span role="alert" className="recruit-error">{error}</span>}</div>
    </form>
    <section className="recruit-site" aria-label="고용24">
      <h4>고용24</h4>
      <ul className="recruit-fields" aria-label="고용24 입력 칸">{goyong24Fields(facts).map(f => <li key={f.label}>
        <span className="recruit-field-label">{f.label}</span><span className="recruit-field-value">{f.value || '—'}</span>
        <CopyButton text={f.value} label={`${f.label} 복사`} onCopied={() => void logged('goyong24')} /></li>)}</ul>
    </section>
    <section className="recruit-site" aria-label="당근">
      <h4>당근</h4>
      <textarea aria-label="당근 공고문 미리보기" rows={10} value={daangn} onChange={e => { setDaangn(e.target.value); setDaangnEdited(true); }} />
      <div className="recruit-actions">
        <button type="button" className="primary-button" onClick={() => void copyText(daangn).then(ok => { if (ok) void logged('daangn'); })}>공고문 전체 복사</button>
        {daangnEdited && <button type="button" className="secondary-button" onClick={() => setDaangnEdited(false)}>조건으로 다시 만들기</button>}
      </div>
    </section>
    <section className="recruit-history" aria-label="구인 이력 묶음">
      {data.hired && <button type="button" className="recruit-hired" aria-expanded={showHistory} onClick={() => setShowHistory(v => !v)}>
        <StatusChip tone="done" label={`채용됨 · ${data.hired.worker} · ${data.hired.firstDate}`} /></button>}
      {data.history.length > 0 && (!data.hired || showHistory) && <ul aria-label="구인 이력">{data.history.map(h => <li key={h.site + h.day}>{h.day} · {SITE[h.site]} · {h.copiedBy}</li>)}</ul>}
    </section>
  </div>;
}
