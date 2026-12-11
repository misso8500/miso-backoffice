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
 // A caregiver matched in December is a training target.
 const month=await call(`work/service-month?month=${year}-12`);
 await call(`work/service-month?month=${year}-12`,'PUT',{version:month.version,recipientIds:['recipient-001'],workerAssignments:[{recipientId:'recipient-001',workers:[{workerId:'employment-contract-001',serviceType:'방문'}]}]});
 const worker='오하늘',key='contract:employment-contract-001';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  // Drive is not connected in tests: certificates come from a stubbed staff folder.
  await page.route(`**/api/work/training/${year}/certificates`,r=>r.fulfill({json:{year:Number(year),workers:{[key]:{profileId:'stub',folderName:worker,items:{privacy:[{id:'f1',name:`${year} 개인정보보호교육 수료증.png`,path:'',mimeType:'image/png'}]}}},errors:[]}}));
  await page.route('**/api/work/staff-directory/stub/documents/f1',r=>r.fulfill({contentType:'image/png',body:png}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  const menu=page.getByRole('navigation',{name:'관리 메뉴'});
  if(viewport.width<500){const toggle=page.getByRole('button',{name:/메뉴/}).first();if(await toggle.isVisible()&&!(await menu.getByRole('button',{name:'직원',exact:true}).isVisible()))await toggle.click();}
  if(!(await menu.getByRole('button',{name:'법정의무교육',exact:true}).isVisible()))await menu.getByRole('button',{name:'직원',exact:true}).click();
  await menu.getByRole('button',{name:'법정의무교육',exact:true}).click();
  const table=page.locator('.training-table');
  await table.getByRole('rowheader',{name:new RegExp(worker)}).waitFor();
  await table.getByRole('rowheader',{name:new RegExp(worker)}).getByText('12월 근무',{exact:false}).waitFor();
  if(viewport.width===1440){
   // Certificate from Drive opens from the table.
   await table.getByRole('button',{name:`${worker} 개인정보보호교육 수료증 미리보기 (1개)`}).click();
   const preview=page.getByRole('dialog',{name:'수료증 미리보기'});await preview.getByRole('img').waitFor();
   await preview.getByRole('button',{name:'닫기',exact:true}).click();await preview.waitFor({state:'hidden'});
   // Two completions are staged, then saved in one request.
   let puts=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().includes(`/training/${year}/records`))puts++;});
   const editor=page.getByRole('dialog',{name:'수료 내역 입력'});
   await table.getByRole('button',{name:`${worker} 개인정보보호교육: 미수료. 수료 내역 입력`}).click();
   await editor.getByRole('button',{name:/개인정보보호교육 수료증/}).waitFor();
   await editor.getByLabel('수료일').fill(`${year}-03-02`);await editor.getByRole('button',{name:'수료 처리',exact:true}).click();await editor.waitFor({state:'hidden'});
   await table.getByRole('button',{name:`${worker} 직장 내 성희롱 예방교육: 미수료. 수료 내역 입력`}).click();
   await editor.getByLabel('수료일').fill(`${year}-04-05`);await editor.getByLabel('이수 방법').selectOption('other');await editor.getByRole('button',{name:'수료 처리',exact:true}).click();
   const bar=page.getByRole('region',{name:'저장하지 않은 수료 내역'});await bar.getByText('저장하지 않은 수료 내역 2건').waitFor();
   assert(await page.getByRole('button',{name:'수료 현황 인쇄',exact:true}).isDisabled(),'completion print is blocked while edits are unsaved');
   assert.equal(puts,0);
   await bar.getByRole('button',{name:'2건 한 번에 저장',exact:true}).click();await bar.waitFor({state:'detached'});
   assert.equal(puts,1);
   let saved=(await call(`work/training/${year}`)).workers.find(w=>w.key===key);
   assert.deepEqual([saved.record.items.privacy.date,saved.record.items['sexual-harassment'].method],[`${year}-03-02`,'other']);
   await table.getByRole('button',{name:`${worker} 개인정보보호교육: 수료 ${year}-03-02 온라인. 수료 내역 입력`}).waitFor();
   // A center session completes the chosen item for every attendee.
   await page.getByRole('button',{name:'센터 대면 교육 기록',exact:true}).click();
   const session=page.getByRole('dialog',{name:'센터 대면 교육 기록'});
   await session.getByLabel('교육명').fill('하반기 교육');await session.getByLabel('장애인 인식개선교육',{exact:true}).check();
   assert.equal(await session.getByLabel('노인인권교육',{exact:true}).count(),0,'items the center may not teach are hidden');
   await session.getByRole('button',{name:'교육 기록 저장',exact:true}).click();await session.waitFor({state:'hidden'});
   await page.getByRole('status').filter({hasText:'센터 대면 교육을 기록하고'}).waitFor();
   saved=(await call(`work/training/${year}`)).workers.find(w=>w.key===key);assert.equal(saved.record.items['disability-awareness'].method,'center');
   // Training-site logins: one per listed site, saved encrypted, shown only after the viewing password once.
   const account=page.getByRole('dialog',{name:'교육 계정'});
   const marks=table.getByRole('list',{name:`${worker} 교육 사이트별 계정`});
   await marks.getByText('보건복지인재원 없음').waitFor();
   await table.getByRole('button',{name:`${worker} 교육 계정 등록`}).click();
   assert.deepEqual(await account.getByLabel('교육 사이트').locator('option').allTextContents(),['보건복지인재원','경기도지식','자살예방교육']);
   await account.getByLabel('교육 사이트').selectOption('보건복지인재원');await account.getByLabel('아이디').fill('sky01');await account.getByLabel('비밀번호',{exact:true}).fill('pw-1234');
   await account.getByRole('button',{name:'암호화해 저장',exact:true}).click();await account.waitFor({state:'hidden'});
   assert.equal(await table.getByText('sky01').count(),0);
   await marks.getByText('보건복지인재원 저장됨').waitFor();await marks.getByText('경기도지식 없음').waitFor();
   await table.getByRole('button',{name:`${worker} 교육 계정 보기`}).click();
   await account.getByLabel('열람 비밀번호').fill('wrong');await account.getByRole('button',{name:'확인',exact:true}).click();
   await account.getByRole('alert').filter({hasText:'비밀번호가 맞지 않습니다'}).waitFor();
   await account.getByLabel('열람 비밀번호').fill('test-unlock');await account.getByRole('button',{name:'확인',exact:true}).click();
   await account.getByText('sky01',{exact:true}).waitFor();await account.getByText('pw-1234',{exact:true}).waitFor();
   await account.getByRole('button',{name:'닫기',exact:true}).click();await account.waitFor({state:'hidden'});
   await table.getByRole('button',{name:`${worker} 교육 계정 보기`}).click();
   await account.getByText('sky01',{exact:true}).waitFor();assert.equal(await account.getByLabel('열람 비밀번호').count(),0,'asked only once');
   // Each of the three sites has its own row; an empty one is registered from its row.
   const accounts=account.getByRole('list',{name:'교육 계정 목록'});
   assert.equal(await accounts.getByRole('listitem').count(),3);
   await accounts.getByRole('button',{name:'자살예방교육 계정 등록'}).click();
   assert.equal(await account.getByLabel('교육 사이트').inputValue(),'자살예방교육');
   assert.deepEqual(await account.getByLabel('교육 사이트').locator('option').allTextContents(),['경기도지식','자살예방교육'],'a site already saved is not offered again');
   await account.getByLabel('아이디').fill('sky-life');await account.getByLabel('비밀번호',{exact:true}).fill('life-99');
   await account.getByRole('button',{name:'암호화해 저장',exact:true}).click();
   await accounts.getByText('sky-life',{exact:true}).waitFor();
   await marks.getByText('자살예방교육 저장됨').waitFor();
   await accounts.getByRole('button',{name:'보건복지인재원 계정 수정'}).click();
   assert.equal(await account.getByLabel('비밀번호',{exact:true}).inputValue(),'','the stored password is not prefilled');
   await account.getByLabel('아이디').fill('sky02');await account.getByRole('button',{name:'암호화해 저장',exact:true}).click();
   await accounts.getByText('sky02',{exact:true}).waitFor();await accounts.getByText('pw-1234',{exact:true}).waitFor();
   await accounts.getByRole('button',{name:'보건복지인재원 계정 삭제'}).click();
   await accounts.getByText('sky02',{exact:true}).waitFor({state:'detached'});
   await accounts.getByRole('button',{name:'보건복지인재원 계정 등록'}).waitFor();
   await account.getByRole('button',{name:'닫기',exact:true}).click();
  }
  // Bulk print: the saved logins of everyone in the table go to one sheet; the password is asked only when not unlocked yet.
  await page.evaluate(()=>{window.__printed=[];new MutationObserver(list=>list.forEach(r=>r.addedNodes.forEach(n=>{if(n.tagName==='IFRAME'){window.__printed.push(n.srcdoc);n.onload=null;}}))).observe(document.body,{childList:true});});
  // Completion sheet: everyone in the table with each item's completion date and method.
  await page.getByRole('button',{name:'수료 현황 인쇄',exact:true}).click();
  await page.waitForFunction(()=>window.__printed.length>0);
  const status=(await page.evaluate(()=>window.__printed)).join('');
  for(const text of [`${year}년 법정의무교육 수료 현황`,worker,'03.02 온라인','04.05 기타','센터 대면','미수료','12월 근무자 1명'])assert(status.includes(text),`completion sheet has ${text}`);
  await page.evaluate(()=>{window.__printed=[];});
  await page.getByRole('button',{name:'계정 일괄 인쇄',exact:true}).click();
  const printing=page.getByRole('dialog',{name:'교육 계정 일괄 인쇄'});
  await printing.getByText(worker,{exact:true}).waitFor();
  if(viewport.width===1440)assert.equal(await printing.getByLabel('열람 비밀번호').count(),0,'already unlocked on this page');
  else{await printing.getByLabel('열람 비밀번호').fill('test-unlock');}
  await printing.getByRole('button',{name:'인쇄',exact:true}).click();await printing.waitFor({state:'hidden'});
  const sheet=(await page.evaluate(()=>window.__printed)).join('');
  for(const text of [worker,'보건복지인재원','경기도지식','자살예방교육','sky-life','life-99'])assert(sheet.includes(text),`printed sheet has ${text}`);
  await page.getByRole('status').filter({hasText:'1명의 교육 계정을 인쇄로 보냈습니다'}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`horizontal overflow ${viewport.width}`);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: December targets, Drive certificate preview, batched completions, center session, one encrypted account per training site with one-time unlock, bulk account print, completion sheet print, desktop/mobile');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
