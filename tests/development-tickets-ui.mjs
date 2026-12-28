import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';

const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server=await createServer({plugins:[{
  name:'tickets-fixture',enforce:'pre',
  transform(code,id) {
    if(id.endsWith('/tests/fixtures/center-practice-ui.tsx'))return `
      import {createRoot} from 'react-dom/client';
      import Tickets from '../../src/DevelopmentTickets';
      import '../../src/design/tokens.css';
      import '../../src/styles.css';
      createRoot(document.getElementById('root')).render(<Tickets userId={location.search||"test"} navigate={view=>document.title=view}/>);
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
    await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html');
    const qa=page.getByRole('list',{name:'사용자 QA'}).locator('li');
    const dev=page.getByRole('list',{name:'개발 목록'}).locator('li');
    await qa.first().waitFor();
    const heading=page.locator('.workspace-page-heading');
    assert.deepEqual(await heading.locator('h1').evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.fontSize,style.fontWeight,style.color];
    }),['24px','600','rgb(31, 35, 40)']);
    assert.equal(await heading.locator('p').first().evaluate(el=>getComputedStyle(el).fontSize),'16px');
    const design=page.locator('.ticket-design');
    assert.equal(await design.evaluate(el=>el.open),false);
    await design.locator('summary').first().click();
    const tasks=design.locator('li');
    assert.equal(await tasks.count(),10);
    for(let i=0;i<10;i++){
      const task=tasks.nth(i);
      assert.equal(await task.locator('.ticket-order').innerText(),'D'+String(i+1).padStart(2,'0'));
      await task.locator('summary').click();
      await task.getByText('완료 기준',{exact:true}).waitFor();
      await task.getByText('검증 기록',{exact:true}).waitFor();
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await qa.count(),24);
    assert.deepEqual((await dev.locator('.ticket-order').allTextContents()).slice(14,24),['16','17','18','19','20','21','22','23','24','15']);
    assert.equal(await dev.nth(13).locator('h3').innerText(),'RFID 기반 급여 근무시간 초안');
    for(let i=0;i<24;i++) {
      const item=qa.nth(i);
      if(i<23)assert.equal(await item.locator('h3').innerText(),await dev.nth(i).locator('h3').innerText());
      await item.locator('summary').click();
      await item.getByText('통과 기준',{exact:true}).waitFor();
    }
    assert.equal(await dev.count(),32);
    assert.equal(await dev.locator('button').count(),31);
    await dev.filter({hasText:'공단 청구 원본과 지급자료 연동'}).getByRole('button',{name:'급여대장 열기'}).waitFor();
    assert.equal(await qa.last().locator('button').count(),5);
    await page.locator('#QA-14 button').click();
    assert.equal(await page.title(),'payroll');
    const status=page.getByLabel('QA-14 검증 결과');
    await status.selectOption('통과');
    await page.reload();
    assert.equal(await status.inputValue(),'통과');
    await page.getByLabel('결과 필터').selectOption('통과');
    assert.equal(await qa.count(),1);
    await page.goto(page.url()+'?other');
    assert.equal(await status.inputValue(),'미검증');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('PASS',width);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
