import ExcelJS from 'exceljs';
import { workError } from './work-tasks.mjs';

// 지난 급여 가져오기: 센터 급여대장 모음 xlsx를 송금 금액 그대로 LedgerLine으로 읽는다.
// 계산하지 않는다. 값은 셀의 캐시된 결과(cell.result ?? cell.value)를 그대로 쓴다.

const MONTH_SHEET = /^(\d{4})년\s*(\d{1,2})월$/;
const CORRECTION_SHEET = /^(\d{4})년\s*급여\s*착오분$/;
const compact = value => String(value ?? '').replace(/\s/g, '');

function raw(cell) {
  const v = cell?.value;
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) return v.result ?? null;
    if (v.richText) return v.richText.map(t => t.text).join('');
    if ('text' in v) return v.text;
    if ('error' in v) return null;
  }
  return v;
}
const text = cell => {
  const v = raw(cell);
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};
const number = cell => {
  const v = raw(cell);
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,\s원]/g, '');
  if (!s || s === '-') return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
};

// 머리글 이름(공백 제거, 숫자·%가 든 괄호 제거) → 줄 필드. 앞부분 일치도 허용한다.
const HEADER_NAMES = [
  ['번호', 'no'], ['귀속', 'no'], ['성명', 'name'], ['주민번호', 'birth'], ['주민등록번호', 'birth'], ['생년월일', 'birth'],
  ['구분', 'care'], ['근무시간', 'hours'], ['기본급', 'items.base'], ['서비스수급자', 'recipients'], ['계약시급', 'wage'],
  ['휴일수당', 'items.holiday'], ['장기근속장려금', 'items.longevity'], ['연차수당', 'items.annualLeave'],
  ['중증수급자가산', 'items.severe'], ['비과세급여등', 'items.meal'], ['비과세차량수당', 'items.vehicle'],
  ['비과세식대', 'items.meal'], ['비과세기타수당', 'items.otherNonTaxable'], ['근로자의날수당', 'items.laborDay'],
  ['요양보호사보수교육', 'items.education'], ['지급총액', 'gross'], ['비과세제외', 'taxable'],
  ['갑근세', 'deductions.incomeTax'], ['주민세', 'deductions.localTax'], ['국민연금', 'deductions.pension'],
  ['건강보험', 'deductions.health'], ['장기요양', 'deductions.care'], ['고용보험', 'deductions.employment'],
  ['공제액', 'deductionTotal'], ['본인부담금', 'copay'], ['실지급액', 'net'], ['퇴직금', 'severance'], ['차액지급', 'paid'],
  ['고용(회사)', 'employer.employment'], ['산재(회사)', 'employer.accident']
];
const headerName = value => compact(value).replace(/\([^)]*[\d%][^)]*\)/g, '');
function field(label) {
  const name = headerName(label);
  if (!name) return null;
  const exact = HEADER_NAMES.find(([n]) => n === name);
  if (exact) return exact[1];
  const prefix = HEADER_NAMES.filter(([n]) => name.startsWith(n)).sort((a, b) => b[0].length - a[0].length)[0];
  return prefix?.[1] ?? null;
}

// '성명' 머리글이 있는 첫 행부터 세 행을 머리글로 본다(급여대장은 7~9행).
function readHeaders(sheet) {
  let top = 0;
  for (let r = 1; r <= Math.min(20, sheet.rowCount) && !top; r++) {
    for (let c = 1; c <= Math.min(60, sheet.columnCount); c++) if (headerName(text(sheet.getCell(r, c))) === '성명') { top = r; break; }
  }
  if (!top) return null;
  // 급여대장 배치(7~9행 머리글)에서 '성명'이 8·9행에만 적혀 있어도 7행부터 머리글로 본다.
  if (top >= 7 && top <= 9) top = 7;
  const columns = {};
  for (let c = 1; c <= Math.min(100, sheet.columnCount); c++) {
    const [group, item, sub] = [0, 1, 2].map(i => text(sheet.getCell(top + i, c)));
    if (headerName(item) === '주휴수당' || headerName(group) === '주휴수당') {
      const s = compact(sub);
      if (s.startsWith('시간')) columns['items.weeklyHolidayHours'] ??= c;
      else if (s.startsWith('금액')) columns['items.weeklyHoliday'] ??= c;
      continue;
    }
    const key = [item, group, sub].map(field).find(Boolean);
    if (key) columns[key] ??= c;
  }
  return { columns, start: top + 3 };
}

