// 개발자 › 사용자 점검표 화면: 업무 전환, 미리보기, 판정·메모 유지, 요약, 편집 모드, 좁은 화면.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';

const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server=await createServer({plugins:[{
  name:'checklist-fixture',enforce:'pre',
  transform(code,id) {
    if(id.endsWith('/tests/fixtures/center-practice-ui.tsx'))return `
      import {createRoot} from 'react-dom/client';
      import UserChecklist from '../../src/UserChecklist';
      import '../../src/styles.css';
      createRoot(document.getElementById('root')).render(<UserChecklist userId="test"/>);
    `;
  }
}],server:{host:'127.0.0.1',port:0},logLevel:'error'});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
    await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html');
    const nav=page.getByRole('navigation',{name:'점검할 업무'}),step=id=>page.locator(`[data-step="${id}"]`);
    await page.getByRole('heading',{name:'사용자 점검표',level:1}).waitFor();
    assert.equal(await nav.getByRole('button').count(),11,'11개 업무');
    assert.equal(await nav.locator('[aria-current="page"]').innerText(),'RFID 전송내용');
    await step('prepare').getByText('구분 전체로 검색').waitFor();
    await step('prepare').locator('.checklist-frame img').evaluate(img=>img.complete&&img.naturalWidth>0||new Promise((ok,no)=>{img.onload=ok;img.onerror=no;}));

    // 판정과 메모는 다시 열어도 남고, 요약에 모인다.
    await step('prepare').getByRole('radio',{name:'막힘'}).check();
    await step('prepare').getByLabel('메모').fill('받는 메뉴를 모름');
    await nav.getByRole('button',{name:/본인부담금 종합현황/}).click();
    await step('upload').getByRole('radio',{name:'안내 필요'}).check();
    const summary=page.getByRole('region',{name:/전체 판정 요약/});
    assert.match(await summary.innerText(),/RFID 전송내용 › 준비 — 받는 메뉴를 모름/);
    assert.match(await summary.innerText(),/본인부담금 종합현황 › 올리기와 결과 확인/);
    assert.equal(await nav.getByRole('button',{name:/RFID 전송내용/}).locator('.checklist-dot').getAttribute('data-v'),'막힘');
    await page.reload();
    await page.getByRole('heading',{name:'사용자 점검표',level:1}).waitFor();
    assert.equal(await step('prepare').getByRole('radio',{name:'막힘'}).isChecked(),true);
    assert.equal(await step('prepare').getByLabel('메모').inputValue(),'받는 메뉴를 모름');
    await summary.getByRole('button',{name:'본인부담금 종합현황 › 올리기와 결과 확인'}).click();
    assert.equal(await nav.locator('[aria-current="page"]').innerText(),'본인부담금 종합현황');

    // 편집 모드: 받는 경로와 관찰을 고치고 되돌린다.
    await page.getByRole('button',{name:'편집 모드'}).click();
    const editor=page.getByRole('form',{name:'본인부담금 종합현황 편집'});
    await editor.getByLabel(/받는 경로/).fill('롱텀케어 › 급여관리 › *본인부담금 종합현황');
    await editor.getByLabel(/개발 측 관찰/).nth(1).fill('새 관찰 한 줄');
    await editor.getByRole('button',{name:'이 업무 저장'}).click();
    await editor.getByRole('status').waitFor();
    await page.getByRole('button',{name:'편집 끝내기'}).click();
    await step('prepare').locator('.is-key').getByText('본인부담금 종합현황').waitFor();
    await step('upload').getByText('새 관찰 한 줄').waitFor();
    await page.reload();await nav.getByRole('button',{name:/본인부담금 종합현황/}).click();
    await step('upload').getByText('새 관찰 한 줄').waitFor();
    await page.getByRole('button',{name:'편집 모드'}).click();
    await page.getByRole('button',{name:'기본값으로 되돌리기'}).click();
    await page.getByRole('button',{name:'편집 끝내기'}).click();
    await step('prepare').getByText(/받는 곳 확인 필요/).waitFor();

    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'가로 넘침 없음');
    assert.doesNotMatch(await page.locator('body').innerText(),/대표/);
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>localStorage.clear());
    console.log(`PASS ${width}px: 11개 업무, 미리보기, 판정·메모 유지, 요약 이동, 편집·되돌리기, 넘침 없음`);
    await page.close();
  }
} finally {await browser?.close();await server.close();}
