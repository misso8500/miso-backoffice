// 출근부 보드 fast entry (typed times in 직접 입력, many days by weekday chips) and the provisional month: fill, print, 일지 before confirmation.
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-entry-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'직원 a'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'records.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),20000);api.stdout.on('data',chunk=>{if(chunk.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({cacheDir:join(dir,'vite'),server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.addInitScript(()=>{window.print=()=>{};});
 await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:`export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';`}));
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/staff-records-ui.html`);
 const field=name=>page.getByLabel(name,{exact:true}),button=name=>page.getByRole('button',{name,exact:true}),value=name=>field(name).inputValue();
 const shot=async name=>{if(process.env.WORK_UI_SHOTS)await page.screenshot({path:join(process.env.WORK_UI_SHOTS,name+'.png')});};
 async function printed(name){await button(name).click();const iframe=page.locator('iframe[title="근무기록 인쇄"]').last();await iframe.waitFor({state:'attached'});const frame=await(await iframe.elementHandle()).contentFrame();await frame.locator('article').first().waitFor({state:'attached'});const html=await frame.content();await page.evaluate(()=>document.querySelectorAll('iframe[title="근무기록 인쇄"]').forEach(node=>node.remove()));return html;}
 await field('기록 대상 직원').selectOption({index:1});await field('서류 성명').fill('테스트 직원');await button('기본정보 저장').click();await field('작성 월').waitFor();

 const cell=(m,d)=>page.getByRole('button',{name:new RegExp(`^${m}월 ${d}일 .요일( ·|$)`)});
 const text=async(m,d)=>((await cell(m,d).getAttribute('aria-label')).split(' · ')[1]??'');
 const panel=page.locator('aside.ds-panel');

 // A past month on the board: type times as digits in 직접 입력, Enter applies, wrong text is flagged.
 await field('작성 월').fill('2026-09');await cell(9,1).waitFor();
 await cell(9,1).click();await panel.getByRole('heading',{name:/9월 1일/}).waitFor();
 await field('직접 입력 출근').click();await page.keyboard.type('1000');await page.keyboard.press('Enter');
 assert.equal(await value('직접 입력 출근'),'10:00');
 await field('직접 입력 퇴근').click();await page.keyboard.type('630');await page.keyboard.press('Tab');
 assert.equal(await value('직접 입력 퇴근'),'18:30','630 after 10:00 is the evening');
 await field('직접 입력 퇴근').fill('99');await page.keyboard.press('Tab');assert.equal(await field('직접 입력 퇴근').getAttribute('aria-invalid'),'true');
 await field('직접 입력 퇴근').fill('18');await page.keyboard.press('Tab');assert.equal(await value('직접 입력 퇴근'),'18:00');
 await button('직접 입력').click();assert.equal(await text(9,1),'10–18');
 // Many days: every Monday off with one chip, then the days still open as 종일 근무.
 await button('선택 해제').click();await button('월요일 선택').click();await panel.getByRole('heading',{name:'4일 선택'}).waitFor();
 assert.equal(await button('월요일 선택').getAttribute('aria-pressed'),'true');
 await panel.getByRole('button',{name:'휴무',exact:true}).click();
 assert.deepEqual([await text(9,7),await text(9,28)],['휴무','휴무']);assert.notEqual(await text(9,8),'휴무');
 // Every Wednesday with typed times of its own (13 → 13:00, 6 after it → 18:00).
 await button('선택 해제').click();await button('수요일 선택').click();await panel.getByRole('heading',{name:'5일 선택'}).waitFor();
 await field('직접 입력 출근').fill('13');await page.keyboard.press('Tab');await field('직접 입력 퇴근').fill('6');await page.keyboard.press('Tab');
 await button('직접 입력').click();
 assert.deepEqual([await text(9,2),await text(9,30),await text(9,7),await text(9,1)],['13–18','13–18','휴무','10–18']);
 await shot('bulk');
 await button('선택 해제').click();
 await button('저장').click();await page.getByText('서버에 저장했습니다.',{exact:true}).waitFor();

 // Next month, all of it still ahead: fill, print as 가안, write the 일지, and both confirmations stay closed.
 const [year,month]=recurrenceToday().split('-').map(Number),next=new Date(Date.UTC(year,month,1)).toISOString().slice(0,7),nm=Number(next.slice(5));
 await field('작성 월').fill(next);await cell(nm,1).waitFor();assert.equal(await text(nm,1),'미입력');
 assert.equal(await button('근거로 빈 날짜 채우기').count(),0);
 await button('월말까지 가안 채우기').click();await page.getByText('월말까지 기본 근무로 가안을 채우고 저장했습니다.',{exact:false}).waitFor();
 const days=new Date(Date.UTC(Number(next.slice(0,4)),nm,0)).getUTCDate(),kinds=[];
 for(let d=1;d<=days;d++)kinds.push(await text(nm,d));
 assert(kinds.every(kind=>kind==='09–18'||kind==='휴무')&&kinds.includes('09–18'),kinds.join(','));
 await shot('provisional');
 assert.match(await printed('가안 인쇄'),/<body class="is-draft">/);
 await button('이달 확정').click();await page.getByText('미래 근무·연차 사용은 아직 확정할 수 없습니다.',{exact:false}).waitFor();
 await button('업무수행일지').click();await field('오전 업무').waitFor();
 assert.equal(await button('검토하고 일지 확정').isDisabled(),true);
 await field('오전 업무').fill('RFID 확인');await button('저장').click();await page.getByText('서버에 저장했습니다.',{exact:true}).waitFor();
 await button('초순·중순·하순 업무 채우기').click();await page.getByText('초순·중순·하순 업무를 채우고 저장했습니다.',{exact:false}).waitFor();
 assert.equal(await value('오전 업무'),'RFID 확인','written text stays');assert.equal(await value('오후 업무'),'급여대장 작성 및 산출');
 await shot('journal');
 const journal=await printed('가안 인쇄');assert.match(journal,/is-draft/);assert.match(journal,/RFID 확인/);assert.match(journal,/급여 이의 신청 확인/);assert.match(journal,/청구 밑작업/);
 assert.equal((journal.match(/<article/g)??[]).length,kinds.filter(kind=>kind==='09–18').length,'one page per planned work day');
 await page.setViewportSize({width:390,height:844});await button('출근부').click();await cell(nm,1).waitFor();await button('평일 전체 선택').scrollIntoViewIfNeeded();await shot('mobile');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways page scroll on a phone');
 assert.deepEqual(errors,[]);console.log('PASS board typed times, weekday bulk entry, provisional 출근부 and 업무수행일지');
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
