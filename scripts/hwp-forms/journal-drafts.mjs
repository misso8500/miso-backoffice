// Writes month drafts of the daily 업무일지 (tmp/talk-work/journal-YYYY-MM.json): the input of fill-daily-journal.py
// and of the app's "카톡 초안 불러오기". Every 롱텀케어 work day gets the routine the center set:
//   every day        RFID 체크
//   1–10일 (초순)    근로자 근무시간 계산, 급여대장 작성 및 산출
//   11–20일 (중순)   근로자 급여명세서 작성, 급여 이의 신청 확인
//   21일– (하순)     본인부담금 내역 확인, 본인부담금 수납대장·명세서 작성, 청구 밑작업
// The first item goes in the morning with RFID 체크, the rest in the afternoon with the day's 특이 업무
// (special-notes.mjs: 수급자 댁 방문, 수급자 방문 계획, 병원 동행, …; no recipient names). A day that ends by 13:00
// is all morning, one that starts at 12:00 or later all afternoon. 연차 days have no entry.
//
//   node scripts/hwp-forms/journal-drafts.mjs --attendance tmp/forms/attendance.json --notes tmp/forms/notes.json \
//     --out-dir tmp/talk-work
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const attendance = read(option('--attendance', 'tmp/forms/attendance.json'));
const notes = read(option('--notes', 'tmp/forms/notes.json'));
const outDir = option('--out-dir', 'tmp/talk-work');

const ROUTINE = [
  [10, ['근로자 근무시간 계산'], ['급여대장 작성 및 산출']],
  [20, ['근로자 급여명세서 작성'], ['급여 이의 신청 확인']],
  [31, ['본인부담금 내역 확인'], ['본인부담금 수납대장·명세서 작성', '청구 밑작업']],
];
const toMinutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

mkdirSync(outDir, { recursive: true });
for (const month of attendance.months) {
  if (month.missing) continue;
  const days = month.days.filter(d => d.kind === 'work').map(d => {
    const [, am, pm] = ROUTINE.find(([last]) => Number(d.date.slice(-2)) <= last);
    const morning = ['RFID 체크', ...am], afternoon = [...pm, ...(notes[d.date] ? [notes[d.date]] : [])];
    if (toMinutes(d.end) <= 13 * 60) return { date: d.date, morning: [...morning, ...afternoon], afternoon: [], other: [] };
    if (toMinutes(d.start) >= 12 * 60) return { date: d.date, morning: [], afternoon: [...morning, ...afternoon], other: [] };
    return { date: d.date, morning, afternoon, other: [] };
  });
  const file = join(outDir, `journal-${month.month}.json`);
  writeFileSync(file, JSON.stringify({ kind: 'talk-journal', worker: attendance.worker, month: month.month, days }, null, 1));
}
console.log(attendance.months.filter(m => !m.missing).length, '개월 초안 →', outDir);
