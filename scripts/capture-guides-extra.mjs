// 업무 점검표(docs/guides)의 수급자 목록·롱텀케어 계획·라운딩 전송내용·희망이음 직원 미리보기를 찍는다.
// 임시 sqlite로 실제 API를 띄우고 가상 자료만 쓴다. 기존 UI 테스트 파일은 건드리지 않는다.
// 실행: WORK_UI_PLAYWRIGHT_MODULE=… node scripts/capture-guides-extra.mjs
import assert from 'node:assert/strict';
import { createServer as httpServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'vite';
import ExcelJS from 'exceljs';
import { importWorkbook } from '../tests/fixtures/recipient-import-workbook.mjs';
import { carePlanWorkbook, carePlanExample } from '../tests/fixtures/care-plan-workbook.mjs';

const OUT = 'docs/guides/shots';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONTH = new Date().toISOString().slice(0, 7);
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const dir = await mkdtemp(join(tmpdir(), 'miso-guides-')), dbPath = join(dir, 'guides.sqlite');
const auth = httpServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id: 'google-a', email: 'a@example.com', email_confirmed_at: '2026-01-01', app_metadata: { provider: 'google' }, identities: [{ provider: 'google' }], user_metadata: { full_name: '사회복지사 테스트' } })); });
await new Promise(r => auth.listen(0, '127.0.0.1', r));
const reservation = httpServer(); await new Promise(r => reservation.listen(0, '127.0.0.1', r)); const port = reservation.address().port; await new Promise(r => reservation.close(r));
const api = spawn(process.execPath, ['server/api.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: String(port), MISO_BACKOFFICE_DB_PATH: dbPath, SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', AUTH_ALLOWED_EMAILS: 'a@example.com', DRIVE_STAFF_ROOT_IDS: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
async function call(path, method = 'GET', body) {
  const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method, headers: { Authorization: 'Bearer a', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const v = await r.json(); assert(r.ok, JSON.stringify(v)); return v;
}
let server, browser;

async function shot(page, target, name, mask = []) {
  const path = `${OUT}/${name}.png`; await mkdir(dirname(path), { recursive: true });
  await page.locator('.work-operation-status').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
  await page.addStyleTag({ content: '.development-indicator,.work-operation-status{visibility:hidden!important}' }).catch(() => {});
  await (target ?? page).screenshot({ path, animations: 'disabled', mask, maskColor: '#d9dfdb' });
  console.log('saved ' + path);
}
async function open(view) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('dialog', d => void d.accept());
  await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: "export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';" }));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html?view=${view}`);
  return page;
}
// 앱에 고정된 실제 직원 이름은 가린다.
const realNames = page => [page.getByText(/신수연|박준규|황영상/)];
const xlsx = async book => ({ name: '자료.xlsx', mimeType: XLSX, buffer: Buffer.from(await book.xlsx.writeBuffer()) });

try {
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(Error('API start timeout')), 10000); api.stdout.on('data', c => { if (c.toString().includes('API running')) { clearTimeout(t); resolve(); } }); api.once('exit', code => { clearTimeout(t); reject(Error(`API exit ${code}`)); }); });
  const id = randomUUID();
  await call('recipients/bulk-drafts', 'POST', { rows: [{ id, name: '김미소', birthDate: '1940-01-01', longTermCareNumber: 'L1234567890', phone: '010-0000-0000', address: '가상 주소', careGrade: '3등급' }] });
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE recipients SET is_draft=0,service_start_date='2026-01-01',service_end_date='2027-12-31',contract_registered_date='2026-01-01',contract_expired_date='2027-12-31' WHERE id=?").run(id); db.close();
  server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: { '/api': `http://127.0.0.1:${port}` } }, logLevel: 'error' }); await server.listen();
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });

  // 1. 수급자 목록 가져오기
  {
    const page = await open('recipients');
    await page.getByRole('button', { name: '엑셀로 등록·업데이트', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '엑셀로 등록·업데이트', exact: true }); await dialog.waitFor();
    await shot(page, dialog, 'recipientList/before');
    const source = await importWorkbook({ rows: [['김미소', '4등급', '1940-01-01', '', '', '', '2026-01-01', '2026-01-01', '2027-12-31', '2029-12-31'], ['박새봄', '3등급', '1950-02-02', '', '', '가상 주소 2', '', '2026-01-01', '2026-12-31']] });
    await dialog.getByLabel('수급자 목록 XLSX', { exact: true }).setInputFiles({ name: source.filename, mimeType: XLSX, buffer: Buffer.from(source.file, 'base64') });
    await dialog.locator('.recipient-import-row').first().waitFor();
    await dialog.locator('.recipient-import-body').evaluate(n => { n.scrollTop = 0; });
    await shot(page, dialog, 'recipientList/preview');
    const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('목록').addRow(['번호', '메모']);
    await dialog.getByLabel('수급자 목록 XLSX', { exact: true }).setInputFiles(await xlsx(wrong));
    await dialog.getByRole('alert').waitFor();
    await shot(page, dialog, 'recipientList/error');
    await page.close();
  }

  // 2. 롱텀케어 계획 가져오기
  {
    const page = await open('recipients');
    await page.getByRole('button', { name: '롱텀케어 계획 가져오기', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '급여제공계획·수급자 가져오기', exact: true }); await dialog.waitFor();
    await shot(page, dialog, 'carePlan/before');
    const source = await carePlanWorkbook([carePlanExample({ name: '김미소', number: 'L1234567890', birthDate: '1940-01-01' }), carePlanExample({ name: '박새봄', number: 'L2222222222', birthDate: '1950-02-02', planNumber: 'L22222222220001' })]);
    await dialog.getByLabel('롱텀케어 계획 내역 XLSX', { exact: true }).setInputFiles({ name: source.filename, mimeType: XLSX, buffer: Buffer.from(source.file, 'base64') });
    await dialog.getByRole('button', { name: '선택한 원본·수급자 함께 반영', exact: true }).waitFor();
    await shot(page, dialog, 'carePlan/preview');
    await dialog.getByRole('button', { name: '선택한 원본·수급자 함께 반영', exact: true }).click();
    await dialog.getByRole('region', { name: '계획 가져오기 결과', exact: true }).waitFor();
    await shot(page, dialog, 'carePlan/done');
    await page.close();
  }

  // 3. 라운딩 전송내용
  {
    const page = await open('visits');
    const input = page.getByLabel('전송내용 엑셀 등록');
    await input.waitFor(); await page.waitForFunction(() => !document.querySelector('input[type=file]')?.disabled, undefined, { timeout: 15000 });
    const toolbar = input.locator('xpath=ancestor::div[1]');
    await shot(page, null, 'visits/before', realNames(page));
    const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('전송내용');
    sheet.addRow(['전송내용']);
    sheet.addRow(['수급자명', '인정번호', '서비스관리자명', '시작시간', '종료시간', '사용여부', '급여종류']);
    sheet.addRow(['김미소', 'L1234567890', '사회복지사', `${MONTH}-02 10:00`, `${MONTH}-02 10:30`, '사용', '요양']);
    sheet.addRow(['김미소', 'L1234567890', '사회복지사', `${MONTH}-31 10:00`, `${MONTH}-31 10:30`, '사용', '요양']);
    await input.setInputFiles(await xlsx(book));
    await page.locator('[role=status].work-notice, [role=alert].work-day-error').first().waitFor({ timeout: 15000 });
    await shot(page, null, 'visits/done', realNames(page));
    const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('전송내용').addRow(['수급자명', '메모']);
    await input.setInputFiles(await xlsx(wrong));
    await page.locator('[role=alert].work-day-error').waitFor({ timeout: 15000 });
    await shot(page, null, 'visits/error', realNames(page));
    await page.close();
  }

  // 4. 희망이음 직원 가져오기
  {
    const page = await open('staffDirectory');
    await page.getByRole('button', { name: '희망이음 가져오기' }).click();
    const dialog = page.getByRole('dialog', { name: '희망이음 가져오기' }); await dialog.waitFor();
    await shot(page, dialog, 'staffImport/before');
    const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('인력변경관리');
    sheet.addRow(['성명', '생년월일', '직종', '입사일', '퇴사일', '재직상태', '입사보고상태']);
    sheet.addRow(['박하늘', '1975-03-03', '요양보호사', '2026-03-02', '', '재직', '보고완료']);
    sheet.addRow(['이가람', '1980-04-04', '요양보호사', '2026-05-01', '', '재직', '미보고']);
    await dialog.locator('input[type=file]').setInputFiles(await xlsx(book));
    await dialog.getByLabel('가져오기 요약').waitFor({ timeout: 15000 });
    await shot(page, dialog, 'staffImport/preview');
    const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('목록').addRow(['번호', '메모']);
    await dialog.locator('input[type=file]').setInputFiles(await xlsx(wrong));
    await dialog.locator('[role=alert], .error-banner').first().waitFor({ timeout: 15000 });
    await shot(page, dialog, 'staffImport/error');
    await page.close();
  }
} finally {
  await browser?.close(); await server?.close();
  if (api.exitCode === null) { api.kill(); await once(api, 'exit'); }
  await new Promise(r => auth.close(r)); await rm(dir, { recursive: true, force: true });
}
