import {dashboardMonths} from '../server/operations-dashboard.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';

const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server=await createServer({plugins:[{
  name:'operations-fixture',enforce:'pre',
  transform(code,id) {
    if(id.endsWith('/tests/fixtures/center-practice-ui.tsx'))return `
      import {createRoot} from 'react-dom/client';
      import Dashboard from '../../src/OperationsDashboard';
      import '../../src/styles.css';
      createRoot(document.getElementById('root')).render(<Dashboard/>);
    `;
  }
}],server:{host:'127.0.0.1',port:0},logLevel:'error'});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH});
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(5000);
    await page.route('**/src/auth.ts*',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({}),authFailureEvent='auth-error';"}));
    await page.route('**/api/work/operations-dashboard?*',route=>{
      const end=new URL(route.request().url()).searchParams.get('month');
      const metric=new URL(route.request().url()).searchParams.get('metric');
      if(metric)return route.fulfill({json:{value:end==='2025-09'?0:2,rows:end==='2025-09'?[]:[['가명','1일','2025-10-01'],['나명','1일','2025-10-02']]}});
      return route.fulfill({json:dashboardMonths(end).map((month,i)=>({month,recipients:i||null,workers:i*2}))});
    });
    await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html');
    await page.getByLabel('기준월').fill('2026-02');
    await page.locator('.ops-chart').getByText('2025-09').waitFor();
    assert.deepEqual(await page.locator('.ops-chart strong').allTextContents(),['—','1','2','3','4','5']);
    await page.getByLabel('추이 항목').selectOption('workers');
    assert.deepEqual(await page.locator('.ops-chart strong').allTextContents(),['0','2','4','6','8','10']);
    await page.getByRole('button',{name:'2025-09 요양보호사(명) 0 집계 근거'}).click();
    await page.getByText('집계 조건에 해당하는 기록이 없습니다.').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'2025-10 요양보호사(명) 2 집계 근거'}).click();
    await page.getByText(/가명 · 1일 · 2025-10-01/).waitFor();
    await page.getByRole('button',{name:'닫기'}).click();
    assert.equal(await page.getByLabel('기준월').inputValue(),'2026-02');
    assert.equal(await page.getByLabel('추이 항목').inputValue(),'workers');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('PASS',width);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
