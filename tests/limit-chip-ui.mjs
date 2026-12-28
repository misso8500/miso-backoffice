// 서비스 관리 행의 월 한도 칩: 초과(late), 90% 이상(warn), 확인 필요(warn), 여유 있으면 칩 없음.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();let browser;
const empty={status:'unplanned',date:'',assigneeId:'',version:0,taskId:null,taskVersion:null};
const entry={date:'2026-10-01',start:'09:00',end:'10:00',worker:'w',kind:'방문요양'};
const limits={
  A:{amount:2900000,limit:2682300,over:true,ratio:1.08,notes:['가산 제외 추정치']},
  B:{amount:1450000,limit:1586300,over:false,ratio:0.914,notes:[]},
  C:{amount:null,limit:null,over:null,ratio:null,notes:['등급 없음']},
  D:{amount:500000,limit:1586300,over:false,ratio:0.31,notes:[]},
};
try{browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 for(const viewport of [{width:1400,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport});await page.clock.install({time:new Date('2026-10-30T03:00:00Z')});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
  await page.route('**/api/work/month-overview?*',r=>r.fulfill({json:{version:0,through:'',manual:0,open:0,provided:0,payroll:null}}));
  await page.route('**/api/work/calendar-directory?*',r=>r.fulfill({json:[]}));
  await page.route('**/api/work/service-month?*',r=>r.fulfill({json:{month:'2026-10',assignees:[],version:0,updatedAt:null,rows:Object.keys(limits).map(id=>({id,name:'수급자'+id,operationalName:'',serviceStartDate:'',serviceEndDate:'',enabled:true,isDraft:false,servicePaused:false,checked:true,workers:[{workerId:'w',serviceType:'방문'}],rounding:{...empty},schedule:[entry],limit:limits[id]}))}}));
  await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/recipient-service-month.html');
  const roster=page.locator('.service-month-table tbody');
  const row=name=>roster.getByRole('row').filter({has:page.getByRole('rowheader',{name:new RegExp(name)})});
  await row('수급자A').getByText('한도 초과 예상',{exact:true}).waitFor();
  await row('수급자B').getByText('한도 91%',{exact:true}).waitFor();
  await row('수급자C').getByText('한도 확인 필요',{exact:true}).waitFor();
  assert.equal(await row('수급자D').getByText(/한도/).count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  assert.deepEqual(errors,[]);
  console.log(`PASS ${viewport.width}px: limit chips (over, 91%, unknown, none)`);
  await page.close();
 }
}finally{await browser?.close();await server.close();}
