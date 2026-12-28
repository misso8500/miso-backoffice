import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
import { attachmentHeaders } from '../server/inbox-routes.mjs';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' }); await server.listen();
const base = server.resolvedUrls.local[0];
let browser;

// A one-page PDF and a 1x1 PNG, served with the exact headers the real route sends for ?inline=1.
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const files = {
  'att-pdf': { filename: '공문.pdf', mimeType: 'application/pdf', content: pdf },
  'att-png': { filename: '현황.png', mimeType: 'image/png', content: png },
  'att-hwp': { filename: '현황보고_서식.hwp', mimeType: 'application/x-hwp', content: Buffer.from('hwp') }
};
const memo = (id, itemId, extra = {}) => ({ id, title: '메모', dueDate: null, dueKind: null, assigneeId: null, closedAt: null, closedByName: null, inboxItemId: itemId, ...extra });
const makeState = () => ({
  items: [
    { id: 'i1', kind: 'mail', sourceKey: 'k1', label: '구청', sender: '"금천구청 노인복지과" <Kim@Geumcheon.go.kr>', subject: '2026 하반기 장기요양기관 현황 보고 요청', bodyText: '12월 20일까지 현황을 보고해 주세요.\n둘째 줄',
      linkUrl: null, receivedAt: '2026-12-13T05:22:00Z', status: 'unreviewed', reviewedBy: null, reviewedAt: null, version: 1, createdAt: '2026-12-13T20:00:00Z', memos: [],
      attachments: [{ id: 'att-pdf', filename: '공문.pdf', mimeType: 'application/pdf', size: 2048, skippedReason: null, hasContent: true },
        { id: 'att-png', filename: '현황.png', mimeType: 'image/png', size: 100, skippedReason: null, hasContent: true },
        { id: 'att-hwp', filename: '현황보고_서식.hwp', mimeType: 'application/x-hwp', size: 4096, skippedReason: null, hasContent: true },
        { id: 'att-big', filename: '큰파일.zip', mimeType: 'application/zip', size: 20000000, skippedReason: 'too_large', hasContent: false }] },
    { id: 'i2', kind: 'mail', sourceKey: 'k2', label: '회계', sender: '○○세무회계 <tax@acc.kr>', subject: '12월 원천세 신고 자료 요청', bodyText: '자료 부탁드립니다.', linkUrl: null,
      receivedAt: '2026-12-13T03:00:00Z', status: 'unreviewed', reviewedBy: null, reviewedAt: null, version: 1, createdAt: '2026-12-13T20:00:00Z', memos: [], attachments: [] },
    { id: 'i3', kind: 'mail', sourceKey: 'k3', label: '구청', sender: '금천구청 <a@geumcheon.go.kr>', subject: '○○ 실태조사 협조', bodyText: '협조 바랍니다.', linkUrl: null,
      receivedAt: '2026-12-10T01:00:00Z', status: 'scheduled', reviewedBy: 'a', reviewedAt: '2026-12-11T01:00:00Z', version: 2, createdAt: '2026-12-10T20:00:00Z',
      memos: [memo('m3', 'i3', { title: '실태조사 협조', dueDate: '2026-12-20', dueKind: 'deadline', assigneeId: 'a' })], attachments: [] },
    { id: 'i4', kind: 'mail', sourceKey: 'k4', label: '구청', sender: '금천구청 <a@geumcheon.go.kr>', subject: '지난 보고 건', bodyText: '완료된 건', linkUrl: null,
      receivedAt: '2026-12-09T01:00:00Z', status: 'scheduled', reviewedBy: 'a', reviewedAt: '2026-12-10T01:00:00Z', version: 2, createdAt: '2026-12-09T20:00:00Z',
      memos: [memo('m4', 'i4', { title: '지난 보고', dueDate: '2026-12-18', dueKind: 'deadline', assigneeId: 'a', closedAt: '2026-12-18T06:00:00Z', closedByName: '박준규' })], attachments: [] },
    { id: 'i5', kind: 'mail', sourceKey: 'k5', label: '회계', sender: '○○세무회계 <tax@acc.kr>', subject: '안내문', bodyText: '참고만 하세요.', linkUrl: null,
      receivedAt: '2026-12-08T01:00:00Z', status: 'no_deadline', reviewedBy: 'a', reviewedAt: '2026-12-08T02:00:00Z', version: 2, createdAt: '2026-12-08T20:00:00Z', memos: [], attachments: [] },
    { id: 'i6', kind: 'notice', sourceKey: 'k6', label: '고시', sender: '국민건강보험공단', subject: '장기요양급여 제공기준 일부개정 고시', bodyText: '개정 내용', linkUrl: 'https://www.nhis.or.kr/notice/1',
      receivedAt: '2026-12-12T01:00:00Z', status: 'unreviewed', reviewedBy: null, reviewedAt: null, version: 1, createdAt: '2026-12-12T20:00:00Z', memos: [], attachments: [] },
    { id: 'i7', kind: 'mail', sourceKey: 'k7', label: '회계', sender: '쇼핑몰 <promo@shop.kr>', subject: '(광고) 연말 특가', bodyText: '특가', linkUrl: null,
      receivedAt: '2026-12-11T01:00:00Z', status: 'dismissed', reviewedBy: null, reviewedByName: null, reviewedAt: '2026-12-11T01:00:00Z', version: 1, createdAt: '2026-12-11T01:00:00Z',
      dismissedReason: 'rule', dismissedRule: '제목에 "(광고)"', dismissedRuleId: 'filter-ad', memos: [], attachments: [] },
    { id: 'i8', kind: 'mail', sourceKey: 'k8', label: '회계', sender: 'news@ads.kr', subject: '세미나 초대', bodyText: '초대', linkUrl: null,
      receivedAt: '2026-12-07T01:00:00Z', status: 'dismissed', reviewedBy: null, reviewedByName: null, reviewedAt: '2026-12-07T01:00:00Z', version: 1, createdAt: '2026-12-07T01:00:00Z',
      dismissedReason: 'rule', dismissedRule: '보낸 주소 "@ads.kr"', dismissedRuleId: 'f-ads', memos: [], attachments: [] },
    { id: 'i9', kind: 'mail', sourceKey: 'k9', label: '구청', sender: 'a@geumcheon.go.kr', subject: '지난 홍보물', bodyText: '홍보', linkUrl: null,
      receivedAt: '2026-12-06T01:00:00Z', status: 'dismissed', reviewedBy: 'a', reviewedByName: '박준규', reviewedAt: '2026-12-12T01:00:00Z', version: 2, createdAt: '2026-12-06T01:00:00Z',
      dismissedReason: 'manual', dismissedRule: null, dismissedRuleId: null, memos: [], attachments: [] }
  ],
  senders: [{ id: 's1', pattern: '@geumcheon.go.kr', label: '구청', createdAt: '2026-12-01T00:00:00Z' }],
  filters: [{ id: 'filter-ad', field: 'subject', pattern: '(광고)', createdAt: '2026-12-14T00:00:00Z' }, { id: 'f-ads', field: 'sender', pattern: '@ads.kr', createdAt: '2026-12-01T00:00:00Z' }],
  failures: [{ source: 'mail', lastFailureAt: '2026-12-14T02:00:00Z', lastSuccessAt: '2026-12-12T10:00:00Z', error: 'login failed' }],
  requests: { review: [], put: [], collect: 0, senders: [], dismiss: [], restore: [], filters: [] }, nextMemo: 100, nextFilter: 10
});
const rowOf = (state, item) => ({ ...item, attachmentCount: item.attachments.length });