// 생년월일: Date, 'YYYY-MM-DD'·'YYYY.MM.DD', 'YYMMDD-NNNNNNN'(뒤는 가려져도 됨), 'YYMMDD', 숫자 660705, 엑셀 날짜 일련번호.
function birthOf(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value === 'number' && Number.isFinite(value)) {
    const padded = String(Math.trunc(value)).padStart(6, '0');
    const fromDigits = Number.isInteger(value) && value < 1000000 ? digitsBirth(padded) : '';
    if (fromDigits) return fromDigits;
    // 날짜 서식이 없는 엑셀 일련번호(1900 날짜 체계)
    if (value > 0 && value < 60000) return new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10);
    return '';
  }
  const s = String(value ?? '').trim();
  const full = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(s);
  if (full) return valid(+full[1], +full[2], +full[3]);
  return digitsBirth(s.replace(/[^\d*]/g, ''));
}
function digitsBirth(digits) {
  const m = /^(\d{2})(\d{2})(\d{2})(\d)?/.exec(digits);
  if (!m) return '';
  const yy = +m[1], g = m[4];
  const nowYY = new Date().getFullYear() % 100;
  const century = g ? ({ 1: 1900, 2: 1900, 5: 1900, 6: 1900, 3: 2000, 4: 2000, 7: 2000, 8: 2000, 9: 1800, 0: 1800 })[g] : (yy > nowYY ? 1900 : 2000);
  return valid(century + yy, +m[2], +m[3]);
}
function valid(y, mo, d) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : '';
}
export const payrollWorkerKey = (name, birth) => JSON.stringify([String(name).normalize('NFC').replace(/\s/g, ''), birth]);

const ITEM_KEYS = ['base', 'weeklyHoliday', 'weeklyHolidayHours', 'annualLeave', 'holiday', 'laborDay', 'longevity', 'severe', 'education', 'vehicle', 'meal', 'otherNonTaxable'];
const PAY_KEYS = ITEM_KEYS.filter(k => k !== 'weeklyHolidayHours');
const DEDUCTION_KEYS = ['incomeTax', 'localTax', 'pension', 'health', 'care', 'employment'];
// 한 사람의 여러 행에서 합산하는 칸(공제·실지급처럼 첫 행에만 있는 칸도 합산하면 그 값 그대로다)
const SUM_FIELDS = ['hours', ...ITEM_KEYS.map(k => `items.${k}`), 'gross', 'taxable', ...DEDUCTION_KEYS.map(k => `deductions.${k}`),
  'deductionTotal', 'copay', 'net', 'severance', 'paid', 'employer.employment', 'employer.accident'];
const round = n => Math.round(n * 1000) / 1000;
const won = n => n === null || n === undefined ? '-' : Number(n).toLocaleString('ko-KR');

// 시트의 데이터 행을 사람 단위 묶음으로 읽는다.
// - A열 '계'(합계·총계·소계) 행에서 표가 끝난다. 그 행의 지급총액·실지급액이 시트 합계이고, 아래 행(직종별 소계 등)은 모두 무시한다.
// - A열이 번호가 아닌 글자이거나, 구분(D) 또는 성명 칸이 'N 명'인 행은 무시하고 이름을 이어 쓰지 않는다.
// - A열이 비었거나 병합 아래 칸이고 성명도 비었거나 병합 아래 칸인 행만 바로 위 근로자에 이어 붙인다.
const END_MARK = /^(계|합계|총계|소계)$/;
const COUNT_MARK = /^(총)?\d+명$/;
function readGroups(sheet, columns, start, warnings) {
  const groups = [];
  let totals = null, current = null;
  const cell = (r, key) => columns[key] ? sheet.getCell(r, columns[key]) : null;
  // 병합 범위의 아래 칸: 값은 위 칸(master) 것이 보이므로 금액은 master 행에서만 읽는다.
  const slave = c => Boolean(c && c.isMerged && c.master && c.master.address !== c.address);
  for (let r = start; r <= sheet.rowCount; r++) {
    const nameCell = cell(r, 'name'), noCell = sheet.getCell(r, columns.no ?? 1);
    const name = nameCell ? text(nameCell).replace(/\s+/g, ' ') : '';
    const no = compact(text(noCell)), nameMark = compact(name), careMark = compact(text(cell(r, 'care')));
    const values = {};
    let hasValue = false;
    const readValues = () => {
      for (const key of SUM_FIELDS) {
        const c = cell(r, key);
        if (!c || slave(c)) continue;
        const n = number(c);
        if (Number.isNaN(n)) { warnings.push(`${sheet.name} ${r}행: 숫자가 아닌 금액 칸이 있어 0으로 봤습니다.`); continue; }
        if (n !== null) { values[key] = n; hasValue = true; }
      }
    };
    if (END_MARK.test(no) || /^(합계|총계)$/.test(nameMark)) {
      readValues();
      totals = { gross: values.gross ?? null, net: values.net ?? null };
      break;
    }
    const noSlave = slave(noCell), nameSlave = slave(nameCell);
    // 성명 칸이 위 행과 병합되어 있으면 번호(A)가 있어도 같은 근로자의 다음 행이다.
    if (nameSlave && current) { readValues(); current.rows.push({ r, values }); continue; }
    if ((no && !noSlave && !/^\d+$/.test(no)) || COUNT_MARK.test(careMark) || COUNT_MARK.test(nameMark) || END_MARK.test(nameMark)) { current = null; continue; }
    readValues();
    const blankNo = !no || noSlave, blankName = !name || nameSlave;
    if (blankNo && blankName) {
      if (current && (hasValue || text(cell(r, 'care')) || text(cell(r, 'recipients')))) current.rows.push({ r, values });
      else { if (hasValue) warnings.push(`${sheet.name} ${r}행: 번호와 성명이 없는 행은 제외했습니다. 금액이 있으면 원본을 확인해 주세요.`); current = null; }
      continue;
    }
    if (!name || nameSlave) { warnings.push(`${sheet.name} ${r}행: 성명이 없는 행은 제외했습니다.`); current = null; continue; }
    groups.push(current = { name, no, rows: [{ r, values }], first: r });
  }
  return { groups, totals, cell };
}

