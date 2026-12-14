const seoulDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const noon = value => Date.parse(value + 'T12:00:00Z');

export function seoulToday(now = new Date()) {
  return seoulDate.format(now);
}

export function daysUntil(dueDate, today) {
  return Math.round((noon(dueDate) - noon(today)) / 86400000);
}

// 시행일(effective)은 지나도 '마감 지남'이 아니다. 날짜가 지나면 중립(later)으로 둔다.
export function deadlineBucket(dueDate, today, kind = 'deadline') {
  const days = daysUntil(dueDate, today);
  if (days < 0) return kind === 'effective' ? 'later' : 'overdue';
  if (days === 0) return 'today';
  if (days <= 3) return 'd3';
  if (days <= 7) return 'd7';
  return 'later';
}

export function deadlineLabel(dueDate, today, kind = 'deadline') {
  const [, month, day] = dueDate.split('-').map(Number);
  const md = `${month}/${day}`;
  if (kind === 'effective') return `시행 ${md}`;
  const days = daysUntil(dueDate, today);
  if (days < 0) return '마감 지남';
  if (days === 0) return '오늘 마감';
  return `마감 ${md} (D-${days})`;
}