async function mockApi(page, state) {
  await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({Authorization:"Bearer t"});export const authFailureEvent="test";' }));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (path === '/api/work/context') return json({ me: { id: 'a', name: '박준규' }, assignees: [{ id: 'a', name: '박준규' }, { id: 'b', name: '신수연' }], members: [], references: [], categories: ['staff'] });
    if (path === '/api/work/inbox/summary') return json({ unreviewed: state.items.filter(i => i.status === 'unreviewed').length, dismissed: state.items.filter(i => i.status === 'dismissed').length, failures: state.failures, lastSuccessAt: { mail: '2026-12-13T20:00:00Z', notices: '2026-12-13T19:00:00Z', digest: null },
      connection: { mail: { configured: false, account: '' }, appUrl: false, cron: true, senders: 2 },
      sources: [{ key: 'ltc-notice', name: '노인장기요양보험 공지사항', label: '고시', url: 'https://www.longtermcare.or.kr/npbs/cms/board/board/Board.jsp?communityKey=B0163' },
        { key: 'nhis-law', name: '공단 법령 고시 개정', label: '고시', url: 'https://www.nhis.or.kr/lm/lmxsrv/law/lawListManager.do?LAWGROUP=2' }] });
    if (path === '/api/work/inbox/collect') { state.requests.collect++; return json({ mail: { saved: 2, remaining: false }, notices: { saved: 1 } }); }
    if (path === '/api/work/inbox/senders') {
      if (method === 'POST') { const body = request.postDataJSON(); state.requests.senders.push(body); const row = { id: `s${state.senders.length + 1}`, ...body, createdAt: '2026-12-14T00:00:00Z' }; state.senders.push(row); return json(row, 201); }
      return json(state.senders);
    }
    const del = /^\/api\/work\/inbox\/senders\/(.+)$/.exec(path);
    if (del) { state.senders = state.senders.filter(s => s.id !== del[1]); state.requests.senders.push({ deleted: del[1] }); return json({ id: del[1] }); }
    if (path === '/api/work/inbox/dismiss' || path === '/api/work/inbox/restore') {
      const body = request.postDataJSON(), dismiss = path.endsWith('dismiss');
      state.requests[dismiss ? 'dismiss' : 'restore'].push(body);
      for (const ref of body.items) {
        const item = state.items.find(i => i.id === ref.id); assert.equal(ref.version, item.version);
        Object.assign(item, dismiss ? { status: 'dismissed', dismissedReason: 'manual', dismissedRule: null, dismissedRuleId: null, reviewedBy: 'a', reviewedByName: '박준규', reviewedAt: '2026-12-14T03:00:00Z' }
          : { status: 'unreviewed', dismissedReason: null, dismissedRule: null, dismissedRuleId: null }, { version: item.version + 1 });
      }
      let rule;
      if (body.rule) { rule = { id: `f${state.nextFilter++}`, ...body.rule, createdAt: '2026-12-14T03:00:00Z' }; state.filters.push(rule); }
      return json(dismiss ? { dismissed: body.items.length, ...(rule ? { rule } : {}) } : { restored: body.items.length });
    }
    if (path === '/api/work/inbox/filters') {
      if (method === 'POST') { const body = request.postDataJSON(); state.requests.filters.push(body); const row = { id: `f${state.nextFilter++}`, ...body, createdAt: '2026-12-14T03:00:00Z' }; state.filters.push(row); return json(row, 201); }
      return json(state.filters);
    }
    const filter = /^\/api\/work\/inbox\/filters\/(.+)$/.exec(path);
    if (filter) { state.filters = state.filters.filter(f => f.id !== filter[1]); state.requests.filters.push({ deleted: filter[1] }); return json({ id: filter[1] }); }
    const att = /^\/api\/work\/inbox\/attachments\/(.+)$/.exec(path);
    if (att) { const file = files[att[1]]; return route.fulfill({ status: 200, headers: Object.fromEntries(Object.entries(attachmentHeaders(file, url.searchParams.get('inline') === '1')).map(([k, v]) => [k, String(v)])), body: file.content }); }
    const review = /^\/api\/work\/inbox\/([^/]+)\/review$/.exec(path);
    if (review) {
      const body = request.postDataJSON(), item = state.items.find(i => i.id === review[1]); state.requests.review.push({ id: item.id, body });
      assert.equal(body.version, item.version);
      if (body.decision === 'schedule') { for (const m of body.memos) item.memos.push(memo(`m${state.nextMemo++}`, item.id, { title: m.title, dueDate: m.dueDate, dueKind: m.dueKind, assigneeId: m.assigneeId || null })); item.status = 'scheduled'; }
      else item.status = body.decision === 'none' ? 'no_deadline' : 'unreviewed';
      item.version++; return json(item);
    }
    const put = /^\/api\/work\/quick-memos\/(.+)$/.exec(path);
    if (put && method === 'PUT') { const body = request.postDataJSON(); state.requests.put.push({ id: put[1], body }); for (const item of state.items) for (const m of item.memos) if (m.id === put[1]) Object.assign(m, { dueDate: body.dueDate, dueKind: body.dueKind, assigneeId: body.assigneeId || null }); return json({ id: put[1] }); }
    if (path === '/api/work/inbox') { const status = url.searchParams.get('status'); return json(state.items.filter(i => status === 'all' ? i.status !== 'dismissed' : i.status === status).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).map(i => rowOf(state, i))); }
    const one = /^\/api\/work\/inbox\/([^/]+)$/.exec(path);
    if (one) { const item = state.items.find(i => i.id === one[1]); return json({ ...item, dismissedRuleActive: Boolean(item.dismissedRuleId && state.filters.some(f => f.id === item.dismissedRuleId)) }); }
    return json([]);
  });
}

