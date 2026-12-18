import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-staff-training-ui-'));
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
 // 상반기 두 달에 수급자 두 명을 서비스 대상으로 지정한다.
 const all=(await call('recipients'));const people=(all.recipients??all).slice(0,2);const ids=people.map(r=>r.id),[first,second]=people.map(r=>r.name);
 for(const month of ['2026-02','2026-05']){const m=await call(`work/service-month?month=${month}`);await call(`work/service-month?month=${month}`,'PUT',{version:m.version,recipientIds:month==='2026-02'?[ids[0]]:ids});}
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));let accept=true;page.on('dialog',d=>void(accept?d.accept():d.dismiss()));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await openScreen(page,'정기 평가 현황');
  const screen=page.getByRole('region',{name:'정기 평가 현황'});
  await screen.getByLabel('조회 연도').selectOption('2026');await screen.getByRole('button',{name:'상반기',exact:true}).click();
  const table=screen.locator('.periodic-table');
  await table.getByRole('rowheader',{name:new RegExp(first)}).waitFor();await table.getByRole('rowheader',{name:new RegExp(second)}).waitFor();
  assert.equal(await table.locator('tbody tr').count(),2);
  // Hold a refresh open while the existing table remains usable.
  const status=page.locator('.work-operation-status');
  await status.waitFor({state:'hidden'});
  const date=screen.getByLabel('회의일',{exact:true});
  const original=await date.inputValue();
  await date.fill('2026-03-02');
  let release;
  const held=new Promise(resolve=>{release=resolve});
  await page.route('**/api/work/periodic-checks/2026/1',async route=>{await held;await route.continue()},{times:1});
  await screen.getByRole('button',{name:'새로고침',exact:true}).click();
  try {
   await status.filter({hasText:'불러오는 중'}).waitFor({timeout:5000});
   assert.equal(await page.locator('.app-data-loading').count(),0);
   assert(await date.isDisabled());
   assert(await screen.getByRole('button',{name:'회의 저장'}).isDisabled());
   assert(await table.getByRole('button').first().isDisabled());
   const search=screen.getByRole('searchbox');
   await search.fill('없는이름테스트');
   assert.equal(await table.getByRole('rowheader').count(),0);
   await search.fill('');
  } finally {release()}
  await status.waitFor({state:'hidden'});
  assert.equal(await date.inputValue(),'2026-03-02');
  await date.fill(original);
  if(viewport.width===1440){
   // 칸을 눌러 롱텀케어에서 실시한 날짜만 체크한다.
   const editor=page.getByRole('dialog',{name:'정기 평가 체크'});
   await table.getByRole('button',{name:new RegExp(`^${first} 낙상위험도`)}).click();
   await editor.getByLabel('실시일').fill('2026-03-02');await editor.getByRole('button',{name:'적용',exact:true}).click();await editor.waitFor({state:'hidden'});
   await table.getByRole('button',{name:new RegExp(`^${second} 욕창위험도`)}).click();
   await editor.getByLabel('해당 없음').check();await editor.getByLabel('사유').fill('입원');await editor.getByRole('button',{name:'적용',exact:true}).click();
   const bar=screen.getByRole('region',{name:'저장하지 않은 평가 체크'});await bar.getByText('저장하지 않은 평가 체크 2건').waitFor();
   accept=false;await screen.getByRole('button',{name:'하반기',exact:true}).click();await bar.waitFor();accept=true;
   assert.equal(await screen.getByRole('button',{name:'상반기',exact:true}).getAttribute('aria-pressed'),'true','dismissing keeps the first half');
   await bar.getByRole('button',{name:'2건 한 번에 저장',exact:true}).click();await bar.waitFor({state:'detached'});
   const saved=await call('work/periodic-checks/2026/1');
   assert.deepEqual(saved.rows.find(r=>r.recipientId===ids[0]).record.items['fall:1'],{date:'2026-03-02'});
   assert.deepEqual(saved.rows.find(r=>r.recipientId===ids[1]).record.items['sore:1'],{na:true,reason:'입원'});
   // 사례관리 회의 (기관 단위)
   const meeting=screen.getByRole('group',{name:'사례관리 회의'});
   await meeting.getByLabel('회의일').fill('2026-05-12');await meeting.getByLabel('반영일').fill('2026-06-11');await meeting.getByRole('button',{name:'회의 저장',exact:true}).click();
   await screen.getByText('사례관리 회의를 저장했습니다.').waitFor();
   assert.equal((await call('work/periodic-checks/2026/1')).meeting.meetingDate,'2026-05-12');
   // 회의일을 지우면 반영일도 비워지고, 저장 안 한 회의 입력이 있으면 반기 이동 전에 확인한다.
   await meeting.getByLabel('회의일').fill('');assert.equal(await meeting.getByLabel('반영일').inputValue(),'','clearing the meeting date clears the apply date');
   accept=false;await screen.getByRole('button',{name:'하반기',exact:true}).click();accept=true;
   assert.equal(await screen.getByRole('button',{name:'상반기',exact:true}).getAttribute('aria-pressed'),'true','unsaved meeting edits are guarded');
   await meeting.getByLabel('회의일').fill('2026-05-12');await meeting.getByLabel('반영일').fill('2026-06-11');
   // 충돌 뒤 새로고침: 충돌하지 않은 사람의 저장 전 체크는 남는다.
   await table.getByRole('button',{name:new RegExp(`^${first} 인지기능`)}).click();await editor.getByLabel('실시일').fill('2026-04-01');await editor.getByRole('button',{name:'적용',exact:true}).click();await editor.waitFor({state:'hidden'});
   await table.getByRole('button',{name:new RegExp(`^${second} 인지기능`)}).click();await editor.getByLabel('실시일').fill('2026-04-02');await editor.getByRole('button',{name:'적용',exact:true}).click();await editor.waitFor({state:'hidden'});
   await bar.getByText('저장하지 않은 평가 체크 2건').waitFor();
   const before=(await call('work/periodic-checks/2026/1')).rows.find(r=>r.recipientId===ids[0]).record;
   await call('work/periodic-checks/2026/records','PUT',{changes:[{recipientId:ids[0],version:before.version,items:{'result:1':{date:'2026-05-01'}}}]});
   await bar.getByRole('button',{name:'2건 한 번에 저장',exact:true}).click();await screen.getByRole('alert').filter({hasText:'다른 화면에서'}).waitFor();await bar.getByText('저장하지 않은 평가 체크 2건').waitFor();
   await screen.getByRole('button',{name:'새로고침',exact:true}).click();await bar.getByText('저장하지 않은 평가 체크 1건').waitFor();
   await bar.getByRole('button',{name:'1건 한 번에 저장',exact:true}).click();await bar.waitFor({state:'detached'});
   const after=await call('work/periodic-checks/2026/1');
   assert.deepEqual(after.rows.find(r=>r.recipientId===ids[1]).record.items['cognitive:1'],{date:'2026-04-02'});
   assert.equal(after.rows.find(r=>r.recipientId===ids[0]).record.items['cognitive:1'],undefined,'the conflicting check is dropped for review');
   assert.deepEqual(after.rows.find(r=>r.recipientId===ids[0]).record.items['result:1'],{date:'2026-05-01'});
  }
  await table.getByRole('button',{name:new RegExp(`^${first} 낙상위험도: 03.02`)}).waitFor();
  // 인쇄
  await page.evaluate(()=>{window.__printed=[];new MutationObserver(list=>list.forEach(r=>r.addedNodes.forEach(n=>{if(n.tagName==='IFRAME'){window.__printed.push(n.srcdoc);n.onload=null;}}))).observe(document.body,{childList:true});});
  await screen.getByRole('button',{name:'현황 인쇄',exact:true}).click();await page.waitForFunction(()=>window.__printed.length>0);
  const sheet=(await page.evaluate(()=>window.__printed)).join('');
  for(const text of ['2026년 상반기 정기 평가 현황',first,second,'03.02','해당 없음','사례관리 회의'])assert(sheet.includes(text),`sheet has ${text}`);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`horizontal overflow ${viewport.width}`);
  await page.screenshot({path:`/private/tmp/miso-periodic-checks-${viewport.width}.png`,fullPage:true,animations:'disabled'});
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: half targets, date and not-applicable checks with batch save, unsaved-half guard, case meeting, print, desktop/mobile');
}finally{await browser?.close();await server?.close();api.kill();await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
