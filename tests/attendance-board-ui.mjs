// 출근부 보드 화면 검사: 가짜 API 응답으로 1440/390에서 보드의 핵심 동작을 확인한다. (tests/staff-records-ui.mjs 가 이미 확인하는 것은 반복하지 않는다.)
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
if (!process.env.WORK_UI_PLAYWRIGHT_MODULE || !process.env.WORK_UI_CHROME_PATH) {
  console.log('SKIP: attendance-board-ui needs local Playwright/Chrome env');
  process.exit(0);
}
const { chromium } = await import(pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href);
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const baseRow = date => ({ date, reviewed: false, kind: 'pending', start: '', end: '', hours: 0, leaveDays: 1, note: '', signature: '', morning: '', afternoon: '', unknown: '', morningNote: '', afternoonNote: '', other: '' });
const monthRows = month => Array.from({ length: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate() }, (_, i) => baseRow(`${month}-${String(i + 1).padStart(2, '0')}`));
const work = date => ({ ...baseRow(date), kind: 'work', start: '09:00', end: '18:00', hours: 8 });
const profile = { staffId: 's1', name: '가나다', organization: '테스트 기관', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8, version: 1 };
const doc = (kind, rows) => ({ kind, period: '2026-12', payload: { profile: { name: '가나다', organization: '테스트 기관', jobTitle: '사회복지사', startTime: '09:00', endTime: '18:00', hours: 8 }, rows, imported: [], submittedAt: null }, version: 1, status: 'draft', sourceHash: 'h', confirmedAt: null });
// 12/22 work 09–18 with RFID 17:50–19:40 (outside hours); 12/23 work 09–18 with a start-only tag.
const freshState = () => ({
  attendance: doc('attendance', monthRows('2026-12').map(r => r.date === '2026-12-22' || r.date === '2026-12-23' ? work(r.date) : r)),
  journal: doc('journal', monthRows('2026-12')),
  puts: [], gets: [],
});
const visits = [{ date: '2026-12-22', recipient: '라마바', start: '17:50', end: '19:40' }, { date: '2026-12-23', recipient: '라마바', start: '17:50', end: '' }];
const executions = [
  { id: 'e1', version: 1, date: '2026-12-22', period: 'morning', content: '수급자 서류 확인', stamped: true },
  { id: 'e2', version: 1, date: '2026-12-22', period: 'unknown', content: '차량 점검' },
];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH, headless: true, args: ['--disable-gpu', '--font-render-hinting=none'] });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const wide = viewport.width >= 768, tag = `[${viewport.width}]`;
    const state = freshState();
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let onDialog = d => d.accept();
    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); return onDialog(d); });
    await page.clock.install({ time: new Date('2026-12-27T00:00:00Z') }); // 서울 2026-12-27 09:00
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    await page.route('**/api/**', route => {
      const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
      if (p === '/api/work/context') return route.fulfill({ json: { me: { id: 'me', name: '나' }, members: [], assignees: [{ id: 's1', name: '가나다' }], references: [], categories: [] } });
      if (p === '/api/work/records/profile') return route.fulfill({ json: profile });
      const m = p.match(/^\/api\/work\/records\/(attendance|journal)\/(\d{4}-\d{2})$/);
      if (!m) return route.fulfill({ status: 404, json: { error: `unstubbed ${p}` } });
      const [, kind, month] = m;
      if (method === 'GET') {
        state.gets.push(`${kind}/${month}`);
        if (month !== '2026-12') return route.fulfill({ json: { document: { ...doc(kind, monthRows(month)), period: month }, executions: [], visits: [], leaveDates: [], attendance: null, sourceHash: 'h', sourceChanged: false } });
        return route.fulfill({ json: kind === 'attendance'
          ? { document: state.attendance, executions, visits, leaveDates: [{ date: '2026-12-12', days: 1 }], attendance: null, sourceHash: 'h', sourceChanged: false }
          : { document: state.journal, executions, visits, journalCandidates: executions, leaveDates: [], attendance: state.attendance, sourceHash: 'h', sourceChanged: false } });
      }
      const body = req.postDataJSON();
      state.puts.push({ kind, month, body });
      const current = state[kind];
      const next = { ...current, version: current.version + 1 };
      if (body.action === 'submit') next.payload = { ...current.payload, submittedAt: body.submittedAt };
      else next.payload = body.payload;
      if (body.action === 'confirm') { next.status = 'confirmed'; next.confirmedAt = '2026-12-27T00:00:00Z'; }
      state[kind] = next;
      return route.fulfill({ json: next });
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/staff-records-ui.html`);
    await page.getByLabel('기록 대상 직원', { exact: true }).selectOption('s1');
    const cell = d => page.getByRole('button', { name: new RegExp(`^12월 ${d}일 .요일( ·|$)`) });
    const text = async d => ((await cell(d).getAttribute('aria-label')).split(' · ')[1] ?? '');
    const panel = page.locator('aside.ds-panel');
    const closePanel = async () => { if (!wide && await panel.isVisible()) await panel.getByRole('button', { name: '닫기', exact: true }).click(); };
    const center = async loc => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    await cell(1).waitFor();
    const guide = page.getByRole('complementary', { name: '안내' });
    await guide.waitFor();

    // 요약 줄
    const summary = page.locator('.attendance-board-summary');
    assert.match(await summary.textContent(), /⚠ 확인 필요 1일/, `${tag} summary`);

    // 12/1~12/5 끌어서 고르기 → 종일 근무
    await cell(1).scrollIntoViewIfNeeded();
    await page.mouse.move(...Object.values(await center(cell(1))));
    await page.mouse.down();
    for (const d of [2, 3, 4, 5]) await page.mouse.move(...Object.values(await center(cell(d))), { steps: 3 });
    await page.mouse.up();
    await panel.getByRole('heading', { name: '5일 선택' }).waitFor();
    const full = panel.getByRole('button', { name: '종일 근무', exact: true });
    // 안내를 열어 둔 채로 버튼이 눌린다: 겹치지 않고, 버튼 중심이 버튼 자신이다.
    const gb = await guide.boundingBox(), fb = await full.boundingBox();
    assert.ok(gb.y + gb.height <= fb.y + 1 || fb.y + fb.height <= gb.y + 1 || gb.x + gb.width <= fb.x + 1 || fb.x + fb.width <= gb.x + 1, `${tag} guide overlaps button`);
    assert.ok(await full.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), `${tag} button covered`);
    await full.click();
    await closePanel();
    for (const d of [1, 2, 3, 4, 5]) assert.equal(await text(d), '09–18', `${tag} day ${d}`);
    assert.equal(await guide.isVisible(), true);

    // 달력은 한 칸 또는 연속 범위만 고른다. 건너뜀: 12/12(연차 계획) 1일, 12/29~12/30(미래) 2일.
    await cell(12).click();
    await panel.getByRole('button', { name: '종일 근무', exact: true }).click();
    assert.match(await panel.locator('.attendance-board-skipped').textContent(), /1일은 건너뛰었습니다\(연차 계획 1\)/, `${tag} plan skip`);
    await closePanel();
    await cell(29).click();
    await closePanel();
    await cell(30).click({ modifiers: ['Shift'] });
    await panel.getByRole('heading', { name: '2일 선택' }).waitFor();
    await panel.getByRole('button', { name: '종일 근무', exact: true }).click();
    assert.match(await panel.locator('.attendance-board-skipped').textContent(), /2일은 건너뛰었습니다\(미래 2\)/, `${tag} future skip`);
    await closePanel();
    assert.deepEqual([await text(12), await text(29), await text(30)], ['미입력', '미입력', '미입력'], `${tag} skipped days unchanged`);

    // 12/22: ⚠ 문장 → RFID에 맞추기
    await closePanel();
    await cell(22).click();
    const issues = panel.getByRole('region', { name: '확인 필요' });
    await issues.getByText('라마바 태그 17:50–19:40이 출퇴근 시간 밖입니다.').waitFor();
    // 포스트잇 칩은 stamped 수행 옆에만 있다.
    const evidence = panel.getByRole('region', { name: '이날의 근거' });
    assert.equal(await evidence.locator('li', { hasText: '수급자 서류 확인' }).locator('.attendance-board-memo').textContent(), '포스트잇');
    assert.equal(await evidence.locator('li', { hasText: '차량 점검' }).locator('.attendance-board-memo').count(), 0);
    await issues.getByRole('button', { name: '시간을 RFID에 맞추기', exact: true }).click();
    await issues.waitFor({ state: 'detached' });
    await closePanel();
    assert.equal(await text(22), '09–19', `${tag} fitted cell`); // 칸은 시 단위(09–19), 정확한 19:40은 저장 본문에서 확인한다.
    assert.doesNotMatch(await summary.textContent(), /⚠/, `${tag} summary after fit`);

    // 12/23: 종료 미전송 칩, 맞추기 비활성
    await cell(23).click();
    await panel.getByText('종료 미전송', { exact: true }).first().waitFor();
    assert.equal(await panel.getByRole('button', { name: '시간을 RFID에 맞추기', exact: true }).isDisabled(), true, `${tag} fit disabled`);
    await closePanel();

    // 12/22 업무 내용: 근거로 채우기
    await cell(22).click();
    await panel.getByRole('button', { name: '근거로 채우기', exact: true }).click();
    assert.equal(await panel.getByLabel('오전 업무 내용').inputValue(), '수급자 서류 확인, 차량 점검');
    assert.match(await panel.getByLabel('오후 업무 내용').inputValue(), /라운딩$/);
    await closePanel();

    // 저장하지 않은 수정이 있을 때 월을 바꾸면 확인 창 → 취소하면 그대로
    const getsBefore = state.gets.length;
    onDialog = d => d.dismiss();
    dialogs.length = 0;
    await page.getByLabel('작성 월', { exact: true }).fill('2026-11');
    await page.waitForTimeout(300);
    assert.deepEqual(dialogs, ['저장하지 않은 내용을 닫고 이동할까요?'], `${tag} confirm dialog`);
    assert.equal(await page.getByLabel('작성 월', { exact: true }).inputValue(), '2026-12');
    assert.equal(state.gets.length, getsBefore, `${tag} month reloaded despite dismiss`);
    assert.equal(await text(1), '09–18');
    onDialog = d => d.accept();

    // 저장: PUT attendance → journal 순서
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await page.getByText('서버에 저장했습니다.', { exact: true }).waitFor();
    assert.deepEqual(state.puts.map(x => `${x.kind}:${x.body.action}`), ['attendance:save', 'journal:save'], `${tag} save order`);
    const saved = state.puts[0].body.payload.rows;
    assert.deepEqual(saved.find(r => r.date === '2026-12-22'), { ...work('2026-12-22'), start: '09:00', end: '19:40', hours: saved.find(r => r.date === '2026-12-22').hours });
    assert.equal(saved.find(r => r.date === '2026-12-03').end, '18:00');
    assert.match(state.puts[1].body.payload.rows.find(r => r.date === '2026-12-22').afternoon, /라운딩$/);

    // 롱텀 제출: 확정 전 비활성 → 확정 후 submit PUT
    const submit = page.getByLabel('롱텀 제출', { exact: true });
    assert.equal(await submit.isDisabled(), true, `${tag} submit before confirm`);
    await page.getByRole('button', { name: '이달 확정', exact: true }).click();
    await page.getByText('이달 기록을 확정했습니다.', { exact: false }).waitFor();
    assert.equal(await submit.isDisabled(), false);
    state.puts.length = 0;
    await submit.click();
    await page.getByText('롱텀 제출을 기록했습니다.', { exact: true }).waitFor();
    assert.equal(state.puts.length, 1);
    assert.deepEqual(Object.keys(state.puts[0].body).sort(), ['action', 'submittedAt', 'version']);
    assert.equal(state.puts[0].body.action, 'submit');
    assert.match(state.puts[0].body.submittedAt, /^\d{4}-\d\d-\d\dT/);

    // 키보드: 포커스 + Enter는 시트를 바로 연다.
    await closePanel();
    await cell(4).focus();
    await page.keyboard.press('Enter');
    await panel.getByRole('heading', { name: '12월 4일 (금)' }).waitFor();
    if (!wide) {
      // pointerdown 뒤 pointercancel(세로 스크롤 등)은 시트를 열지 않는다.
      await closePanel();
      await cell(3).evaluate(el => { const o = { bubbles: true, isPrimary: true, button: 0, pointerId: 7, pointerType: 'touch' }; el.dispatchEvent(new PointerEvent('pointerdown', o)); window.dispatchEvent(new PointerEvent('pointercancel', o)); });
      await page.waitForTimeout(200);
      assert.equal(await panel.isVisible(), false, `${tag} sheet opened after pointercancel`);
      // 달력 빈 곳을 눌러도(날짜 선택 없음) 시트는 다시 열리지 않는다.
      const grid = page.getByRole('group', { name: /달력/ });
      await grid.evaluate(el => { const o = { bubbles: true, isPrimary: true, button: 0, pointerId: 8 }; el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', o)); });
      await page.waitForTimeout(200);
      assert.equal(await panel.isVisible(), false, `${tag} sheet reopened by non-day press`);
      // 진짜 터치(CDP Input.dispatchTouchEvent)
      await cell(1).scrollIntoViewIfNeeded();
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, c) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: c ? [{ x: c.x, y: c.y }] : [] });
      const tap = async d => { const c = await center(cell(d)); await touch('touchStart', c); await touch('touchEnd'); };
      // 안내(GuideSlide)는 폰에서 화면 흐름 안에 있어 아래쪽 칸을 가리지 않는다.
      const show = d => cell(d).scrollIntoViewIfNeeded();
      await show(1);
      assert.equal(await guide.isVisible(), true);
      // (a) 같은 주 가로 끌기 12/1→12/5: 5일 선택, 놓은 뒤에 시트가 열린다.
      await touch('touchStart', await center(cell(1)));
      for (const d of [2, 3, 4, 5]) { await touch('touchMove', await center(cell(d))); assert.equal(await panel.isVisible(), false, `${tag} sheet opened mid-drag`); }
      await touch('touchEnd');
      await panel.getByRole('heading', { name: '5일 선택' }).waitFor({ timeout: 3000 });
      await closePanel();
      // (a2) 마지막 주(12/28~12/31)를 제자리에서 끌기
      await show(28);
      await touch('touchStart', await center(cell(28)));
      for (const d of [29, 30, 31]) await touch('touchMove', await center(cell(d)));
      await touch('touchEnd');
      await panel.getByRole('heading', { name: '4일 선택' }).waitFor({ timeout: 3000 });
      await closePanel();
      // (b) 탭 12/1 → [범위로 고르기] → 탭 12/10: 10일 선택
      await show(1);
      await tap(1);
      await panel.getByRole('heading', { name: '12월 1일 (화)' }).waitFor();
      await closePanel();
      await page.getByRole('button', { name: '범위로 고르기', exact: true }).click();
      await show(10);
      await tap(10);
      await panel.getByRole('heading', { name: '10일 선택' }).waitFor({ timeout: 3000 });
      assert.equal(await page.getByRole('button', { name: '범위로 고르기', exact: true }).getAttribute('aria-pressed'), 'false');
      await closePanel();
      // (c) 세로 끌기는 페이지 스크롤: 여러 날을 고르지 않고 시트도 열리지 않는다.
      await show(8);
      await tap(2); await closePanel();
      await show(8);
      const from = await center(cell(8)), to = await center(cell(22));
      await touch('touchStart', from);
      for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x, y: from.y + (to.y - from.y) * i / 5 });
      await touch('touchEnd');
      await page.waitForTimeout(300);
      assert.equal(await panel.isVisible(), false, `${tag} sheet opened by vertical drag`);
      assert.ok(await page.locator('.ds-cal-day[aria-pressed=true]').count() <= 1, `${tag} vertical drag selected many days`);
    }

    // 프리셋 6개: 모두 보이고 겹치지 않는다. 폰에서는 시트가 아래에서 열린다.
    await cell(1).click();
    await panel.waitFor();
    const buttons = panel.locator('.attendance-board-presets button');
    assert.equal(await buttons.count(), 6);
    const boxes = [];
    for (let i = 0; i < 6; i++) { await buttons.nth(i).waitFor(); boxes.push(await buttons.nth(i).boundingBox()); }
    for (const b of boxes) assert.ok(b && b.width > 0 && b.height > 0 && b.x >= 0 && b.x + b.width <= viewport.width + 0.5, `${tag} preset off-screen`);
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
      const a = boxes[i], b = boxes[j];
      assert.ok(a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5, `${tag} presets ${i}/${j} overlap`);
    }
    if (!wide) {
      const pb = await panel.boundingBox();
      assert.ok(Math.abs(pb.y + pb.height - viewport.height) <= 2 && pb.y > viewport.height * 0.1 && pb.width >= viewport.width - 2, `${tag} bottom sheet ${JSON.stringify(pb)}`);
    }
    assert.deepEqual(errors, [], `${tag} pageerror`);
    console.log(`PASS ${viewport.width}px: board summary, drag preset, skips, RFID fit, open tag, journal fill, dirty guard, save order, submit, presets`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