function sumGroup(group) {
  const out = {};
  for (const { values } of group.rows) for (const [k, v] of Object.entries(values)) out[k] = round((out[k] ?? 0) + v);
  return out;
}
function birthCell(cell) {
  const v = raw(cell);
  return birthOf(v);
}

function toLine(sheet, group, cell, warnings) {
  const v = sumGroup(group);
  const birth = birthCell(cell(group.first, 'birth'));
  if (!birth) warnings.push(`${sheet.name} ${group.first}행 ${group.name}: 생년월일을 읽지 못했습니다.`);
  const items = Object.fromEntries(ITEM_KEYS.map(k => [k, v[`items.${k}`] ?? 0]));
  const itemSum = round(PAY_KEYS.reduce((a, k) => a + items[k], 0));
  const gross = v.gross ?? itemSum;
  if (v.gross !== undefined && v.gross !== itemSum) warnings.push(`${sheet.name} ${group.first}행 ${group.name}: 지급총액(${won(gross)})이 지급 항목 합(${won(itemSum)})과 다릅니다. 원본 지급총액을 씁니다.`);
  const nonTaxable = items.vehicle + items.meal + items.otherNonTaxable;
  const deductions = Object.fromEntries(DEDUCTION_KEYS.map(k => [k, v[`deductions.${k}`] ?? 0]));
  const deductionTotal = v.deductionTotal ?? round(DEDUCTION_KEYS.reduce((a, k) => a + deductions[k], 0));
  const copay = v.copay ?? 0;
  const texts = key => group.rows.map(({ r }) => text(cell(r, key))).filter(Boolean);
  const unique = xs => [...new Set(xs)];
  const wage = group.rows.map(({ r }) => number(cell(r, 'wage'))).find(n => typeof n === 'number' && !Number.isNaN(n));
  return {
    workerKey: payrollWorkerKey(group.name, birth), workerName: group.name, birth, position: '',
    care: unique(texts('care')).join('/'),
    recipients: unique(texts('recipients').flatMap(s => s.split(/[,\n]/)).map(s => s.trim()).filter(Boolean)),
    hours: v.hours ?? 0, items, gross, nonTaxable, taxable: v.taxable ?? gross - nonTaxable,
    deductions, deductionTotal, copay, net: v.net ?? gross - deductionTotal - copay, severance: v.severance ?? 0,
    employer: { employment: v['employer.employment'] ?? 0, accident: v['employer.accident'] ?? 0 },
    ...(wage !== undefined ? { wage } : {}),
    overridden: [], computed: {}, issues: []
  };
}

function readTaxTable(sheet, warnings) {
  const rows = [];
  for (let r = 7; r <= sheet.rowCount; r++) {
    const from = number(sheet.getCell(r, 1)), to = number(sheet.getCell(r, 2));
    if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to) continue;
    const amounts = [];
    for (let c = 3; c <= 13; c++) {
      const n = number(sheet.getCell(r, c));
      amounts.push(Number.isFinite(n) && n > 0 ? Math.round(n) : 0);
    }
    if (rows.length && from < rows.at(-1).to) { warnings.push(`갑근세 ${r}행: 구간이 앞 행과 겹쳐 제외했습니다.`); continue; }
    rows.push({ from, to, amounts });
  }
  return rows.length ? rows : null;
}

