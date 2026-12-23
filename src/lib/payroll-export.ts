import { ledgerColumns, type HourRow, type LedgerLine } from '../../shared/payroll-rules.mjs';

/** 급여대장 칸 값: `items.base`처럼 점으로 이은 경로를 읽는다. `no`·`wage`는 줄에 없는 값이라 undefined. */
export function ledgerValue(line: LedgerLine, key: string): number | string | undefined {
  if (key === 'recipients') return line.recipients.join(', ');
  let value: unknown = line;
  for (const part of key.split('.')) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
  return typeof value === 'number' || typeof value === 'string' ? value : undefined;
}

/** 근로자별 계약 시급·월급: 행의 계약 값을 모아 여러 개면 잇는다. */
export function ledgerWages(rows: HourRow[]): Record<string, string> {
  const wages = new Map<string, Set<string>>();
  for (const row of rows) if (row.terms) {
    wages.set(row.workerKey, (wages.get(row.workerKey) ?? new Set()).add(row.terms.wage.toLocaleString('ko-KR')));
  }
  return Object.fromEntries([...wages].map(([key, set]) => [key, [...set].join(', ')]));
}

/** 계약 시급 칸: 이 달 행의 계약 값, 없으면(가져온 지난 급여) 줄에 담긴 시급. */
export function wageText(line: LedgerLine, wages: Record<string, string>): string {
  return wages[line.workerKey] ?? (typeof line.wage === 'number' ? line.wage.toLocaleString('ko-KR') : '');
}

export const ledgerFileName = (month: string) => `급여대장-${month}.xlsx`;
/** 합계 줄에서 더하지 않는 칸 */
const notSummed = new Set(['no', 'wage', 'birth', 'care', 'recipients', 'workerName']);

export function ledgerTotals(lines: LedgerLine[]) {
  return ledgerColumns.map(({ key }) => {
    if (key === 'workerName') return '합계';
    if (notSummed.has(key)) return '';
    const sum = lines.reduce((total, line) => {
      const value = ledgerValue(line, key);
      return total + (typeof value === 'number' ? value : 0);
    }, 0);
    return Math.round(sum * 1000) / 1000;
  });
}

/** 센터 급여대장과 같은 칸 순서의 엑셀(값만, 수식 없음). 1행 머리글, 사람당 한 줄, 맨 아래 합계. */
export async function exportLedgerWorkbook(month: string, lines: LedgerLine[], wages: Record<string, string> = {}): Promise<Blob> {
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  book.title = `${month} 급여대장`;
  const sheet = book.addWorksheet('급여대장', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
  sheet.columns = ledgerColumns.map(column => ({ width: Math.max(8, Math.min(18, column.label.length * 2 + 2)) }));
  const head = sheet.addRow(ledgerColumns.map(column => column.label));
  head.font = { bold: true };
  lines.forEach((line, index) => {
    sheet.addRow(ledgerColumns.map(({ key }) => {
      if (key === 'no') return index + 1;
      if (key === 'wage') return wageText(line, wages);
      return ledgerValue(line, key) ?? '';
    }));
  });
  sheet.addRow(ledgerTotals(lines)).font = { bold: true };
  ledgerColumns.forEach(({ key }, index) => {
    if (!notSummed.has(key) && key !== 'hours' && key !== 'items.weeklyHolidayHours') sheet.getColumn(index + 1).numFmt = '#,##0';
  });
  const buffer = await book.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** 브라우저에서 내려받고 Blob 주소를 곧 돌려준다. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
