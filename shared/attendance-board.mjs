import { visitTagIssues } from './staff-records.mjs';

const toMin = time => { const [h, m] = String(time).split(':').map(Number); return h * 60 + m; };
const toTime = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const floorHalf = value => Math.floor(value * 2 + 1e-9) / 2;
// No rest rule is invented: hours scale with the share of the profile span that was worked.
const scaledHours = (profile, startMin, endMin) => {
  const span = toMin(profile.endTime) - toMin(profile.startTime);
  return span > 0 ? floorHalf(profile.hours * (endMin - startMin) / span) : profile.hours;
};

export function applyPreset(row, preset, profile) {
  const base = { ...row, reviewed: false };
  const start = toMin(profile.startTime), end = toMin(profile.endTime), half = Math.round((end - start) / 2);
  if (preset === 'full') return { ...base, kind: 'work', start: profile.startTime, end: profile.endTime, hours: profile.hours, leaveDays: 1 };
  // A half day is stored as leave with 0.5 days: kind 'leave', leaveDays 0.5, the worked times kept.
  if (preset === 'amHalf') return { ...base, kind: 'leave', start: toTime(start + half), end: profile.endTime, hours: floorHalf(profile.hours / 2), leaveDays: 0.5 };
  if (preset === 'pmHalf') return { ...base, kind: 'leave', start: profile.startTime, end: toTime(end - half), hours: floorHalf(profile.hours / 2), leaveDays: 0.5 };
  if (preset === 'leave') return { ...base, kind: 'leave', start: '', end: '', hours: 0, leaveDays: 1 };
  if (preset === 'off') return { ...base, kind: 'off', start: '', end: '', hours: 0, leaveDays: 1 };
  if (preset && typeof preset === 'object' && preset.custom) {
    const { start: s, end: e } = preset.custom;
    if (!s || !e || toMin(s) >= toMin(e)) throw new Error('시작 시각이 종료 시각보다 빨라야 합니다.');
    return { ...base, kind: 'work', start: s, end: e, hours: scaledHours(profile, toMin(s), toMin(e)), leaveDays: 1 };
  }
  throw new Error('알 수 없는 프리셋입니다.');
}

export function applyPresetToDates(rows, dates, preset, { profile, today, leaveDates = [] }) {
  const targets = new Set(dates), skipped = [];
  const next = rows.map(row => {
    if (!targets.has(row.date)) return row;
    if (preset !== 'off' && row.date > today) { skipped.push({ date: row.date, reason: 'future' }); return row; }
    if (preset !== 'leave' && leaveDates.some(item => item.date === row.date)) { skipped.push({ date: row.date, reason: 'plannedLeave' }); return row; }
    return applyPreset(row, preset, profile);
  });
  return { rows: next, skipped };
}

export function monthSummary(rows, visits = []) {
  const sum = { workHours: 0, workDays: 0, leaveDays: 0, offDays: 0, pending: 0, issues: 0 };
  for (const row of rows) {
    if (row.kind === 'work') { sum.workDays += 1; sum.workHours += row.hours; } // leaveDays 1 is only the stored default on work days
    else if (row.kind === 'leave') { sum.leaveDays += row.leaveDays; if (row.hours > 0) { sum.workDays += 1; sum.workHours += row.hours; } } // a half day also worked
    else if (row.kind === 'off') sum.offDays += 1;
    else if (row.kind === 'pending') sum.pending += 1;
    if (visitTagIssues(row, visits).length) sum.issues += 1;
  }
  return sum;
}

export function dayEvidence(date, { visits = [], executions = [] }) {
  const dayVisits = visits.filter(visit => visit.date === date);
  return {
    visits: dayVisits,
    executions: executions.filter(item => item.date === date).map(item => ({ ...item, fromMemo: Boolean(item.stamped ?? item.fromMemo) })),
    openTag: dayVisits.some(visit => visit.start && !visit.end),
  };
}

export function fitToVisits(row, visits, profile) {
  if (row.kind !== 'work' && !(row.kind === 'leave' && row.leaveDays === 0.5 && row.start && row.end)) return null;
  const evidence = dayEvidence(row.date, { visits });
  if (!evidence.visits.length || evidence.openTag) return null;
  const tagged = evidence.visits.filter(visit => visit.start && visit.end);
  if (!tagged.length) return null;
  const start = Math.min(...tagged.map(visit => toMin(visit.start)), row.start ? toMin(row.start) : Infinity);
  const end = Math.max(...tagged.map(visit => toMin(visit.end)), row.end ? toMin(row.end) : -Infinity);
  return { ...row, reviewed: false, start: toTime(start), end: toTime(end), hours: scaledHours(profile, start, end) };
}

export function journalLine(date, evidence) {
  const morning = [], afternoon = [];
  const add = (list, text) => { if (text && !list.includes(text)) list.push(text); };
  for (const item of evidence.executions.filter(item => item.date === date)) add(item.period === 'afternoon' ? afternoon : morning, item.content);
  // A visit without a start time cannot be placed in the afternoon, so it goes to the morning.
  for (const visit of evidence.visits.filter(visit => visit.date === date)) add(visit.start && visit.start >= '12:00' ? afternoon : morning, `${visit.recipient} 라운딩`);
  return { morning: morning.join(', '), afternoon: afternoon.join(', ') };
}
