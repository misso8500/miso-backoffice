const pad = (n: number) => String(n).padStart(2, '0');

/** 월요일 시작 주 배열. 날짜는 'YYYY-MM-DD', 앞뒤 빈 칸은 null. */
export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${y}-${pad(m)}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

const WEEKDAY_NAMES = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

/** 날짜 칸 읽기 이름: '12월 10일 목요일 · 임박'. */
export function dayLabel(date: string, toneLabel?: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const base = `${m}월 ${d}일 ${WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`;
  return toneLabel ? `${base} · ${toneLabel}` : base;
}
