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
const dir=await mkdtemp(join(tmpdir(),'miso-ledger-style-ui-'));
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

 const year=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date()).slice(0,4);
 const month=await call(`work/service-month?month=${year}-12`);
 await call(`work/service-month?month=${year}-12`,'PUT',{version:month.version,recipientIds:['recipient-001'],workerAssignments:[{recipientId:'recipient-001',workers:[{workerId:'employment-contract-001',serviceType:'방문'}]}]});
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const phone=viewport.width<621,minControl=phone?48:44;
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  const menu=page.getByRole('navigation',{name:'관리 메뉴'});await menu.waitFor();
  async function open(group,name){if(!(await menu.getByRole('button',{name,exact:true}).isVisible()))await menu.getByRole('button',{name:group,exact:true}).click();await menu.getByRole('button',{name,exact:true}).click();}
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).fontSize),'16px','body text is 16px');
  async function checkScroll(selector,label){
   const box=page.locator(`.ledger-scroll:has(${selector})`).first();await box.waitFor();
   if(!phone)return;
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`${label}: page does not scroll sideways`);
   assert(await box.evaluate(e=>e.scrollWidth>e.clientWidth),`${label}: table scrolls inside its box`);
   const body=box.locator('tbody tr').first().locator('th,td').first();
   await body.waitFor();
   assert.equal(await body.evaluate(e=>getComputedStyle(e).position),'sticky',`${label}: body first cell is sticky`);
   const bb=(await body.boundingBox()).x;await box.evaluate(e=>{e.scrollLeft=200;});
   assert(Math.abs((await body.boundingBox()).x-bb)<=1,`${label}: body first column stays put`);
   await box.evaluate(e=>{e.scrollLeft=0;});
   const first=box.locator('thead th').first();
   const before=(await first.boundingBox()).x;
   await box.evaluate(e=>{e.scrollLeft=200;});
   assert(await box.evaluate(e=>e.scrollLeft>0),`${label}: scrolled`);
   const after=(await first.boundingBox()).x;
   assert(Math.abs(after-before)<=1,`${label}: first column stays put (${before} -> ${after})`);
  }
  // 법정의무교육
  await open('직원','법정의무교육');
  await page.locator('.training-table').waitFor();
  assert.equal(await page.locator('.training-table').evaluate(e=>getComputedStyle(e).borderTopColor),'rgb(29, 35, 43)','ledger table outline');
  await checkScroll('.training-table','training');
  const items=page.getByRole('button',{name:'교육 항목',exact:true});await items.click();
  const dialog=page.getByRole('dialog',{name:'교육 항목'});
  const save=dialog.getByRole('button',{name:'항목 저장',exact:true});await save.waitFor();
  assert((await save.boundingBox()).height>=minControl-0.5,`save button height >= ${minControl}`);
  const box=dialog.locator('td input[type=checkbox]').first();await box.waitFor();
  assert((await box.boundingBox()).width>=22,'table checkbox is at least 22px');
  assert((await dialog.locator('td button').first().boundingBox()).height>=32,'table button is at least 32px');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'}).catch(()=>{});
  // 정기 평가 현황
  await page.reload();await menu.waitFor();
  await open('수급자','정기 평가 현황');
  await page.locator('.periodic-table').waitFor();
  await checkScroll('.periodic-table','periodic');
  assert.equal(await page.locator('.periodic-table thead th.periodic-auto').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(244, 247, 250)','local single-class th background survives');
  const heading=page.locator('.page-heading button').first();
  assert((await heading.boundingBox()).height>=minControl-0.5,'heading button height');
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: ledger common styles');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
