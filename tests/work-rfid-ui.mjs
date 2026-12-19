import assert from 'node:assert/strict';
import { createServer } from 'vite';
import {openScreen} from './ui-navigation.mjs';
import { pathToFileURL } from 'node:url';
import { emptyRfidSettings } from '../shared/work-rfid.mjs';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.WORK_UI_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport }), errors = [], documents = new Map();
    let failNext = false, saves = 0, reads = 0;
    await page.clock.install({ time: new Date('2026-11-02T03:00:00Z') });
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**', async route => {
      const url = new URL(route.request().url()), method = route.request().method();
      if (url.pathname.endsWith('/inbox/summary')) return route.fulfill({ json: { unreviewed: 0, failures: [], lastSuccessAt: { mail: null, notices: null, digest: null } } });
      if (url.pathname.endsWith('/rfid')) {
        const month = url.searchParams.get('month');
        const blank = () => ({ version: 0, settings: emptyRfidSettings(), records: {} });
        if (method === 'GET') reads++;
        if (method === 'GET') return route.fulfill({ json: { month, rows: [{ id: 'a', name: '김미소', careNumber:'L123', operationalName: '오전 방문', enabled: true, selected: true, serviceStartDate: '2026-01-01', serviceEndDate: '2026-12-31', document: documents.get(month) ?? blank() }] } });
        if (failNext) { failNext = false; return route.fulfill({ status: 409, json: { error: '다른 화면에서 내역이 변경되었습니다.' } }); }
        const body = route.request().postDataJSON(), doc = structuredClone(documents.get(month) ?? blank());
        assert.equal(body.version, doc.version); saves++;
        if(body.kind==='review') doc.reviews=[{before:body.entry,reason:body.note,createdAt:new Date().toISOString(),createdBy:'tester'}]
        else if(body.kind==='resolve') doc.reviews[body.index].completion={after:body.entry,note:body.note,updatedBy:'tester',updatedAt:new Date().toISOString()}
        else if (body.kind === 'settings') doc.settings = body.settings;
        else { assert.equal(body.kind, 'days'); for (const day of body.days) doc.records[day.date] = { checked: day.checked, note: day.note }; }
        doc.version++; documents.set(month, doc);
        return route.fulfill({ json: { month, recipientId: 'a', document: doc } });
      }
      if (url.pathname.endsWith('/context')) return route.fulfill({ json: { me: { id: 'u', name: '담당자' }, assignees: [], members: [], references: [] } });
      if (url.pathname.endsWith('/tasks')) return route.fulfill({ json: [] });
      if (url.pathname.endsWith('/task-maps')) return route.fulfill({ json: { templates: [], runs: [], nodes: [], today: '2026-11-02' } });
      if (url.pathname.endsWith('/day')) return route.fulfill({ json: { date: url.searchParams.get('date'), assignee: 'all', plans: [], executions: [] } });
      throw new Error(`Unexpected ${url.pathname}`);
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'RFID 확인');
    if (viewport.width > 620) assert.equal(await page.getByRole('navigation',{name:'관리 메뉴'}).getByRole('button',{name:'RFID 확인',exact:true}).getAttribute('aria-current'),'page');
    else {
      assert.equal(await page.getByRole('navigation',{name:'아래쪽 메뉴'}).getByRole('button',{name:'이번 달',exact:true}).getAttribute('aria-current'),'true');
      assert.equal((await page.getByRole('region',{name:'현재 화면'}).locator('.location-label').textContent()).replace(/\s+/g,' ').trim(),'이번 달 방문요양 › RFID 확인');
    }
    await page.locator('.rfid-recipient-toggle').click();
    await page.clock.runFor(450);
    await page.locator('.rfid-settings-toggle').press('Enter');
    await page.clock.runFor(450);
    await page.getByLabel('총 근무일').fill('20');
    await page.getByLabel('총 근무시간').fill('60');
    await page.getByLabel('근무 유형').selectOption('custom');
    await page.getByRole('group', { name: '지정 근무일 선택' }).getByRole('button', { name: '2', exact: true }).click();
    await page.getByLabel('서비스 내용').fill('오전 세 시간 방문');
    await page.getByRole('button', { name: '서비스 정보 저장', exact: true }).click();
    await page.getByText('이 달의 서비스 정보를 저장했습니다.').waitFor();
    assert.equal(documents.get('2026-11').settings.totalHours, 60);
    await page.locator('.rfid-settings-toggle').click();
    await page.getByRole('button', { name: '2026-11-02 확인 전', exact: true }).click();
    const editor = page.getByRole('complementary', { name: 'RFID 업무내역 작성' });
    await editor.getByRole('heading', { name: '2026-11-02' }).waitFor();
    // Checks and notes on several dates stay on screen and are sent once.
    const savesBefore = saves;
    await editor.getByRole('checkbox').check();
    await page.getByRole('button', { name: '2026-11-02 확인 완료 저장 전', exact: true }).waitFor();
    await editor.getByRole('textbox').fill('시간 차이 확인');
    await page.getByRole('button', { name: /^2026-11-04 / }).click();
    await editor.getByRole('heading', { name: '2026-11-04' }).waitFor();
    await editor.getByRole('textbox').fill('보호자 통화');
    assert.equal(saves, savesBefore, 'nothing is sent until the batch is saved');
    const batchBar = page.getByRole('region', { name: '저장하지 않은 RFID 변경' });
    await batchBar.getByText('저장하지 않은 날짜 2일', { exact: false }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'RFID 다음 달' }).isDisabled(), true);
    await editor.getByRole('textbox').press('Control+Enter');
    await page.getByRole('button', { name: '2026-11-02 확인 완료 비고 있음', exact: true }).waitFor();
    assert.equal(saves, savesBefore + 1);
    assert.equal(documents.get('2026-11').records['2026-11-02'].note, '시간 차이 확인');
    assert.equal(documents.get('2026-11').records['2026-11-04'].note, '보호자 통화');
    await batchBar.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '2026-11-02 확인 완료 비고 있음', exact: true }).click();
    const readsBefore = reads;
    const note = await page.evaluate(async () => {
      const {requestJson} = await import('/src/storage.ts');
      const data = await requestJson('/api/work/rfid?month=2026-11');
      return data.rows[0].document.records['2026-11-02'].note;
    });
    assert.equal(note, '시간 차이 확인');
    assert.equal(reads,readsBefore,'saved document is served without refetching the month');
    failNext = true;
    await editor.getByRole('checkbox').uncheck();
    await batchBar.getByRole('button', { name: '1일 한 번에 저장' }).click();
    await page.getByRole('alert').filter({ hasText: '다른 화면' }).waitFor();
    assert.equal(documents.get('2026-11').records['2026-11-02'].checked, true);
    await page.getByRole('button', { name: '2026-11-02 확인 전 비고 있음 저장 전', exact: true }).waitFor();
    await editor.getByRole('button', { name: '1일 한 번에 저장' }).click();
    await page.getByRole('button', { name: '2026-11-02 확인 전 비고 있음', exact: true }).waitFor();
    await page.getByRole('button', { name: '2026-11-03 예정 없음', exact: true }).click();
    assert.equal(await editor.getByRole('checkbox').isDisabled(), true);
    await editor.getByRole('button', { name: 'RFID 업무내역 닫기' }).click();
    await page.locator('.rfid-recipient-toggle').click();
    assert.equal(await page.locator('.rfid-recipient-toggle').getAttribute('aria-expanded'), 'false');
    await page.locator('.rfid-recipient-toggle').click();
    await page.getByRole('button', { name: '2026-11-02 확인 전 비고 있음', exact: true }).waitFor();
    await page.getByRole('button', { name: 'RFID 다음 달' }).click();
    await page.getByLabel('조회 월').evaluate(el => { if (el.value !== '2026-12') throw Error('Month did not change'); });
    await page.locator('.rfid-recipient-toggle').click();
    await page.getByText('확인 0일', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'RFID 이전 달' }).click();
    await page.locator('.rfid-recipient-toggle').click();
    await page.getByRole('button', { name: '2026-11-02 확인 전 비고 있음', exact: true }).waitFor();
    await page.getByRole('button', { name: '2026-11-02 확인 전 비고 있음', exact: true }).click();
    await page.clock.runFor(450);
    await page.screenshot({ path: `tmp/rfid-${viewport.width}.png`, fullPage: true, animations: 'disabled' });
    assert.equal(await page.locator('.rfid-calendar-grid').evaluate(el => [...el.querySelectorAll('button')].every(button => button.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1)), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    assert.deepEqual(errors, []);
    assert.equal(saves, 3, 'settings, one batch of two dates, one retry');
    const {default:{Workbook}}=await import('exceljs')
    const date=(await page.locator('.rfid-month-picker input').inputValue()).replace('-','.')+'.01 '
    async function file(corrected){
      const book=new Workbook(), sheet=book.addWorksheet('RFID')
      sheet.addRow(['','','','','급여계약통보','급여계약통보','서비스제공','서비스제공'])
      sheet.addRow(['수급자성명(서명)','인정관리번호','요양요원(서명)','구분','시작','종료','시작','종료'])
      sheet.addRow(['김미소','L123','직원',corrected?'전송수정':'시작전송',date+'09:00',date+'10:00',date+'09:01',corrected?date+'10:01':'입력'])
      return {name:'test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await book.xlsx.writeBuffer()}
    }
    await page.getByLabel('수급자 전송파일 (.xlsx)').setInputFiles(await file(false))
    await page.locator('.rfid-date .rfid-tag').filter({hasText:'종료미전송'}).waitFor()
    await page.getByLabel('김미소 수정 근거').fill('방문일지 확인')
    await page.getByRole('button',{name:'근거 저장'}).click()
    await page.locator('.rf-review').waitFor()
    await page.getByLabel('롱텀 수정본 재업로드').setInputFiles(await file(true))
    await page.locator('.rf-review select').selectOption('3')
    await page.getByLabel('김미소 수정 내역').fill('종료 기록 수정')
    await page.getByRole('button',{name:'업데이트 완료'}).click()
    await page.getByText(/업데이트 완료 1건/).click()
    await page.getByText(/수정 내역 · 종료 기록 수정/).waitFor()
    await page.locator('.rfid-date .rfid-tag').filter({hasText:'전송수정'}).click()
    await editor.getByText('실제 09:01:00 – 10:01:00').waitFor()
    await page.getByRole('button',{name:'전송수정 1',exact:true}).waitFor()
    assert.deepEqual(errors,[])
    await page.close();
  }
  console.log('RFID desktop/mobile: tab, accordion, service settings, batched checks and notes, retry, future dates and month isolation passed');
} finally { await browser?.close(); await server.close(); }
