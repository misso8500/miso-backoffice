import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();let browser;
try{browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 for(const viewport of [{width:1400,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport});await page.clock.install({time:new Date('2026-10-30T03:00:00Z')});const errors=[];page.on('pageerror',e=>errors.push(e.message));const months=new Map();let completed=0,batches=[];
  const empty={status:'unplanned',date:'',assigneeId:'',version:0,taskId:null,taskVersion:null};
  const assignees=[{id:'staff-park-jungyu',name:'사회복지사 A'}];
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
  await page.route('**/api/work/service-month?*',async route=>{
    const month=new URL(route.request().url()).searchParams.get('month');
    if(route.request().method()==='PUT'){
      // Rounding edits arrive together; the selection is untouched on this screen.
      const body=route.request().postDataJSON(),data=months.get(month);batches.push(body);
      assert.equal(body.recipientIds,undefined);
      for(const item of body.roundings){const row=data.rows.find(r=>r.id===item.recipientId);assert.equal(item.version,row.rounding.version);assert.notEqual(item.status,'visited');const {recipientId,...rounding}=item;row.rounding={...rounding,version:item.version+1};}
      return route.fulfill({json:data});
    }
    assert.equal(route.request().method(),'GET');
    const data=months.get(month)||{month,assignees,version:0,updatedAt:null,rows:['A','B','C'].map(id=>({
      id,name:id,operationalName:'',serviceStartDate:'',serviceEndDate:'',enabled:true,isDraft:false,
      checked:month==='2026-10'&&id!=='C',workers:id==='B'?[]:[{workerId:'worker',serviceType:'방문'}],rounding:{...empty}
    }))};
    months.set(month,data);return route.fulfill({json:data});
  });
  await page.route('**/api/work/service-rounding?*',async route=>{const month=new URL(route.request().url()).searchParams.get('month'),body=route.request().postDataJSON(),data=months.get(month),row=data.rows.find(r=>r.id===body.recipientId);assert.equal(body.version,row.rounding.version);if(body.status==='visited'){assert.equal(body.confirmComplete,true);assert.equal(body.date,'2026-10-01');assert.equal(body.assigneeId,assignees[0].id);completed++;}row.rounding={...body,version:body.version+1,taskId:body.status==='visited'?'visit-task':null,taskVersion:body.status==='visited'?1:null};return route.fulfill({json:{month,recipientId:body.recipientId,rounding:row.rounding}});});
  await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/recipient-service-month.html');
  const roster=page.locator('.service-month-table tbody');
  await roster.getByRole('rowheader',{name:'A',exact:true}).waitFor();
  assert.equal(await roster.getByRole('row').count(),1);
  assert.equal(await roster.getByRole('checkbox').count(),0);
  await page.getByRole('button',{name:'A 일정조율',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="A 일정조율"]').getAttribute('aria-pressed')==='true');
  // On a phone the save bar sticks above the bottom tab bar, and the guide box pushes the one row down to it.
  // The app leaves room under the screen for the tab bar (styles.css); give this bare fixture the same room and scroll down as a person would.
  await page.addStyleTag({content:'@media(max-width:620px){#root{padding-bottom:calc(var(--tabbar-height) + env(safe-area-inset-bottom))}}'});
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.getByRole('button',{name:'A 라운딩 일자 수정'}).click();
  const dateInput=page.getByRole('textbox',{name:'A 라운딩 일자 입력'});assert.equal(await dateInput.getAttribute('maxlength'),'8');await dateInput.fill('20261001');await page.getByRole('button',{name:'A 라운딩 일자 저장'}).click();await dateInput.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'A 담당자 수정'}).click();await page.getByRole('combobox',{name:'A 담당자 선택'}).selectOption(assignees[0].id);await page.getByRole('combobox',{name:'A 담당자 선택'}).waitFor({state:'hidden'});
  // Status, date and assignee wait on screen and are sent once.
  assert.equal(batches.length,0);
  const applyBar=page.getByRole('region',{name:'적용하지 않은 변경'});
  await applyBar.getByText('1명 변경됨',{exact:true}).waitFor();
  await page.locator('.rounding-pending').waitFor();
  await applyBar.getByRole('button',{name:'라운딩 1명 한 번에 저장',exact:true}).click();
  await applyBar.waitFor({state:'detached'});
  assert.equal(batches.length,1);assert.deepEqual(batches[0].roundings.map(r=>[r.recipientId,r.status,r.date,r.assigneeId]),[['A','coordinating','2026-10-01',assignees[0].id]]);
  await page.getByText('라운딩 1명의 변경을 한 번에 저장했습니다.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'A 방문완료',exact:true}).click();await page.getByRole('dialog').waitFor();assert.equal(completed,0);await page.getByRole('dialog').getByRole('button',{name:'취소',exact:true}).click();assert.equal(completed,0);
  await page.getByRole('button',{name:'A 방문완료',exact:true}).click();await page.getByRole('button',{name:'확인 · 할일 완료'}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(completed,1);await page.waitForFunction(()=>document.querySelector('[aria-label="A 방문완료"]').getAttribute('aria-pressed')==='true');
  await page.getByRole('button',{name:'11월',exact:true}).click();
  await page.getByText('이 달에 요양보호사가 연결된 수급자가 없습니다.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'10월',exact:true}).click();
  await roster.getByRole('rowheader',{name:'A',exact:true}).waitFor();
  await page.getByRole('button',{name:'2025년',exact:true}).click();
  await page.getByText('이 달에 요양보호사가 연결된 수급자가 없습니다.',{exact:false}).waitFor();
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);await page.close();
 }console.log('PASS: matched-only management, rounding edits, year/month navigation, desktop/mobile');
}finally{await browser?.close();await server.close();}
