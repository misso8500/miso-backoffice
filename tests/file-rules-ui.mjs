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
const dir=await mkdtemp(join(tmpdir(),'miso-file-rules-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
// Drive is not reachable in tests: no inbox folder and no Drive keys from .env.local.
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',FILE_RULE_ADMIN_EMAILS:'a@example.com',DRIVE_INBOX_FOLDER_ID:'',DRIVE_STAFF_ROOT_IDS:'',DRIVE_RECIPIENT_ROOT_IDS:'',GOOGLE_SERVICE_ACCOUNT_JSON:'',GOOGLE_APPLICATION_CREDENTIALS:''},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{headers:{Authorization:'Bearer a'}});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
const people={recipient:[{id:'r1',type:'recipient',name:'김수급',birth:'400305',info:'이용 중'},{id:'r2',type:'recipient',name:'이같음',birth:'410101',info:'이용 중'},{id:'r3',type:'recipient',name:'이같음',birth:'420202',info:'계약 종료'}],staff:[{id:'s1',type:'staff',name:'홍길동',birth:'700506',info:'요양보호사 · 재직'}]};
const ok={name:'ok',topic1:'ok',topic2:'ok',detail:'ok'};
const harassment={id:'seed-09',targetType:'staff',topic1:'법정의무교육',topic2:'성희롱예방교육'};
const before={configured:true,people,counts:{ready:1,needsPerson:0,invalid:3,unsupported:1},files:[
 {id:'f1',name:'홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf',mimeType:'application/pdf',status:'ready',steps:ok,rule:harassment,person:{id:'s1',type:'staff',name:'홍길동',birth:'700506'},canonicalName:'홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf',destination:'홍길동/법정의무교육/2026/홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf'},
 {id:'f2',name:'홍길동(700506)_법정의무교육_성희롱_20260302.pdf',mimeType:'application/pdf',status:'invalid',field:'topic2',reason:'소주제 표기가 다릅니다: 성희롱 → 성희롱예방교육',steps:{name:'ok',topic1:'ok',topic2:'error',detail:'skip'},suggestion:harassment,candidates:[harassment]},
 {id:'f3',name:'이같음_공통서류_신분증_01.png',mimeType:'image/png',status:'invalid',field:'name',reason:'이름 뒤에 생년월일 6자리가 없습니다. 예: 홍길동(700506)',steps:{name:'error',topic1:'skip',topic2:'skip',detail:'skip'},candidates:[]},
 {id:'f5',name:'KakaoTalk_성희롱 수료증.jpg',mimeType:'image/jpeg',status:'invalid',field:'name',reason:'이름 뒤에 생년월일 6자리가 없습니다. 예: 홍길동(700506)',steps:{name:'error',topic1:'skip',topic2:'skip',detail:'skip'},candidates:[harassment]},
 {id:'f6',name:'근무표.hwp',mimeType:'application/x-hwp',status:'unsupported',reason:'지원하지 않는 형식입니다 (JPG·PNG·WebP·PDF만)'}]};
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 // The real API without an inbox folder says so instead of failing.
 assert.equal((await call('work/file-inbox')).configured,false);
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  // Inbox results come from a stub: Drive is covered by tests/file-rules.test.mjs.
  await page.route('**/api/work/file-inbox',r=>r.fulfill({json:before}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await openScreen(page,'파일 정리');
  const summary=page.getByRole('group',{name:'검사 결과'});
  await summary.getByRole('button',{name:/이름 형식 오류\s*3/}).waitFor();
  const table=page.locator('.file-organizer-table');
  const f1=table.getByRole('row',{name:'홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf'});
  await f1.getByText('홍길동/법정의무교육/2026/홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf').waitFor();
  assert.equal(await f1.getByRole('button',{name:'이름 짓기'}).count(),0,'ready files need no naming');
  // Step results: 1 이름 맞음, 2 주제 맞음, 3 소주제 틀림, 4 확인 전.
  const f2=table.getByRole('row',{name:'홍길동(700506)_법정의무교육_성희롱_20260302.pdf'});
  assert.deepEqual(await f2.getByRole('list',{name:'단계 검사'}).getByRole('listitem').allTextContents(),['1 이름 맞음','2 주제 맞음','3 소주제 틀림','4 날짜·쪽 확인 전']);
  await f2.getByText('소주제 표기가 다릅니다: 성희롱 → 성희롱예방교육').waitFor();
  if(process.env.FILE_RULES_SHOTS)await page.screenshot({path:join(process.env.FILE_RULES_SHOTS,`inbox-${viewport.width}.png`),fullPage:true});
  // Counts filter the table.
  await summary.getByRole('button',{name:/이름 형식 오류/}).click();
  assert.equal(await table.locator('tbody tr').count(),3);
  await summary.getByRole('button',{name:/이름 형식 오류/}).click();
  assert.equal(await table.locator('tbody tr').count(),5);
  // Naming wizard prefilled from the file: person, topic and the standard sub topic.
  await f2.getByRole('button',{name:'이름 짓기'}).click();
  const wizard=page.getByRole('dialog',{name:'이름 짓기'});
  const result=wizard.getByRole('region',{name:'만든 이름'});
  await result.getByText('홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf',{exact:true}).waitFor();
  await result.getByText('홍길동/법정의무교육/2026/').waitFor();
  await wizard.getByRole('button',{name:'이름 복사'}).click();await wizard.getByRole('button',{name:'복사했습니다'}).waitFor();
  await wizard.getByRole('button',{name:'닫기',exact:true}).click();await wizard.waitFor({state:'hidden'});
  // Same name: the birth date tells them apart; the sub topic list shows only standard names.
  await table.getByRole('row',{name:'이같음_공통서류_신분증_01.png'}).getByRole('button',{name:'이름 짓기'}).click();
  const people1=wizard.getByRole('region',{name:'1단계 이름'});
  assert.equal(await people1.getByRole('searchbox',{name:'이름 검색'}).inputValue(),'이같음');
  const list=people1.getByRole('list',{name:'수급자 목록'});
  assert.equal(await list.getByRole('button').count(),2);
  if(process.env.FILE_RULES_SHOTS)await page.screenshot({path:join(process.env.FILE_RULES_SHOTS,`wizard-${viewport.width}.png`)});
  await list.getByRole('button',{name:/420202 · 계약 종료/}).click();
  await people1.getByText('이같음(420202)').waitFor();
  await wizard.getByRole('group',{name:'주제 고르기'}).getByRole('button',{name:'공통서류',exact:true}).click();
  await wizard.getByRole('group',{name:'소주제 고르기'}).getByRole('button',{name:'신분증',exact:true}).click();
  await wizard.getByRole('spinbutton',{name:'쪽'}).fill('2');
  await result.getByText('이같음(420202)_공통서류_신분증_02.png',{exact:true}).waitFor();
  // Switching to 근로자 clears the choice; staff topics only.
  await people1.getByRole('button',{name:'근로자',exact:true}).click();
  await result.getByText('1단계에서 사람을 고릅니다.').waitFor();
  const topics=await wizard.getByRole('group',{name:'주제 고르기'}).getByRole('button').allTextContents();
  assert.deepEqual(topics.sort(),['법정의무교육','직원서류']);
  await wizard.getByRole('group',{name:'주제 고르기'}).getByRole('button',{name:'법정의무교육',exact:true}).click();
  const subs=await wizard.getByRole('group',{name:'소주제 고르기'}).getByRole('button').allTextContents();
  assert.ok(subs.includes('성희롱예방교육')&&!subs.includes('직장내성희롱예방교육'),'only standard names are offered');
  await wizard.getByRole('button',{name:'이름 짓기 닫기'}).click();await wizard.waitFor({state:'hidden'});
  // Rules tab against the real API: seeded rules, add one with a live preview.
  await page.getByRole('navigation',{name:'파일 정리'}).getByRole('button',{name:'이름 규칙',exact:true}).click();
  const rules=page.locator('.file-rule-table');
  await rules.getByRole('row',{name:'법정의무교육_성희롱예방교육'}).getByText('틀린 표기로 알려 줌: 직장내성희롱예방교육').waitFor();
  if(viewport.width===1440){
   await page.getByRole('button',{name:'규칙 추가',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'이름 규칙 추가'});
   await dialog.getByLabel('주제1 (큰 주제)').fill('센터교육');await dialog.getByLabel('주제2 (소주제, 표준 이름)').fill('응급처치교육');
   await dialog.getByLabel(/넣을 폴더/).fill('센터교육/{연도}');
   const preview=dialog.getByRole('region',{name:'이름 예시'});
   await preview.getByText('홍길동(700506)_센터교육_응급처치교육_20260302.jpg').waitFor();await preview.getByText('홍길동/센터교육/2026/').waitFor();
   if(process.env.FILE_RULES_SHOTS)await page.screenshot({path:join(process.env.FILE_RULES_SHOTS,'rule-dialog.png')});
   await dialog.getByLabel('날짜 형식').selectOption('none');
   await preview.getByText('{연도}는 날짜가 있는 규칙에서만 쓸 수 있습니다.').waitFor();
   await dialog.getByLabel('날짜 형식').selectOption('issued');
   await dialog.getByRole('button',{name:'규칙 저장',exact:true}).click();await dialog.waitFor({state:'hidden'});
   await rules.getByRole('row',{name:'센터교육_응급처치교육'}).waitFor();
   assert.ok((await call('work/file-rules')).rules.some(rule=>rule.topic2==='응급처치교육'));
   // Deactivate: hidden until 중지된 규칙 보기 is on.
   await rules.getByRole('row',{name:'센터교육_응급처치교육'}).getByRole('button',{name:'수정',exact:true}).click();
   const edit=page.getByRole('dialog',{name:'이름 규칙 수정'});
   await edit.getByLabel(/이 규칙 사용/).uncheck();await edit.getByRole('button',{name:'규칙 저장',exact:true}).click();await edit.waitFor({state:'hidden'});
   assert.equal(await rules.getByRole('row',{name:'센터교육_응급처치교육'}).count(),0);
   await page.getByLabel('중지된 규칙 보기').check();
   await rules.getByRole('row',{name:'센터교육_응급처치교육'}).getByText('중지',{exact:true}).waitFor();
  }
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`horizontal overflow ${viewport.width}`);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: file inbox step results and filter, naming wizard (prefill from file, birth date tells same names apart, standard sub topics only, copy), seeded standard names, add rule with live preview and validation, deactivate rule, desktop/mobile');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
