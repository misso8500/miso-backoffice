// Reads every 롱텀케어 "근무내역 조회" export in a folder and writes one worker's day-by-day attendance as JSON,
// the input of fill-attendance.py. Files are matched by their own 대상년월, not by file name, since a download
// can be misnamed (one "_202509" file held October).
//
//   node scripts/hwp-forms/longterm-attendance.mjs --dir <folder> --from 2024-10 --to 2026-11 --out tmp/forms/attendance.json
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import ExcelJS from 'exceljs';
import { longtermAttendance } from '../../shared/staff-imports.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const dir = option('--dir'), name = option('--worker', '황영상');
const from = option('--from'), to = option('--to'), out = option('--out', 'tmp/forms/attendance.json');

async function grid(file) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(readFileSync(file));
  const sheet = workbook.worksheets[0], rows = [];
  for (let line = 1; line <= sheet.rowCount; line++) {
    const row = sheet.getRow(line), cells = [];
    for (let column = 1; column <= sheet.columnCount; column++) cells.push(row.getCell(column).text);
    rows.push(cells);
  }
  return rows;
}

const byMonth = new Map();
for (const file of readdirSync(dir).filter(f => /^근무내역 조회.*\.xlsx$/.test(f)).sort()) {
  const rows = await grid(join(dir, file));
  const period = rows.find(r => r.includes('대상년월'))?.find(c => /^\d{6}$/.test(String(c).trim()));
  if (!period) continue;
  const month = `${period.slice(0, 4)}-${period.slice(4)}`;
  (byMonth.get(month) ?? byMonth.set(month, []).get(month)).push({ file, rows });
}
const months = [];
for (let [y, m] = from.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= to; m === 12 ? (y++, m = 1) : m++) {
  const month = `${y}-${String(m).padStart(2, '0')}`;
  const files = byMonth.get(month) ?? [];
  if (!files.length) { months.push({ month, missing: true }); console.log(month, '파일 없음'); continue; }
  const results = files.map(({ file, rows }) => ({ file, ...longtermAttendance(rows, { month, name }) }));
  const r = results[0];
  const same = results.every(x => JSON.stringify(x.days) === JSON.stringify(r.days));
  console.log(month, r.file, `rule=${r.breakRule} worked=${r.worked} sheet=${r.sheetWorked} leave=${r.sheetLeave}`, files.length > 1 ? (same ? '(중복 파일 동일)' : '(중복 파일 내용 다름!)') : '');
  months.push({ month, file: r.file, breakRule: r.breakRule, worked: r.worked, sheetWorked: r.sheetWorked, sheetLeave: r.sheetLeave, sheetTotal: r.sheetTotal, days: r.days });
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ worker: name, months }, null, 1));
