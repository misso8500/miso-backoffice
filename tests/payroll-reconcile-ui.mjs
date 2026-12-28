import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { openScreen } from './ui-navigation.mjs';
import { reconcileMonth } from '../shared/payroll-reconcile.mjs';
import { defaultPayrollSettings } from '../shared/payroll-rules.mjs';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
// 가명 합성 데이터만 사용한다.
const line = (name, annualLeave) => ({ workerKey: name, workerName: name, hours: 60, wage: 13000,
  items: { base: 619200, weeklyHoliday: 122820, weeklyHolidayHours: 3, annualLeave }, gross: 742020 + annualLeave, taxable: 742020 + annualLeave,
  deductions: { incomeTax: 0, localTax: 0, pension: 0, health: 0, care: 0, employment: 0 }, deductionTotal: 0, copay: 0, net: 742020 + annualLeave,
  severance: 65000, employer: { employment: 8970 } });
const monthly = { workerKey: 'm', workerName: '가명 월급', hours: 0, items: { base: 2000000 }, gross: 2000000, taxable: 2000000, deductions: {}, deductionTotal: 0, copay: 0, net: 2000000, severance: 0, employer: { employment: 23000 } };
const s = defaultPayrollSettings(2026);
const body = year => ({ year, taxTable: false, months: year !== 2026 ? [] : [
  { month: '2026-01', ...reconcileMonth([line('가명 대조', 37980), monthly], s) },
  { month: '2026-02', ...reconcileMonth([line('가명 바뀜', 40000)], s) }] });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport }), errors = [], writes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().includes('/api/work/payroll') && r.method() !== 'GET') writes.push(r.url()); });
    await page.route('**/src/auth.ts', route => route.fulfill({ contentType: 'application/javascript', body: "export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';" }));
    await page.route(/\/api\/work\/payroll\/reconcile\?year=(\d+)$/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body(Number(new URL(route.request().url()).searchParams.get('year')))) }));
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page, '급여 계산 대조');
    await page.getByRole('heading', { name: '급여 계산 대조', level: 1 }).waitFor();
    if (new Date().getFullYear() !== 2026) await page.getByLabel('연도').selectOption('2026');
    const table = page.getByRole('table', { name: '2026-01 급여 계산 대조' });
    await table.waitFor();
    assert.equal(await table.locator('.ds-chip[data-tone="warn"]').count(), 0, '1월은 차이 없음');
    await table.getByText('입력값 없음 · 대조 불가').waitFor();
    assert.ok(await table.locator('tfoot').getByText('합계').isVisible());
    await page.getByRole('button', { name: /2월/ }).click();
    const feb = page.getByRole('table', { name: '2026-02 급여 계산 대조' });
    await feb.waitFor();
    assert.ok(await feb.locator('.ds-chip[data-tone="warn"]').count() >= 1, '바꾼 값은 warn');
    await feb.getByText('-2,020').first().waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'fits the screen width');
    assert.deepEqual(writes, []); assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: payroll-reconcile ui');
} finally { await browser.close(); await server.close(); }
