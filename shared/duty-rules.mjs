// Monthly duty (분장 업무) deadlines. Pure date rules, no I/O.
// No public-holiday data exists in shared/, so only Saturdays and Sundays are
// skipped unless the caller passes a `holidays` list ('YYYY-MM-DD').

const DAY = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => toIso(toMs(iso) + n * DAY);
export const daysBetween = (from, to) => Math.round((toMs(to) - toMs(from)) / DAY);

function isOff(iso, holidays) {
  const dow = new Date(toMs(iso)).getUTCDay();
  return dow === 0 || dow === 6 || holidays.includes(iso);
}

export function payday(month, holidays = []) {
  let day = `${month}-25`;
  while (isOff(day, holidays)) day = addDays(day, -1);
  return day;
}

function weekdaysBefore(iso, count, holidays) {
  let day = iso;
  for (let left = count; left > 0;) {
    day = addDays(day, -1);
    if (!isOff(day, holidays)) left -= 1;
  }
  return day;
}

function lastDay(month) {
  const [y, m] = month.split('-').map(Number);
  return toIso(Date.UTC(y, m, 0));
}

export function dutiesFor(month, { holidays = [], hires = [], staffEvents = [] } = {}) {
  const m = Number(month.slice(5, 7));
  const duties = [
    { id: 'payroll', title: '급여계산', due: weekdaysBefore(payday(month, holidays), 2, holidays), kind: 'monthly' },
    { id: 'visits', title: '수급자 방문', due: `${month}-15`, kind: 'monthly' },
    { id: 'insurance', title: '사회보험 가입확인', due: `${month}-22`, kind: 'monthly' },
    { id: 'copayDocs', title: '본인부담금 서류', due: lastDay(month), kind: 'monthly' },
  ];
  if (m === 6 || m === 12) duties.push({ id: 'monitoring', title: '급여 모니터링', due: `${month}-20`, kind: 'half' });
  if (m % 3 === 0) duties.push({ id: 'staffCounsel', title: '직원 정기 상담', due: lastDay(month), kind: 'quarter' });
  for (const hire of hires) {
    const due = addDays(hire.contractDate, 1);
    duties.push({ id: 'hireReport', title: '입사보고', due, kind: 'event', ref: hire.name });
    duties.push({ id: 'insurance', title: '사회보험 가입확인', due, kind: 'event', ref: hire.name });
  }
  // 입사·퇴사 신고 점검: 기한이 이 달에 드는 것만. 금액 계산은 하지 않는다.
  for (const e of staffEvents) {
    const items = e.kind === 'hire' ? [['insuranceAcq', '사회보험 취득 신고', 1]]
      : [['insuranceLoss', '사회보험 상실 신고', 1], ['severance', '퇴직금 확인', 14]];
    for (const [id, title, days] of items) {
      const due = addDays(e.date, days);
      if (due.slice(0, 7) === month) duties.push({ id, title, due, kind: 'event', ref: e.name });
    }
  }
  return duties;
}

export function dueTone(due, doneAt, today) {
  if (doneAt) return 'done';
  const left = daysBetween(today, due);
  if (left < 0) return 'late';
  return left <= 3 ? 'warn' : 'todo';
}

// Overdue (oldest first) → today → within 3 days → later by due → no due.
// Same due: mine first. Array.sort is stable, so other ties keep input order.
export function sortTodo(items, today) {
  const rank = (item) => {
    if (!item.due) return [4, ''];
    const left = daysBetween(today, item.due);
    return [left < 0 ? 0 : left === 0 ? 1 : left <= 3 ? 2 : 3, item.due];
  };
  return [...items].sort((a, b) => {
    const [ra, da] = rank(a);
    const [rb, db] = rank(b);
    if (ra !== rb) return ra - rb;
    if (da !== db) return da < db ? -1 : 1;
    return Number(b.mine) - Number(a.mine);
  });
}
