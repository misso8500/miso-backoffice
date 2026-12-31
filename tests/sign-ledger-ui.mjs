// 확인대장: 새로 만들기·이 달의 수급자 불러오기·저장·다시 열기·고치기·지우기, 종이 미리보기, 한글 파일 받기, 인쇄. 실제 API(임시 SQLite).
// /api/work/recipient-month-status만 지어낸 자료로 바꾼다.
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

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP sign-ledger ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-ledger-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
const month={month:'2026-12',saved:true,institution:{name:'가상센터',address:'가상시 가상로 1',representative:'가대표'},rows:[{name:'가상하나'},{name:'가상둘'},{name:'가상하나'}]};
try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
  server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport,acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
    await page.route('**/api/work/recipient-month-status/*',r=>r.fulfill({json:month}));
    let printed='';
    await page.addInitScript(()=>{window.__printed=[];const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){if(n instanceof HTMLIFrameElement&&n.style.left==='-9999px'){window.__printed.push(n.srcdoc);return n;}return append.call(this,n);};});
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/copay-ui.html`);
    await openScreen(page,'확인대장');
    const main=page.locator('.sign-ledger'),form=main.getByRole('form',{name:'확인대장 입력'});
    const wide=viewport.width>1000;
    if(wide)await main.getByText('저장한 확인대장이 없습니다.',{exact:false}).waitFor();
    // 제목 없이는 저장할 수 없다.
    assert.equal(await form.getByRole('button',{name:'새로 저장'}).isDisabled(),true);
    const title=wide?'2027년 급여제공계획 설명 확인':'모바일 확인대장';
    await form.getByLabel('제목').fill(title);
    await form.getByLabel('확인 내용',{exact:false}).fill('설명 듣고 확인하였습니다.');
    await form.getByLabel('담당자').fill('가상담당');
    // 이 달의 수급자: 같은 이름은 한 번만.
    await form.getByRole('button',{name:'이 달의 수급자 불러오기'}).click();
    await main.getByText('이 달의 수급자 2명을 더했습니다.').waitFor();
    assert.equal(await form.getByLabel('1번 수급자').inputValue(),'가상하나');
    assert.equal(await form.getByLabel('2번 항목').inputValue(),title);
    await form.getByRole('button',{name:'이 달의 수급자 불러오기'}).click();
    await main.getByText('이 달의 수급자는 이미 모두 들어 있습니다.').waitFor();
    await form.getByRole('button',{name:'줄 추가'}).click();
    await form.getByLabel('3번 수급자').fill('가상셋');
    await form.getByLabel('1번 확인자').fill('가상하나');
    await form.getByLabel('1번 관계').selectOption('본인');
    // 종이 미리보기: 제목·이름·18줄.
    const preview=await main.locator('iframe[title="확인대장 종이 미리보기"]').getAttribute('srcdoc');
    assert.ok(preview.includes(title)&&preview.includes('가상셋')&&preview.includes('가상센터장 가대표'));
    assert.equal((preview.match(/<tr><td>/g)||[]).length,18);
    await form.getByRole('button',{name:'새로 저장'}).click();
    await main.getByText('저장했습니다.').waitFor();
    const list=main.getByRole('navigation',{name:'저장한 확인대장'});
    await list.getByRole('button').filter({hasText:title}).waitFor();
    assert.equal(await form.getByRole('button',{name:'저장',exact:true}).isDisabled(),true);
    // 한글 파일 받기
    const [download]=await Promise.all([page.waitForEvent('download'),form.getByRole('button',{name:'한글 파일 받기'}).click()]);
    assert.match(download.suggestedFilename(),/^확인대장_.*\.hwpx$/);
    // 인쇄
    await form.getByRole('button',{name:'인쇄'}).click();
    printed=(await page.evaluate(()=>window.__printed)).at(-1)??'';
    assert.ok(printed.includes('size:A4 portrait')&&printed.includes(title));
    if(wide){
      await page.screenshot({path:'/private/tmp/claude-501/-Users-migdracios-overmind-apps-miso-backoffice/fe1e4ca7-9753-44bd-8f66-62c19259d2d5/scratchpad/sign-ledger-1440.png',fullPage:true}).catch(()=>{});
      // 새 확인대장으로 바꿨다가 다시 열고, 고치고, 지운다.
      await main.getByRole('button',{name:'새 확인대장'}).click();
      assert.equal(await form.getByLabel('제목').inputValue(),'');
      await list.getByRole('button').filter({hasText:title}).click();
      await page.waitForFunction(t=>document.querySelector('.sign-ledger-edit input')?.value===t,title);
      assert.equal(await form.getByLabel('3번 수급자').inputValue(),'가상셋');
      await form.getByLabel('제목').fill(title+' (고침)');
      // 저장하지 않고 새로 만들려 하면 묻는다.
      page.once('dialog',d=>void d.dismiss());
      await main.getByRole('button',{name:'새 확인대장'}).click();
      assert.equal(await form.getByLabel('제목').inputValue(),title+' (고침)');
      await form.getByRole('button',{name:'저장',exact:true}).click();
      await main.getByText('저장했습니다.').waitFor();
      await list.getByRole('button').filter({hasText:'(고침)'}).waitFor();
      page.once('dialog',d=>void d.accept());
      await form.getByRole('button',{name:'지우기',exact:true}).click();
      await main.getByText('지웠습니다.').waitFor();
      assert.equal(await list.getByRole('button').filter({hasText:'(고침)'}).count(),0);
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,`horizontal overflow ${overflow}px at ${viewport.width}`);
    if(!wide)await page.screenshot({path:'/private/tmp/claude-501/-Users-migdracios-overmind-apps-miso-backoffice/fe1e4ca7-9753-44bd-8f66-62c19259d2d5/scratchpad/sign-ledger-390.png',fullPage:true}).catch(()=>{});
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: sign ledger create, import, save, reopen, edit, delete, preview, hwpx, print (desktop/mobile)');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
