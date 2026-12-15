// 연도별 월별 수급자 현황: the printed sheet (A4 가로 공문: 기관명 머리, 제목, 기준 표, 현황표,
// 맺음말과 발신 명의) and the Excel file. Each month cell shows only whether a caregiver was matched.
import { defaultPaperTheme, escapeHtml as escape, koreanDate, type PaperTheme } from './official-paper.ts';

export type StatusCell = 'matched' | 'unmatched' | null;
export type StatusRow = {
  id: string; name: string; birthDate: string; careGrade: string; serviceType: string;
  cells: StatusCell[]; servedMonths: number; unmatchedMonths: number;
};
export type StatusMonth = { month: string; saved: boolean; version: number; served: number; unmatched: number };
export type StatusData = {
  year: number; institution: { name: string; address: string; representative: string };
  months: StatusMonth[]; rows: StatusRow[]; unmatched: { month: string; recipientId: string; name: string; birthDate: string }[];
  recipients: { id: string; name: string; birthDate: string; careGrade: string }[];
};

export const cellMark: Record<'matched' | 'unmatched', string> = { matched: '○', unmatched: '△' };
export const markOf = (cell: StatusCell) => cell ? cellMark[cell] : '';
export const legend = '○ 요양보호사 매칭 · △ 미매칭 · 빈칸 그 달 이용 없음';
const dotted = (value: string) => value ? value.replaceAll('-', '. ') + '.' : '';
const monthLabel = (month: string) => `${Number(month.slice(5))}월`;

export function paperCss(theme: PaperTheme = defaultPaperTheme): string {
  const t = theme;
  return `@page{size:A4 landscape;margin:12mm 12mm 10mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:10.5px;line-height:1.45}
.letterhead{text-align:center;padding-bottom:5px;border-bottom:3px double ${t.accent}}
.letterhead strong{display:block;font-size:16px;letter-spacing:.3em;color:${t.text}}
.letterhead span{font-size:9px;color:${t.muted}}
h1{margin:12px 0 10px;text-align:center;font-size:19px;letter-spacing:.12em;color:${t.text}}
.basis{width:100%;border-collapse:collapse;margin-bottom:9px}
.basis th,.basis td{border:1px solid ${t.line};padding:4px 8px;text-align:left;font-size:10.5px}
.basis th{width:11%;background:${t.accentSoft};color:${t.text};font-weight:700}
.status{width:100%;border-collapse:collapse;table-layout:fixed}
.status thead{display:table-header-group}
.status th,.status td{border:1px solid #6b6274;padding:3px 2px;text-align:center;vertical-align:middle;font-size:10px;word-break:keep-all}
.status thead th{background:${t.accentSoft};color:${t.text};font-weight:700;border-bottom:2px solid ${t.accent}}
.status thead th small{display:block;font-size:8px;font-weight:400;color:${t.muted}}
.status tbody tr{break-inside:avoid}
.status td.name{font-weight:700}
.status td.mark{font-size:12px}
.status td.unmatched{color:#a3261b;background:#fbe1de;font-weight:700}
.status tfoot td{background:${t.accentSoft};font-weight:700;color:${t.text}}
.status tfoot td.alert{color:#a3261b}
.status .no{width:3.5%}.status .name{width:8%}.status .birth{width:8.5%}.status .grade{width:6%}.status .count{width:5%}
.closing-block{break-inside:avoid}
.closing{margin:16px 0 0;text-align:center;font-size:12px}
.issued{margin:8px 0 0;text-align:center;font-size:12px;letter-spacing:.05em}
.sender{margin:14px 0 0;text-align:center;font-size:16px;font-weight:700;letter-spacing:.25em;color:${t.text}}
.sender .seal{display:inline-block;width:38px;height:38px;margin-left:10px;border:1.5px solid ${t.accent};border-radius:50%;color:${t.accent};font-size:10px;letter-spacing:0;line-height:35px;vertical-align:middle;font-weight:400}
.footer{margin-top:12px;padding-top:4px;border-top:1px solid ${t.line};font-size:8.5px;color:${t.muted};display:flex;justify-content:space-between}`;
}

