import {initialRecord} from '../shared/manual-record.mjs';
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
    let batch={version:0,rows:[]};
    const events=[];let record,revision=2;
    let failNext = false, saves = 0, reads = 0, bulk = null;
    await page.clock.install({ time: new Date('2026-11-02T03:00:00Z') });
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/src/auth.ts', r => r.fulfill({ contentType: 'application/javascript', body: 'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";' }));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**', async route => {
      const url = new URL(route.request().url()), method = route.request().method();
      if (url.pathname.endsWith('/inbox/summary')) return route.fulfill({ json: { unreviewed: 0, failures: [], lastSuccessAt: { mail: null, notices: null, digest: null } } });
      if(url.pathname.endsWith('/manual-record')){
        if(method==='GET'){
          const version=(n,note)=>({version:n,at:'2026-11-02T00:00:00Z',actor:'작성자',draft:{...record.draft,notes:[note,'']}});
          return route.fulfill({json:['01','02','03'].map(day=>({key:day,visit:{date:'2026-11-'+day,name:'김미소',number:'L1234567890'},
            blocked:day==='03'?'원본 변경·연결 확인':'',versions:[version(revision,'최신'+day),version(1,'정정 전')]}))});
        }
        const body=route.request().postDataJSON();
        const [number,name,date,plan,actual,flags]=JSON.parse(body.signature);
        if(method==='PUT')record={version:1,draft:body.draft};
        return route.fulfill({json:record??{version:0,draft:initialRecord({number,name,date,plan,actual,flags},
          {birth_date:'1940-12-13',care_grade:'4등급'},{provider:'테스트 방문요양센터',code:'1234567890'})}});
      }
      if(url.pathname.endsWith('/calendar-reviews')){
        if(method==='PUT'){
          const body=route.request().postDataJSON();
          const [number,name,date,plan,actual,flags]=JSON.parse(body.signature);
          events.push({...body,seq:events.length+1,id:1,item:{number,name,date,plan,actual,flags},at:new Date().toISOString(),actor:'테스트'});
        }
        return route.fulfill({json:events});
      }
      if (url.pathname.endsWith('/rfid-coverage')) {
        batch.through=route.request().postDataJSON().through;
        return route.fulfill({json:{through:batch.through}});
      }
      if (url.pathname.endsWith('/rfid-imports')) {
        if(method==='PUT')batch={version:batch.version+1,rows:route.request().postDataJSON().rows};
        return route.fulfill({json:batch});
      }
      if (url.pathname.endsWith('/rfid')) {
        const month = url.searchParams.get('month');
        const blank = () => ({ version: 0, settings: emptyRfidSettings(), records: {} });
        if (method === 'GET') reads++;
        if (method === 'GET') return route.fulfill({ json: { month, rows: [{ id: 'a', name: '김미소', careNumber:'L1234567890',
          schedule:month==='2026-11'?['01','02','03'].map(day=>({date:'2026-11-'+day,start:'09:00',end:'10:00',kind:'방문',worker:'직원'})):[],
          identityLabel: '', enabled: true, selected: true, serviceStartDate: '2026-01-01', serviceEndDate: '2026-12-31', document: documents.get(month) ?? blank() }] } });
        if (failNext) { failNext = false; return route.fulfill({ status: 409, json: { error: '다른 화면에서 내역이 변경되었습니다.' } }); }
        const body = route.request().postDataJSON(), doc = structuredClone(documents.get(month) ?? blank());
        if (body.kind === 'bulkCheck') {
          bulk = body; const checked = body.dates.filter(d => doc.records[d]);
          for (const d of checked) doc.records[d] = { ...doc.records[d], checked: true };
          doc.version++; documents.set(month, doc);
          return route.fulfill({ json: { month, checked, checkedEmpty: body.dates.filter(d => !checked.includes(d)), skipped: { issue: [], holiday: [] }, documents: { a: doc } } });
        }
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
      if (url.pathname==='/api/work/scheduled-recipients')return route.fulfill({json:[]});
      if (url.pathname==='/api/work/month-overview')return route.fulfill({json:{month:url.searchParams.get('month'),provided:false,payroll:null,missing:0,calendarCount:0}});
      // 이번 달 점검 cards on the start screen read these; empty answers are enough here.
      if (url.pathname==='/api/work/quick-memos')return route.fulfill({json:{items:[],next:null}});
      if (url.pathname==='/api/work/recipient-document-register')return route.fulfill({json:[]});
      if (/^\/api\/work\/(staff-year-roster|visits)\/|^\/api\/work\/copay$/.test(url.pathname))return route.fulfill({json:{rows:[]}});
      if (url.pathname==='/api/work/claim-prep')return route.fulfill({json:{month:url.searchParams.get('month'),through:'',rfidVersion:batch.version,recipients:[]}});
      if (url.pathname==='/api/work/today')return route.fulfill({json:{todo:[],duties:[],rfidUnchecked:0}});
      throw new Error(`Unexpected ${url.pathname}`);
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'RFID 확인(이전)');
    if (viewport.width > 620) assert.equal(await page.getByRole('navigation',{name:'관리 메뉴'}).getByRole('button',{name:'RFID 확인(이전)',exact:true}).getAttribute('aria-current'),'page');
    else {
      assert.equal(await page.getByRole('navigation',{name:'아래쪽 메뉴'}).getByRole('button',{name:'개발자',exact:true}).getAttribute('aria-current'),'true');
      assert.equal((await page.getByRole('region',{name:'현재 화면'}).locator('.location-label').textContent()).replace(/\s+/g,' ').trim(),'개발자 › RFID 확인(이전)');
    }
    const Excel=(await import('exceljs')).default;
    const workbook=new Excel.Workbook(), sheet=workbook.addWorksheet('전체');
    sheet.addRow(['구분','수급자성명','인정번호','요양요원','급여종류','총시간','시작시간','종료시간','사용여부']);
    sheet.addRow(['전송수정','김미소','L1234567890','직원','방문요양','60','2026-11-01 09:00:00','','사용']);
    const upload={name:'all.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await workbook.xlsx.writeBuffer()};
    const panel=page.locator('.transfer-import');
    await panel.locator('input[type=file]').setInputFiles(upload);
    await panel.getByRole('button',{name:'전송내용 등록'}).click({timeout:8000});
    await panel.getByText(/사용 중 종료 없음 1건/).waitFor();
    await panel.locator('input[type=file]').setInputFiles(upload);
    await panel.getByText('새로 반영할 기록이 없습니다.').waitFor();
    await panel.getByRole('button',{name:'닫기'}).click();
    const comparison=page.locator('.rfid-compare .calendar-compare');
    await comparison.locator(':scope > summary').click({timeout:8000});
    await comparison.locator('article').getByText('종료미전송').waitFor();
    await comparison.getByLabel('자료 기준 시각').fill('2026-11-02T11:00');
    await comparison.getByRole('button',{name:'기준 시각 적용'}).click();
    await comparison.locator('article').getByText('전송기록 없음').waitFor({timeout:5000});
    assert.equal(await comparison.locator('article').count(),2);
    const missing=comparison.locator('article').filter({hasText:'전송기록 없음'});
    await missing.getByRole('button',{name:'수기 기록지 작성'}).click();
    const manual=page.getByRole('dialog',{name:'수기 제공기록지 작성'});
    await manual.getByLabel('실제 시작').waitFor({timeout:6000});
    assert.equal(await manual.getByLabel('실제 시작').inputValue(),'');
    assert.equal(await manual.getByLabel('실제 요양보호사').inputValue(),'');
    await manual.getByLabel('실제 요양보호사').fill('테스트');
    await manual.getByLabel('실제 시작').fill('09:00');
    await manual.getByLabel('실제 종료').fill('10:30');
    await manual.getByLabel('총시간(분)').fill('90');
    await manual.getByLabel('개인위생').check();
    await manual.getByLabel('신체활동',{exact:true}).fill('90');
    await manual.getByLabel('식사 기능').selectOption('2');
    await manual.getByLabel('특이사항 1').fill('출력 확인용 테스트');
    assert(await manual.getByText('저장 후 인쇄').isDisabled());
    await manual.getByText('초안 저장').click();
    await manual.getByText('초안을 저장했습니다.').waitFor({timeout:5000});
    assert(await manual.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await manual.getByText('닫기',{exact:true}).click();
    await missing.getByRole('button',{name:'수기 기록지 작성'}).click();
    await manual.getByText(/저장한 초안/).waitFor({timeout:5000});
    assert.equal(await manual.getByLabel('실제 종료').inputValue(),'10:30');
    await manual.getByLabel('출력할 내용을 확인했습니다').check();
    await page.evaluate(()=>{
      const getter=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow').get;
      Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{get(){
        const win=getter.call(this);
        if(win&&this.title.includes('급여제공기록지'))win.print=()=>{window.printedForm=win.document.documentElement.outerHTML;};
        return win;
      }});
    });
    await manual.getByText('저장 후 인쇄').click();
    await page.waitForFunction(()=>window.printedForm,undefined,{timeout:6000});
    const html=await page.evaluate(()=>window.printedForm);
    assert(html.includes('visit-record-back.png')&&html.includes('출력 확인용 테스트'));
    if(process.env.MANUAL_RECORD_PDF&&viewport.width===1440){
      const printPage=await browser.newPage();
      await printPage.setContent(html.replace('<head>','<head><base href="'+server.resolvedUrls.local[0]+'">'));
      await printPage.pdf({path:process.env.MANUAL_RECORD_PDF,preferCSSPageSize:true});
      await printPage.close();
    }
    await manual.getByText('닫기',{exact:true}).click();
    await panel.getByText('수기 기록지 묶음 출력과 이력').click();
    const library=page.getByRole('dialog',{name:'수기 기록지 묶음 출력과 이력'});
    await library.getByLabel('저장 이력').selectOption('1',{timeout:5000});
    await library.locator('.manual-preview').getByText('정정 전').waitFor();
    assert(await library.locator('.library-entry input').last().isDisabled());
    assert(await library.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await library.getByLabel('기록지 검색').fill('11-01');
    await library.getByText('검색 결과 선택').click();
    assert(await library.getByText('선택 인쇄 1건 · 2쪽').isDisabled());
    await library.getByLabel('기록지 검색').fill('');
    await library.getByText('검색 결과 선택').click();
    await library.getByLabel('선택한 최신본을 확인했습니다').check();
    revision++;
    await library.getByText('선택 인쇄 2건 · 4쪽').click();
    await library.getByText(/원본이 바뀌었습니다/).waitFor({timeout:5000});
    await library.getByText('검색 결과 선택').click();
    await library.getByLabel('선택한 최신본을 확인했습니다').check();
    await page.evaluate(()=>{window.printedForm='';});
    await library.getByText('선택 인쇄 2건 · 4쪽').click();
    await page.waitForFunction(()=>window.printedForm,undefined,{timeout:6000});
    const bundle=await page.evaluate(()=>window.printedForm);
    assert.deepEqual(bundle.match(/visit-record-(front|back)/g),['visit-record-front','visit-record-back','visit-record-front','visit-record-back']);
    assert(bundle.includes('최신01')&&bundle.indexOf('최신01')<bundle.indexOf('최신02')&&!bundle.includes('정정 전')&&!bundle.includes('최신03'));
    async function checkPages(markup,expected){
      if(viewport.width!==1440)return;
      const tab=await browser.newPage();
      try{
        await tab.setContent(markup.replace('<head>','<head><base href="'+server.resolvedUrls.local[0]+'">'));
        await tab.evaluate(()=>Promise.all([...document.images].map(image=>image.decode())));
        const pdf=await tab.pdf({preferCSSPageSize:true});
        assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,expected);
      }finally{await tab.close();}
    }
    await checkPages(bundle,4);
    await library.getByLabel('뒤쪽 안내 포함').uncheck();
    await page.evaluate(()=>{window.printedForm='';});
    await library.getByText('선택 인쇄 2건 · 2쪽').click();
    await page.waitForFunction(()=>window.printedForm,undefined,{timeout:6000});
    assert.deepEqual((await page.evaluate(()=>window.printedForm)).match(/visit-record-(front|back)/g),['visit-record-front','visit-record-front']);
    await checkPages(await page.evaluate(()=>window.printedForm),2);
    await library.getByText('닫기',{exact:true}).click();
    await missing.getByText('예외 사유 기록').click();
    await missing.getByLabel('예외 사유',{exact:true}).selectOption('서비스 취소');
    await missing.getByRole('button',{name:'예외 처리 완료'}).click();
    await comparison.getByText(/예외 처리를 완료했습니다/).waitFor({timeout:5000});
    assert.equal(await comparison.locator('article').count(),1);
    await comparison.getByLabel('점검 항목').selectOption('예외 처리 완료');
    await missing.getByText('처리 내용 수정').click();
    await missing.getByRole('button',{name:'다시 열기'}).click();
    await comparison.getByText(/처리 중으로 저장했습니다/).waitFor({timeout:5000});
    await comparison.getByLabel('점검 항목').selectOption('확인 필요');
    await missing.getByText('처리 이력 2건').click();
    assert.equal(await missing.locator('.review-entry').count(),2);
    await comparison.getByLabel('점검 항목').selectOption('예정');
    assert.equal(await comparison.locator('article').count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await comparison.locator(':scope > summary').click();
    assert.equal(batch.version,1);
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
      sheet.addRow(['김미소','L1234567890','직원',corrected?'전송수정':'시작전송',date+'09:00',date+'10:00',date+'09:01',corrected?date+'10:01':'입력'])
      return {name:'test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await book.xlsx.writeBuffer()}
    }
    // 파일 하나로 검사와 날짜 묶음 점검은 맨 아래 접힌 칸에 있다(R6b).
    await page.locator('.rfid-bulk-fold > summary').click()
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
    // 계획표 없이 파일 하나로 검사: 계획 비교 칸은 자료 줄로 안내하고, 판정 기준은 접혀 있다.
    await page.getByText('계획표 없음 → 시각 차이 확인').waitFor()
    assert.equal(await page.locator('.rf-criteria').evaluate(el=>el.open),false)
    // 날짜 묶음 점검: 달력에서 고르고 [이 날짜 점검 완료], 주말·기록 없는 날은 한 줄로 알린다.
    const board=page.getByRole('region',{name:'날짜 묶음 점검'})
    await board.locator('[data-date$="-02"]').click()
    await board.locator('[data-date$="-03"]').click({modifiers:['Shift']})
    await board.getByRole('button',{name:'이 날짜 점검 완료'}).click()
    await board.getByRole('status').filter({hasText:'점검 완료'}).waitFor()
    assert.deepEqual(bulk.dates.length,bulk.dates.filter(d=>![0,6].includes(new Date(d+'T00:00:00Z').getUTCDay())).length)
    assert.equal(typeof bulk.versions.a,'number')
    assert.deepEqual(errors,[])
    await page.close();
  }
  console.log('RFID desktop/mobile: tab, accordion, service settings, batched checks and notes, retry, future dates and month isolation passed');
} finally { await browser?.close(); await server.close(); }
