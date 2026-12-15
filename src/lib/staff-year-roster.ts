// The yearly staff roster for the institution evaluation: the printed sheet (laid out like an
// official letter: 기관명 머리, 제목, 기준 표, 명단, 맺음말과 발신 명의) and the Excel file.

export type RosterRow = {
  key: string; profileId: string | null; name: string; birthDate: string; job: string;
  start: string; end: string; periodStart: string; periodEnd: string; months: number; notes: string[]; dateSource: string;
  status: '재직중' | '입사'; jobLabel: string;
};
export type RosterReview = { key: string; profileId: string | null; name: string; birthDate: string; job: string; reason: string; inRoster: boolean };
export type RosterData = {
  year: number; institution: { name: string; address: string; representative: string };
  rows: RosterRow[]; needsReview: RosterReview[];
};
import { defaultPaperTheme, escapeHtml as escape, koreanDate, type PaperTheme } from './official-paper.ts';
import type { DocCell } from '../../shared/roster-documents.mjs';

// 서류 확인 (GET /api/work/staff-year-roster/:year/documents), keyed by RosterRow.key.
export type DocColumn = 'certificate' | 'health' | 'criminal' | 'contract';
export type { DocCell };
export type PersonDocs =
  | ({ status: 'ok'; folderUrl: string; yearFolderUrl: string | null; unclassified: number } & Record<DocColumn, DocCell>)
  | { status: 'no-folder' }
  | { status: 'error'; message?: string };
export type YearDocuments = { year: number; checkedAt: string; people: Record<string, PersonDocs> };

// storage is loaded lazily so node tests can import this file without the browser auth module.
export async function loadYearDocuments(year: number, refresh = false, signal?: AbortSignal): Promise<YearDocuments> {
  const { requestJson } = await import('../storage');
  return requestJson<YearDocuments>(`/api/work/staff-year-roster/${year}/documents${refresh ? '?refresh=1' : ''}`, { signal });
}

export { defaultPaperTheme, koreanDate, type PaperTheme };
const dotted = (value: string) => value ? value.replaceAll('-', '. ') + '.' : '';
const shortDate = (value: string) => value ? value.slice(5).replace('-', '.') : '';

export function jobCounts(rows: RosterRow[]): { job: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.job || '직종 미기재', (counts.get(row.job || '직종 미기재') ?? 0) + 1);
  return [...counts].map(([job, count]) => ({ job, count }));
}

// 근무 기간 within the year: a whole year shows as 1.1.~12.31.
export function periodText(row: RosterRow): string {
  return `${shortDate(row.periodStart)}~${shortDate(row.periodEnd)}`;
}

export function paperCss(theme: PaperTheme = defaultPaperTheme): string {
  const t = theme;
  return `@page{size:A4 portrait;margin:16mm 14mm 14mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11px;line-height:1.5}
.letterhead{text-align:center;padding-bottom:6px;border-bottom:3px double ${t.accent}}
.letterhead strong{display:block;font-size:17px;letter-spacing:.3em;color:${t.text}}
.letterhead span{font-size:9.5px;color:${t.muted}}
h1{margin:18px 0 14px;text-align:center;font-size:21px;letter-spacing:.12em;color:${t.text}}
.basis{width:100%;border-collapse:collapse;margin-bottom:12px}
.basis th,.basis td{border:1px solid ${t.line};padding:5px 8px;text-align:left;font-size:11px}
.basis th{width:16%;background:${t.accentSoft};color:${t.text};font-weight:700}
.roster{width:100%;border-collapse:collapse;table-layout:fixed}
.roster thead{display:table-header-group}
.roster th,.roster td{border:1px solid #6b6274;padding:5px 3px;text-align:center;vertical-align:middle;font-size:10.5px;word-break:keep-all;overflow-wrap:anywhere}
.roster thead th{background:${t.accentSoft};color:${t.text};font-weight:700;border-bottom:2px solid ${t.accent}}
.roster tbody tr{break-inside:avoid}
.roster td.name{font-weight:700}
.roster td.note{text-align:left;padding-left:5px;font-size:9.5px}
.roster tfoot td{background:${t.accentSoft};font-weight:700;color:${t.text}}
.roster .no{width:6%}.roster .name{width:11%}.roster .birth{width:12%}.roster .job{width:13%}
.roster .date{width:12%}.roster .period{width:12%}.roster .months{width:7%}
.closing{margin:26px 0 0;text-align:center;font-size:12.5px}
.issued{margin:14px 0 0;text-align:center;font-size:12.5px;letter-spacing:.05em}
.sender{margin:26px 0 0;text-align:center;font-size:17px;font-weight:700;letter-spacing:.25em;color:${t.text}}
.sender .seal{display:inline-block;width:40px;height:40px;margin-left:10px;border:1.5px solid ${t.accent};border-radius:50%;color:${t.accent};font-size:10px;letter-spacing:0;line-height:37px;vertical-align:middle;font-weight:400}
.footer{margin-top:24px;padding-top:5px;border-top:1px solid ${t.line};font-size:9px;color:${t.muted};display:flex;justify-content:space-between}
.closing-block{break-inside:avoid}`;
}

