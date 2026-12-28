// 청구 밑작업(R6): summary, unresolved warning line, marked-only toggle, print bundle, material line without RFID data.
// Real API on a throwaway SQLite; only /api/work/claim-prep is replaced with fictional data.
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

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP claim-prep ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-claim-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
const day=(date,o={})=>({date,plan:{start:'09:00',end:'10:00'},actual:{start:'09:00',end:'10:00',minutes:60,worker:'직원'},mark:null,flags:[],reason:'',...o});
const data=month=>({month,through:`${month}-28T23:59`,rfidVersion:1,recipients:[
  {key:'L1',name:'가상 가',careNumber:'L0000000001',hasCalendar:true,open:1,reasoned:0,days:[day(`${month}-02`,{mark:'open',flags:['전송 없음'],actual:null})]},
  {key:'L2',name:'가상 나',careNumber:'L0000000002',hasCalendar:true,open:0,reasoned:1,days:[day(`${month}-03`,{mark:'reason',flags:['시각 차이'],reason:'수기 제공기록'})]},
  {key:'L3',name:'가상 다',careNumber:'L0000000003',hasCalendar:true,open:0,reasoned:0,days:[day(`${month}-04`)]}]});
try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
  server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
    let empty=false;
    await page.route('**/api/work/claim-prep?*',r=>{const m=new URL(r.request().url()).searchParams.get('month');return r.fulfill({json:empty?{month:m,through:'',rfidVersion:0,recipients:[]}:data(m)});});
    await page.addInitScript(()=>{window.__bundles=[];const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){if(n instanceof HTMLIFrameElement&&n.title.includes('청구 밑작업')){window.__bundles.push(n.srcdoc);return n;}return append.call(this,n);};});
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/copay-ui.html`);
    await openScreen(page,'청구 밑작업');
    const main=page.locator('.claim-prep');
    await main.getByText('수급자 3명').waitFor();
    await main.getByText('미해결 1건').first().waitFor();
    await main.getByText('사유 있음 1건').waitFor();
    // Unresolved anomalies warn but never block printing.
    await main.getByText(/미해결 1건 남음/).waitFor();
    const print=main.getByRole('button',{name:'인쇄 묶음 만들기',exact:true});
    assert.equal(await print.isDisabled(),false);
    await print.click();
    await page.waitForFunction(()=>window.__bundles.length===1);
    let html=await page.evaluate(()=>window.__bundles[0]);
    assert.equal(html.match(/class="pb-section"/g).length,2,'marked-only is on by default');
    assert.ok(html.includes('●')&&html.includes('○')&&html.includes('수기 제공기록'));
    await main.getByLabel('이상 있는 수급자만',{exact:true}).uncheck();
    await print.click();
    await page.waitForFunction(()=>window.__bundles.length===2);
    html=await page.evaluate(()=>window.__bundles[1]);
    assert.equal(html.match(/class="pb-section"/g).length,3);
    await main.getByRole('button',{name:'RFID 확인',exact:true}).first().click();
    await page.getByRole('heading',{name:'RFID 확인'}).first().waitFor();
    // No RFID data → material line pointing at RFID 확인.
    empty=true;
    await openScreen(page,'청구 밑작업');
    await page.locator('.claim-prep').getByText('RFID 전송 자료 없음 → 청구 밑작업 인쇄').waitFor();
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: claim prep summary, warning line, marked-only toggle, print bundle, material line (desktop/mobile)');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
