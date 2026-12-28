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
const dir=await mkdtemp(join(tmpdir(),'miso-app-dialogs-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 // Dialogs and form panels moved out of App.tsx: delete/terminate/restore confirmations and the contract form.
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
 const menu=page.getByRole('navigation',{name:'관리 메뉴'});
 const open=async(tab,group)=>{const button=menu.getByRole('button',{name:tab,exact:true});if(!(await button.isVisible()))await menu.getByRole('button',{name:group,exact:true}).click();if(await button.getAttribute('aria-current')!=='page')await button.click();};
 const name='이미래',id='recipient-002';
 const manage=async()=>{await open('수급자 기초정보','사람');const full=page.getByRole('button',{name:'명단 전체 보기',exact:true});if(await full.isVisible())await full.click();await page.getByRole('button',{name:`${name} 수급자 상세`,exact:true}).first().click();await page.getByRole('button',{name:'이력·관리',exact:true}).click();await page.getByText('계약해지·복구·명부 관리',{exact:true}).click();};

 // Terminate: backdrop click and cancel close without saving; confirm records the end date.
 const terminate=page.getByRole('alertdialog',{name:'계약해지 처리'});
 await manage();await page.getByRole('button',{name:'계약해지',exact:true}).click();await terminate.waitFor();
 await page.locator('.alert-backdrop').click({position:{x:5,y:5}});await terminate.waitFor({state:'detached'});
 await manage();await page.getByRole('button',{name:'계약해지',exact:true}).click();await terminate.getByRole('button',{name:'취소',exact:true}).click();await terminate.waitFor({state:'detached'});
 assert.notEqual((await call('recipients/'+id)).enabled,false);
 await manage();await page.getByRole('button',{name:'계약해지',exact:true}).click();
 await terminate.getByLabel('장기요양이용계약 만료일').fill('2026-11-30');await terminate.getByRole('button',{name:'확인',exact:true}).click();await terminate.waitFor({state:'detached'});
 assert.equal((await call('recipients/'+id)).enabled,false);

 // Restore as a new contract: date fields appear and the documents must be confirmed first.
 const restore=page.getByRole('alertdialog',{name:'계약복구'});
 // After terminating, the app shows the updated recipient detail; restore from there.
 const detail=page.getByRole('dialog',{name:`${name} 상세 정보`});await detail.waitFor();
 await detail.getByRole('button',{name:'이력·관리',exact:true}).click();await detail.getByText('계약해지·복구·명부 관리',{exact:true}).click();
 await page.getByRole('button',{name:'계약복구',exact:true}).click();await restore.waitFor();
 assert.equal(await restore.getByLabel('장기요양이용계약 시작일').count(),0);
 await restore.getByText('해지 후 재계약',{exact:true}).click();
 await restore.getByLabel('장기요양이용계약 시작일').fill('2026-12-01');await restore.getByLabel('장기요양이용계약 만료일').fill('2027-11-30');
 await restore.getByRole('button',{name:'복구',exact:true}).click();await restore.getByRole('alert').waitFor();
 await restore.getByText('장기요양급여 인정서류와 제공 내용을 확인했습니다.',{exact:true}).click();
 await restore.getByRole('button',{name:'복구',exact:true}).click();await restore.waitFor({state:'detached'});
 await detail.waitFor();await page.keyboard.press('Escape');await detail.waitFor({state:'detached'});
 const restored=await call('recipients/'+id);assert.notEqual(restored.enabled,false);assert.equal(restored.serviceStartDate,'2026-12-01');

 // Employment contract form opens and closes; the delete confirmation can be cancelled.
 await open('근로계약서','사람');
 await page.getByRole('button',{name:'근로계약 등록',exact:true}).click();
 const form=page.getByRole('article',{name:'근로계약 등록'});
 await form.waitFor();await form.getByRole('button',{name:'닫기',exact:true}).click();await form.waitFor({state:'detached'});
 {const full=page.getByRole('button',{name:'명단 전체 보기',exact:true});if(await full.isVisible())await full.click();}
 await page.getByRole('button',{name:/오하늘 근로계약 상세 보기/}).first().click();
 await page.getByRole('button',{name:'계약 삭제',exact:true}).click();
 const remove=page.getByRole('alertdialog',{name:'근로계약을 삭제 처리할까요?'});await remove.waitFor();
 await remove.getByRole('button',{name:'취소',exact:true}).click();await remove.waitFor({state:'detached'});
 assert.deepEqual(errors,[]);
 console.log('PASS: terminate (backdrop/cancel/confirm), restore with new contract and document check, contract form open/close, contract delete cancel');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