function readCorrections(sheet, year, warnings) {
  const header = readHeaders(sheet);
  if (!header) { warnings.push(`${sheet.name}: 머리글(성명)을 찾지 못했습니다.`); return []; }
  const { columns, start } = header;
  const out = [];
  let before = null;
  for (let r = start; r <= sheet.rowCount; r++) {
    const label = compact(text(sheet.getCell(r, columns.no ?? 1)));
    const m = /^(\d{1,2})월(\(수정\))?$/.exec(label);
    if (!m) continue;
    const get = key => { const n = columns[key] ? number(sheet.getCell(r, columns[key])) : null; return Number.isFinite(n) ? n : null; };
    const name = text(sheet.getCell(r, columns.name)).replace(/\s+/g, ' ');
    const row = { month: `${year}-${m[1].padStart(2, '0')}`, name, birth: birthCell(sheet.getCell(r, columns.birth)), gross: get('gross') ?? 0, net: get('net') ?? 0, paid: get('paid') };
    if (!m[2]) { if (before) warnings.push(`${sheet.name} ${before.r}행: (수정) 행이 없는 착오분은 제외했습니다.`); before = { ...row, r }; continue; }
    if (!before || before.month !== row.month || (row.name && before.name !== row.name)) { warnings.push(`${sheet.name} ${r}행: 짝이 되는 원래 행을 찾지 못해 제외했습니다.`); before = null; continue; }
    out.push({ month: row.month, workerName: before.name, birth: before.birth, before: { gross: before.gross, net: before.net }, after: { gross: row.gross, net: row.net }, paid: row.paid ?? before.paid ?? round(row.net - before.net) });
    before = null;
  }
  if (before) warnings.push(`${sheet.name} ${before.r}행: (수정) 행이 없는 착오분은 제외했습니다.`);
  return out;
}

export async function parsePayrollLedgerWorkbook(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 2 * 1024 * 1024) throw workError(400, '2MB 이하의 엑셀 파일을 선택해 주세요.');
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(buffer); } catch { throw workError(400, '엑셀 파일을 읽을 수 없습니다. .xlsx 형식을 확인해 주세요.'); }
  const months = [], corrections = [], skipped = [], warnings = [];
  let taxTable = null;
  for (const sheet of workbook.worksheets) {
    const name = sheet.name.trim();
    if (sheet.rowCount > 5000 || sheet.columnCount > 200) throw workError(400, `${name}: 엑셀의 행 또는 열이 너무 많습니다. 급여대장 모음 파일을 확인해 주세요.`);
    const month = MONTH_SHEET.exec(name), fix = CORRECTION_SHEET.exec(name);
    if (name === '갑근세') { taxTable = readTaxTable(sheet, warnings); continue; }
    if (fix) { corrections.push(...readCorrections(sheet, fix[1], warnings)); continue; }
    if (!month || +month[2] < 1 || +month[2] > 12) { skipped.push(name); continue; }
    const key = `${month[1]}-${month[2].padStart(2, '0')}`;
    if (months.some(m => m.month === key)) throw workError(400, `${key} 시트가 두 개 있습니다. 원본을 확인해 주세요.`);
    const header = readHeaders(sheet);
    if (!header || !header.columns.name || !header.columns.gross) throw workError(400, `${name}: 머리글(성명·지급총액)을 찾지 못했습니다.`);
    const { groups, totals, cell } = readGroups(sheet, header.columns, header.start, warnings);
    const lines = groups.map(g => toLine(sheet, g, cell, warnings));
    const keys = new Set();
    for (const line of lines) { if (keys.has(line.workerKey)) warnings.push(`${name} ${line.workerName}: 같은 이름·생년월일이 두 번 나옵니다.`); keys.add(line.workerKey); }
    const sum = key => round(lines.reduce((a, l) => a + l[key], 0));
    const lineTotals = { gross: sum('gross'), net: sum('net'), count: lines.length };
    // 시트 합계는 원본의 '계' 행에서만 읽는다. 줄 합으로 대신하지 않는다.
    const sourceTotals = totals;
    const difference = sourceTotals ? { gross: sourceTotals.gross === null ? null : round(lineTotals.gross - sourceTotals.gross), net: sourceTotals.net === null ? null : round(lineTotals.net - sourceTotals.net) } : null;
    if (!sourceTotals) warnings.push(`${name}: 시트의 '계' 행을 찾지 못해 원본 합계와 대조하지 못했습니다.`);
    else if (difference.gross || difference.net) warnings.push(`${name}: 원본 '계' 행(지급총액 ${won(sourceTotals.gross)}, 실지급액 ${won(sourceTotals.net)})과 가져온 줄 합(지급총액 ${won(lineTotals.gross)}, 실지급액 ${won(lineTotals.net)})이 다릅니다.`);
    months.push({ month: key, sheet: name, lines, totals: lineTotals, sourceTotals, difference });
  }
  months.sort((a, b) => a.month.localeCompare(b.month));
  if (!months.length) throw workError(400, '`YYYY년 M월` 이름의 급여대장 시트를 찾지 못했습니다.');
  return { months, corrections, taxTable, skipped, warnings: [...new Set(warnings)] };
}