try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined), headless: true });
  for (const viewport of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    const phone = viewport.width < 621;
    const context = await browser.newContext({ viewport }), page = await context.newPage(), errors = [], state = makeState();
    page.on('pageerror', e => errors.push(e.message)); page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    await page.clock.install({ time: new Date('2026-12-14T03:00:00Z') });
    await mockApi(page, state);
    await page.goto(`${base}tests/fixtures/inbox-ui.html`);

    // Header, failure warning, unreviewed tab.
    await page.getByText('마지막 수집 12/14 05:00', { exact: true }).waitFor();
    await page.getByText('메일 가져오기 실패 (마지막 성공: 12/12)').waitFor();
    await page.getByRole('tab', { name: '미확인 3' }).waitFor();
    const list = page.getByRole('list', { name: '받은 연락 목록' });
    assert.equal(await list.getByRole('listitem').count(), 3);
    assert.equal(await list.getByText('미확인', { exact: true }).count(), 3);
    assert.ok(await list.getByText('금천구청 노인복지과').count() === 1, 'sender shows the name, not the raw header');
    assert.equal(await page.getByLabel('이 화면에서 하는 일').count(), 1);
    await page.getByRole('heading', { level: 1, name: '고시 확인' }).waitFor();

    // ? beside the title: sources, what is collected and what is not.
    const help = page.getByRole('button', { name: '가져오는 정보와 출처' });
    assert.equal(await help.getAttribute('aria-expanded'), 'false');
    await help.click();
    const sources = page.getByRole('region', { name: '가져오는 정보와 출처' });
    await sources.getByText('노인장기요양보험 공지사항').waitFor();
    await sources.getByText('공단 법령 고시 개정').waitFor();
    await sources.getByText('센터 공용 메일(네이버)').waitFor();
    assert.equal(await sources.getByRole('link', { name: /출처 열기/ }).first().getAttribute('href'), 'https://www.longtermcare.or.kr/npbs/cms/board/board/Board.jsp?communityKey=B0163');
    assert.equal(await sources.getByRole('link', { name: /출처 열기/ }).first().getAttribute('target'), '_blank');
    await sources.getByText('아직 연결되지 않았습니다', { exact: false }).waitFor();
    await sources.getByText('가져오지 않는 것:', { exact: false }).waitFor();
    await sources.getByText('자동 정리 규칙에 맞는 연락은 지우지 않고 정리됨 탭으로 보냅니다.').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await sources.count(), 0, 'Esc closes the panel');

    // 메일 연동: open by default while the shared mailbox is not connected, with how to connect.
    const connection = page.locator('details.inbox-connection');
    assert.equal(await connection.evaluate(el => el.open), true);
    await connection.getByText('연결 안 됨', { exact: true }).first().waitFor();
    await connection.getByText('2곳', { exact: true }).waitFor();
    await connection.getByText('NAVER_MAIL_PASSWORD', { exact: false }).waitFor();
    assert.equal(await connection.locator('input[type="password"]').count(), 0, 'no password is asked on screen');

    // Other tabs: deadline / done / no deadline text, then search and label.
    await page.getByRole('tab', { name: '마감 있음' }).click();
    await list.getByText('마감 12/20 · 박준규').waitFor();
    assert.equal(await list.locator('.inbox-status.is-d7').filter({ hasText: 'D-6' }).count(), 1, 'color class and D-day word together');
    await list.getByText('완료 12/18 · 박준규').waitFor();
    await page.getByRole('tab', { name: '마감 없음' }).click();
    await list.getByText('마감 없음', { exact: true }).waitFor();
    await page.getByRole('tab', { name: '전체' }).click();
    await list.getByText('지난 보고 건').waitFor();
    assert.equal(await list.getByRole('listitem').count(), 6);
    await page.getByLabel('이름표 고르기').selectOption('고시');
    assert.equal(await list.getByRole('listitem').count(), 1);
    await page.getByLabel('이름표 고르기').selectOption('');
    await page.getByLabel('제목·보낸 사람 검색').fill('세무');
    assert.equal(await list.getByRole('listitem').count(), 2);
    await page.getByLabel('제목·보낸 사람 검색').fill('');

    // A notice shows its original link in a new window.
    await list.getByRole('button', { name: /장기요양급여 제공기준/ }).click();
    const original = page.getByRole('link', { name: '원문 열기' });
    assert.equal(await original.getAttribute('href'), 'https://www.nhis.or.kr/notice/1');
    assert.equal(await original.getAttribute('target'), '_blank');
    assert.match(await original.getAttribute('rel'), /noopener/);
    if (phone) await page.getByRole('button', { name: '목록으로' }).click();

    // Open the unreviewed mail with attachments.
    await page.getByRole('tab', { name: '미확인 3' }).click();
    await list.getByRole('button', { name: /하반기 장기요양기관 현황 보고/ }).click();
    const detail = page.getByRole('article', { name: '선택한 연락' });
    await detail.getByRole('heading', { name: '2026 하반기 장기요양기관 현황 보고 요청' }).waitFor();
    assert.match(await detail.getByLabel('본문').innerText(), /12월 20일까지/);
    assert.equal(await detail.getByRole('button', { name: '현황보고_서식.hwp 내려받기' }).count(), 1);
    assert.equal(await detail.getByRole('button', { name: '현황보고_서식.hwp 보기' }).count(), 0, 'only PDF and images can be viewed');
    await detail.getByText('용량이 커서 내용을 가져오지 못했습니다.').waitFor();

    // 보기 on a PDF and on an image: fetched with the sign-in header, shown from a blob address in a new tab.
    for (const [name, type] of [['공문.pdf', 'application/pdf'], ['현황.png', 'image/png']]) {
      const [popup] = await Promise.all([context.waitForEvent('page'), detail.getByRole('button', { name: `${name} 보기` }).click()]);
      await popup.waitForURL(/^blob:/);
      assert.equal(await popup.evaluate(() => document.contentType), type, `${name} is displayed as ${type}`);
      // Chrome's built-in PDF viewer is a dark full-page shell around the document; a blocked or downloaded file would not show it.
      if (type === 'application/pdf') assert.equal(await popup.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(40, 40, 40)', 'the PDF viewer is on the page');
      await popup.close();
    }

    // 마감일 확인.
    const form = detail.getByRole('form', { name: '마감 확인' });
    assert.equal(await form.getByLabel('할 일 이름').inputValue(), '2026 하반기 장기요양기관 현황 보고 요청', 'name defaults to the subject');
    await form.getByRole('button', { name: '확인' }).click();
    await form.getByText('날짜를 입력해 주세요.').waitFor();
    assert.equal(state.requests.review.length, 0);
    await form.getByLabel('날짜').fill('2026-12-20');
    await form.getByLabel('할 일 이름').fill('하반기 기관 현황 보고 제출');
    await form.getByLabel('담당자').selectOption('a');
    assert.equal(await page.locator('#inbox-dirty').innerText(), 'dirty');
    await form.getByRole('button', { name: '확인' }).click();
    await detail.getByRole('region', { name: '연결된 포스트잇' }).waitFor();
    assert.deepEqual(state.requests.review[0], { id: 'i1', body: { decision: 'schedule', version: 1, memos: [{ title: '하반기 기관 현황 보고 제출', dueDate: '2026-12-20', dueKind: 'deadline', assigneeId: 'a' }] } });
    assert.equal(await page.locator('#inbox-dirty').innerText(), 'clean');
    await page.getByRole('tab', { name: '미확인 2' }).waitFor();
    if (!phone) assert.equal(await page.getByRole('list', { name: '받은 연락 목록' }).getByRole('listitem').count(), 2);

    // 포스트잇 더 만들기 (시행일), then 마감일·담당자 고치기.
    const linked = detail.getByRole('region', { name: '연결된 포스트잇' });
    await linked.getByRole('button', { name: '포스트잇 더 만들기' }).click();
    const more = detail.getByRole('form', { name: '포스트잇 더 만들기' });
    assert.equal(await more.getByRole('radio', { name: '마감 없음' }).count(), 0, 'no "마감 없음" once scheduled');
    await more.getByRole('radio', { name: '시행일' }).check();
    await more.getByLabel('날짜').fill('2026-12-27');
    await more.getByRole('button', { name: '포스트잇 추가' }).click();
    await linked.getByText('시행 12/27 · 담당자 미정').waitFor();
    assert.deepEqual(state.requests.review[1].body, { decision: 'schedule', version: 2, memos: [{ title: '2026 하반기 장기요양기관 현황 보고 요청', dueDate: '2026-12-27', dueKind: 'effective', assigneeId: '' }] });
    await linked.getByRole('button', { name: '마감일·담당자 고치기' }).first().click();
    await linked.getByLabel('고칠 날짜').fill('2026-12-22');
    await linked.getByLabel('고칠 담당자').selectOption('b');
    await linked.getByRole('button', { name: '고침 저장' }).click();
    await linked.getByText('마감 12/22 · 신수연').waitFor();
    assert.deepEqual(state.requests.put[0], { id: 'm100', body: { dueDate: '2026-12-22', dueKind: 'deadline', assigneeId: 'b' } });
    await linked.getByRole('button', { name: '할 일 보드 열기' }).click();
    assert.equal(await page.locator('#board-opens').innerText(), '1');

    // 마감 없음 and undo.
    if (phone) await page.getByRole('button', { name: '목록으로' }).click();
    await page.getByRole('list', { name: '받은 연락 목록' }).getByRole('button', { name: /원천세/ }).click();
    const second = detail.getByRole('form', { name: '마감 확인' });
    await second.getByRole('radio', { name: '마감 없음' }).check();
    assert.equal(await second.getByLabel('날짜').isDisabled(), true);
    await second.getByRole('button', { name: '확인' }).click();
    await detail.getByRole('button', { name: '미확인으로 되돌리기' }).waitFor();
    assert.deepEqual(state.requests.review[2], { id: 'i2', body: { decision: 'none', version: 1 } });
    await page.getByRole('tab', { name: '미확인 1' }).waitFor();
    await detail.getByRole('button', { name: '미확인으로 되돌리기' }).click();
    await detail.getByRole('form', { name: '마감 확인' }).waitFor();
    assert.deepEqual(state.requests.review[3], { id: 'i2', body: { decision: 'reopen', version: 2 } });

    // Unsaved decision input asks before leaving the item.
    await detail.getByRole('form', { name: '마감 확인' }).getByLabel('날짜').fill('2026-12-30');
    let asked = '';
    page.once('dialog', dialog => { asked = dialog.message(); void dialog.dismiss(); });
    if (phone) await page.getByRole('button', { name: '목록으로' }).click();
    else await page.getByRole('list', { name: '받은 연락 목록' }).getByRole('button', { name: /장기요양급여/ }).click();
    assert.match(asked, /저장하지 않은/);
    await detail.getByRole('heading', { name: '12월 원천세 신고 자료 요청' }).waitFor();
    page.once('dialog', dialog => void dialog.accept());
    if (phone) await page.getByRole('button', { name: '목록으로' }).click();
    else await page.getByRole('list', { name: '받은 연락 목록' }).getByRole('button', { name: /장기요양급여/ }).click();
    await detail.getByRole('heading', { name: '장기요양급여 제공기준 일부개정 고시' }).waitFor({ state: phone ? 'detached' : 'visible' });

    // 지금 가져오기.
    await page.getByRole('button', { name: '지금 가져오기' }).click();
    await page.getByText('새 연락 3건을 가져왔습니다.').waitFor();
    assert.equal(state.requests.collect, 1);

    // 발신처 관리: list, add, delete behind a confirmation.
    await page.getByText('발신처 관리', { exact: true }).click();
    const senders = page.getByRole('list', { name: '등록한 발신처' });
    await senders.getByText('@geumcheon.go.kr').waitFor();
    await page.getByLabel('주소 또는 @도메인').fill('@acc.kr');
    await page.getByLabel('이름표', { exact: true }).fill('회계');
    await page.getByRole('button', { name: '추가', exact: true }).click();
    await senders.getByText('@acc.kr').waitFor();
    assert.deepEqual(state.requests.senders[0], { pattern: '@acc.kr', label: '회계' });
    await senders.getByRole('button', { name: '@acc.kr 삭제' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('발신처를 삭제할까요?').waitFor();
    await dialog.getByRole('button', { name: '취소' }).click();
    assert.equal(await senders.getByText('@acc.kr').count(), 1);
    await senders.getByRole('button', { name: '@acc.kr 삭제' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click();
    await senders.getByText('@acc.kr').waitFor({ state: 'detached' });

    // 체크해서 한 번에 정리: a post-it item cannot be chosen, one mail suggests its @domain, then 모두 선택 with a rule.
    await page.getByText('발신처 관리', { exact: true }).click();
    if (phone && await page.getByRole('button', { name: '목록으로' }).isVisible()) await page.getByRole('button', { name: '목록으로' }).click();
    await page.getByRole('tab', { name: '전체' }).click();
    const locked = list.getByRole('checkbox', { name: '○○ 실태조사 협조 선택' });
    assert.equal(await locked.isDisabled(), true);
    assert.equal(await locked.getAttribute('title'), '포스트잇이 이어진 연락은 정리할 수 없습니다.');
    assert.equal(await list.getByText('세미나 초대').count(), 0, '전체 leaves out dismissed items');
    await page.getByRole('tab', { name: '미확인 2' }).click();
    await list.getByRole('checkbox', { name: '12월 원천세 신고 자료 요청 선택' }).check();
    const bar = page.getByRole('region', { name: '고른 연락' });
    await bar.getByText('선택 1건', { exact: true }).waitFor();
    await bar.getByRole('button', { name: '선택한 1건 정리' }).click();
    let confirm = page.getByRole('alertdialog');
    await confirm.getByText('1건을 정리합니다. 정리됨 탭에서 언제든 되돌릴 수 있습니다.').waitFor();
    await confirm.getByRole('checkbox', { name: '앞으로도 자동 정리' }).check();
    assert.equal(await confirm.getByRole('radio', { name: '보낸 주소·@도메인' }).isChecked(), true);
    assert.equal(await confirm.getByLabel('규칙에 쓸 말').inputValue(), '@acc.kr', 'one mail suggests its @domain');
    await confirm.getByRole('button', { name: '취소' }).click();
    assert.equal(state.requests.dismiss.length, 0);
    await bar.getByRole('button', { name: '선택 풀기' }).click();
    await bar.waitFor({ state: 'detached' });
    await page.getByRole('checkbox', { name: '현재 목록 모두 선택' }).check();
    await bar.getByText('선택 2건', { exact: true }).waitFor();
    await bar.getByRole('button', { name: '선택한 2건 정리' }).click();
    confirm = page.getByRole('alertdialog');
    await confirm.getByText('2건을 정리합니다.', { exact: false }).waitFor();
    await confirm.getByRole('checkbox', { name: '앞으로도 자동 정리' }).check();
    assert.equal(await confirm.getByLabel('규칙에 쓸 말').inputValue(), '', 'nothing is guessed for several items');
    await confirm.getByRole('radio', { name: '보낸 주소·@도메인' }).check();
    await confirm.getByRole('button', { name: '정리', exact: true }).click();
    await confirm.getByText('규칙에 쓸 말을 입력해 주세요.').waitFor();
    await confirm.getByLabel('규칙에 쓸 말').fill('@acc.kr');
    await confirm.getByRole('button', { name: '정리', exact: true }).click();
    await page.getByText('2건을 정리했습니다.').waitFor();
    assert.deepEqual(state.requests.dismiss[0], { items: [{ id: 'i2', version: 3 }, { id: 'i6', version: 1 }], rule: { field: 'sender', pattern: '@acc.kr' } });
    await page.getByRole('tab', { name: '미확인 0' }).waitFor();
    assert.equal(await page.getByRole('alertdialog').count(), 0);

    // 정리됨 tab: reason badges, then 되돌리기 for several at once.
    await page.getByRole('tab', { name: '정리됨' }).click();
    await list.getByText('자동 · 제목 "(광고)"').waitFor();
    await list.getByText('자동 · 보낸 주소 "@ads.kr"').waitFor();
    await list.getByText('직접 정리 · 12/12 박준규').waitFor();
    assert.equal(await list.getByText('직접 정리 · 12/14 박준규').count(), 2);
    await list.getByRole('checkbox', { name: '12월 원천세 신고 자료 요청 선택' }).check();
    await list.getByRole('checkbox', { name: '장기요양급여 제공기준 일부개정 고시 선택' }).check();
    await bar.getByRole('button', { name: '선택한 2건 되돌리기' }).click();
    await page.getByText('2건을 되돌렸습니다.').waitFor();
    assert.deepEqual(state.requests.restore[0], { items: [{ id: 'i2', version: 4 }, { id: 'i6', version: 2 }] });
    await page.getByRole('tab', { name: '미확인 2' }).waitFor();
    assert.equal(await list.getByRole('listitem').count(), 3);

    // Detail of a rule-dismissed item: delete its rule (already dismissed ones stay), then 미확인으로 되돌리기.
    await list.getByRole('button', { name: /연말 특가/ }).click();
    await detail.getByRole('heading', { name: '(광고) 연말 특가' }).waitFor();
    const reason = detail.getByRole('region', { name: '정리한 이유' });
    await reason.getByText('자동 · 제목 "(광고)"').waitFor();
    await reason.getByRole('button', { name: '이 규칙 지우기' }).click();
    confirm = page.getByRole('alertdialog');
    await confirm.getByText('이미 정리된 연락은 그대로', { exact: false }).waitFor();
    await confirm.getByRole('button', { name: '지우기', exact: true }).click();
    await reason.getByRole('button', { name: '이 규칙 지우기' }).waitFor({ state: 'detached' });
    assert.deepEqual(state.requests.filters.at(-1), { deleted: 'filter-ad' });
    await reason.getByRole('button', { name: '미확인으로 되돌리기' }).click();
    await detail.getByRole('form', { name: '마감 확인' }).waitFor();
    assert.deepEqual(state.requests.restore[1], { items: [{ id: 'i7', version: 1 }] });
    await page.getByRole('tab', { name: '미확인 3' }).waitFor();
    if (phone) await page.getByRole('button', { name: '목록으로' }).click();

    // 자동 정리 규칙: list, add and delete behind a confirmation.
    const filters = page.locator('details.inbox-filters');
    await filters.getByText('자동 정리 규칙', { exact: true }).click();
    const rules = filters.getByRole('list', { name: '자동 정리 규칙 목록' });
    await rules.getByText('보낸 주소 "@acc.kr"').waitFor();
    assert.equal(await rules.getByText('제목에 "(광고)"').count(), 0);
    await filters.getByText('규칙에 맞는 새 연락은 미확인 대신 정리됨으로 들어갑니다. 이미 들어온 연락에는 적용하지 않습니다.').waitFor();
    await filters.getByLabel('규칙 종류').selectOption('subject');
    await filters.getByLabel('규칙에 쓸 말').fill('세미나');
    await filters.getByRole('button', { name: '추가', exact: true }).click();
    await rules.getByText('제목에 "세미나"').waitFor();
    assert.deepEqual(state.requests.filters.at(-1), { field: 'subject', pattern: '세미나' });
    await rules.getByRole('button', { name: '보낸 주소 "@ads.kr" 삭제' }).click();
    confirm = page.getByRole('alertdialog');
    await confirm.getByText('규칙을 삭제할까요?').waitFor();
    await confirm.getByRole('button', { name: '삭제', exact: true }).click();
    await rules.getByText('보낸 주소 "@ads.kr"').waitFor({ state: 'detached' });
    assert.deepEqual(state.requests.filters.at(-1), { deleted: 'f-ads' });

    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 2);
    assert.deepEqual(errors, []);
    if (process.env.WORK_UI_SCREENSHOTS) await page.screenshot({ path: `tmp/inbox-${viewport.width}.png`, fullPage: true });
    console.log(`PASS ${viewport.width}px: list, tabs, search, detail, PDF/image view, schedule, more, edit, none/reopen, dirty guard, collect, senders, select/dismiss/restore, filters`);
    await context.close();
  }

  // Whole app: digest-mail deep link, menu badge, 원래 연락 보기 from the board.
  for (const viewport of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    const phone = viewport.width < 621;
    const context = await browser.newContext({ viewport }), page = await context.newPage(), errors = [], state = makeState();
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date('2026-12-14T03:00:00Z') });
    await mockApi(page, state);
    const boardMemo = { id: 'bm1', title: '실태조사 협조', relatedName: '', category: 'staff', authorName: 'A', createdAt: '2026-12-11T03:00:00Z', closedAt: null, closedByName: null, stampAssigneeId: null,
      dueDate: '2026-12-20', dueKind: 'deadline', assigneeId: 'a', inboxItemId: 'i3', sourceLabel: '구청', canDelete: true };
    await page.route('**/api/work/quick-memos?*', route => route.fulfill({ json: { items: new URL(route.request().url()).searchParams.get('closed') ? [] : [boardMemo], next: null } }));
    await page.route('**/api/work/task-maps*', route => route.fulfill({ json: { templates: [], runs: [], nodes: [], today: '2026-12-14' } }));
    const app = `${base}tests/fixtures/center-practice-ui.html`;

    await page.goto(`${app}?view=inbox&item=i3`);
    const detail = page.getByRole('article', { name: '선택한 연락' });
    await detail.getByRole('heading', { name: '○○ 실태조사 협조' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'inbox');
    const openMenu = async () => { if (phone) { await page.getByRole('navigation', { name: '아래쪽 메뉴' }).getByRole('button', { name: '오늘', exact: true }).click(); return page.getByRole('dialog', { name: '오늘 화면 목록' }); } return page.getByRole('navigation', { name: '관리 메뉴' }); };
    let menu = await openMenu();
    await menu.getByText('미확인 3', { exact: true }).waitFor();
    if (phone) await page.keyboard.press('Escape');

    await page.goto(`${app}?view=work`);
    const board = page.getByRole('region', { name: '이 달의 할 일 코르크 보드' });
    await board.getByRole('button', { name: '원래 연락 보기' }).click();
    await detail.getByRole('heading', { name: '○○ 실태조사 협조' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'inbox');

    // Leaving and coming back through the menu opens the list, not the old item.
    menu = await openMenu();
    await menu.getByRole('button', { name: /센터 업무/ }).click();
    await board.waitFor();
    menu = await openMenu();
    await menu.getByRole('button', { name: /고시 확인/ }).click();
    await page.getByRole('list', { name: '받은 연락 목록' }).waitFor();
    assert.equal(await page.getByRole('article', { name: '선택한 연락' }).getByRole('heading').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`PASS ${viewport.width}px app: deep link, menu badge, 원래 연락 보기`);
    await context.close();
  }
} finally { await browser?.close(); await server.close(); }
