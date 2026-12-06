// Imports into the staff documents: the 롱텀케어 "근무내역 조회" export fills the attendance sheet, and a
// month of chat-based journal draft (scripts/talk-journal) fills the 업무수행일지. Both work on plain values,
// so they run in the browser after exceljs has read the file and in node tests alike.

const minutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));
const clock = hhmm => `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`;
// 롱텀케어 counts a day as its span minus the part that falls in the 12:00–13:00 lunch hour; this matches
// the 총계 it prints for every worker in the sample months.
export function recognizedHours(start, end) {
  const from = minutes(start), to = minutes(end);
  const lunch = Math.max(0, Math.min(to, 13 * 60) - Math.max(from, 12 * 60));
  return Math.max(0, to - from - lunch) / 60;
}
const hoursText = text => { const match = /(\d+)시간\s*(\d+)분/.exec(text ?? ''); return match ? Number(match[1]) + Number(match[2]) / 60 : null; };
const importError = message => Object.assign(new Error(message), { status: 400 });

/**
 * grid: the sheet as rows of cell text (merged cells repeat their value, as exceljs reads them).
 * Returns one entry per day of the month for the named worker, plus the sheet's own totals to compare.
 */
export function longtermAttendance(grid, { month, name }) {
  const text = value => String(value ?? '').trim();
  const flat = grid.map(row => (row ?? []).map(text));
  const periodRow = flat.find(row => row.includes('대상년월'));
  const period = periodRow?.find(cell => /^\d{6}$/.test(cell));
  if (!period) throw importError('롱텀케어 근무내역 조회 파일이 아닙니다. 대상년월을 찾지 못했습니다.');
  if (`${period.slice(0, 4)}-${period.slice(4)}` !== month) throw importError(`이 파일은 ${period.slice(0, 4)}년 ${Number(period.slice(4))}월 근무내역입니다. 작성 월(${month})과 같은 달 파일을 선택해 주세요.`);
  const headers = flat.filter(row => row[0] === 'NO' && row.includes('성명'));
  const header = headers.at(-1);
  if (!header) throw importError('근무내역 표의 머리글을 찾지 못했습니다.');
  const nameAt = header.indexOf('성명'), totalAt = header.indexOf('총계'), dayStart = header.indexOf('근무동') + 1;
  const workAt = header.indexOf('주간'), leaveAt = header.indexOf('휴가');
  // Day columns: merged pairs repeat the same day number, so a new column starts where the number changes.
  const dayColumns = [];
  for (let column = dayStart; column < header.length; column++) {
    if (/^\d{1,2}$/.test(header[column]) && header[column] !== header[column - 1]) dayColumns.push([Number(header[column]), column]);
  }
  const person = flat.find(row => row[nameAt] === name);
  if (!person) throw importError(`근무내역에서 ${name} 님을 찾지 못했습니다. 기본정보의 서류 성명과 롱텀케어 성명이 같은지 확인해 주세요.`);
  const [year, monthNumber] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const days = [];
  for (const [day, column] of dayColumns) {
    if (day > last) continue;
    const date = `${month}-${String(day).padStart(2, '0')}`, cell = person[column] ?? '';
    const times = /^(\d{4})\s+(\d{4})$/.exec(cell);
    if (times) days.push({ date, kind: 'work', start: clock(times[1]), end: clock(times[2]), hours: recognizedHours(times[1], times[2]), leaveDays: 1, note: '' });
    else if (cell.includes('연차')) days.push({ date, kind: 'leave', start: '', end: '', hours: 0, leaveDays: /반차|0\.5/.test(cell) ? 0.5 : 1, note: '' });
    else if (cell) days.push({ date, kind: 'other', start: '', end: '', hours: 0, leaveDays: 1, note: cell.replace(/\s+/g, ' ') });
    else days.push({ date, kind: 'off', start: '', end: '', hours: 0, leaveDays: 1, note: '' });
  }
  const worked = days.reduce((sum, day) => sum + day.hours, 0);
  return { days, worked, sheetWorked: hoursText(person[workAt]), sheetLeave: hoursText(person[leaveAt]), sheetTotal: hoursText(person[totalAt]) };
}

/** Attendance rows with the 롱텀케어 days applied; every imported day replaces what was there. */
export function applyLongtermAttendance(rows, days) {
  const byDate = new Map(days.map(day => [day.date, day]));
  return rows.map(row => {
    const day = byDate.get(row.date);
    return day ? { ...row, kind: day.kind, start: day.start, end: day.end, hours: day.hours, leaveDays: day.leaveDays, note: day.note || row.note, reviewed: false } : row;
  });
}

/**
 * A chat-based journal draft: { kind: 'talk-journal', worker, month, days: [{ date, morning: [], afternoon: [], other: [] }] }.
 * Items join with ", " like the hand-written journals. Fields that already hold text are left alone, so the
 * import never overwrites what someone wrote; the count of skipped days tells the user.
 */
export function readTalkJournal(value, { month }) {
  if (!value || value.kind !== 'talk-journal' || !Array.isArray(value.days)) throw importError('카톡 업무일지 초안 파일이 아닙니다.');
  if (value.month !== month) throw importError(`이 초안은 ${value.month} 것입니다. 작성 월(${month})과 같은 달 초안을 선택해 주세요.`);
  const list = items => Array.isArray(items) ? items.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()) : [];
  return { worker: String(value.worker ?? ''), days: value.days.filter(day => typeof day?.date === 'string' && day.date.startsWith(month))
    .map(day => ({ date: day.date, morning: list(day.morning), afternoon: list(day.afternoon), other: list(day.other) })) };
}
export function applyTalkJournal(rows, days) {
  const byDate = new Map(days.map(day => [day.date, day]));
  let filled = 0, kept = 0;
  const next = rows.map(row => {
    const day = byDate.get(row.date);
    if (!day) return row;
    const patch = {};
    for (const key of ['morning', 'afternoon', 'other']) {
      if (!day[key].length) continue;
      if (row[key].trim()) { kept++; continue; }
      patch[key] = day[key].join(', ');
    }
    if (!Object.keys(patch).length) return row;
    filled++;
    return { ...row, ...patch, reviewed: false };
  });
  return { rows: next, filled, kept };
}