export function paperMarkup(data: StatusData, issuedOn: string): string {
  const { year, institution, months, rows } = data;
  const name = institution.name || '기관명';
  const unsaved = months.filter(item => !item.saved).map(item => monthLabel(item.month));
  const head = months.map(item => `<th>${monthLabel(item.month)}${item.saved ? '' : '<small>미등록</small>'}</th>`).join('');
  const body = rows.map((row, index) => `<tr><td>${index + 1}</td><td class="name">${escape(row.name)}</td><td>${escape(dotted(row.birthDate))}</td><td>${escape(row.careGrade)}</td>
${row.cells.map(cell => `<td class="mark${cell === 'unmatched' ? ' unmatched' : ''}">${markOf(cell)}</td>`).join('')}<td>${row.servedMonths}</td><td>${row.unmatchedMonths || ''}</td></tr>`).join('');
  const servedTotal = rows.reduce((sum, row) => sum + row.servedMonths, 0), unmatchedTotal = rows.reduce((sum, row) => sum + row.unmatchedMonths, 0);
  const sender = `${escape(name)}장${institution.representative ? ' ' + escape(institution.representative) : ''}`;
  return `<header class="letterhead"><strong>${escape(name)}</strong>${institution.address ? `<span>${escape(institution.address)}</span>` : ''}</header>
<h1>${year}년도 월별 수급자 현황</h1>
<table class="basis"><tbody>
<tr><th>기준 기간</th><td>${year}. 1. ~ ${year}. 12.</td><th>이용 수급자</th><td>${rows.length}명 (연인원 ${servedTotal}명)</td></tr>
<tr><th>대상</th><td>각 월 서비스 관리에서 ‘이 달의 수급자’로 선정된 수급자</td><th>표시</th><td>${legend}</td></tr>
${unsaved.length ? `<tr><th>미등록 월</th><td colspan="3">${unsaved.join(', ')} — 이 달의 수급자를 저장하지 않은 달</td></tr>` : ''}
</tbody></table>
<table class="status"><thead><tr>
<th class="no">연번</th><th class="name">성명</th><th class="birth">생년월일</th><th class="grade">등급</th>${head}<th class="count">이용<br>개월</th><th class="count">미매칭</th>
</tr></thead><tbody>${body}</tbody>
<tfoot>
<tr><td colspan="4">월별 이용 인원</td>${months.map(item => `<td>${item.saved ? item.served : '—'}</td>`).join('')}<td>${servedTotal}</td><td></td></tr>
<tr><td colspan="4">월별 미매칭</td>${months.map(item => `<td class="${item.unmatched ? 'alert' : ''}">${item.unmatched || ''}</td>`).join('')}<td></td><td class="${unmatchedTotal ? 'alert' : ''}">${unmatchedTotal || ''}</td></tr>
</tfoot></table>
<div class="closing-block">
<p class="closing">위와 같이 ${year}년도 월별 수급자 현황을 제출합니다.</p>
<p class="issued">${koreanDate(issuedOn)}</p>
<p class="sender">${sender}<span class="seal">(직인)</span></p>
<div class="footer"><span>${escape(name)}</span><span>출력일 ${escape(issuedOn)}</span></div>
</div>`;
}

