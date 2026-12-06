export const visitAssigneeIds = Object.freeze(['staff-park-jungyu','staff-hwang-youngsang']);
export function visitUrgency(month, today) {
  if(month<today.slice(0,7))return 'overdue';
  if(month>today.slice(0,7))return 'normal';
  const [year,number]=month.split('-').map(Number);
  const last=new Date(Date.UTC(year,number,0)).getUTCDate();
  return last-Number(today.slice(8))<=7?'warning':'normal';
}

// Applies a service-rounding save response to one visit row so the screen can update
// without waiting for the whole month to reload. Server-derived fields (plan/visit dates)
// are approximated here and replaced by the background month reload that follows.
export function applySavedRounding(row, saved) {
  if (!row || !saved || saved.recipientId !== row.recipientId) return row;
  const rounding = saved.rounding;
  const before = row.rounding ?? {};
  const visited = rounding.status === 'visited' && rounding.date;
  const visitedDates = visited
    ? [...new Set([...(row.visitedDates ?? []), rounding.date])].sort()
    : (row.visitedDates ?? []).filter(date => !(before.status === 'visited' && date === before.date));
  const plannedDates = rounding.plannedDate ? [rounding.plannedDate] : visited ? (row.plannedDates ?? []) : [];
  const task = saved.task ? { ...(row.task ?? {}), ...saved.task } : row.task;
  return { ...row, rounding, task, plannedDates, visitedDates };
}
