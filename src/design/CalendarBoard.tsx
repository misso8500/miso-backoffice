import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import './design.css';
import { dayLabel, monthWeeks } from './calendar';
import { StatusChip } from './StatusChip';
import { statusMeta, type StatusTone } from './status';

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];

export function CalendarBoard({ month, day, selected = [], onSelect }: {
  month: string;
  day: (date: string) => { text?: string; tone?: StatusTone } | null;
  selected?: string[];
  onSelect: (dates: string[]) => void;
}) {
  const weeks = monthWeeks(month);
  const all = weeks.flat().filter((d): d is string => !!d);
  const anchor = useRef<string | null>(null);
  const last = useRef<string | null>(null); // 끌기 중 마지막으로 처리한 칸
  const [dragging, setDragging] = useState(false);

  const range = (a: string, b: string) => {
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    return all.filter(d => d >= lo && d <= hi);
  };

  const down = (e: PointerEvent<HTMLButtonElement>, date: string) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (e.shiftKey) {
      onSelect(range(anchor.current ?? selected[0] ?? date, date));
      return;
    }
    anchor.current = date;
    last.current = date;
    setDragging(true);
    onSelect([date]);
  };
  const enter = (date: string) => {
    if (dragging && anchor.current && date !== last.current) { last.current = date; onSelect(range(anchor.current, date)); }
  };
  // 터치 끌기: pointerenter가 오지 않으므로 손가락 아래의 칸을 직접 찾는다.
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging || !anchor.current) return;
    const date = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-date]')?.dataset.date;
    if (date && date !== last.current) { last.current = date; onSelect(range(anchor.current, date)); }
  };
  const click = (e: MouseEvent<HTMLButtonElement>, date: string) => {
    if (e.detail === 0) { anchor.current = date; onSelect([date]); } // 키보드 활성화
  };
  // Shift+Enter / Shift+Space: 마지막으로 고른 날부터 이 날까지 범위로 늘린다.
  const key = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    if (!e.shiftKey || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onSelect(range(anchor.current ?? selected[selected.length - 1] ?? date, date));
  };

  return (
    <div className="ds-cal" role="group" aria-label={`${month} 달력`} onPointerMove={move} onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)} onPointerLeave={() => setDragging(false)}>
      <div className="ds-cal-row ds-cal-head" aria-hidden="true">
        {WEEKDAYS.map(w => <span key={w} className="ds-cal-weekday">{w}</span>)}
      </div>
      {weeks.map((week, i) => (
        <div className="ds-cal-row" key={i}>
          {week.map((date, j) => {
            if (!date) return <span key={j} className="ds-cal-blank" />;
            const v = day(date);
            const on = selected.includes(date);
            return (
              <button
                key={date}
                type="button"
                className="ds-cal-day"
                data-date={date}
                aria-pressed={on}
                aria-label={dayLabel(date, v ? v.text ?? (v.tone ? statusMeta(v.tone).defaultLabel : '') : undefined)}
                onPointerDown={e => down(e, date)}
                onPointerEnter={() => enter(date)}
                onClick={e => click(e, date)}
                onKeyDown={e => key(e, date)}
              >
                <span className="ds-cal-num">{Number(date.slice(8))}</span>
                {v && (v.tone ? <StatusChip tone={v.tone} label={v.text} /> : <span className="ds-cal-text">{v.text}</span>)}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
