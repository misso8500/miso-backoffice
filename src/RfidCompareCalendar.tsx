import type { ReactNode } from 'react';
import { monthWeeks } from './design/calendar';
import { visitResult, type DayCell } from '../shared/rfid-compare-view.mjs';
import type { ReviewCase } from '../shared/calendar-exceptions.mjs';
import './design/rfid-compare.css';

export type CompareFilter = 'all' | 'ok' | 'fixed' | 'edit' | 'miss';
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
// 좁은 칸에서는 대시 앞에서 줄을 바꾼다.
const split = (t: string) => { const i = t.indexOf('–'); return i < 0 ? t : <>{t.slice(0, i)}<wbr/>{t.slice(i)}</>; };
const hm = (stamp?: string | null) => stamp ? stamp.slice(11, 16) : '';

export function planText(entry: ReviewCase) {
  const plan = entry.item.plan;
  return plan ? `${plan.start}–${plan.end}` : '계획 없음';
}
export function sentText(entry: ReviewCase, short = false) {
  const actual = entry.item.actual;
  if (!actual) return short ? '없음' : '태그 없음';
  return `${hm(actual.start)}–${actual.end ? hm(actual.end) : short ? '?' : '종료 없음'}`;
}

// 전송수정일 "2026-12-04 18:53" → "수정 12/4".
export const fixedText = (stamp: string) => `수정 ${Number(stamp.slice(5, 7))}/${Number(stamp.slice(8, 10))}`;

// 결과 칩. calendar=true면 달력 칸용 짧은 글.
export function ResultChip({ entry, calendar = false }: { entry: ReviewCase; calendar?: boolean }) {
  const r = visitResult(entry);
  const progress = !r.progress ? '' : calendar ? <b className="rfid-cmp-prog" role="img" aria-label="처리 중" title="처리 중"/> : ' · 처리 중';
  if (r.kind === 'wait') return <span className="rfid-cmp-chip" data-tone="wait">예정</span>;
  if (r.resolved && r.kind !== 'ok' && r.kind !== 'fixed') return <span className="rfid-cmp-chip" data-tone="resolved"><i>✓</i>조치함</span>;
  const fixed = r.correctedAt ? <small className="rfid-cmp-fixed">{fixedText(r.correctedAt)}</small> : null;
  if (r.kind === 'fixed') return <span className="rfid-cmp-chip" data-tone="fixed" title="롱텀에서 전송수정된 건">{!calendar && <i>✎</i>}{calendar ? fixedText(r.correctedAt ?? '') : <>수정 전송 · {fixedText(r.correctedAt ?? '').slice(3)}</>}</span>;
  if (r.kind === 'ok') return <span className="rfid-cmp-chip" data-tone="ok"><i>✓</i>정상</span>;
  if (r.kind === 'edit') return r.check
    ? <span className="rfid-cmp-chip" data-tone="wait"><i>●</i>{calendar && progress}확인 필요{!calendar && progress}</span>
    : <span className="rfid-cmp-chip" data-tone="edit"><i>●</i>{calendar && progress}일정 수정{!calendar && progress}{fixed}</span>;
  const what = r.miss === 'end' ? '종료' : '태그';
  return <span className="rfid-cmp-chip" data-tone="miss"><i>●</i>{calendar && progress}{calendar ? `${what} 누락` : `미전송 · ${what}`}{!calendar && progress}</span>;
}

export const matchesFilter = (entry: ReviewCase, filter: CompareFilter) => {
  if (filter === 'all') return true;
  return visitResult(entry).kind === filter;
};

export default function RfidCompareCalendar({ month, cells, selected, onSelect, filter, children }: {
  month: string;
  cells: Map<string, DayCell>;
  selected: string;
  onSelect: (date: string) => void;
  filter: CompareFilter;
  children?: ReactNode;
}) {
  const weeks = monthWeeks(month);
  return <div className={`rfid-cmp-calwrap ${selected && children ? '' : 'is-solo'}`}>
    <div className="rfid-cmp-cal">
      <div className="rfid-cmp-legend"><span data-k="plan">계획</span><span data-k="sent">전송</span></div>
      <div className="rfid-cmp-week">{WEEKDAYS.map((w, i) => <div key={w} className="rfid-cmp-wd" data-day={i === 5 ? 'sat' : i === 6 ? 'sun' : undefined}>{w}</div>)}</div>
      {weeks.map((week, w) => <div className="rfid-cmp-week" key={w}>{week.map((date, i) => {
        if (!date) return <div key={i} className="rfid-cmp-cell is-blank" aria-hidden="true"/>;
        const n = Number(date.slice(-2));
        const cell = cells.get(date);
        const shown = cell && cell.visits.some(v => matchesFilter(v, filter)) ? cell : undefined;
        if (!shown) return <div key={date} className="rfid-cmp-cell is-none" data-date={date}><span className="rfid-cmp-n">{n}</span></div>;
        const tone = filter === 'all' ? shown.tone : filter;
        const own = shown.visits.filter(v => matchesFilter(v, filter));
        const first = own.find(v => { const r = visitResult(v); return tone === 'resolved' ? r.resolved : r.kind === tone && !r.resolved; }) ?? own[0];
        return <button type="button" key={date} className="rfid-cmp-cell" data-date={date} data-tone={tone} aria-pressed={selected === date} onClick={() => onSelect(selected === date ? '' : date)}>
          <span className="rfid-cmp-n">{n}</span>
          <span className="rfid-cmp-plan">{split(planText(first))}</span>
          <span className="rfid-cmp-sent">{split(sentText(first, true))}</span>
          <ResultChip entry={first} calendar/>
          {shown.extra > 0 && <small className="rfid-cmp-extra">외 {shown.extra}건</small>}
        </button>;
      })}</div>)}
    </div>
    {selected && children}
  </div>;
}
