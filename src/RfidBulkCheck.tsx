import { useState } from 'react';
import { CalendarBoard } from './design/CalendarBoard';
import { requestJson } from './storage';
import { workToday } from './lib/work-tasks';
import { blockingRfid } from '../shared/rfid-review.mjs';
import { day, type compareRfid, type Tag } from './lib/rfid-check';
import type { RfidDocument, RfidRecipient } from '../shared/work-rfid.mjs';

type Result = { checked: string[]; checkedEmpty: string[]; skipped: { issue: string[]; holiday: string[] }; documents: Record<string, RfidDocument> };
const weekend = (d: string) => [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
const days = (list: string[]) => list.map(d => Number(d.slice(8))).join(', ') + '일';

/** 날짜 묶음 점검: 고른 평일마다 그날 기록이 있는 수급자 전원을 확인 완료로 바꾼다. 이상 건이 남은 날은 서버가 건너뛴다. */
export default function RfidBulkCheck({ month, people, transfers, planned, disabled, onSaved }: {
  month: string; planned: boolean; people: RfidRecipient[]; transfers: ReturnType<typeof compareRfid>; disabled: boolean;
  onSaved: (documents: Record<string, RfidDocument>) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [line, setLine] = useState(''), [error, setError] = useState('');
  const today = workToday();
  // 파일에서 읽은 그달 전송 건(수급자·날짜별). 저장된 태그보다 우선한다.
  const tags: Record<string, Record<string, (Tag & { planned?: boolean })[]>> = {};
  for (const t of transfers) {
    if (!t.recipientId || !day(t.from).startsWith(month + '-')) continue;
    const { from, to, start, end, worker, kind, line } = t;
    ((tags[t.recipientId] ??= {})[day(from)] ??= []).push({ from, to, start, end, worker, kind, line, edited: t.tag === '전송수정' || t.edited, ...(planned ? { planned: true } : {}) });
  }
  function state(d: string) {
    const records = people.map(p => ({ record: p.document.records[d], file: tags[p.id]?.[d], reviews: p.document.reviews ?? [] })).filter(r => r.record || r.file);
    if (!records.length) return null;
    const issue = records.some(r => r.reviews.some(v => !v.completion && day(v.before.from) === d) ||
      (r.file ?? r.record?.tags ?? []).some(t => blockingRfid(t) && !r.reviews.some(v => v.completion && v.before.from === t.from && v.before.to === t.to)));
    if (issue) return { tone: 'warn' as const, text: '이상 남음' };
    return records.every(r => r.record?.checked) ? { tone: 'done' as const, text: '점검' } : { tone: 'todo' as const, text: '점검 전' };
  }
  const pick = (dates: string[]) => { setLine(''); setError(''); setSelected(dates.filter(d => d <= today)); };
  async function save() {
    const dates = selected.filter(d => !weekend(d));
    const weekendCount = selected.length - dates.length;
    if (!dates.length) { setLine(`주말 ${weekendCount}일은 점검 대상이 아니라 건너뛰었습니다.`); return; }
    setBusy(true); setError(''); setLine('');
    try {
      const versions = Object.fromEntries(people.map(p => [p.id, p.document.version]));
      const result = await requestJson<Result>(`/api/work/rfid?month=${month}`, { method: 'PUT', body: JSON.stringify({ kind: 'bulkCheck', dates, versions, tags }) });
      onSaved(result.documents);
      setSelected([]);
      const parts = [`${result.checked.length}일 점검 완료`];
      if (result.skipped.issue.length) parts.push(`이상 건이 남은 ${result.skipped.issue.length}일(${days(result.skipped.issue)}) 건너뜀`);
      if (result.checkedEmpty.length) parts.push(`기록 없는 날 ${result.checkedEmpty.length}일 점검`);
      if (result.skipped.holiday.length) parts.push(`공휴일 ${result.skipped.holiday.length}일 제외`);
      if (weekendCount) parts.push(`주말 ${weekendCount}일 제외`);
      setLine(parts.join(' · '));
    } catch (e) { setError(e instanceof Error ? e.message : '점검 내역을 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  return <section className="rfid-bulk" aria-label="날짜 묶음 점검">
    <strong>날짜 묶음 점검</strong>
    <CalendarBoard month={month} selected={selected} onSelect={pick} day={d => weekend(d) ? { text: '주말' } : state(d)}/>
    <div className="rfid-actions">
      <span>{selected.length ? `고른 날짜 ${selected.length}일 · ${days(selected)}` : '달력에서 날짜를 누르거나 끌어서 고르세요.'}</span>
      <button type="button" className="primary-button" disabled={disabled || busy || !selected.length} onClick={() => void save()}>{busy ? '저장 중…' : '이 날짜 점검 완료'}</button>
    </div>
    {line && <p className="rfid-notice" role="status">{line}</p>}
    {error && <p className="work-day-error" role="alert">{error}</p>}
  </section>;
}
