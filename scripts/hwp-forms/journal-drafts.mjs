// Writes month drafts of the daily 업무수행일지 for the app's "카톡 초안 불러오기" (tmp/talk-work/journal-YYYY-MM.json)
// from the routine the center set, on every 롱텀케어 work day:
//   every day        RFID 체크
//   1–10일 (초순)    근로자 근무시간 계산, 급여대장 작성 및 산출
//   11–20일 (중순)   근로자 급여명세서 작성, 급여 이의 신청 확인
//   21일– (하순)     본인부담금 내역 확인, 본인부담금 수납대장·명세서 작성, 청구 밑작업
// plus that day's 특이 업무 (special-notes.mjs) and, from the 사회복지사 months, 수급자 댁 방문 with the names
// visited (visits.mjs). A 사무원 worked mornings only, so a 사무원 day has no afternoon entry.
//
//   node scripts/hwp-forms/journal-drafts.mjs --attendance tmp/forms/attendance.json --notes tmp/forms/notes.json \
//     --visits tmp/forms/visits.json --social-from 2026-01 --out-dir tmp/talk-work
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const attendance = read(option('--attendance', 'tmp/forms/attendance.json'));
const notes = read(option('--notes', 'tmp/forms/notes.json'));
const visits = option('--visits') ? read(option('--visits')).visits : [];
const socialFrom = option('--social-from', '2026-01'), outDir = option('--out-dir', 'tmp/talk-work');

const ROUTINE = [
  [10, ['근로자 근무시간 계산', '급여대장 작성 및 산출']],
  [20, ['근로자 급여명세서 작성', '급여 이의 신청 확인']],
  [31, ['본인부담금 내역 확인', '본인부담금 수납대장·명세서 작성', '청구 밑작업']],
];
const visitedBy = {};
for (const v of visits) (visitedBy[v.date] ??= []).push(v.name);

mkdirSync(outDir, { recursive: true });
for (const month of attendance.months) {
  if (month.missing) continue;
  const social = month.month >= socialFrom;
  const days = month.days.filter(d => d.kind === 'work').map(d => {
    const routine = ROUTINE.find(([last]) => Number(d.date.slice(-2)) <= last)[1];
    const note = notes[d.date];
    const special = note && note !== '수급자 댁 방문' ? [note] : [];
    const visit = social && visitedBy[d.date] ? [`수급자 댁 방문(${visitedBy[d.date].join(', ')})`] : [];
    return social
      ? { date: d.date, morning: ['RFID 체크', ...routine], afternoon: [...visit, ...special], other: [] }
      : { date: d.date, morning: ['RFID 체크', ...routine, ...special], afternoon: [], other: [] };
  });
  const file = join(outDir, `journal-${month.month}.json`);
  writeFileSync(file, JSON.stringify({ kind: 'talk-journal', worker: attendance.worker, month: month.month, days }, null, 1));
}
console.log(attendance.months.filter(m => !m.missing).length, '개월 초안 →', outDir);
