// RFID 확인 점검용 설명서(docs/guides/rfid-check)의 가상 엑셀과 화면 미리보기를 만든다.
// 실행: node scripts/capture-rfid-guide.mjs   (Chrome 경로: WORK_UI_CHROME_PATH)
// 가상 자료만 사용한다. 실명·실제 인정번호를 넣지 않는다.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import ExcelJS from 'exceljs';
import { openScreen } from '../tests/ui-navigation.mjs';
import { emptyRfidSettings } from '../shared/work-rfid.mjs';

const OUT = 'docs/guides/rfid-check';
const NAME = '김미소', NUMBER = 'L1234567890', DAYS = ['01', '02', '03'];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** ① 월 전체 실전송내역: 머리글 1줄, 시트 1개 */
export async function monthlyWorkbook() {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('실전송내역');
  sheet.addRow(['구분', '수급자성명', '인정번호', '요양요원', '급여종류', '총시간', '시작시간', '종료시간', '사용여부']);
  for (const d of DAYS) sheet.addRow(['시작전송', NAME, NUMBER, '박하늘', '방문요양', '60', `2026-11-${d} 09:00:00`, `2026-11-${d} 10:00:00`, '사용']);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** ② 급여계약통보비교: 머리글 2줄, 수급자 한 명 + 형식이 틀린 1행 */
export async function compareWorkbook() {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('급여계약통보비교');
  sheet.addRow(['', '', '', '', '급여계약통보', '급여계약통보', '서비스제공', '서비스제공']);
  sheet.addRow(['수급자성명(서명)', '인정관리번호', '요양요원(서명)', '구분', '시작', '종료', '시작', '종료']);
  for (const d of DAYS) sheet.addRow([NAME, NUMBER, '박하늘', d === '03' ? '시작전송' : '자동전송', `2026.11.${d} 09:00`, `2026.11.${d} 10:00`, `2026.11.${d} 09:01`, d === '03' ? '입력' : `2026.11.${d} 10:00`]);
  sheet.addRow([NAME, NUMBER, '박하늘', '시작전송', '2026.11.04 9시', '2026.11.04 10:00', '', '']);
  return Buffer.from(await book.xlsx.writeBuffer());
}

async function mockApi(page) {
  let batch = { version: 0, rows: [] };
  const doc = { version: 0, settings: emptyRfidSettings(), records: {} };
  await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
  await page.route('**/api/recipients', r => r.fulfill({ json: [] }));
  await page.route('**/api/employment-contracts', r => r.fulfill({ json: [] }));
  await page.route('**/api/backoffice-users', r => r.fulfill({ json: { users: [] } }));
  await page.route('**/api/work/**', async route => {
    const url = new URL(route.request().url()), method = route.request().method(), p = url.pathname;
    if (p.endsWith('/inbox/summary')) return route.fulfill({ json: { unreviewed: 0, failures: [], lastSuccessAt: { mail: null, notices: null, digest: null } } });
    if (p.endsWith('/manual-record')) return route.fulfill({ json: [] });
    if (p.endsWith('/calendar-reviews')) return route.fulfill({ json: [] });
    if (p.endsWith('/rfid-coverage')) return route.fulfill({ json: { through: route.request().postDataJSON().through } });
    if (p.endsWith('/rfid-imports')) {
      if (method === 'PUT') batch = { version: batch.version + 1, rows: route.request().postDataJSON().rows, addedAssignments: 1 };
      return route.fulfill({ json: batch });
    }
    if (p.endsWith('/rfid')) {
      if (method === 'GET') return route.fulfill({ json: { month: url.searchParams.get('month'), rows: [{ id: 'a', name: NAME, careNumber: NUMBER,
        schedule: DAYS.map(d => ({ date: '2026-11-' + d, start: '09:00', end: '10:00', kind: '방문', worker: '박하늘' })),
        identityLabel: '', enabled: true, selected: true, serviceStartDate: '2026-01-01', serviceEndDate: '2026-12-31', document: doc }] } });
      doc.version++;
      return route.fulfill({ json: { month: url.searchParams.get('month'), recipientId: 'a', document: doc } });
    }
    if (p.endsWith('/context')) return route.fulfill({ json: { me: { id: 'u', name: '담당자' }, assignees: [], members: [], references: [] } });
    if (p.endsWith('/tasks')) return route.fulfill({ json: [] });
    if (p.endsWith('/task-maps')) return route.fulfill({ json: { templates: [], runs: [], nodes: [], today: '2026-11-02' } });
    if (p.endsWith('/day')) return route.fulfill({ json: { date: url.searchParams.get('date'), assignee: 'all', plans: [], executions: [] } });
    if (p === '/api/work/scheduled-recipients') return route.fulfill({ json: [] });
    return route.fulfill({ json: [] });
  });
}

async function main() {
  await mkdir(`${OUT}/files`, { recursive: true }); await mkdir(`${OUT}/shots`, { recursive: true });
  const monthly = await monthlyWorkbook(), compare = await compareWorkbook();
  await writeFile(`${OUT}/files/monthly-sample.xlsx`, monthly);
  await writeFile(`${OUT}/files/contract-compare-sample.xlsx`, compare);
  const file = (name, buffer) => ({ name, mimeType: XLSX, buffer });

  const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.clock.install({ time: new Date('2026-11-02T03:00:00Z') });
    await mockApi(page);
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page, 'RFID 확인');
    await page.addStyleTag({ content: '.work-operation-status,.development-indicator{visibility:hidden!important}' });
    const panel = page.locator('.transfer-import'), shot = async (loc, name) => {
      await page.locator('.work-operation-status').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
      await loc.screenshot({ path: `${OUT}/shots/${name}`, animations: 'disabled' });
    };
    await panel.waitFor();
    await shot(panel, 'monthly-before.png');

    await panel.locator('input[type=file]').setInputFiles(file('급여계약통보비교.xlsx', compare));
    const alert = panel.getByRole('alert');
    await alert.waitFor();
    assert.equal((await alert.textContent()).trim(), '첫 행에 인정번호와 사용여부가 있는 전체 RFID 실시간전송내용을 선택해 주세요.');
    await shot(panel, 'monthly-wrong-file.png');

    await panel.locator('input[type=file]').setInputFiles(file('실전송내역.xlsx', monthly));
    await panel.getByText(/등록 전 확인 · 신규 3건/).waitFor();
    await shot(panel, 'monthly-diff.png');
    await panel.getByRole('button', { name: '전송내용 등록' }).click();
    await panel.getByText(/전체 전송내용을 등록했습니다/).waitFor();
    await shot(panel, 'monthly-done.png');

    await page.getByLabel('수급자 전송파일 (.xlsx)').setInputFiles(file('급여계약통보비교.xlsx', compare));
    const check = page.locator('.rf-check');
    await check.getByText(/판정 제외 1건/).waitFor();
    await shot(check, 'check-result.png');
    console.log('saved 5 shots and 2 sample files to ' + OUT);
  } finally { await browser.close(); await server.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
