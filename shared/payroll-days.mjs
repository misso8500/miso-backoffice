// 요양보호사 × 날짜 근로시간 조정. 저장 위치: payroll_months.payload.dayAdjust[rowId][date] = { hours, reason, by, at }.
// hours는 그날 지급 시간이다. 조정이 있는 행의 월 시간은 날짜별 합이고, 조정이 없는 행은 월 직접 입력 그대로다.

const round = value => Math.round(value * 100) / 100;
const entries = (dayAdjust, rowId) => Object.entries(dayAdjust?.[rowId] ?? {});

/** 조정이 있는 날의 지급 시간 합. 조정이 없으면 0. */
export function dayTotals(dayAdjust, rowId) {
  return round(entries(dayAdjust, rowId).reduce((total, [, entry]) => total + (Number(entry?.hours) || 0), 0));
}

/**
 * 조정이 있는 행의 hours를 날짜별 합으로 다시 계산한다. 조정이 없는 행은 그대로 둔다.
 * base(rowId → 날짜 → 전송 시간)가 있으면 조정하지 않은 날은 전송 시간을 지급 시간으로 센다.
 */
export function applyDayAdjust(rows, dayAdjust, base = {}) {
  return rows.map(row => {
    const adjusted = dayAdjust?.[row.id] ?? {};
    if (!Object.keys(adjusted).length) return row;
    const dates = new Set([...Object.keys(adjusted), ...Object.keys(base[row.id] ?? {})]);
    let total = 0;
    for (const date of dates) total += adjusted[date] ? Number(adjusted[date].hours) || 0 : Number(base[row.id]?.[date]) || 0;
    return { ...row, hours: round(total) };
  });
}

/** 전송 근거(rowId → 날짜 → 방문 목록)에서 그날의 전송 분과 방문 목록. */
export function dayEvidence(evidence, rowId, date) {
  const visits = evidence?.[rowId]?.[date] ?? [];
  return { transferMinutes: visits.reduce((total, visit) => total + (visit.minutes ?? 0), 0), visits };
}

/** 전송 시간(시간)과 지급 시간(시간, 없으면 null)을 비교한 칸의 tone. 둘 다 없으면 null. */
export function adjustTone(transfer, paid) {
  if (paid == null) return transfer > 0 ? 'done' : null;
  return Math.abs(transfer - paid) < 1e-9 ? 'done' : 'warn';
}