export function paperMarkup(data: RosterData, rows: RosterRow[], issuedOn: string, jobFilter: string): string {
  const { year, institution } = data;
  const name = institution.name || '기관명';
  const counts = jobCounts(rows).map(item => `${escape(item.job)} ${item.count}명`).join(', ');
  const body = rows.map((row, index) => `<tr>
<td>${index + 1}</td><td class="name">${escape(row.name)}</td><td>${escape(dotted(row.birthDate))}</td><td>${escape(row.job || '')}</td>
<td>${escape(dotted(row.start))}</td><td>${escape(row.end ? dotted(row.end) : '재직 중')}</td><td>${escape(periodText(row))}</td><td>${row.months}개월</td>
<td class="note">${escape(row.notes.join(', '))}</td></tr>`).join('');
  const sender = `${escape(name)}장${institution.representative ? ' ' + escape(institution.representative) : ''}`;
  return `<header class="letterhead"><strong>${escape(name)}</strong>${institution.address ? `<span>${escape(institution.address)}</span>` : ''}</header>
<h1>${year}년도 근무자 명단</h1>
<table class="basis"><tbody>
<tr><th>기준 기간</th><td>${year}. 1. 1. ~ ${year}. 12. 31.</td><th>총 인원</th><td>${rows.length}명</td></tr>
<tr><th>포함 기준</th><td colspan="3">기준 기간 중 하루 이상 재직한 직원(입사일·퇴사일 기준)${jobFilter ? ` · 직종: ${escape(jobFilter)}` : ''}</td></tr>
<tr><th>직종별 인원</th><td colspan="3">${counts || '없음'}</td></tr>
</tbody></table>
<table class="roster"><thead><tr>
<th class="no">연번</th><th class="name">성명</th><th class="birth">생년월일</th><th class="job">직종</th>
<th class="date">입사일</th><th class="date">퇴사일</th><th class="period">${year}년 근무 기간</th><th class="months">개월</th><th>비고</th>
</tr></thead><tbody>${body}</tbody>
<tfoot><tr><td colspan="7">계</td><td>${rows.length}명</td><td></td></tr></tfoot></table>
<div class="closing-block">
<p class="closing">위와 같이 ${year}년도 근무자 명단을 제출합니다.</p>
<p class="issued">${koreanDate(issuedOn)}</p>
<p class="sender">${sender}<span class="seal">(직인)</span></p>
<div class="footer"><span>${escape(name)}</span><span>출력일 ${escape(issuedOn)}</span></div>
</div>`;
}

export async function rosterWorkbook(data: RosterData, rows: RosterRow[]): Promise<ArrayBuffer> {
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  const sheet = book.addWorksheet(`${data.year}년 근무자 명단`, { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const headers = ['연번', '성명', '생년월일', '직종', '입사일', '퇴사일', `${data.year}년 근무 시작`, `${data.year}년 근무 종료`, '근무 개월', '비고'];
  sheet.columns = [6, 10, 12, 12, 12, 12, 14, 14, 9, 28].map(width => ({ width }));
  sheet.mergeCells(1, 1, 1, headers.length);
  sheet.getCell(1, 1).value = `${data.year}년도 근무자 명단`;
  sheet.getCell(1, 1).font = { bold: true, size: 15, color: { argb: 'FF45394E' } };
  sheet.getCell(1, 1).alignment = { horizontal: 'center' };
  sheet.mergeCells(2, 1, 2, headers.length);
  sheet.getCell(2, 1).value = `${data.institution.name || ''} · 기준 기간 ${data.year}-01-01 ~ ${data.year}-12-31 · 총 ${rows.length}명`;
  sheet.getCell(2, 1).alignment = { horizontal: 'center' };
  const head = sheet.getRow(4);
  head.values = headers;
  head.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FF45394E' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EDF9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  rows.forEach((row, index) => {
    // Dates stay text so Excel does not reformat them.
    sheet.addRow([index + 1, row.name, row.birthDate, row.job, row.start, row.end || '재직 중', row.periodStart, row.periodEnd, row.months, row.notes.join(', ')]);
  });
  const lastRow = 4 + rows.length;
  for (let r = 4; r <= lastRow; r++) for (let c = 1; c <= headers.length; c++) {
    sheet.getCell(r, c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  }
  sheet.views = [{ state: 'frozen', ySplit: 4 }];
  return await book.xlsx.writeBuffer() as ArrayBuffer;
}
