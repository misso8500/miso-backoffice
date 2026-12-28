import {DatabaseSync} from 'node:sqlite';
import {openScreen} from './ui-navigation.mjs';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-mobile-nav-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',TRAINING_CREDENTIAL_KEY:Buffer.alloc(32,7).toString('base64'),TRAINING_UNLOCK_PASSWORD:'test-unlock',DRIVE_STAFF_ROOT_IDS:''},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
const location=async page=>(await page.getByRole('region',{name:'현재 화면'}).locator('.location-label').textContent()).replace(/\s+/g,' ').trim();
async function open(page,query=''){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 await page.route(/\/api\/work\/training\/\d+\/certificates/,r=>r.fulfill({json:{year:0,workers:{},errors:[]}}));
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html${query}`);
 return errors;
}
/** Stages one unsaved completion on 법정의무교육 (a December caregiver is seeded below). */
async function stageTraining(page){
 const editor=page.getByRole('dialog',{name:'수료 내역 입력'});
 await page.getByRole('button',{name:'오하늘 개인정보보호교육: 미수료. 수료 내역 입력'}).click();
 await editor.getByLabel('수료일').fill(`${year}-03-02`);await editor.getByRole('button',{name:'수료 처리',exact:true}).click();await editor.waitFor({state:'hidden'});
 await page.getByRole('region',{name:'저장하지 않은 수료 내역'}).waitFor();
}
/** Waits until the location bar reads `text` (back/forward are handled after the browser's popstate). */
async function at(page,text){for(let i=0;i<60;i++){if(await page.getByRole('region',{name:'현재 화면'}).locator('.location-label').count()&&await location(page)===text)return;await page.waitForTimeout(50);}assert.equal(await location(page),text);}
const viewParam=page=>new URL(page.url()).searchParams.get('view');
let year;
// Screenshots wait for the passing 처리 중/완료 toast so the screen itself is visible.
async function shot(page,options){await page.locator('.work-operation-status').waitFor({state:'hidden',timeout:6000}).catch(()=>{});await page.screenshot(options);}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 year=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date()).slice(0,4);
 // Enough matched people in December that 서비스 관리 scrolls past one phone screen.
 const ids=Array.from({length:18},()=>randomUUID());
 await call('recipients/bulk-drafts','POST',{rows:ids.map((id,i)=>({id,name:`스크롤 확인 ${String(i+1).padStart(2,'0')}`}))});
 const december=await call(`work/service-month?month=${year}-12`),matched=['recipient-001',...ids];
 await call(`work/service-month?month=${year}-12`,'PUT',{version:december.version,recipientIds:matched,workerAssignments:matched.map(recipientId=>({recipientId,workers:[{workerId:'employment-contract-001',serviceType:'방문'}]}))});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const S=process.env.MOBILE_NAV_SHOTS;

 async function clearWithKeyboard(page,label){
  const search=page.getByRole('searchbox',{name:label,exact:true});
  await search.fill('검색결과없음');
  await search.press('Tab');
  const clear=page.getByRole('button',{name:'검색·필터 해제',exact:true});
  assert(await clear.evaluate(el=>el===document.activeElement),'Tab reaches filter reset');
  await page.keyboard.press('Enter');
  assert.equal(await search.inputValue(),'');
  assert(await search.evaluate(el=>el===document.activeElement),'reset returns focus to search');
 }

 // Phone: a bottom tab bar replaces the stacked header; groups open a sheet of screens.
 {
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=await open(page,'?view=recipients');
  const tabs=page.getByRole('navigation',{name:'아래쪽 메뉴'});
  await tabs.waitFor({timeout:15000});
  assert.equal(await tabs.getByRole('button').count(),6,'six tabs');
  for(const label of ['마감','방문·상담'])assert.equal(await tabs.getByRole('button',{name:label,exact:true}).isVisible(),true,label+' tab is visible');
  assert.equal(await page.locator('.app-header').isVisible(),false,'the header with logo, account and full menu is hidden on phones');
  const heading=page.locator('.page-heading h1').first();await heading.waitFor();
  const box=await heading.boundingBox();
  assert(box.y+box.height<=844-64,`the first screen title is visible without scrolling (${box.y}+${box.height})`);
  assert.equal(await tabs.getByRole('button',{name:'사람',exact:true}).getAttribute('aria-current'),'true','the current group tab is marked');
  if(S)await shot(page,{path:`${S}/phone-first.png`,animations:'disabled'});

  await page.getByLabel('계약 상태 필터').selectOption('계약종료');
  await page.getByLabel('서비스 일정 필터').selectOption('paused');
  const sortSummary=page.locator('.recipient-sort-settings summary');
  await sortSummary.press('Enter');
  await page.getByLabel('수급자 정렬 기준').selectOption('name');
  await sortSummary.press('Enter');
  await clearWithKeyboard(page,'수급자 검색');
  assert.equal(await page.getByLabel('계약 상태 필터').inputValue(),'전체');
  assert.equal(await page.getByLabel('서비스 일정 필터').inputValue(),'all');
  assert.match(await sortSummary.innerText(),/이름 오름차순/);
  assert.equal(await page.getByLabel('활성 명부만').isChecked(),false);

  // 서류철 → sheet → 법정의무교육.
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();
  const staffSheet=page.getByRole('dialog',{name:'내 기록·서류철 화면 목록'});await staffSheet.waitFor();
  for(const name of ['상근 근로자 관리','법정의무교육','평가지표 분석','기관 연락처·공문 서식','운영 통계','통합 문서대장','사용 설명서'])await staffSheet.getByRole('button',{name,exact:true}).waitFor();
  assert(await staffSheet.getByRole('button',{name:'로그아웃',exact:true}).isVisible(),'sign-out is in the sheet');
  assert(await staffSheet.getByText('테스트',{exact:true}).isVisible(),'account name in the sheet');
  if(S)await shot(page,{path:`${S}/phone-staff-sheet.png`,animations:'disabled'});
  // Escape and the backdrop close it.
  await page.keyboard.press('Escape');await staffSheet.waitFor({state:'hidden'});
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();await staffSheet.waitFor();
  await page.mouse.click(195,60);await staffSheet.waitFor({state:'hidden'});
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();await staffSheet.waitFor();
  await staffSheet.getByRole('button',{name:'법정의무교육',exact:true}).click();
  await staffSheet.waitFor({state:'hidden'});
  await page.getByRole('region',{name:'현재 화면'}).locator('.location-label',{hasText:'법정의무교육'}).waitFor();
  assert.equal(await location(page),'내 기록·서류철 › 법정의무교육');
  assert.equal(await tabs.getByRole('button',{name:'서류철',exact:true}).getAttribute('aria-current'),'true');
  assert.equal(await tabs.locator('[aria-current="true"]').count(),1,'one current tab');
  await page.getByRole('button',{name:'오하늘 개인정보보호교육: 미수료. 수료 내역 입력'}).waitFor();
  if(S)await shot(page,{path:`${S}/phone-training.png`,animations:'disabled'});
  // The current screen is ticked in its sheet.
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();
  await staffSheet.getByRole('button',{name:'✓ 법정의무교육 (지금 화면)',exact:true}).waitFor();
  await page.keyboard.press('Escape');await staffSheet.waitFor({state:'hidden'});

  // Unsaved input: declining the question keeps the screen, the tab and the open sheet.
  await stageTraining(page);
  await tabs.getByRole('button',{name:'마감',exact:true}).click();
  const monthSheet=page.getByRole('dialog',{name:'이번 달 마감 화면 목록'});await monthSheet.waitFor();
  let asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
  await monthSheet.getByRole('button',{name:'서비스 매칭',exact:true}).click();
  await page.waitForTimeout(150);
  assert(asked.includes('법정의무교육'),`asked before leaving (${asked})`);
  assert.equal(await location(page),'내 기록·서류철 › 법정의무교육','blocked move keeps the location');
  await monthSheet.waitFor({state:'hidden'});/* Ruling G: a cancelled move also closes the menu sheet */
  assert.equal(await tabs.getByRole('button',{name:'서류철',exact:true}).getAttribute('aria-current'),'true','blocked move keeps the current tab');
  await page.getByRole('region',{name:'저장하지 않은 수료 내역'}).waitFor();
  page.once('dialog',d=>void d.accept());
  await tabs.getByRole('button',{name:'마감',exact:true}).click();await monthSheet.waitFor();
  await monthSheet.getByRole('button',{name:'서비스 매칭',exact:true}).click();
  await monthSheet.waitFor({state:'hidden'});
  assert.equal(await location(page),'이번 달 마감 › 서비스 매칭');

  // Select the contacts screen from the institution sheet.
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();
  await page.getByRole('dialog',{name:'내 기록·서류철 화면 목록'}).getByRole('button',{name:'기관 연락처·공문 서식',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'기관 연락처·공문 서식'}).waitFor();
  assert.equal(await page.getByRole('dialog',{name:/화면 목록/}).count(),0,'sheet closed after selection');
  assert.equal(await tabs.getByRole('button',{name:'서류철',exact:true}).getAttribute('aria-current'),'true');
  // 오늘 holds three screens, so it opens a sheet.
  await tabs.getByRole('button',{name:'오늘',exact:true}).click();
  await page.getByRole('dialog',{name:'오늘 화면 목록'}).getByRole('button',{name:'고시 확인',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'고시 확인'}).waitFor();

  // A sticky save bar (서비스 관리 with an unsaved rounding change) and the last row stay above the tab bar.
  await tabs.getByRole('button',{name:'마감',exact:true}).click();
  await monthSheet.getByRole('button',{name:'서비스 관리',exact:true}).click();await monthSheet.waitFor({state:'hidden'});
  const roster=page.locator('.service-month-table tbody');
  await roster.getByRole('rowheader',{name:'스크롤 확인 18',exact:true}).waitFor();
  await page.getByRole('button',{name:'스크롤 확인 01 일정조율',exact:true}).click();
  const bar=page.getByRole('region',{name:'적용하지 않은 변경'});await bar.getByText('1명 변경됨',{exact:true}).waitFor();
  const tabTop=(await tabs.boundingBox()).y;
  await page.evaluate(()=>window.scrollTo(0,300));await page.waitForTimeout(150);
  const midBar=await bar.boundingBox();
  assert(midBar.y+midBar.height<=tabTop+0.5&&midBar.y+midBar.height>tabTop-40,`sticky save bar rests just above the tab bar mid-scroll (${midBar.y+midBar.height} vs ${tabTop})`);
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(150);
  await page.getByRole('region',{name:'월별 서비스 표'}).evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const barBox=await bar.boundingBox();
  assert(barBox.y+barBox.height<=tabTop+0.5,`save bar is above the tab bar at the bottom (${barBox.y+barBox.height} > ${tabTop})`);
  const lastRow=await roster.getByRole('row').last().boundingBox();
  assert(lastRow.y+lastRow.height<=barBox.y+0.5,`last row is above the save bar (${lastRow.y+lastRow.height} > ${barBox.y})`);
  if(S)await shot(page,{path:`${S}/phone-savebar-bottom.png`,animations:'disabled'});
  // Without a save bar the last row of a long list also ends above the tabs.
  await tabs.getByRole('button',{name:'마감',exact:true}).click();
  page.once('dialog',d=>void d.accept());
  await monthSheet.getByRole('button',{name:'서비스 매칭',exact:true}).click();await monthSheet.waitFor({state:'hidden'});
  const matching=page.locator('.staff-compact-month .directory-table tbody');
  await matching.getByRole('row').filter({hasText:'스크롤 확인 18'}).waitFor();
  const grid=page.getByRole('region',{name:'월별 배정 표'});
  await grid.evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight;});
  await grid.evaluate(el=>el.scrollIntoView({block:'center'}));
  const bounds=await grid.boundingBox();
  const nameBox=await matching.locator('tr').last().locator('th').boundingBox();
  const headerBox=await grid.locator('thead').boundingBox();
  assert(await grid.evaluate(el=>el.scrollLeft>0&&el.scrollTop>0),'long table scrolls both ways');
  assert(nameBox.x>=bounds.x&&nameBox.x+nameBox.width<=bounds.x+bounds.width,'recipient remains visible');
  assert(nameBox.y+nameBox.height<=tabTop+1&&nameBox.y>=headerBox.y+headerBox.height,'last row sits between both bars');
  assert(Math.abs(headerBox.y-bounds.y)<3,'header stays at the top');
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(150);
  const end=await page.evaluate(()=>{return Math.max(...[...document.querySelectorAll('.main-content *')].filter(e=>e.offsetParent!==null&&e.checkVisibility()&&!e.closest('details:not([open]) > :not(summary)')&&getComputedStyle(e).position!=='fixed').map(e=>e.getBoundingClientRect().bottom));});
  assert(end<=tabTop+0.5,`page content ends above the tab bar (${end} > ${tabTop})`);
  // Closed details may still report layout boxes for nested entries in Chromium.
  const pairs=page.locator('.rfid-pairs');
  if(!await pairs.evaluate(el=>el.open))await pairs.locator(':scope > summary').click();
  const history=pairs.locator('.assignment-history');
  await history.locator('summary').click();
  const entry=history.locator('p').last();
  await entry.evaluate(el=>el.scrollIntoView({block:'end'}));
  const entryBox=await entry.boundingBox();
  const historyBox=await history.boundingBox();
  const locationBox=await page.locator('.app-navigation-bar').boundingBox();
  assert(entryBox.y>=Math.max(locationBox.y+locationBox.height,historyBox.y)-1,'last history entry clears the sticky header');
  assert(entryBox.y+entryBox.height<=Math.min(tabTop,historyBox.y+historyBox.height)+1,'last history entry clears the bottom menu');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'no horizontal overflow');
  await page.getByRole('button',{name:'수급자별 근무 조건',exact:true}).click();
  const period=page.getByLabel('계약 적용월',{exact:true});
  const month=await period.inputValue();
  await clearWithKeyboard(page,'수급자·근로자 검색');
  assert.equal(await period.inputValue(),month);
  assert.equal(await page.getByLabel('이 달 적용 조건만').isChecked(),false);
  const conditions=page.getByRole('region',{name:'근무 조건 표'});
  await conditions.getByRole('columnheader',{name:'임금 · 지원비 (원)'}).waitFor();
  const amount=conditions.locator('tbody .ledger-number').first();
  assert.deepEqual(await amount.evaluate(el=>[getComputedStyle(el).textAlign,getComputedStyle(el).fontVariantNumeric]),['right','tabular-nums']);
  assert.match(await amount.innerText(),/원/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'conditions fit phone width');
  assert.deepEqual(errors,[]);
  await page.close();
 }

 // Back button (phone): returns to the previous screen; an open sheet is closed first; unsaved input asks first.
 {
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=await open(page,'?view=recipients');
  const tabs=page.getByRole('navigation',{name:'아래쪽 메뉴'});await tabs.waitFor({timeout:15000});
  const sheet=page.getByRole('dialog',{name:/화면 목록/});
  const pick=async(group,name)=>{await tabs.getByRole('button',{name:group,exact:true}).click();await sheet.getByRole('button',{name,exact:true}).click();await sheet.waitFor({state:'hidden'});};
  await at(page,'사람 › 수급자 기초정보');
  assert.equal(viewParam(page),'recipients','the first screen is written to the address');
  await pick('서류철','법정의무교육');await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training');
  await pick('방문·상담','라운딩');await at(page,'방문·상담 › 라운딩');
  await page.goBack();await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training','back writes the previous screen to the address');
  assert.equal(await tabs.getByRole('button',{name:'서류철',exact:true}).getAttribute('aria-current'),'true');
  if(S)await shot(page,{path:`${S}/phone-after-back.png`,animations:'disabled'});
  await page.goForward();await at(page,'방문·상담 › 라운딩');
  await page.goBack();await at(page,'내 기록·서류철 › 법정의무교육');
  // Reload keeps the screen.
  await page.reload();await tabs.waitFor();await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training');

  // An open sheet is modal: focus cycles inside it. Back closes only the sheet.
  await tabs.getByRole('button',{name:'마감',exact:true}).click();await sheet.waitFor();
  assert.equal(await sheet.getAttribute('aria-modal'),'true','the sheet is modal');
  const inSheet=()=>page.evaluate(()=>Boolean(document.activeElement?.closest('.mobile-sheet')));
  const focusables=await sheet.locator('button').count();
  for(let i=0;i<focusables+2;i++){await page.keyboard.press('Tab');assert(await inSheet(),`Tab ${i+1} stays in the sheet`);}
  await sheet.locator('button').first().focus();await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'로그아웃','Shift+Tab from the first button wraps to the last');
  await page.goBack();await sheet.waitFor({state:'hidden'});
  await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training','closing the sheet keeps the address');
  // Closing it with Esc also takes its entry away: the next back leaves the screen.
  await tabs.getByRole('button',{name:'마감',exact:true}).click();await sheet.waitFor();
  await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});await page.waitForTimeout(150);
  await page.goBack();await at(page,'사람 › 수급자 기초정보');
  await page.goForward();await at(page,'내 기록·서류철 › 법정의무교육');

  // Switch groups with a sheet open: the screen opens, focus rests on that tab, back returns here.
  await tabs.getByRole('button',{name:'마감',exact:true}).click();await sheet.waitFor();
  await tabs.getByRole('button',{name:'서류철',exact:true}).click();
  await page.getByRole('dialog',{name:'내 기록·서류철 화면 목록'}).getByRole('button',{name:'기관 연락처·공문 서식',exact:true}).click();await sheet.waitFor({state:'hidden'});
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'기관 연락처·공문 서식'}).waitFor();
  assert.equal(viewParam(page),'institution');
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'서류철','focus ends on the pressed tab');
  await page.goBack();await at(page,'내 기록·서류철 › 법정의무교육');

  // Unsaved input: back asks; declining keeps screen, input and address; accepting goes back.
  await stageTraining(page);
  await page.waitForTimeout(150); // the screen reports unsaved input to App one render after the bar appears
  let asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
  await page.goBack();await page.waitForTimeout(200);
  assert(asked.includes('법정의무교육'),`asked before going back (${asked})`);
  await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training','declined back keeps the address');
  await page.getByRole('region',{name:'저장하지 않은 수료 내역'}).waitFor();
  asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
  await page.goBack();await at(page,'사람 › 수급자 기초정보');
  assert(asked.includes('법정의무교육'),`asked again (${asked})`);
  assert.equal(viewParam(page),'recipients');
  assert.deepEqual(errors,[]);
  await page.close();
 }
 // An unknown ?view= opens the first screen; other query values stay.
 {
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=await open(page,'?view=admin&key=1');
  await page.getByRole('region',{name:'오늘',exact:true}).waitFor();
  assert.equal(viewParam(page),'work');
  assert.equal(new URL(page.url()).searchParams.get('key'),'1','other query values are kept');
  assert.deepEqual(errors,[]);
  await page.close();
 }

 // PC: no bottom tabs; a blocked sidebar move leaves the current item and the location bar as they were.
 {
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=await open(page,'?view=recipients');
  const menu=page.getByRole('navigation',{name:'관리 메뉴'});await menu.waitFor();
  assert.equal(await page.getByRole('navigation',{name:'아래쪽 메뉴'}).count(),0,'no bottom tabs on PC');
  await menu.getByRole('button',{name:'직원 기초정보',exact:true}).click();
  await page.getByLabel('직원 목록 정렬').selectOption('name');
  await clearWithKeyboard(page,'직원 검색');
  assert.equal(await page.getByRole('navigation',{name:'재직 상태 필터'}).getByRole('button',{name:'전체',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByLabel('직원 목록 정렬').inputValue(),'name');
  const training=menu.getByRole('button',{name:'법정의무교육',exact:true});
  await training.click();await page.getByRole('region',{name:'현재 화면'}).locator('.location-label',{hasText:'법정의무교육'}).waitFor();
  await stageTraining(page);
  let asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
  await menu.getByRole('button',{name:'라운딩',exact:true}).click();await page.waitForTimeout(150);
  assert(asked.includes('법정의무교육'),`asked before leaving (${asked})`);
  assert.equal(await training.getAttribute('aria-current'),'page','blocked move keeps the current item');
  assert.equal(await menu.getByRole('button',{name:'라운딩',exact:true}).getAttribute('aria-current'),null);
  assert.equal(await location(page),'내 기록·서류철 › 법정의무교육');
  // Same for 직원 상담일지 with a half-written entry.
  page.once('dialog',d=>void d.accept());
  await menu.getByRole('button',{name:'직원 상담일지',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('.location-label',{hasText:'직원 상담일지'}).waitFor();
  const create=page.getByRole('button',{name:'새 상담일지',exact:true});await create.waitFor();await page.waitForFunction(()=>![...document.querySelectorAll('button')].find(b=>b.textContent?.includes('새 상담일지'))?.disabled);
  await create.click();await page.getByLabel('상담 내용',{exact:true}).fill('저장하지 않은 상담');
  asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
  await menu.getByRole('button',{name:'급여대장',exact:true}).click();await page.waitForTimeout(150);
  assert(asked.includes('상담일지'),`asked before leaving (${asked})`);
  assert.equal(await menu.getByRole('button',{name:'직원 상담일지',exact:true}).getAttribute('aria-current'),'page');
  assert.equal(await location(page),'방문·상담 › 직원 상담일지');
  assert.equal(await page.getByLabel('상담 내용',{exact:true}).inputValue(),'저장하지 않은 상담');
  if(S)await shot(page,{path:`${S}/pc-sidebar.png`,animations:'disabled'});
  assert.deepEqual(errors,[]);
  await page.close();
 }

 // PC back button: previous screen; opening with ?view= lands on that screen.
 {
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=await open(page,'?view=training');
  const menu=page.getByRole('navigation',{name:'관리 메뉴'});await menu.waitFor();
  await at(page,'내 기록·서류철 › 법정의무교육');
  await menu.getByRole('button',{name:'라운딩',exact:true}).click();await at(page,'방문·상담 › 라운딩');
  assert.equal(viewParam(page),'visits');
  await page.goBack();await at(page,'내 기록·서류철 › 법정의무교육');
  assert.equal(viewParam(page),'training');
  assert.equal(await menu.getByRole('button',{name:'법정의무교육',exact:true}).getAttribute('aria-current'),'page');
  // Unsaved input in the recipient detail dialog: back asks; declining keeps the dialog and the edit; accepting goes back.
  await menu.getByRole('button',{name:'수급자 기초정보',exact:true}).click();await at(page,'사람 › 수급자 기초정보');
  await page.getByRole('complementary',{name:'수급자 선택'}).getByRole('button',{name:/^김미소/}).click();
  const panel=page.getByRole('dialog',{name:'김미소 상세 정보',exact:true});await panel.waitFor();
  await panel.getByRole('button',{name:'연락·방문 정보 수정'}).click();
  const phone=panel.locator('input[name=phone]');await phone.fill('010-7777-7777');
  await page.waitForTimeout(150); // the dialog reports unsaved input to App one render after the edit
  let asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
  await page.goBack();await page.waitForTimeout(200);
  assert(asked.includes('수급자'),`asked before going back from the detail (${asked})`);
  await at(page,'사람 › 수급자 기초정보');
  assert.equal(viewParam(page),'recipients','declined back keeps the address');
  assert(await panel.isVisible(),'declined back keeps the detail open');
  assert.equal(await phone.inputValue(),'010-7777-7777','declined back keeps the edit');
  asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
  await page.goBack();await at(page,'내 기록·서류철 › 법정의무교육');
  assert(asked.includes('수급자'),`asked again (${asked})`);
  assert.equal(await page.getByRole('dialog',{name:'김미소 상세 정보'}).count(),0,'the detail closes when leaving');
  assert.deepEqual(errors,[]);
  await page.close();
 }
 // Three past visits: one matched, one missing in the import window, one not covered.
 {
  const month=(Number(year)-1)+'-03',recipientId=randomUUID(),name='월간확인',number='L9988776655',worker='대조직원';
  await call('recipients/bulk-drafts','POST',{rows:[{id:recipientId,name}]});
  const db=new DatabaseSync(join(dir,'test.sqlite'));
  try{db.prepare('UPDATE recipients SET long_term_care_number=?,enabled=1,is_draft=0 WHERE id=?').run(number,recipientId);}
  finally{db.close();}
  const entries=['01','02','03'].map(day=>({date:month+'-'+day,kind:'방문',worker,start:'08:00',end:'09:00'}));
  await call('work/service-month?month='+month,'PUT',{version:0,calendars:[{recipientId,name,number,entries}]});
  await call('work/rfid-imports?month='+month,'PUT',{version:0,rows:[{
    number,name,worker,service:'방문요양',kind:'자동전송',start:month+'-01 08:00:00',end:month+'-01 09:00:00',minutes:60,active:true
  }]});
  await call('work/rfid-coverage?month='+month,'PUT',{version:1,through:month+'-02T23:59',previous:''});
  const result=await call('work/month-overview?month='+month);
  assert.deepEqual([result.missing,result.uncovered],[1,1]);
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:844}});
   const errors=await open(page,'?view=recipientServices');
   await page.getByRole('button',{name:month.slice(0,4)+'년',exact:true}).click();
   await page.getByRole('button',{name:'3월',exact:true}).click();
   const overview=page.getByRole('region',{name:'월별 업무 현황'});
   for(const [label,filter,day] of [
    [/태그 미전송 의심.*조회분 1건/,'미해결 전송 누락','02'],
    [/조회 범위 밖 일정 1건 보기/,'자료 범위 미확인','03']
   ]){
    await overview.getByText('RFID 조회 범위 '+month+'-02 23:59까지',{exact:true}).waitFor({timeout:8000});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await overview.getByRole('button',{name:label}).click();
    const select=page.locator('.calendar-compare select').first();
    await select.waitFor({timeout:8000});
    assert.equal(await select.inputValue(),filter);
    assert.equal(await page.locator('.rfid-month-picker input').inputValue(),month);
    const list=page.locator('.comparison-list > article');
    assert.equal(await list.count(),1);
    assert.match(await list.innerText(),new RegExp('03-'+day+' · '+name));
    await page.waitForFunction(()=>document.activeElement?.matches('.calendar-compare select'),null,{timeout:3000});
    await openScreen(page,'서비스 관리');
   }
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS: monthly overview links preserve month and separate missing and uncovered schedules');
 }
 console.log('PASS: back button returns to the previous screen (phone and PC), closes an open sheet first, asks on unsaved input (screen and recipient detail) and keeps the address when declined; ?view= opens and reload keeps the screen; modal sheet traps focus; mobile bottom tabs (header hidden, first screen visible, group sheets with current tick and sign-out, Escape/backdrop close, single-screen tab, blocked move keeps screen and sheet, save bar and last row above tabs); PC sidebar blocked move keeps current item');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
