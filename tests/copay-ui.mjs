import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import ExcelJS from 'exceljs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-copay-ui-'));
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
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/copay-ui.html`);
  {const group=page.getByRole('button',{name:'이번 달 방문요양',exact:true});if(await group.count())await group.click();}
  await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  const f=page.frameLocator('iframe[title="본인부담금 관리"]');
  await f.getByRole('heading',{name:'본인부담금',exact:true}).waitFor();
  await f.locator('#copay-status').waitFor({state:'attached'});
  const month=viewport.width===1440?'2026-09':'2026-08',personName=`검증 수급자 ${viewport.width}`,careNumber=`L${String(viewport.width).padStart(11,'0')}`,existingName=`기존 수급자 ${viewport.width}`,existingId=`copay-existing-${viewport.width}`;
  const w=new ExcelJS.Workbook(),s=w.addWorksheet('종합현황');s.addRow([`${month.slice(0,4)}년 ${month.slice(5)}월 급여사용액 및 본인부담금 종합 현황`]);s.addRow(['','수급자','등급','본인부담율','월한도액','사용액','본인부담금','초과/비급여','합계','금월납부총액','납부일자','인정번호']);s.addRow([1,personName,'4','15.0%',1409700,506400,75960,'',75960,'','',careNumber]);
  s.addRow([2,existingName,'4','15.0%',1409700,506400,75960,'',75960]);
  const buffer=Buffer.from(await w.xlsx.writeBuffer());
  await f.locator('.workspace-page-heading .primary').click();await f.getByLabel('종합현황 엑셀 파일',{exact:true}).setInputFiles({name:'copay.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await f.locator('#import-ack').waitFor();
  await f.getByLabel('연월, 금액, 연결과 확인 사항을 검토했습니다.').check();await f.locator('#import-apply').click();
  await f.locator('#import-dialog').waitFor({state:'hidden'});
  await call('recipients/bulk-drafts','POST',{rows:[{id:existingId,name:existingName,birthDate:'',longTermCareNumber:'',careGrade:'4등급',phone:'',address:''}]});
  const existing=(await call('recipients')).find(r=>r.id===existingId);await call(`recipients/${existingId}`,'PUT',{...existing,operationalName:`${existingName}/4/오전`});
  const nameButton=f.locator('.copay-person-button').filter({hasText:personName});await nameButton.waitFor();
  await nameButton.focus();assert.match(await nameButton.innerText(),/미등록자/);
  assert.equal(await nameButton.locator('..').locator('.copay-person-tip').evaluate(el=>getComputedStyle(el).visibility),'visible');
  await nameButton.click();
  let form=page.getByRole('article',{name:'수급자 등록',exact:true});await form.waitFor();
  assert.equal(await form.getByLabel('수급자 이름',{exact:true}).inputValue(),personName);
  assert.equal(await form.getByLabel('장기요양등급').inputValue(),'4등급');
  assert.equal(await form.getByLabel('장기요양인정번호',{exact:true}).inputValue(),careNumber);
  assert.equal(await form.getByLabel('생년월일',{exact:true}).inputValue(),'');
  let failLinkOnce=true;
  await page.route('**/api/work/copay?*',async route=>{
    if(failLinkOnce&&route.request().method()==='PUT'&&route.request().postDataJSON()?.link){failLinkOnce=false;return route.fulfill({status:409,json:{error:'동시 수정 충돌 테스트'}});}
    return route.continue();
  });
  await form.getByRole('button',{name:'입력한 내용 임시 저장',exact:true}).click();
  await form.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  await page.getByRole('button',{name:'종합현황 연결 다시 시도',exact:true}).click();
  await page.getByRole('button',{name:'종합현황 연결 다시 시도',exact:true}).waitFor({state:'hidden'});
  let saved=(await call(`work/copay?month=${month}`)).rows[0];assert.ok(saved.recipientId);
  assert.equal((await call('recipients')).filter(r=>r.name===personName).length,1);
  await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  await f.locator('.copay-person-button').filter({hasText:personName}).filter({hasText:'업무식별명 없음'}).waitFor();
  await f.locator('.copay-person-button').filter({hasText:personName}).click();
  form=page.getByRole('article',{name:'수급자 정보 수정',exact:true});await form.waitFor();
  await form.getByLabel('업무식별명',{exact:true}).fill(`${personName}/4/함평`);
  await form.getByRole('button',{name:'입력한 내용 임시 저장',exact:true}).click();await form.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  await f.locator('.copay-person-button').filter({hasText:`${personName}/4/함평`}).waitFor();
  await f.locator('.copay-person-button').filter({hasText:personName}).focus();
  assert.match(await nameButton.locator('..').locator('.copay-person-tip').innerText(),new RegExp('업무식별명:'));
  assert.equal((await call('recipients')).filter(r=>r.name===personName).length,1);
  await f.locator('.copay-person-button').filter({hasText:existingName}).click();
  const picker=page.getByRole('dialog',{name:'수급자 기초정보 연결'});await picker.waitFor();
  await picker.getByRole('button',{name:new RegExp(existingName)}).click();await picker.waitFor({state:'hidden'});
  assert.equal((await call(`work/copay?month=${month}`)).rows[1].recipientId,existingId);
  assert.equal((await call('recipients')).filter(r=>r.name===existingName).length,1);
  await page.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  await f.locator('.copay-person-button').filter({hasText:`${existingName}/4/오전`}).waitFor();
  await f.locator('[data-tab="ledger"]').click();
  assert.equal(await f.locator('.ledger-date').first().getAttribute('type'),'date');
  await f.getByLabel(`${personName} 수납일`,{exact:true}).fill('2026-10-23');await f.getByLabel(`${personName} 수납액`,{exact:true}).fill('75960');await f.getByLabel(`${personName} 납부자`,{exact:true}).fill('보호자');
  // Sidebar navigation retains unsaved inputs without issuing a new monthly read.
  await page.getByRole('button',{name:'수급자 기초정보',exact:true}).click();await page.getByRole('button',{name:'본인부담금',exact:true}).click();assert.equal(await f.getByLabel(`${personName} 납부자`,{exact:true}).inputValue(),'보호자');
  await f.locator('#ledger-save').click();await f.locator('#ledger-count').filter({hasText:'저장할 변경이 없습니다.'}).waitFor();
  assert.equal((await call(`work/copay?month=${month}`)).rows[0].payment.amount,75960);
  await f.locator('[data-tab="receipt"]').click();await f.getByRole('button',{name:'영수증 확인',exact:true}).click();await f.getByRole('button',{name:'확인 완료',exact:true}).waitFor();
  assert.equal(await f.locator('.receipt-provider .company-seal').first().evaluate(e=>e.complete&&e.naturalWidth>0),true);
  await page.reload();{const group=page.getByRole('button',{name:'이번 달 방문요양',exact:true});if(await group.count())await group.click();}await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  await f.locator('#year').selectOption('2026');await f.locator(`#months button`).filter({hasText:new RegExp(`^${Number(month.slice(5))}월$`)}).click();
  await f.locator('[data-tab="ledger"]').click();await f.getByLabel(`${personName} 납부자`,{exact:true}).waitFor();assert.equal(await f.getByLabel(`${personName} 납부자`,{exact:true}).inputValue(),'보호자');
  await f.locator('[data-tab="overview"]').click();
  await f.locator('.copay-person-button').filter({hasText:personName}).click();
  // The recipient's monthly history starts from the month being worked on and shows this month's copay record.
  await page.getByRole('button',{name:'월별 현황',exact:true}).click();
  const history=page.getByRole('region',{name:'월별 서비스 현황'});
  await history.getByRole('rowheader',{name:month,exact:true}).waitFor();
  assert.doesNotMatch(await history.getByRole('button',{name:new RegExp(`^${month} 본인부담금`)}).innerText(),/자료 없음/);
  await page.getByRole('button',{name:'이력·관리',exact:true}).click();
  await page.getByText('계약해지·복구·명부 관리',{exact:true}).click();
  await page.getByRole('button',{name:'수급자 삭제',exact:true}).click();
  const deletion=page.getByRole('alertdialog',{name:'수급자 정보 삭제'});await deletion.getByRole('button',{name:'YES',exact:true}).click();await deletion.waitFor({state:'hidden'});
  assert.ok(!(await call('recipients')).some(r=>r.name===personName));
  await page.reload();
  assert.ok(!(await call('recipients')).some(r=>r.name===personName));
  {const group=page.getByRole('button',{name:'이번 달 방문요양',exact:true});if(await group.count())await group.click();}
  await page.getByRole('button',{name:'본인부담금',exact:true}).click();
  await f.locator('#year').selectOption('2026');await f.locator('#months button').filter({hasText:new RegExp(`^${Number(month.slice(5))}월$`)}).click();
  await f.locator('.copay-person-button').filter({hasText:personName}).filter({hasText:'삭제된 수급자'}).waitFor();
  assert.equal((await call(`work/copay?month=${month}`)).rows[0].payment.amount,75960);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: desktop/mobile import, recipient focus/prefill/register/link retry/edit without duplicates, ledger drafts, persisted reviews and reload');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
