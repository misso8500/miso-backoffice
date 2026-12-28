export function monthDays(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < '1000-01') throw Object.assign(new Error('월을 확인해 주세요.'), { status: 400 });
  const [year, number] = month.split('-').map(Number), last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
export function documentDraft(kind, month, profile, executions = []) {
  return { profile: { name: profile.name, organization: profile.organization, jobTitle: profile.jobTitle, startTime: profile.startTime, endTime: profile.endTime, hours: profile.hours }, rows: monthDays(month).map(date => ({ date, reviewed: false, kind: 'pending', start: '', end: '', hours: 0, leaveDays: 1, note: '', signature: '', morning: executions.filter(e => e.date === date && e.period === 'morning').map(e => e.content).join('\n'), afternoon: executions.filter(e => e.date === date && e.period === 'afternoon').map(e => e.content).join('\n'), unknown: executions.filter(e => e.date === date && e.period === 'unknown').map(e => e.content).join('\n'), morningNote: '', afternoonNote: '', other: '' })), imported: executions.map(e => `${e.id}:${e.version}`), kind };
}
export function appendExecutionCandidates(payload, executions) {
  const next = structuredClone(payload), imported = new Set(next.imported ?? []);
  // Changed/voided source records require review; never replace edited text automatically.
  const importedIds = new Set([...imported].map(key => key.split(':')[0]));
  for (const execution of executions) {
    if (importedIds.has(execution.id)) continue;
    const row = next.rows.find(row => row.date === execution.date); if (!row) continue;
    const key = execution.period === 'morning' ? 'morning' : execution.period === 'afternoon' ? 'afternoon' : 'unknown';
    row[key] = [row[key], execution.content].filter(Boolean).join('\n'); row.reviewed = false;
    imported.add(`${execution.id}:${execution.version}`); importedIds.add(execution.id);
  }
  next.imported = [...imported]; return next;
}
export function leaveTotals(granted, openingUsed, plans, attendanceRows = []) {
  const used = new Map(), reserved = new Map();
  for (const row of attendanceRows) if (row.kind === 'leave') used.set(row.date, Math.max(used.get(row.date) ?? 0, row.leaveDays));
  for (const plan of plans) for (const row of plan.dates) {
    const target = plan.status === 'used' ? used : plan.status === 'confirmed' ? reserved : null;
    if (target) target.set(row.date, Math.max(target.get(row.date) ?? 0, row.days));
  }
  const consumed = openingUsed + [...used.values()].reduce((sum, value) => sum + value, 0);
  const planned = [...reserved.entries()].reduce((sum, [date, value]) => sum + Math.max(0, value - (used.get(date) ?? 0)), 0);
  return { granted, used: consumed, remaining: granted - consumed, planned, available: granted - consumed - planned };
}

const weekend = date => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
// Attendance draft from the evidence, for days still marked 'pending' up to today:
// (or up to `through`, the month's last day, for a provisional sheet written ahead of time):
// confirmed leave → 연차, a home visit (RFID tag) → 출근 even on a weekend, other weekends → 휴무,
// other weekdays → 출근 with the default hours. Public holidays are left for the user to mark.
export function attendanceDraft(rows, { profile, visits = [], leaveDates = [], today, through = today }) {
  return rows.map(row => {
    if (row.kind !== 'pending' || row.date > through) return row;
    const leave = leaveDates.find(item => item.date === row.date);
    if (leave) return { ...row, kind: 'leave', start: '', end: '', hours: 0, leaveDays: leave.days, reviewed: false };
    if (weekend(row.date) && !visits.some(visit => visit.date === row.date)) return { ...row, kind: 'off', start: '', end: '', hours: 0, reviewed: false };
    return { ...row, kind: 'work', start: profile.startTime, end: profile.endTime, hours: profile.hours, reviewed: false };
  });
}
// Visits on a day that the attendance row does not cover: not a work day, or a tag outside the hours.
export function visitTagIssues(row, visits = []) {
  const issues = [];
  for (const visit of visits.filter(item => item.date === row.date)) {
    const halfDay = row.kind === 'leave' && row.leaveDays === 0.5 && row.start && row.end; // worked the other half
    if (!['work', 'other'].includes(row.kind) && !halfDay) issues.push(`${visit.recipient} 방문이 있는데 근태가 출근이 아닙니다.`);
    else if (visit.start && (row.start && visit.start < row.start || row.end && visit.end > row.end)) issues.push(`${visit.recipient} 태그 ${visit.start}–${visit.end}이 출퇴근 시간 밖입니다.`);
  }
  return issues;
}

// A clock time typed by hand: 9, 930, 0930, 9:30, 9시 30분 → HH:MM; '' stays empty, anything else is null.
// `after` is the start time when reading an end time, so 6 or 630 after 09:00 means the evening.
export function parseClock(value, after = '') {
  const typed = String(value ?? '').trim();
  if (!typed) return '';
  const match = /^(\d{1,2})(?:\s*[:.시]\s*(\d{1,2})?\s*분?)?$/.exec(typed) ?? /^(\d{1,2})(\d{2})$/.exec(typed);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (hour > 23 || minute > 59) return null;
  const text = () => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  if (after && !typed.startsWith('0') && hour < 12 && text() <= after) hour += 12;
  return text();
}
const clockMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
// 인정시간 from the clock times: the employee's usual break comes off any day over 4 hours.
export function workedHours(start, end, profile) {
  if (!start || !end || end <= start) return 0;
  if (start === profile.startTime && end === profile.endTime) return profile.hours;
  const span = clockMinutes(end) - clockMinutes(start), usual = clockMinutes(profile.endTime) - clockMinutes(profile.startTime);
  const rest = usual > 240 ? Math.max(0, usual - profile.hours * 60) : 60;
  return Math.round((span > 240 ? span - rest : span) / 60 * 100) / 100;
}
// Changing the 근태 of a day: 출근 brings the usual hours when none are written, days without work clear them.
export function attendanceKindPatch(row, kind, profile) {
  if (['off', 'absent', 'leave'].includes(kind)) return { kind, start: '', end: '', hours: 0 };
  if (kind === 'work' && !row.start && !row.end) return { kind, start: profile.startTime, end: profile.endTime, hours: profile.hours };
  return { kind };
}
// Typing a time: the day becomes 출근, an empty other side takes the usual time, and 인정시간 follows.
export function attendanceTimePatch(row, patch, profile) {
  let { start, end } = { ...row, ...patch };
  if (patch.start && !end && patch.start < profile.endTime) end = profile.endTime;
  if (patch.end && !start && patch.end > profile.startTime) start = profile.startTime;
  const kind = (patch.start || patch.end) && ['pending', 'off', 'absent'].includes(row.kind) ? 'work' : row.kind;
  return { kind, start, end, hours: workedHours(start, end, profile) };
}
