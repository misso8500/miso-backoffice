import type { ReactNode } from 'react';
import { additionalLabels } from '../shared/claim-colors.mjs';
import { monthWeeks } from './design/calendar';
import { visitResult, type DayCell } from '../shared/rfid-compare-view.mjs';
import { reasonText, type ReviewCase } from '../shared/calendar-exceptions.mjs';
import type { PlanVisit, PlanWarning } from '../shared/schedule-changes.mjs';
import { claimColor, claimLabel, claimMatches, fixSticker, isExcluded, type ClaimColor, type ClaimFilter } from './lib/rfid-claim-view';
import './design/rfid-compare.css';

export type CompareFilter = 'all' | 'ok' | 'fixed' | 'edit' | 'miss' | 'auto' | 'reason';
/** 달력 칸의 관리자 방문 표시와 일정 없는 날 직접 입력. */
export type ManagerMark = { key: string; start: string; end: string; open: boolean; label: string };
export type DirectMark = { key: string; start: string; end: string };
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

// 청구 규칙 달의 칩. 색은 claimColor(빨강·주황·보라), 사유를 남기면 칩 아래에 사유가 붙는다.
const COLOR_TONE: Record<ClaimColor, string> = { red: 'miss', orange: 'orange', purple: 'purple' };
function ClaimColorChip({ entry, color, calendar }: { entry: ReviewCase; color: ClaimColor; calendar: boolean }) {
  const r = visitResult(entry), last = entry.history.at(-1);
  const progress = !r.progress ? '' : calendar ? <b className="rfid-cmp-prog" role="img" aria-label="처리 중" title="처리 중"/> : ' · 처리 중';
  const primary = claimLabel(entry, color, calendar);
  const extra = additionalLabels(entry, primary);
  const chipClass = extra.length ? 'rfid-cmp-chip rfid-cmp-multi' : 'rfid-cmp-chip';
  const why = !entry.open && last?.reason ? <small className="rfid-cmp-why">사유 · {reasonText(last)}{!calendar && last.note ? ' · ' + last.note : ''}</small> : null;
  return <>
    <span className={chipClass} data-tone={COLOR_TONE[color]}>{calendar && progress}{primary}{!calendar && progress}</span>
    {extra.map(label =>
      <span key={label} className={chipClass} data-tone={COLOR_TONE[color]}>{label}</span>)}
    {why}
  </>;
}

// 결과 칩. calendar=true면 달력 칸용 짧은 글.
export function ResultChip({ entry, calendar = false, claim = false }: { entry: ReviewCase; calendar?: boolean; claim?: boolean }) {
  const r = visitResult(entry);
  const progress = !r.progress ? '' : calendar ? <b className="rfid-cmp-prog" role="img" aria-label="처리 중" title="처리 중"/> : ' · 처리 중';
  if ((entry.item.plan as PlanVisit | null)?.cancelled) return <span className="rfid-cmp-chip" data-tone="cancel">취소됨</span>;
  if (r.kind === 'wait') return <span className="rfid-cmp-chip" data-tone="wait">예정</span>;
  if (claim && isExcluded(entry)) return <span className="rfid-cmp-chip" data-tone="cancel" title="하나로 확정에서 뺀 전송">확정 안 함</span>;
  const color = claim ? claimColor(entry) : null;
  if (color) return <ClaimColorChip entry={entry} color={color} calendar={calendar}/>;
  if (r.kind === 'dup') return <span className="rfid-cmp-chip" data-tone="ok"><i>✓</i>중복 전송</span>;
  if (r.resolved && r.kind !== 'ok' && r.kind !== 'fixed') return <span className="rfid-cmp-chip" data-tone="resolved"><i>✓</i>{claim ? '사유 기록됨' : '조치함'}</span>;
  const fixed = r.correctedAt ? <small className="rfid-cmp-fixed">{fixedText(r.correctedAt)}</small> : null;
  if (r.kind === 'fixed') return <span className="rfid-cmp-chip" data-tone="fixed" title="롱텀에서 전송수정된 건">{!calendar && <i>✎</i>}{calendar ? fixedText(r.correctedAt ?? '') : <>수정 전송 · {fixedText(r.correctedAt ?? '').slice(3)}</>}</span>;
  if (r.kind === 'ok') return <span className="rfid-cmp-chip" data-tone="ok"><i>✓</i>정상</span>;
  if (r.kind === 'edit') return r.check
    ? <span className="rfid-cmp-chip" data-tone="wait"><i>●</i>{calendar && progress}확인 필요{!calendar && progress}</span>
    : <span className="rfid-cmp-chip" data-tone="edit"><i>●</i>{calendar && progress}일정 수정{!calendar && progress}{fixed}</span>;
  const what = r.miss === 'end' ? '종료' : '태그';
  return <span className="rfid-cmp-chip" data-tone="miss"><i>●</i>{calendar && progress}{calendar ? `${what} 누락` : `미전송 · ${what}`}{!calendar && progress}</span>;
}

