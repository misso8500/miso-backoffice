// The yearly staff roster. Two outputs:
// - 서류 확인 표 (top [명단 인쇄]·[엑셀 내려받기]): 서류 제출 현황, A4 가로 — documentsPaperMarkup, documentsWorkbook.
// - 공문 (공문 미리보기 tab): the evaluation letter (기관명 머리, 제목, 기준 표, 명단, 맺음말과 발신 명의) — paperMarkup, rosterWorkbook.

export type RosterRow = {
  documentLinks?: {id:string;url:string;type:DocColumn;pages:number|null}[];
  contractPeriods?: {start:string;end:string}[];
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
import { documentsComplete, type DocCell } from '../../shared/roster-documents.mjs';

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

// ── 서류 확인 표 (docs/superpowers/specs/2026-12-16-roster-documents-design.md "화면") ──

export const documentColumns: { id: DocColumn; label: string }[] = [
  { id: 'certificate', label: '자격증' }, { id: 'health', label: '건강검진' }, { id: 'criminal', label: '범죄조회' }, { id: 'contract', label: '근로계약서' },
];
const documentHeaders = ['연번', '성명', '직종', '재직여부', ...documentColumns.map(column => column.label)];

export type DocumentsSummary = { working: number; joined: number; complete: number; noFolder: number; failed: number; unclassified: number };
export function documentsSummary(docs: YearDocuments | null, rows: RosterRow[]): DocumentsSummary {
  const result = { working: 0, joined: 0, complete: 0, noFolder: 0, failed: 0, unclassified: 0 };
  for (const row of rows) {
    if (row.status === '입사') result.joined++; else result.working++;
    const person = docs?.people[row.key];
    if (person?.status === 'no-folder') result.noFolder++;
    if (person?.status === 'error') result.failed++;
    if (person?.status === 'ok') {
      if (documentsComplete(person)) result.complete++;
      result.unclassified += person.unclassified;
    }
  }
  return result;
}
const summaryText = (summary: DocumentsSummary, total: number) => `재직중 ${summary.working} · 입사 ${summary.joined} · 서류 완비 ${summary.complete}/${total}`
  + ` · 폴더 없음 ${summary.noFolder}${summary.failed ? ` · 읽기 실패 ${summary.failed}` : ''}`;

// Print title and Excel file name; a 직종 filter is named so a partial list is not mistaken for the whole.
export const documentsTitle = (year: number, jobFilter: string) => `${year}년 근무자 서류 확인${jobFilter ? ` (${jobFilter})` : ''}`;
export const documentsFileName = (year: number, jobFilter: string) =>
  `근무자서류확인_${year}${jobFilter ? `_${jobFilter.replace(/[\\/:*?"<>|]+/g, '_')}` : ''}.xlsx`;

// One printed/exported line: the four cells, or one merged cell for 폴더 없음·읽기 실패.
type DocLine = { merged: string } | { cells: { ok: boolean; text: string }[] };
function documentLine(person: PersonDocs | undefined): DocLine {
  if (!person) return { merged: '결과 없음' };
  if (person.status === 'no-folder') return { merged: '폴더 없음' };
  if (person.status === 'error') return { merged: '읽기 실패' };
  return { cells: documentColumns.map(column => ({ ok: person[column.id].ok, text: person[column.id].ok ? '✓' : person[column.id].label })) };
}

// YYYY-MM-DD HH:mm in Korean time.
export function seoulStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export type PaperOrientation = 'landscape' | 'portrait';
export const orientationLabels: Record<PaperOrientation, string> = { landscape: '가로', portrait: '세로' };

// The 서류 확인 sheet in A4 가로 (default) or 세로. 세로 keeps all 8 columns: smaller text, tighter cells, long labels wrap.
export function documentsPaperCss(theme: PaperTheme = defaultPaperTheme, orientation: PaperOrientation = 'landscape'): string {
  const t = theme;
  const portrait = orientation === 'portrait' ? `
.docs th,.docs td{padding:5px 3px;font-size:10px}
.docs td.ok{font-size:12px}
.docs td.missing{font-size:9px}
.docs .no{width:6%}.docs .name{width:11%}.docs .job{width:14%}.docs .status{width:9%}
h1{font-size:17px}
.footer{flex-direction:column;gap:2px}` : '';
  return `@page{size:A4 ${orientation};margin:12mm 12mm 12mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11px;line-height:1.45}
.letterhead{text-align:center;padding-bottom:5px;border-bottom:3px double ${t.accent}}
.letterhead strong{display:block;font-size:15px;letter-spacing:.3em;color:${t.text}}
.letterhead span{font-size:9.5px;color:${t.muted}}
h1{margin:12px 0 4px;text-align:center;font-size:19px;letter-spacing:.1em;color:${t.text}}
.stamp{margin:0 0 8px;text-align:right;font-size:10px;color:${t.muted}}
.docs{width:100%;border-collapse:collapse;table-layout:fixed}
.docs thead{display:table-header-group}
.docs tr{break-inside:avoid;page-break-inside:avoid}
.docs th,.docs td{border:1px solid #6b6274;padding:6px 4px;text-align:center;vertical-align:middle;font-size:11px;word-break:keep-all;overflow-wrap:anywhere}
.docs thead th{background:${t.accentSoft};color:${t.text};font-weight:700;border-bottom:2px solid ${t.accent}}
.docs td.name{font-weight:700}
.docs td.ok{font-size:13px;font-weight:700;color:${t.text}}
.docs td.missing{font-size:10px;font-weight:700}
.docs td.merged{color:${t.muted}}
.docs .no{width:5%}.docs .name{width:10%}.docs .job{width:13%}.docs .status{width:8%}
.summary{margin:10px 0 0;padding:6px 8px;background:${t.accentSoft};font-size:11.5px;font-weight:700;color:${t.text};break-inside:avoid}
.footer{margin-top:10px;padding-top:4px;border-top:1px solid ${t.line};font-size:9px;color:${t.muted};display:flex;justify-content:space-between}${portrait}`;
}

export function documentsPaperMarkup(data: RosterData, docs: YearDocuments, rows: RosterRow[], issuedOn: string, jobFilter = ''): string {
  const { year, institution } = data;
  const name = institution.name || '기관명';
  const body = rows.map((row, index) => {
    const line = documentLine(docs.people[row.key]);
    const cells = 'merged' in line
      ? `<td colspan="4" class="merged">${escape(line.merged)}</td>`
      : line.cells.map(cell => `<td class="${cell.ok ? 'ok' : 'missing'}">${escape(cell.text)}</td>`).join('');
    return `<tr><td>${index + 1}</td><td class="name">${escape(row.name)}</td><td>${escape(row.jobLabel || '')}</td><td>${escape(row.status)}</td>${cells}</tr>`;
  }).join('');
  const widths = ['no', 'name', 'job', 'status', '', '', '', ''];
  const head = documentHeaders.map((label, index) => `<th${widths[index] ? ` class="${widths[index]}"` : ''}>${label}</th>`).join('');
  return `<header class="letterhead"><strong>${escape(name)}</strong>${institution.address ? `<span>${escape(institution.address)}</span>` : ''}</header>
<h1>${escape(documentsTitle(year, jobFilter))}</h1>
<p class="stamp">출력일 ${escape(issuedOn)} · 서류 확인 시각 ${escape(seoulStamp(docs.checkedAt))}</p>
<table class="docs"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
<p class="summary">${summaryText(documentsSummary(docs, rows), rows.length)}</p>
<div class="footer"><span>${escape(name)}</span><span>✓ 기준: 자격증 1장 이상 · 건강검진 1~4장 · 범죄조회 세 가지 각 1장 · 근로계약서 3장 (${year}년 폴더)</span></div>`;
}

// issuedOn: 출력일 (YYYY-MM-DD, Korean date).
export async function documentsWorkbook(data: RosterData, docs: YearDocuments, rows: RosterRow[], issuedOn: string, jobFilter = '', orientation: PaperOrientation = 'landscape'): Promise<ArrayBuffer> {
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  const title = documentsTitle(data.year, jobFilter);
  const stamp = `서류 확인 시각 ${seoulStamp(docs.checkedAt)} · 출력일 ${issuedOn}`;
  const sheet = book.addWorksheet('서류 확인', {
    pageSetup: { paperSize: 9, orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' },
    headerFooter: { oddHeader: `&C&B${title}`, oddFooter: `&L${data.institution.name || ''}&R${stamp}` },
  });
  sheet.columns = [6, 10, 14, 10, 14, 22, 26, 18].map(width => ({ width }));
  const head = sheet.getRow(1);
  head.values = documentHeaders;
  head.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FF45394E' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EDF9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  rows.forEach((row, index) => {
    const line = documentLine(docs.people[row.key]);
    const added = sheet.addRow([index + 1, row.name, row.jobLabel || '', row.status, ...('merged' in line ? [line.merged] : line.cells.map(cell => cell.text))]);
    if ('merged' in line) sheet.mergeCells(added.number, 5, added.number, 8);
    added.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  const summary = sheet.addRow(['계', `${summaryText(documentsSummary(docs, rows), rows.length)} · ${stamp}`]);
  sheet.mergeCells(summary.number, 2, summary.number, 8);
  summary.font = { bold: true };
  for (let r = 1; r <= summary.number; r++) for (let c = 1; c <= documentHeaders.length; c++) {
    sheet.getCell(r, c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return await book.xlsx.writeBuffer() as ArrayBuffer;
}

// Blank 서류 확인 form (한글) for the chosen orientation; made by scripts/generate-staff-year-documents-hwpx.py.
export function documentsBlankForm(orientation: PaperOrientation): { href: string; download: string } {
  return orientation === 'portrait'
    ? { href: '/templates/staff-year-documents-form-portrait.hwpx', download: '근무자_서류확인_빈서식_세로.hwpx' }
    : { href: '/templates/staff-year-documents-form.hwpx', download: '근무자_서류확인_빈서식.hwpx' };
}
