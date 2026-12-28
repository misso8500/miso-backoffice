import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { openScreen } from './ui-navigation.mjs';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');

const holidays2027 = ['2027-01-01', '2027-03-01'];
const view = (state) => ({
  year: 2027, verified: false, overridden: state.version > 0, version: state.version,
  rates: { visit: state.visit, limits: state.limits, verified: false, source: '언론 보도, 공식 고시 확인 전', overriddenKeys: state.keys },
  holidays: { dates: [...new Set([...holidays2027.filter(d => !state.removed.includes(d)), ...state.added])].sort(), added: state.added, removed: state.removed, defaults: holidays2027, verified: false, source: '월력 자료' },
});
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let accept = true; page.on('dialog', dialog => void (accept ? dialog.accept() : dialog.dismiss()));
    await page.route('**/src/auth.ts', route => route.fulfill({ contentType: 'application/javascript', body: "export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';" }));
    const state = { version: 0, keys: [], added: [], removed: [], limits: { '1등급': 2891400, '2등급': 2682300, '3등급': 1586300, '4등급': 1462000, '5등급': 1254900, '인지지원등급': 700200 }, visit: { 30: null, 60: null, 90: null, 120: null, 150: null, 180: 59190, 210: null, 240: null } };
    const puts = []; let conflict = false;
    await page.route('**/api/work/care-settings/2027', async route => {
      const request = route.request();
      if (request.method() === 'PUT') {
        const body = request.postDataJSON(); puts.push(body);
        if (conflict) { conflict = false; state.version += 1; state.visit[60] = 11111; await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: '다른 곳에서 먼저 저장했습니다. 새로 불러온 뒤 다시 저장해 주세요.' }) }); return; }
        for (const [k, v] of Object.entries(body.rates.visit)) { state.visit[k] = v; state.keys.push(`visit:${k}`); }
        for (const [k, v] of Object.entries(body.rates.limits)) { state.limits[k] = v; state.keys.push(`limit:${k}`); }
        state.added = body.holidays.added; state.removed = body.holidays.removed; state.version += 1;
      }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(view(state)) });
    });
    // The year select starts on the current year (2026 or later); mock 2026 too so the screen loads wherever the clock is.
    await page.route(/\/api\/work\/care-settings\/(2026|2028|2029|2030)$/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...view(state), year: 2026 }) }));
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page, '수가·공휴일 설정');
    await page.getByRole('heading', { name: '수가·공휴일 설정', level: 1 }).waitFor();
    await page.getByLabel('설정 연도', { exact: true }).selectOption('2027');
    const field = page.getByLabel('60분 수가', { exact: true });
    await field.waitFor();
    // Guard: the stylesheet is really applied (it once shipped empty).
    const styled = await page.evaluate(() => ({ grid: getComputedStyle(document.querySelector('.care-settings-grid')).display, columns: getComputedStyle(document.querySelector('.care-settings-grid')).gridTemplateColumns.split(' ').length, input: document.querySelector('#care-visit-60').getBoundingClientRect().height }));
    assert.equal(styled.grid, 'grid'); assert(styled.input >= 44, `input height ${styled.input}`);
    assert.equal(styled.columns, viewport.width > 720 ? 2 : 1);
    if (process.env.CARE_SHOT) await page.screenshot({ path: `${process.env.CARE_SHOT}-${viewport.width}.png`, fullPage: true });
    assert.equal(await page.getByLabel('180분 수가', { exact: true }).inputValue(), '59,190');
    assert((await page.getByText('확인 필요', { exact: true }).count()) >= 2, 'unverified cells show 확인 필요');
    const save = page.getByRole('button', { name: '저장', exact: true });
    assert(await save.isDisabled(), 'nothing to save yet');
    await field.fill('26,500');
    assert.equal(await field.inputValue(), '26,500');
    // Cancelling the unsaved-changes confirm keeps the screen; on phones the menu sheet closes too.
    accept = false;
    await openScreen(page, '기관 연락처·공문 서식');
    await page.getByRole('dialog', { name: '내 기록·서류철 화면 목록' }).waitFor({ state: 'hidden' });
    assert.equal(await field.inputValue(), '26,500');
    accept = true;
    await page.getByLabel('추가할 공휴일', { exact: true }).fill('2027-05-20');
    await page.getByRole('button', { name: '공휴일 추가', exact: true }).click();
    await page.getByText('2027-05-20', { exact: true }).waitFor();
    await page.getByRole('button', { name: '2027-03-01 삭제', exact: true }).click();
    // 409: the server message shows and the latest values reload.
    conflict = true;
    await save.click();
    await page.getByRole('alert').getByText(/다른 곳에서 먼저 저장/).waitFor();
    assert.equal(await field.inputValue(), '26,500', 'edits stay visible after a conflict');
    await page.getByRole('button', { name: '최신 값 불러오기', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#care-visit-60')?.value === '11,111');
    await field.fill('26500');
    await page.getByLabel('추가할 공휴일', { exact: true }).fill('2027-05-20');
    await page.getByRole('button', { name: '공휴일 추가', exact: true }).click();
    await page.getByRole('button', { name: '2027-03-01 삭제', exact: true }).click();
    await save.click();
    await page.getByText('2027년 설정을 저장했습니다.', { exact: true }).waitFor();
    const last = puts.at(-1);
    assert.equal(last.version, 1);
    assert.equal(last.rates.visit['60'], 26500);
    assert.equal(typeof last.rates.visit['60'], 'number');
    assert.deepEqual(last.holidays, { added: ['2027-05-20'], removed: ['2027-03-01'] });
    assert.equal(await field.inputValue(), '26,500');
    // Confirming the limits block as shown makes all six limits saved values.
    assert(await save.isDisabled());
    await page.getByRole('button', { name: '월 한도액 이 값 확인함', exact: true }).click();
    assert(await save.isEnabled(), 'confirming makes the screen dirty');
    await save.click();
    await page.getByText('2027년 설정을 저장했습니다.', { exact: true }).waitFor();
    assert.deepEqual(Object.keys(puts.at(-1).rates.limits).sort(), ['1등급', '2등급', '3등급', '4등급', '5등급', '인지지원등급'].sort());
    assert.equal(puts.at(-1).rates.limits['1등급'], 2891400);
    // Inputs stop at 100,000,000.
    await field.fill('999999999');
    assert.equal(await field.inputValue(), '26,500');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'fits the screen width');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('care-settings ui ok');
} finally { await browser.close(); await server.close(); }