export const matchesFilter = (entry: ReviewCase, filter: CompareFilter, claim = false) => {
  if (filter === 'all') return true;
  if (claim && filter !== 'fixed' && filter !== 'edit') return claimMatches(entry, filter as ClaimFilter);
  return visitResult(entry).kind === filter;
};

const WARN_SHORT: Record<string, string> = { 'calendar-differs': '달력 다름', 'visit-missing': '방문 없음', 'applied-in-calendar': '달력 반영됨' };

// 변경된 방문: 원래 시간을 긋고 새 시간을, 취소는 "취소", 대체는 새 요원을 보인다.
function ChangedPlan({ entry }: { entry: ReviewCase }) {
  const p = entry.item.plan as PlanVisit | null, o = p?.original;
  if (!p || !o) return <span className="rfid-cmp-plan">{split(planText(entry))}</span>;
  const moved = o.start !== p.start || o.end !== p.end, swapped = !!o.worker && o.worker !== p.worker;
  return <>
    {(moved || p.cancelled) && <span className="rfid-cmp-plan rfid-cmp-old">{split(`${o.start}–${o.end}`)}</span>}
    <span className={`rfid-cmp-plan${moved || p.cancelled ? ' rfid-cmp-new' : ''}`}>{p.cancelled ? '취소' : split(planText(entry))}</span>
    {swapped && !p.cancelled && <span className="rfid-cmp-who">요원 {p.worker}</span>}
    <span className="rfid-cmp-mk">{p.cancelled ? '취소' : swapped ? '대체' : '시간'}</span>
  </>;
}

// 청구 규칙 달의 칸 색: 남은 일 중 가장 무거운 색(빨강 > 주황 > 보라). 남은 일이 없으면 사유를 남긴 방문의 색을 흰 바탕 + 띠로.
const RANK: Record<ClaimColor, number> = { red: 3, orange: 2, purple: 1 };
function claimCell(visits: ReviewCase[]) {
  const colored = visits.flatMap(v => { const c = claimColor(v); return c ? [{ v, c }] : []; });
  const top = (list: typeof colored) => list.reduce<(typeof colored)[number] | undefined>((a, b) => !a || RANK[b.c] > RANK[a.c] ? b : a, undefined);
  const open = top(colored.filter(x => x.v.open));
  const chosen = open ?? top(colored);
  const stickers = visits.map(fixSticker);
  return { chosen, done: !!chosen && !open, sticker: stickers.includes('need') ? 'need' as const : stickers.includes('done') ? 'done' as const : null };
}
const Sticker = ({ kind }: { kind: 'need' | 'done' | null }) => kind === 'need'
  ? <b className="rfid-cmp-stk" data-k="need" role="img" aria-label="롱텀에서 전송수정 필요" title="롱텀에서 전송수정 필요">!</b>
  : kind === 'done' ? <b className="rfid-cmp-stk" data-k="done" role="img" aria-label="롱텀에서 전송수정됨" title="롱텀에서 전송수정됨">✓</b> : null;

