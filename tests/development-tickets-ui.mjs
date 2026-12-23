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
      import '../../src/styles.css';
      createRoot(document.getElementById('root')).render(<Tickets/>);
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
    const qa=page.locator('.development-tickets ol').first().locator('li');
    const dev=page.locator('.development-tickets ol').last().locator('li');
    await qa.first().waitFor();
    assert.equal(await qa.count(),14);
    assert.deepEqual((await dev.locator('.ticket-order').allTextContents()).slice(14,20),['16','17','18','19','20','15']);
    assert.equal(await dev.nth(13).locator('h3').innerText(),'RFID 기반 급여 근무시간 초안');
    for(let i=0;i<14;i++) {
      const item=qa.nth(i);
      if(i<13)assert.equal(await item.locator('h3').innerText(),await dev.nth(i).locator('h3').innerText());
      await item.locator('summary').click();
      await item.getByText('통과 기준',{exact:true}).waitFor();
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('PASS',width);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
