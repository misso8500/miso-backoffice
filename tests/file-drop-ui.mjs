import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
const mod = process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core';
const { chromium } = await import(mod);
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined), headless: true, args: ['--disable-gpu'] });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    await page.route('**/api/**', r => r.fulfill({ json: [] }));
    await page.goto(server.resolvedUrls.local[0] + 'tests/fixtures/design-gallery-ui.html?view=designGallery');
    await page.locator('#design-gallery').waitFor();
    const xlsx = n => ({ name: n, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('x') });
    await page.getByLabel('급여제공 달력').setInputFiles([xlsx('a.xlsx'), xlsx('b.xlsx')]);
    await page.getByText('2개 받음').waitFor();
    // wrong type is filtered out
    await page.getByLabel('급여제공 달력').setInputFiles([{ name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }, xlsx('d.xlsx')]);
    await page.getByText('1개 받음').waitFor();
    await page.getByRole('button', { name: '다시 올리기' }).first().waitFor();
    assert.ok(await page.getByRole('button', { name: '파일 선택' }).first().isVisible());
    const disabled = page.locator('.ds-file-drop[data-disabled] button');
    assert.equal(await disabled.isDisabled(), true);
    assert.equal(await page.locator('.ds-file-drop[data-disabled] input[type=file]').isDisabled(), true);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(over, false, `no horizontal overflow at ${viewport.width}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('file-drop-ui: OK');
} finally {
  await browser?.close();
  await server.close();
}