export default function RfidCompareCalendar({ month, cells, selected, onSelect, filter, changed, warnings, claim = false, managers, direct, children }: {
  month: string;
  cells: Map<string, DayCell>;
  selected: string;
  onSelect: (date: string) => void;
  filter: CompareFilter;
  changed?: Set<string>;
  warnings?: Map<string, PlanWarning[]>;
  claim?: boolean;
  managers?: Map<string, ManagerMark[]>;
  direct?: Map<string, DirectMark[]>;
  children?: ReactNode;
}) {
  const weeks = monthWeeks(month);
  return <div className={`rfid-cmp-calwrap ${selected && children ? '' : 'is-solo'}`}>
    <div className="rfid-cmp-cal" data-claim={claim || undefined}>
      <div className="rfid-cmp-legend"><span data-k="plan">계획</span><span data-k="sent">전송</span>
        {claim && <><i className="rfid-cmp-lg-c" data-c="red">미전송·계획 외</i><i className="rfid-cmp-lg-c" data-c="orange">종료미전송·전송수정</i><i className="rfid-cmp-lg-c" data-c="blue">관리자</i><i className="rfid-cmp-lg-c" data-c="purple">그 밖의 사유</i>
          <i className="rfid-cmp-lg-c rfid-cmp-lg-s"><b className="rfid-cmp-stk" data-k="need">!</b>롱텀 수정 필요</i><i className="rfid-cmp-lg-c rfid-cmp-lg-s"><b className="rfid-cmp-stk" data-k="done">✓</b>수정됨</i></>}
        {!!changed?.size && <><i className="rfid-cmp-lg-chg"><s>09:00–12:00</s> 원래</i><i className="rfid-cmp-lg-chg"><b>14:00–17:00</b> 지금(변경)</i><i className="rfid-cmp-lg-chg">판정은 지금 시간 기준</i></>}</div>
      <div className="rfid-cmp-week">{WEEKDAYS.map((w, i) => <div key={w} className="rfid-cmp-wd" data-day={i === 5 ? 'sat' : i === 6 ? 'sun' : undefined}>{w}</div>)}</div>
      {weeks.map((week, w) => <div className="rfid-cmp-week" key={w}>{week.map((date, i) => {
        if (!date) return <div key={i} className="rfid-cmp-cell is-blank" aria-hidden="true"/>;
        const n = Number(date.slice(-2));
        const cell = cells.get(date);
        const shown = cell && cell.visits.some(v => (!claim || !isExcluded(v)) && matchesFilter(v, filter, claim)) ? cell : undefined;
        const isChanged = !!changed?.has(date);
        const notes = warnings?.get(date) ?? [];
        const note = notes.length ? <small className="rfid-cmp-warn" title={notes.map(w => WARN_SHORT[w.kind]).join(', ')}>{WARN_SHORT[notes[0].kind]}</small> : null;
        const mv = managers?.get(date) ?? [], dc = direct?.get(date) ?? [];
        const mgLine = mv.map(v => <span key={v.key} className="rfid-cmp-mg">관<span className="rfid-cmp-mgt"> {claim ? `${v.start}–${v.end}` : v.start}</span></span>);
        const dcChips = dc.map(d => <span key={d.key} className="rfid-cmp-chip" data-tone={claim ? 'miss' : 'direct'}>직접 입력 {claim ? `${d.start}–${d.end}` : d.start}</span>);
        const mgChips = mv.filter(v => v.open).map(v => <span key={'o' + v.key} className="rfid-cmp-chip" data-tone="mgr">관리자 {v.label}</span>);
        // 계획 없는 날도 눌러서 방문 추가를 기록할 수 있다.
        if (!shown) {
          const noneTone = claim ? dc.length ? 'miss' : mv.some(v => v.open) ? 'mgr' : undefined : undefined;
          return <button type="button" key={date} className="rfid-cmp-cell is-none" data-date={date} data-tone={noneTone} data-done={claim && !!dc.length && noneTone === 'miss' || undefined} data-changed={isChanged || undefined} aria-pressed={selected === date} onClick={() => onSelect(selected === date ? '' : date)}>
            <span className="rfid-cmp-n">{n}</span>{isChanged && <span className="rfid-cmp-tag">변경</span>}{note}{mgLine}{dcChips}{mgChips}
          </button>;
        }
        // 하나로 확정에서 뺀 전송은 칸에 그리지 않는다: 확정한 방문으로 칸을 보인다(2026-12-31).
        const kept = claim ? shown.visits.filter(v => !isExcluded(v)) : shown.visits;
        const own = kept.filter(v => matchesFilter(v, filter, claim));
        const liveSent = claim ? kept.filter(v => v.item.actual).length : 0;
        const extra = kept.length - 1;
        const cc = claim ? claimCell(own) : undefined;
        const tone = cc?.chosen ? COLOR_TONE[cc.chosen.c] : claim && mv.some(v => v.open) ? 'mgr'
          : filter === 'all' ? shown.tone : filter === 'auto' ? 'fixed' : filter;
        const first = cc?.chosen?.v ?? own.find(v => { const r = visitResult(v); return tone === 'resolved' ? r.resolved : r.kind === tone && !r.resolved; }) ?? own[0];
        const input = claim && !first.item.actual ? first.history.at(-1)?.claim : undefined;
        return <button type="button" key={date} className="rfid-cmp-cell" data-date={date} data-tone={tone} data-done={cc?.done || undefined} data-changed={isChanged || undefined} aria-pressed={selected === date} onClick={() => onSelect(selected === date ? '' : date)}>
          <span className="rfid-cmp-n">{n}</span>
          {cc && <Sticker kind={cc.sticker}/>}
          {isChanged && <span className="rfid-cmp-tag">변경</span>}
          <ChangedPlan entry={first}/>
          {input ? <span className="rfid-cmp-input">{split(`${input.start}–${input.end}`)} <small>입력</small></span> : <span className="rfid-cmp-sent">{split(sentText(first, true))}</span>}
          {note}
          {mgLine}
          <ResultChip entry={first} calendar claim={claim}/>
          {dcChips}
          {mgChips}
          {liveSent >= 2 && kept.some(v => v.item.actual && !v.item.plan) && <span className="rfid-cmp-chip rfid-cmp-confirm-chip" data-tone="purple">전송 {liveSent}건 · 확정 필요</span>}
          {extra > 0 && <small className="rfid-cmp-extra">외 {extra}건</small>}
        </button>;
      })}</div>)}
    </div>
    {selected && children}
  </div>;
}