export async function statusWorkbook(data: StatusData): Promise<ArrayBuffer> {
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  const sheet = book.addWorksheet(`${data.year}년 수급자 현황`, { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const headers = ['연번', '성명', '생년월일', '등급', ...data.months.map(item => monthLabel(item.month)), '이용 개월', '미매칭'];
  sheet.columns = [6, 10, 12, 8, ...data.months.map(() => 6), 9, 8].map(width => ({ width }));
  const last = headers.length;
  sheet.mergeCells(1, 1, 1, last);
  sheet.getCell(1, 1).value = `${data.year}년도 월별 수급자 현황`;
  sheet.getCell(1, 1).font = { bold: true, size: 15, color: { argb: 'FF45394E' } };
  sheet.getCell(1, 1).alignment = { horizontal: 'center' };
  sheet.mergeCells(2, 1, 2, last);
  sheet.getCell(2, 1).value = `${data.institution.name || ''} · ${data.year}년 1~12월 · 이용 수급자 ${data.rows.length}명 · ${legend}`;
  sheet.getCell(2, 1).alignment = { horizontal: 'center' };
  const head = sheet.getRow(4);
  head.values = headers;
  head.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FF45394E' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EDF9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  data.rows.forEach((row, index) => {
    const line = sheet.addRow([index + 1, row.name, row.birthDate, row.careGrade, ...row.cells.map(markOf), row.servedMonths, row.unmatchedMonths || '']);
    row.cells.forEach((cell, month) => {
      const target = line.getCell(5 + month);
      target.alignment = { horizontal: 'center' };
      if (cell === 'unmatched') { target.font = { bold: true, color: { argb: 'FFA3261B' } }; target.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBE1DE' } }; }
    });
  });
  const totals = (label: string, values: (number | string)[], tail: (number | string)[]) => {
    const line = sheet.addRow([label, '', '', '', ...values, ...tail]);
    sheet.mergeCells(line.number, 1, line.number, 4);
    line.eachCell(cell => { cell.font = { bold: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EDF9' } }; cell.alignment = { horizontal: 'center' }; });
  };
  totals('월별 이용 인원', data.months.map(item => item.saved ? item.served : '—'), [data.rows.reduce((sum, row) => sum + row.servedMonths, 0), '']);
  totals('월별 미매칭', data.months.map(item => item.unmatched || ''), ['', data.rows.reduce((sum, row) => sum + row.unmatchedMonths, 0) || '']);
  for (let r = 4; r <= sheet.rowCount; r++) for (let c = 1; c <= last; c++) {
    sheet.getCell(r, c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  }
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];
  return await book.xlsx.writeBuffer() as ArrayBuffer;
}

// ── Year-table editing ──────────────────────────────────────────────────────────────────────────
// A change to one month cell: whether the recipient is that month's 이 달의 수급자 and, when chosen,
// the caregivers linked (the dialog always sends the full list, so the cell's ○/△ is known).
export type ServiceType = '방문' | '가족';
export type CellChange = { selected: boolean; workers?: { workerId: string; serviceType: ServiceType }[] };
export const cellKey = (month: string, recipientId: string) => `${month}|${recipientId}`;

export function effectiveCell(original: StatusCell, change: CellChange | undefined): StatusCell {
  if (!change) return original;
  if (!change.selected) return null;
  if (change.workers === undefined) return original ?? 'unmatched';
  return change.workers.length ? 'matched' : 'unmatched';
}

// The PUT body for /api/work/recipient-year-status/:year: every changed cell and the version of
// each month it touches (as loaded), so a month changed elsewhere is refused as a whole.
export function saveBody(data: StatusData, pending: Map<string, CellChange>) {
  const versions: Record<string, number> = {};
  const changes = [...pending].map(([key, change]) => {
    const [month, recipientId] = key.split('|');
    versions[month] = data.months.find(item => item.month === month)?.version ?? 0;
    return { month, recipientId, selected: change.selected, ...(change.selected && change.workers !== undefined ? { workers: change.workers } : {}) };
  });
  return { versions, changes };
}

// ── 월별 수급자 현황 ────────────────────────────────────────────────────────────────────────────
export type MonthRow = {
  id: string; name: string; birthDate: string; careGrade: string; careNumber: string; reductionType: string; serviceType: string;
  contractStart: string; contractEnd: string; matched: boolean;
  rounding: { status: 'unplanned' | 'coordinating' | 'paperwork' | 'visited'; label: string; date: string; assignee: string };
};
export type MonthData = { month: string; saved: boolean; institution: StatusData['institution']; rows: MonthRow[] };

export const monthTitle = (month: string) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월`;
const shortDate = (value: string) => value ? value.slice(2).replaceAll('-', '.') : '';
export const contractText = (row: MonthRow) => row.contractStart || row.contractEnd ? `${shortDate(row.contractStart)}~${shortDate(row.contractEnd)}` : '';

export function monthCounts(rows: MonthRow[]) {
  return { total: rows.length, matched: rows.filter(row => row.matched).length, unmatched: rows.filter(row => !row.matched).length, visited: rows.filter(row => row.rounding.status === 'visited').length };
}

export function monthPaperCss(theme: PaperTheme = defaultPaperTheme): string {
  return paperCss(theme) + `
.month th,.month td{font-size:10px;padding:4px 3px}
.month td.left{text-align:left;padding-left:5px}
.month .no{width:3.5%}.month .name{width:7.5%}.month .birth{width:8%}.month .grade{width:5.5%}.month .number{width:10%}
.month .reduction{width:7%}.month .type{width:5.5%}.month .contract{width:13%}.month .match{width:5%}.month .round{width:7%}.month .date{width:7%}.month .who{width:7%}`;
}

export function monthPaperMarkup(data: MonthData, issuedOn: string): string {
  const { month, institution, rows } = data;
  const name = institution.name || '기관명', title = monthTitle(month), counts = monthCounts(rows);
  const body = rows.map((row, index) => `<tr><td>${index + 1}</td><td class="name">${escape(row.name)}</td><td>${escape(dotted(row.birthDate))}</td><td>${escape(row.careGrade)}</td>
<td>${escape(row.careNumber)}</td><td>${escape(row.reductionType)}</td><td>${escape(row.serviceType)}</td><td>${escape(contractText(row))}</td>
<td class="mark${row.matched ? '' : ' unmatched'}">${row.matched ? cellMark.matched : cellMark.unmatched}</td><td>${escape(row.rounding.label)}</td><td>${escape(row.rounding.date ? row.rounding.date.slice(5).replace('-', '.') : '')}</td><td>${escape(row.rounding.assignee)}</td></tr>`).join('');
  const sender = `${escape(name)}장${institution.representative ? ' ' + escape(institution.representative) : ''}`;
  return `<header class="letterhead"><strong>${escape(name)}</strong>${institution.address ? `<span>${escape(institution.address)}</span>` : ''}</header>
<h1>${title} 수급자 현황</h1>
<table class="basis"><tbody>
<tr><th>기준 월</th><td>${title}</td><th>수급자</th><td>${counts.total}명 (매칭 ${counts.matched} · 미매칭 ${counts.unmatched})</td></tr>
<tr><th>대상</th><td>서비스 관리에서 ‘이 달의 수급자’로 선정된 수급자</td><th>라운딩</th><td>방문완료 ${counts.visited} / ${counts.total}명</td></tr>
<tr><th>표시</th><td colspan="3">매칭 ○ 요양보호사 연결 · △ 미연결(요양보호사 이름은 적지 않음) · 계약 기간은 이용계약 시작~만료</td></tr>
</tbody></table>
<table class="status month"><thead><tr>
<th class="no">연번</th><th class="name">성명</th><th class="birth">생년월일</th><th class="grade">등급</th><th class="number">인정번호</th><th class="reduction">감경구분</th>
<th class="type">서비스<br>구분</th><th class="contract">계약 기간</th><th class="match">매칭</th><th class="round">라운딩</th><th class="date">방문일</th><th class="who">담당자</th>
</tr></thead><tbody>${body}</tbody>
<tfoot><tr><td colspan="8">계 ${counts.total}명</td><td>${counts.matched} / ${counts.total}</td><td colspan="3">방문완료 ${counts.visited}명</td></tr></tfoot></table>
<div class="closing-block">
<p class="closing">위와 같이 ${title} 수급자 현황을 제출합니다.</p>
<p class="issued">${koreanDate(issuedOn)}</p>
<p class="sender">${sender}<span class="seal">(직인)</span></p>
<div class="footer"><span>${escape(name)}</span><span>출력일 ${escape(issuedOn)}</span></div>
</div>`;
}

export async function monthWorkbook(data: MonthData): Promise<ArrayBuffer> {
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook(), title = monthTitle(data.month), counts = monthCounts(data.rows);
  const sheet = book.addWorksheet(`${title} 수급자 현황`, { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const headers = ['연번', '성명', '생년월일', '등급', '인정번호', '감경구분', '서비스 구분', '계약 시작', '계약 만료', '매칭', '라운딩', '방문일', '담당자'];
  sheet.columns = [6, 10, 12, 8, 16, 10, 9, 12, 12, 7, 10, 12, 10].map(width => ({ width }));
  sheet.mergeCells(1, 1, 1, headers.length);
  sheet.getCell(1, 1).value = `${title} 수급자 현황`;
  sheet.getCell(1, 1).font = { bold: true, size: 15, color: { argb: 'FF45394E' } };
  sheet.getCell(1, 1).alignment = { horizontal: 'center' };
  sheet.mergeCells(2, 1, 2, headers.length);
  sheet.getCell(2, 1).value = `${data.institution.name || ''} · 수급자 ${counts.total}명 · 매칭 ${counts.matched} · 미매칭 ${counts.unmatched} · 방문완료 ${counts.visited}`;
  sheet.getCell(2, 1).alignment = { horizontal: 'center' };
  const head = sheet.getRow(4);
  head.values = headers;
  head.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FF45394E' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EDF9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  data.rows.forEach((row, index) => {
    const line = sheet.addRow([index + 1, row.name, row.birthDate, row.careGrade, row.careNumber, row.reductionType, row.serviceType, row.contractStart, row.contractEnd,
      row.matched ? cellMark.matched : cellMark.unmatched, row.rounding.label, row.rounding.date, row.rounding.assignee]);
    const mark = line.getCell(10);
    mark.alignment = { horizontal: 'center' };
    if (!row.matched) { mark.font = { bold: true, color: { argb: 'FFA3261B' } }; mark.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBE1DE' } }; }
  });
  for (let r = 4; r <= sheet.rowCount; r++) for (let c = 1; c <= headers.length; c++) {
    sheet.getCell(r, c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  }
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];
  return await book.xlsx.writeBuffer() as ArrayBuffer;
}
