import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
if (!process.env.WORK_UI_PLAYWRIGHT_MODULE || !process.env.WORK_UI_CHROME_PATH) {
  console.log('SKIP: design-visual-ui needs local Playwright/Chrome env');
  process.exit(0);
}
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
const failures = [];
try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined), headless: true, args: ['--disable-gpu', '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'] });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date('2026-12-27T00:00:00Z') });
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    await page.route('**/api/**', r => r.fulfill({ json: [] }));
    await page.goto(server.resolvedUrls.local[0] + 'tests/fixtures/design-gallery-ui.html?view=designGallery');
    await page.locator('#design-gallery').waitFor();
    await page.addStyleTag({ content: '* { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
    await page.evaluate(() => document.fonts.ready);
    const wide = viewport.width >= 768;

    // GuideSlide: close, then a reload keeps it hidden (checked last so the screenshot shows the card).
    const guide = page.getByRole('complementary', { name: '안내' });
    await guide.waitFor();

    // long chip is clipped and keeps the full text in title
    const longChip = page.locator('.dg-long-chip .ds-chip');
    const text = await longChip.locator('.ds-chip-text').evaluate(el => ({ over: el.scrollWidth > el.clientWidth, full: el.textContent }));
    assert.ok(text.over, 'long chip text is truncated');
    assert.equal(await longChip.getAttribute('title'), text.full);
    assert.equal(text.full.length, 40);

    // screenshot first, with everything closed
    // Grow the viewport to the page so fixed parts (guide card, tab bar, side menu) sit where they do on a tall screen instead of floating mid-page.
    const full = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
    await page.setViewportSize({ width: viewport.width, height: full });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(200);
    const shot = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await page.setViewportSize(viewport);
    const file = new URL(`./visual-baseline/design-gallery-${viewport.width}.png`, import.meta.url);
    if (process.env.UPDATE_VISUAL === '1') await writeFile(file, shot);
    else {
      let base = null;
      try { base = await readFile(file); } catch { /* missing baseline */ }
      if (!base || !base.equals(shot)) {
        await mkdir(new URL('../tmp/visual-diff/', import.meta.url), { recursive: true });
        await writeFile(new URL(`../tmp/visual-diff/design-gallery-${viewport.width}.png`, import.meta.url), shot);
        failures.push(`${viewport.width}px screenshot differs from baseline (new one in tmp/visual-diff/)`);
      }
    }

    // panel
    const opener = page.getByRole('button', { name: '패널 열기', exact: true });
    await opener.click();
    const panel = page.getByRole('dialog', { name: '견본 패널' });
    await panel.waitFor();
    const pbox = await panel.boundingBox();
    if (wide) {
      const gbox = await page.locator('.ds-grid-scroll').boundingBox();
      assert.ok(pbox.x >= gbox.x + gbox.width || gbox.x >= pbox.x + pbox.width, 'panel does not overlap the grid');
      await page.evaluate(() => window.scrollTo(0, 600));
      const sbox = await panel.boundingBox();
      assert.ok(sbox.y >= 0 && sbox.y + Math.min(sbox.height, 100) <= viewport.height, 'sticky panel stays in the viewport after scroll');
      assert.ok(sbox.y < viewport.height);
    } else {
      assert.ok(pbox.y >= viewport.height / 2, `sheet top ${pbox.y} is in the lower half`);
    }
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '패널 열기');

    // guide close persists across reload
    await guide.getByRole('button', { name: '닫기', exact: true }).click();
    assert.equal(await guide.count(), 0);
    await page.reload();
    await page.locator('#design-gallery').waitFor();
    assert.equal(await page.getByRole('complementary', { name: '안내' }).count(), 0, 'guide stays hidden after reload');

    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.deepEqual(failures, []);
  console.log('PASS: design gallery behaviour and screenshot baselines (1440, 390)');
} finally { await browser?.close(); await server.close(); }
