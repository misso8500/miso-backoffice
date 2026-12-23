import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-top-nav-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',TRAINING_CREDENTIAL_KEY:Buffer.alloc(32,7).toString('base64'),TRAINING_UNLOCK_PASSWORD:'test-unlock',DRIVE_STAFF_ROOT_IDS:''},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const S=process.env.TOP_NAV_SHOTS;
 for(const viewport of [{width:1440,height:1000},{width:1024,height:768},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  const shell=page.locator('.app-shell'),menu=page.getByRole('navigation',{name:'관리 메뉴'});
  const toggle=page.getByRole('button',{name:'상단 탭으로 보기'});
  if(viewport.width<621){
   // Phones: the header (logo, account, full menu) is hidden; the bottom tab bar navigates (tests/mobile-navigation-ui.mjs).
   const tabs=page.getByRole('navigation',{name:'아래쪽 메뉴'});await tabs.waitFor();
   assert.equal(await page.locator('.app-header').isVisible(),false,'phones hide the header');
   assert.equal(await menu.isVisible(),false,'no stacked menu above the screen');
   assert.equal(await toggle.isVisible(),false);
   if(S)await page.screenshot({path:`${S}/phone-${viewport.width}.png`});
   await page.evaluate(()=>localStorage.setItem('miso.navLayout','top'));await page.reload();await tabs.waitFor();
   assert.equal(await shell.evaluate(e=>e.classList.contains('nav-top')),false,'a saved top layout is ignored on phones');
   await page.close();continue;
  }
  await menu.waitFor();
  // Sidebar (default): every group is open, group titles are headings (not buttons), the current screen is marked.
  for(const group of ['센터 업무','이번 달 방문요양','수급자','직원','기관 운영']){
   assert.equal(await menu.getByRole('button',{name:group,exact:true}).count(),group==='센터 업무'?1:0,`group ${group} is a heading, not a toggle`);
   await menu.getByRole('heading',{name:group,exact:true}).waitFor();
  }
  assert.equal(await page.getByText('센터 운영',{exact:true}).count(),0,'no floating 센터 운영 label');
  for(const name of ['법정의무교육','라운딩','급여대장'])assert(await menu.getByRole('button',{name,exact:true}).isVisible(),`${name} is visible without opening a group`);
  const sideTraining=menu.getByRole('button',{name:'법정의무교육',exact:true});
  await sideTraining.click();
  await sideTraining.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  const currentColor=await sideTraining.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(currentColor,'rgb(112, 86, 165)');
  await page.getByRole('region',{name:'현재 화면'}).locator('.location-label',{hasText:'법정의무교육'}).waitFor();
  assert.equal(await sideTraining.getAttribute('aria-current'),'page');
  assert.equal((await page.getByRole('region',{name:'현재 화면'}).locator('.location-label').textContent()).replace(/\s+/g,' ').trim(),'직원 › 법정의무교육');
  assert.equal(await menu.locator('[aria-current="page"]').count(),1,'one current item');
  if(S)await page.screenshot({path:`${S}/side-${viewport.width}-training.png`});
  await menu.getByRole('button',{name:'라운딩',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('.location-label',{hasText:'라운딩'}).waitFor();
  if(S)await page.screenshot({path:`${S}/side-${viewport.width}-visits.png`});
  await toggle.click();
  assert.equal(await shell.evaluate(e=>e.classList.contains('nav-top')),true);
  const header=await page.locator('.app-header').boundingBox();
  assert(header.width>=viewport.width-2&&header.height<140,`menu is a bar across the top (${header.width}x${header.height})`);
  const main=await page.locator('.main-content').boundingBox();assert(main.y>=header.y+header.height-1,'content starts below the bar');
  const currentTab=menu.locator('.sidebar-group-toggle[aria-current="true"]');
  await currentTab.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  assert.equal(await currentTab.evaluate(el=>getComputedStyle(el).backgroundColor),currentColor);
  const locationBox=await page.locator('.app-navigation-bar').boundingBox();
  assert(locationBox.y>=header.y+header.height-1,'location bar clears the header');
  // Group tabs open one dropdown at a time; choosing a screen closes it.
  const training=menu.getByRole('button',{name:'법정의무교육',exact:true});
  assert.equal(await training.isVisible(),false);
  await menu.getByRole('button',{name:'직원',exact:true}).click();await training.waitFor();
  await menu.getByRole('button',{name:'수급자',exact:true}).click();await menu.getByRole('button',{name:'잠재고객 관리',exact:true}).waitFor();
  assert.equal(await training.isVisible(),false,'opening another group closes the first');
  if(S)await page.screenshot({path:`${S}/top-${viewport.width}-open.png`});
  await page.keyboard.press('Escape');await menu.getByRole('button',{name:'잠재고객 관리',exact:true}).waitFor({state:'hidden'});
  await menu.getByRole('button',{name:'직원',exact:true}).click();await training.click();await training.waitFor({state:'hidden'});
  await page.getByRole('region',{name:'현재 화면'}).getByText('법정의무교육').waitFor();
  assert.equal(await menu.locator('.sidebar-group.is-current .sidebar-group-toggle').textContent(),'직원');
  await menu.getByRole('button',{name:'이번 달 방문요양',exact:true}).click();await menu.getByRole('button',{name:'라운딩',exact:true}).waitFor();
  await page.mouse.click(viewport.width/2,viewport.height-40);await menu.getByRole('button',{name:'라운딩',exact:true}).waitFor({state:'hidden'});
  // Institution screens share a dropdown.
  await menu.getByRole('button',{name:'기관 운영',exact:true}).click();
  await menu.getByRole('button',{name:'기관 연락처·공문 서식',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'기관 연락처·공문 서식'}).waitFor();
  assert.equal(await menu.locator('.sidebar-group.is-current .sidebar-group-toggle').textContent(),'기관 운영');
  // 센터 업무 holds two screens (이 달의 할 일, 고시 확인), so it opens a dropdown.
  await menu.getByRole('button',{name:'센터 업무',exact:true}).click();
  await menu.getByRole('button',{name:'고시 확인',exact:true}).click();
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'고시 확인'}).waitFor();
  assert.equal(await menu.locator('.sidebar-group.is-current .sidebar-group-toggle').textContent(),'센터 업무');
  if(S)await page.screenshot({path:`${S}/top-${viewport.width}.png`});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`horizontal overflow ${viewport.width}`);
  // The choice is remembered, and can be switched back.
  await page.reload();await menu.waitFor();assert.equal(await shell.evaluate(e=>e.classList.contains('nav-top')),true,'remembered after reload');
  await page.getByRole('button',{name:'사이드바로 보기'}).click();
  assert.equal(await shell.evaluate(e=>e.classList.contains('nav-top')),false);
  assert((await page.locator('.app-header').boundingBox()).width<300,'sidebar is back');
  if(S)await page.screenshot({path:`${S}/side-${viewport.width}.png`});
  assert.deepEqual(errors,[]);
  await page.close();
 }
 // A short PC window: the sidebar scrolls on its own so the last item, the account block and the layout switch stay reachable.
 {
  const page=await browser.newPage({viewport:{width:1440,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  const menu=page.getByRole('navigation',{name:'관리 메뉴'});await menu.waitFor();
  const header=page.locator('.app-header');
  assert(['auto','scroll'].includes(await header.evaluate(e=>getComputedStyle(e).overflowY)),'sidebar scrolls on its own');
  assert(await header.evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight+1),'sidebar fits the window height');
  const last=menu.getByRole('button',{name:'기관 연락처·공문 서식',exact:true});
  await last.scrollIntoViewIfNeeded();await last.click();
  await page.getByRole('region',{name:'현재 화면'}).locator('strong',{hasText:'기관 연락처·공문 서식'}).waitFor();
  assert.equal(await last.getAttribute('aria-current'),'page');
  for(const control of [page.getByRole('button',{name:'로그아웃'}),page.getByRole('button',{name:'상단 탭으로 보기'})]){
   await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=800,'reachable by scrolling the sidebar');
  }
  if(S)await page.screenshot({path:`${S}/side-1440x800-scrolled.png`});
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: sidebar groups always open with heading titles, current item marked, sidebar scrolls on its own; top tab menu on PC (dropdown per group, one open, outside/Escape close, single-screen tab, remembered, switch back), phones hide the header for the bottom tab bar');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
