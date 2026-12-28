import type { ScheduleEntry } from '../../shared/service-calendar.mjs';

// 달력판 칸 글자: 방문 하나면 "08:00–09:00", 여러 건이면 "2건".
export function scheduleDays(entries: ScheduleEntry[]): Map<string, string> {
  const byDate = new Map<string, ScheduleEntry[]>();
  for (const x of entries) (byDate.get(x.date) ?? byDate.set(x.date, []).get(x.date)!).push(x);
  return new Map([...byDate].map(([d, list]) => [d, list.length === 1 ? `${list[0].start}–${list[0].end}` : `${list.length}건`]));
}
