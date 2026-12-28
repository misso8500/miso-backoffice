import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
if (!process.env.WORK_UI_PLAYWRIGHT_MODULE || !process.env.WORK_UI_CHROME_PATH) {
  console.log('SKIP: memo-sort-ui needs local Playwright/Chrome env');
  process.exit(0);
}
const { chromium } = await import(pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href);
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
const memoRow = (id, title, relatedName = '') => ({ id, title, relatedName, createdAt: '2026-12-26T03:00:00Z', closedAt: null, dueDate: null, assigneeId: null });
try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH, headless: true, args: ['--disable-gpu', '--font-render-hinting=none'] });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const wide = viewport.width >= 768;
    const tag = `[${viewport.width}]`;
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date('2026-12-27T00:00:00Z') });
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    // 가상 상태: 서버가 들고 있는 포스트잇과 이관 기록
    const all = [memoRow('m1', '가나다 11일 미전송(응급실)'), memoRow('m2', '어제 차량 사용 120 → 1977'), memoRow('m3', '직원상담일지 4건 작성')];
    const closed = new Set();
    let transfers = [];
    let failTransfer = false;
    const calls = { memoLists: 0, transfer: [], undo: [], befores: [] };
    await page.route('**/api/**', route => {
      const req = route.request();
      const u = new URL(req.url());
      const p = u.pathname;
      if (p === '/api/recipients') return route.fulfill({ json: [{ id: 'r1', name: '가나다' }, { id: 'r2', name: '라마바' }] });
      if (p === '/api/work/quick-memos' && req.method() === 'GET') {
        calls.memoLists++;
        const before = u.searchParams.get('before');
        if (before) calls.befores.push(before);
        const open = all.filter(m => !closed.has(m.id));
        // 두 쪽으로 나눠 `next` 따라가기도 함께 확인한다.
        if (!before) return route.fulfill({ json: { items: open.slice(0, 2), next: open.length > 2 ? 'cursor-2' : null } });
        return route.fulfill({ json: { items: open.slice(2), next: null } });
      }
      if (p === '/api/work/payroll/requests' && req.method() === 'GET') {
        calls.workerMonths = [...(calls.workerMonths ?? []), u.searchParams.get('month')];
        return route.fulfill({ json: { requests: [], workers: [{ key: '["가명일","1970-01-01"]', name: '가명일' }] } });
      }
      if (p === '/api/work/memo-transfers' && req.method() === 'GET') return route.fulfill({ json: { items: transfers } });
      let m = p.match(/^\/api\/work\/quick-memos\/([^/]+)\/transfer$/);
      if (m && req.method() === 'POST') {
        const body = req.postDataJSON();
        calls.transfer.push(body);
        if (failTransfer) return route.fulfill({ status: 409, json: { error: '동료가 이미 옮겼습니다.' } });
        closed.add(m[1]);
        const memo = all.find(x => x.id === m[1]);
        const transfer = { id: `t${transfers.length + 1}`, memoId: m[1], memoTitle: memo.title, destination: body.destination, target: {}, createdAt: '2026-12-27T00:00:00Z', createdBy: 'test', undoneAt: null };
        transfers = [transfer, ...transfers];
        return route.fulfill({ json: { memo: { id: m[1] }, transfer } });
      }
      m = p.match(/^\/api\/work\/memo-transfers\/([^/]+)\/undo$/);
      if (m && req.method() === 'POST') {
        calls.undo.push(m[1]);
        const t = transfers.find(x => x.id === m[1]);
        closed.delete(t.memoId);
        transfers = transfers.map(x => x.id === t.id ? { ...x, undoneAt: '2026-12-27T00:00:10Z' } : x);
        return route.fulfill({ json: { memo: { id: t.memoId }, transfer: transfers.find(x => x.id === t.id) } });
      }
      return route.fulfill({ json: [] });
    });
    // 이름이 명단과 달라도 담당자를 쓸 수 있도록 마지막으로 고른 담당자를 심어 둔다.
    await page.addInitScript(() => { try { localStorage.setItem('miso:memo-sort-assignee:test', 'staff-shin-suyeon'); } catch {} });
    await page.goto(server.resolvedUrls.local[0] + 'tests/fixtures/design-gallery-ui.html?view=memoSort');
    const cards = page.locator('.memo-sort-board .ds-postit');
    await cards.first().waitFor();
    assert.equal(await cards.count(), 3, `${tag} 두 쪽에 나뉜 포스트잇 3장을 모두 읽는다`);
    assert.deepEqual(calls.befores, ['cursor-2'], `${tag} next를 ?before=로 따라간다`);
    assert.match(await page.locator('.memo-sort-count').innerText(), /3장/);

    await page.getByRole('complementary', { name: '안내' }).getByRole('button', { name: '닫기', exact: true }).click();

    // 첫 카드: 패널, ★ 추천, 날짜
    await cards.nth(0).click();
    const panel = page.locator('.memo-sort-panel');
    await panel.waitFor();
    assert.match(await panel.getByRole('button', { name: /RFID 사유/ }).innerText(), /★ 추천/, `${tag} RFID 사유에 ★ 추천`);
    await page.waitForFunction(() => [...document.querySelectorAll('.memo-sort-destinations button')].some(b => /RFID/.test(b.textContent) && b.getAttribute('aria-pressed') === 'true'));
    const dateInput = panel.locator('label', { hasText: '날짜' }).locator('input');
    assert.equal(await dateInput.inputValue(), '2026-12-11', `${tag} 날짜 칸`);
    const move = page.getByRole('button', { name: '옮기기', exact: true });
    const recipientSelect = panel.locator('label', { hasText: '수급자' }).locator('select');

    // 수급자 비면 비활성, 고르면 활성
    await recipientSelect.selectOption('');
    assert.equal(await move.isDisabled(), true, `${tag} 수급자 없으면 비활성`);
    await recipientSelect.selectOption({ label: '가나다' });
    assert.equal(await move.isDisabled(), false, `${tag} 수급자 고르면 활성`);

    // 409: 서버 문장이 한 줄로 보이고 목록을 다시 읽는다
    failTransfer = true;
    const listsBefore = calls.memoLists;
    await move.click();
    const alert = page.locator('.memo-sort-message');
    await alert.waitFor();
    assert.equal(await alert.innerText(), '동료가 이미 옮겼습니다.', `${tag} 409 메시지`);
    assert.equal(await alert.evaluate(el => el.getClientRects().length), 1, `${tag} 메시지는 한 줄`);
    await page.waitForFunction(() => true);
    await page.waitForTimeout(200);
    assert.ok(calls.memoLists > listsBefore, `${tag} 실패 뒤 목록 다시 읽기`);
    assert.equal(await cards.count(), 3, `${tag} 409에서는 카드 그대로`);
    failTransfer = false;

    // 성공: body, 딱지, 사라짐, 두 번째 카드 선택
    // 409 뒤에도 같은 카드가 선택된 채 남는다.
    assert.equal(await cards.nth(0).getAttribute('data-selected') !== null, true, `${tag} 409 뒤에도 선택 유지`);
    await recipientSelect.selectOption({ label: '가나다' });
    calls.transfer.length = 0;
    await move.click();
    await page.locator('.ds-postit-badge', { hasText: '→ RFID 사유' }).waitFor();
    assert.deepEqual(calls.transfer, [{ destination: 'rfid', recipientId: 'r1', date: '2026-12-11', assigneeId: 'staff-shin-suyeon' }], `${tag} transfer body`);
    // (b) 흐려진 카드의 딱지는 또렷하고 제목은 흐리다
    const fade = await page.locator('.ds-postit[data-dimmed]').first().evaluate(el => ({
      badge: getComputedStyle(el.querySelector('.ds-postit-badge')).opacity, title: getComputedStyle(el.querySelector('.ds-postit-title')).opacity }));
    assert.equal(fade.badge, '1', `${tag} 딱지 opacity 1`);
    assert.ok(+fade.title < 1, `${tag} 제목은 흐림(${fade.title})`);
    assert.equal(await page.locator('.ds-postit[data-selected] .ds-postit-title').innerText(), '어제 차량 사용 120 → 1977', `${tag} 두 번째 카드 선택`);
    await page.locator('.ds-postit-badge').waitFor({ state: 'detached', timeout: 4000 });
    assert.equal(await cards.count(), 2, `${tag} 옮긴 카드는 사라짐`);

    // 좁은 화면에서는 시트가 보드와 목록을 덮으므로 닫고 누른다.
    const closeSheet = async () => { if (!wide && await panel.count()) { await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' }); } };
    await closeSheet();

    // 방금 옮긴 것 → 되돌리기
    const recent = page.locator('.memo-sort-recent');
    await recent.getByRole('button', { name: '되돌리기' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.memo-sort-board .ds-postit').length === 3);
    assert.deepEqual(calls.undo, ['t1'], `${tag} undo 요청`);
    assert.equal(await cards.filter({ hasText: '가나다 11일' }).count(), 1, `${tag} 카드가 보드로 돌아옴`);

    // (a) 흐리는 1.2초 안에 되돌려도 카드는 보이고 눌린다
    await closeSheet();
    await cards.filter({ hasText: '가나다 11일' }).click();
    await recipientSelect.selectOption({ label: '가나다' });
    await move.click();
    await page.locator('.ds-postit-badge').waitFor();
    await closeSheet();
    await recent.getByRole('button', { name: '되돌리기' }).first().click();
    await page.waitForTimeout(1800);
    const restored = cards.filter({ hasText: '가나다 11일' });
    assert.equal(await restored.count(), 1, `${tag} 빠른 되돌리기 뒤 카드 유지`);
    assert.equal(await restored.getAttribute('data-dimmed'), null, `${tag} 흐림 해제`);
    assert.equal(await restored.locator('.ds-postit-title').evaluate(el => getComputedStyle(el).opacity), '1');
    assert.equal(await page.locator('.ds-postit-badge').count(), 0);
    await restored.click();
    assert.equal(await restored.getAttribute('data-selected') !== null, true, `${tag} 되돌린 카드 클릭 가능`);

    // 390: 시트가 아래에 열리고 Tab이 시트 밖으로 나가지 않는다
    if (!wide) {
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      const box = await dialog.boundingBox();
      assert.ok(Math.abs(box.y + box.height - viewport.height) <= 1 && box.height <= viewport.height * 0.85 + 1, `${tag} 시트가 아래에 붙어 열림 y=${box.y} h=${box.height}`);
      await recipientSelect.selectOption({ label: '가나다' }); // 옮기기가 켜져야 Tab이 닿는다
      await page.evaluate(() => document.activeElement?.blur());
      let reached = false; const seen = [];
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        const state = await page.evaluate(() => ({ inside: !!document.activeElement?.closest('[role="dialog"]'), text: document.activeElement?.textContent?.trim() }));
        assert.ok(state.inside, `${tag} 포커스가 시트 밖으로 나감: ${state.text}`);
        seen.push(state.text); if (state.text === '옮기기') { reached = true; }
      }
      assert.ok(reached, `${tag} Tab으로 옮기기까지 간다: ${seen.slice(0, 12).join(' / ')}`);
    }

    // 급여 적용 요청: 직원(급여대장 인원)·귀속월·항목·금액
    if (!wide) { await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' }); }
    await cards.filter({ hasText: '어제 차량' }).click();
    await panel.getByRole('button', { name: /급여 적용 요청/ }).click();
    const workerSelect = panel.locator('label', { hasText: '직원' }).locator('select');
    await page.waitForFunction(() => [...document.querySelectorAll('.memo-sort-inputs option')].some(o => o.textContent === '가명일'));
    assert.equal(calls.workerMonths.at(-1), '2026-12', `${tag} 귀속월 기본값`);
    assert.match(await page.locator('.memo-sort-effects').innerText(), /급여 적용 요청 1건 · 오늘 업무일지에 1줄/, `${tag} 함께 생기는 것`);
    assert.equal(await move.isDisabled(), true, `${tag} 직원·항목 전에는 비활성`);
    await workerSelect.selectOption({ label: '가명일' });
    await panel.locator('label', { hasText: '항목' }).locator('input').fill('차량동행');
    await panel.locator('label', { hasText: '금액' }).locator('input').fill('12000');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${tag} 가로 넘침 없음`);
    calls.transfer.length = 0;
    await move.click();
    await page.locator('.ds-postit-badge', { hasText: '→ 급여 적용 요청' }).waitFor();
    assert.deepEqual(calls.transfer, [{ destination: 'payroll', month: '2026-12', workerKey: '["가명일","1970-01-01"]', item: '차량동행', amount: 12000, assigneeId: 'staff-shin-suyeon' }], `${tag} payroll body`);

    assert.deepEqual(errors, [], `${tag} pageerror`);
    await page.close();
  }
  console.log('PASS: memo sort screen (1440, 390)');
} finally { await browser?.close(); await server.close(); }
