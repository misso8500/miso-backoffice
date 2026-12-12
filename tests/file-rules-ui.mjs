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
const before={configured:true,people,counts:{ready:1,needsPerson:1,invalid:1,unsupported:1},files:[
 {id:'f1',name:'홍길동_법정의무교육_성희롱예방교육_20260302.pdf',mimeType:'application/pdf',status:'ready',rule:{id:'r',targetType:'staff',topic1:'법정의무교육',topic2:'직장내성희롱예방교육'},person:{id:'s1',type:'staff',name:'홍길동'},personSource:'name',canonicalName:'홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf',renamed:true,destination:'홍길동/법정의무교육/2026/홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf'},
 {id:'f3',name:'이같음_공통서류_신분증_01.png',mimeType:'image/png',status:'needsPerson',rule:{id:'id',targetType:'recipient',topic1:'공통서류',topic2:'신분증'},canonicalName:'이같음_공통서류_신분증_01.png',destination:'이같음/공통서류/이같음_공통서류_신분증_01.png',reason:'같은 이름이 2명 있습니다. 대상을 골라 주세요.'},
 {id:'f5',name:'KakaoTalk_성희롱 수료증.jpg',mimeType:'image/jpeg',status:'invalid',reason:'규칙에 없는 주제입니다',field:'topic',candidates:[{id:'r',targetType:'staff',topic1:'법정의무교육',topic2:'직장내성희롱예방교육'}]},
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
  let inbox=structuredClone(before),targetBody=null;
  await page.route('**/api/work/file-inbox',r=>r.fulfill({json:inbox}));
  await page.route('**/api/work/file-inbox/f3/target',async r=>{targetBody=r.request().postDataJSON();
   inbox=structuredClone(before);Object.assign(inbox.files[1],{status:'ready',person:{id:'r3',type:'recipient',name:'이같음'},personSource:'mapped',targetVersion:1});delete inbox.files[1].reason;inbox.counts={ready:2,needsPerson:0,invalid:1,unsupported:1};
   await r.fulfill({json:{fileId:'f3',targetType:'recipient',personId:'r3',version:1}});});
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await openScreen(page,'파일 정리');
  const summary=page.getByRole('group',{name:'검사 결과'});
  await summary.getByRole('button',{name:/바로 옮길 수 있음\s*1/}).waitFor();
  const table=page.locator('.file-organizer-table');
  const f1=table.getByRole('row',{name:'홍길동_법정의무교육_성희롱예방교육_20260302.pdf'});
  await f1.getByText('홍길동/법정의무교육/2026/홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf').waitFor();
  await f1.getByText('근로자 · 이름에서').waitFor();await f1.getByText('이름이 정리됩니다').waitFor();
  await table.getByRole('row',{name:'KakaoTalk_성희롱 수료증.jpg'}).getByText('후보 규칙: 법정의무교육_직장내성희롱예방교육').waitFor();
  if(process.env.FILE_RULES_SHOTS)await page.screenshot({path:join(process.env.FILE_RULES_SHOTS,`inbox-${viewport.width}.png`),fullPage:true});
  // Counts filter the table.
  await summary.getByRole('button',{name:/이름 형식 오류/}).click();
  assert.equal(await table.locator('tbody tr').count(),1);
  await summary.getByRole('button',{name:/이름 형식 오류/}).click();
  assert.equal(await table.locator('tbody tr').count(),4);
  assert.equal(await table.getByRole('row',{name:'근무표.hwp'}).getByRole('button').count(),0,'unsupported files have no target button');
  // Map the same-name recipient: tabs, prefilled search, pick.
  await table.getByRole('row',{name:'이같음_공통서류_신분증_01.png'}).getByRole('button',{name:'대상 지정',exact:true}).click();
  const picker=page.getByRole('dialog',{name:'대상 고르기'});
  assert.equal(await picker.getByRole('searchbox',{name:'이름 검색'}).inputValue(),'이같음');
  const list=picker.getByRole('list',{name:'수급자 목록'});
  assert.equal(await list.getByRole('button').count(),2);
  await list.getByRole('button',{name:/420202 · 계약 종료/}).waitFor();
  if(process.env.FILE_RULES_SHOTS)await page.screenshot({path:join(process.env.FILE_RULES_SHOTS,`picker-${viewport.width}.png`)});
  await picker.getByRole('button',{name:'근로자',exact:true}).click();
  await picker.getByRole('list',{name:'근로자 목록'}).getByText('검색한 이름이 없습니다.').waitFor();
  await picker.getByRole('searchbox',{name:'이름 검색'}).fill('');
  await picker.getByRole('list',{name:'근로자 목록'}).getByRole('button',{name:/홍길동/}).waitFor();
  await picker.getByRole('button',{name:'수급자',exact:true}).click();
  await picker.getByRole('searchbox',{name:'이름 검색'}).fill('이같음');
  await picker.getByRole('list',{name:'수급자 목록'}).getByRole('button',{name:/420202/}).click();
  await picker.waitFor({state:'hidden'});
  assert.deepEqual(targetBody,{targetType:'recipient',personId:'r3',version:0});
  const f3=table.getByRole('row',{name:'이같음_공통서류_신분증_01.png'});
  await f3.getByText('바로 옮길 수 있음').waitFor();await f3.getByRole('button',{name:'바꾸기',exact:true}).waitFor();
  await summary.getByRole('button',{name:/바로 옮길 수 있음\s*2/}).waitFor();
  // Rules tab against the real API: seeded rules, add one with a live preview.
  await page.getByRole('navigation',{name:'파일 정리'}).getByRole('button',{name:'이름 규칙',exact:true}).click();
  const rules=page.locator('.file-rule-table');
  await rules.getByRole('row',{name:'법정의무교육_직장내성희롱예방교육'}).getByText('예전 이름: 성희롱예방교육').waitFor();
  if(viewport.width===1440){
   await page.getByRole('button',{name:'규칙 추가',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'이름 규칙 추가'});
   await dialog.getByLabel('주제1 (큰 분류)').fill('센터교육');await dialog.getByLabel('주제2 (서류 종류)').fill('응급처치교육');
   await dialog.getByLabel(/넣을 폴더/).fill('센터교육/{연도}');
   const preview=dialog.getByRole('region',{name:'이름 예시'});
   await preview.getByText('홍길동_센터교육_응급처치교육_20260302.jpg').waitFor();await preview.getByText('홍길동/센터교육/2026/').waitFor();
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
 console.log('PASS: file inbox counts and filter, tabbed person search and mapping, seeded rules, add rule with live preview and validation, deactivate rule, desktop/mobile');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
