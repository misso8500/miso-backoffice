// 업무 점검표(docs/guides/index.html) 동작 확인.
// 실행: WORK_UI_PLAYWRIGHT_MODULE=… node tests/guides-page-ui.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const url = pathToFileURL(resolve('docs/guides/index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const results = [];
async function check(name, fn) {
  try { await fn(); results.push('PASS ' + name); } catch (e) { results.push('FAIL ' + name + ': ' + e.message); }
}
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  const card = id => page.locator(`[data-step="${id}"]`);

  await check('persists verdict', async () => {
    await card('prepare').getByRole('radio', { name: '막힘' }).check();
    await card('prepare').getByLabel('메모').fill('어느 메뉴인지 몰랐음');
    await card('prepare').getByLabel('메모').blur();
    await page.reload();
    assert.equal(await card('prepare').getByRole('radio', { name: '막힘' }).isChecked(), true);
    assert.equal(await card('prepare').getByLabel('메모').inputValue(), '어느 메뉴인지 몰랐음');
  });

  await check('summary lists blockers', async () => {
    await page.goto(url + '#rfid');
    await card('upload').getByRole('radio', { name: '통과' }).check();
    const summary = page.locator('#summary');
    assert.match(await summary.textContent(), /RFID 전송내용 › 준비/);
    assert.doesNotMatch(await summary.textContent(), /RFID 전송내용 › 올리기/);
    await card('upload').getByRole('radio', { name: '안내 필요' }).check();
    assert.match(await summary.textContent(), /RFID 전송내용 › 올리기/);
  });

  await check('summary spans guides and links back', async () => {
    await page.goto(url + '#copay');
    await card('upload').getByRole('radio', { name: '막힘' }).check();
    const summary = page.locator('#summary');
    assert.match(await summary.textContent(), /본인부담금 종합현황 › 올리기와 결과 확인/);
    assert.match(await summary.textContent(), /RFID 전송내용 › 준비/);
    await summary.getByRole('link', { name: /RFID 전송내용 › 준비/ }).click();
    await page.locator('[data-step="prepare"]').getByText('구분 전체로 검색').waitFor();
    assert.equal(await page.locator('#nav [aria-current="page"]').innerText(), 'RFID 전송내용');
  });

  await check('pending guide shows no verdict cards', async () => {
    await page.goto(url + '#carePlan');
    await page.getByText('이 업무의 미리보기는 아직 준비 중입니다.').waitFor();
    assert.equal(await page.locator('.verdict').count(), 0);
  });

  await check('every guide image exists', async () => {
    for (const id of ['rfid', 'calendar', 'copay', 'worklog', 'claim', 'compare', 'history']) {
      await page.goto(url + '#' + id);
      for (const tab of await page.locator('.tabs button').all()) await tab.click();
      await page.waitForTimeout(150);
      assert.equal(await page.getByText('미리보기 없음').count(), 0, id);
    }
  });

  await check('developer edits path and observation, kept after reload', async () => {
    await page.goto(url + '#copay');
    await page.getByRole('button', { name: '편집 모드' }).click();
    await page.getByLabel(/받는 경로/).first().fill('롱텀케어 › 급여관리 › *본인부담금 종합현황 › 엑셀');
    await page.getByLabel(/개발 측 관찰/).nth(1).fill('새 관찰 한 줄');
    await page.getByRole('button', { name: '이 업무 저장' }).click();
    await page.locator('#edit-state').getByText(/저장됨/).waitFor();
    await page.getByRole('button', { name: '편집 끝내기' }).click();
    await page.reload();
    const prepare = page.locator('[data-step="prepare"]');
    await prepare.locator('.path .key').getByText('본인부담금 종합현황').waitFor();
    assert.equal(await prepare.getByText('받는 곳 확인 필요', { exact: false }).count(), 0);
    await page.locator('[data-step="upload"]').getByText('새 관찰 한 줄').waitFor();
    await page.getByRole('button', { name: '편집 모드' }).click();
    await page.getByRole('button', { name: '기본값으로 되돌리기' }).click();
    await page.getByRole('button', { name: '편집 끝내기' }).click();
    await page.locator('[data-step="prepare"]').getByText('받는 곳 확인 필요', { exact: false }).waitFor();
  });

  await check('judge is the developer, never 대표', async () => {
    await page.goto(url + '#rfid');
    assert.equal(await page.locator('legend').first().innerText(), '개발자 판정');
    assert.doesNotMatch(await page.locator('body').innerText(), /대표/);
  });

  await check('missing image fallback', async () => {
    const p2 = await context.newPage();
    await p2.route('**/shots/rfid/monthly-wrong-file.png', r => r.abort());
    await p2.goto(url);
    await p2.locator('[data-step="failure"]').getByText('미리보기 없음').waitFor({ timeout: 3000 });
    await p2.close();
  });

  await check('no horizontal overflow at 390px', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  });

  await check('no script errors', async () => assert.deepEqual(errors, []));
} finally { await browser.close(); }
console.log(results.join('\n'));
if (results.some(r => r.startsWith('FAIL'))) process.exit(1);
