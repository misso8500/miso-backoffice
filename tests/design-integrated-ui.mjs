import {DatabaseSync} from 'node:sqlite';
import {workerKeyOf} from '../src/lib/payroll.ts';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-d10-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',TRAINING_CREDENTIAL_KEY:Buffer.alloc(32,7).toString('base64'),TRAINING_UNLOCK_PASSWORD:'test-unlock',DRIVE_STAFF_ROOT_IDS:''},stdio:['ignore','pipe','pipe']});
let server,browser,zoom;
async function call(path,method='GET',body){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
async function open(page,query=''){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 await page.route(/\/api\/work\/training\/\d+\/certificates/,r=>r.fulfill({json:{year:0,workers:{},errors:[]}}));
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html${query}`);
 return errors;
}

const hourRow=extra=>({id:crypto.randomUUID(),workerKey:'',workerName:'',birth:'',contractId:'',recipientId:'',recipientName:'',care:'방문',fixed:false,
  hours:null,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms:null,...extra});
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const month='2025-03',recipientId=randomUUID(),name='월간확인',number='L9988776655',worker='대조직원';
  await call('recipients/bulk-drafts','POST',{rows:[{id:recipientId,name}]});
  const db=new DatabaseSync(join(dir,'test.sqlite'));
  try{db.prepare('UPDATE recipients SET long_term_care_number=?,enabled=1,is_draft=0 WHERE id=?').run(number,recipientId);}
  finally{db.close();}
  const entries=['01','02','03'].map(day=>({date:month+'-'+day,kind:'방문',worker,start:'08:00',end:'09:00'}));
  await call('work/service-month?month='+month,'PUT',{version:0,calendars:[{recipientId,name,number,entries}]});
  await call('work/rfid-imports?month='+month,'PUT',{version:0,rows:[{
    number,name,worker,service:'방문요양',kind:'자동전송',start:month+'-01 08:00:00',end:month+'-01 09:00:00',minutes:60,active:true
  }]});
  await call('work/rfid-coverage?month='+month,'PUT',{version:1,through:month+'-02T23:59',previous:''});
  await call('work/payroll?month='+month,'PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:workerKeyOf('타직원','1970-01-01'),workerName:'타직원',birth:'1970-01-01',recipientName:'가명대상',hours:1})
  ]});
 const staffIds=[randomUUID(),randomUUID()];
 for(const [i,id] of staffIds.entries()){
  await call('work/staff-directory','PUT',{id,version:0,anchorContractId:'',name:'동명직원',birth:'1970-01-0'+(i+1),
   phone:'010-5555-100'+i,job:'요양보호사',start:'2025-01-0'+(i+1),end:'',status:'재직',personnel:'',reporting:'',
   reportingDate:'',documents:[],memo:'남겨둘 메모'});
 }

 const baseline=process.env.D10_BASELINE==='1';
 for(const [width,height,scale] of [[1440,900,1],[390,844,1],[720,450,2]]){
   if(scale===2){
     // Use a disposable browser profile. Playwright viewport emulation overrides browser zoom.
     zoom=await chromium.launchPersistentContext('',{executablePath:process.env.WORK_UI_CHROME_PATH,
       headless:true,viewport:null,args:['--window-size=1440,1000']});
     const settings=await zoom.newPage();
     await settings.goto('chrome://settings/appearance');
     await settings.evaluate(()=>chrome.settingsPrivate.setDefaultZoom(2));
   }
   const page=zoom?await zoom.newPage():await browser.newPage({viewport:{width,height}});
   page.setDefaultTimeout(9000);
   const errors=await open(page,'?view=recipientServices');
   if(zoom)assert.deepEqual(await page.evaluate(()=>[innerWidth,devicePixelRatio]),[720,2]);
   const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'page overflow at '+width);
   const press=async locator=>{await locator.focus();await locator.press('Enter');};
   const times=[];
   for(const task of ['missing','payroll']){
     if(task==='payroll')await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html?view=recipientServices');
     await page.getByRole('button',{name:'2025년',exact:true}).click();
     await page.getByRole('button',{name:'3월',exact:true}).click();
     const button=page.getByRole('button',{name:task==='missing'?/태그 미전송 의심.*1건/:/저장 급여대장 미반영.*1건/});
     await button.waitFor();
     if(!baseline)await fits();
     const start=performance.now();
     await press(button);
     if(task==='missing'){
       const row=page.locator('.comparison-list > article');
       await row.filter({hasText:'03-02 · 월간확인'}).waitFor();
       assert.equal(await row.count(),1);
       assert.equal(await page.locator('.rfid-month-picker input').inputValue(),month);
       assert(!(await row.innerText()).includes(number));
     }else{
       const row=page.getByRole('table',{name:'청구 급여 대조'}).locator('tbody tr');
       await row.filter({hasText:worker}).waitFor();
       assert.equal(await row.count(),1);
       assert.equal(await page.getByLabel('귀속월',{exact:true}).inputValue(),month);
       await page.getByRole('button',{name:'저장 대장 미반영',pressed:true}).waitFor();
       await press(row.locator('summary'));
       await row.getByText(/03-01 제공 1회 60분/).waitFor();
       if(!baseline)assert(!(await row.innerText()).includes(number));
     }
     times.push(Math.round(performance.now()-start));
     if(!baseline)await fits();
   }
   await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html?view=staffDirectory');
   const search=page.getByLabel('직원 검색',{exact:true});
   await search.waitFor();
   const start=performance.now();
   await search.fill('동명직원');
   const target=baseline?page.locator('.recipient-directory-row').filter({hasText:'2025-01-02'}).locator('button'):
     page.locator('aside[aria-label="직원 선택"] button').filter({hasText:'010-5555-1001'});
   await press(target);
   const panel=page.getByRole('dialog',{name:'동명직원 직원 상세'});
   if(!baseline)await press(panel.getByRole('button',{name:'연락처 수정'}));
   const phone=panel.getByLabel('연락처',{exact:true});
   assert.equal(await phone.inputValue(),'010-5555-1001');
   const edited='010-7777-9999';
   await phone.fill(edited);
   const save=panel.getByRole('button',{name:'직원 정보 저장'});
   await press(save);
   await panel.getByText('저장했습니다.',{exact:true}).waitFor();
   times.push(Math.round(performance.now()-start));
   console.log(JSON.stringify({baseline,width,times}));
   const {profiles}=await call('work/staff-directory');
   const updated=profiles.find(p=>p.id===staffIds[1]);
   assert.equal(updated.phone,edited);
   assert.equal(profiles.find(p=>p.id===staffIds[0]).phone,'010-5555-1000');
   if(!baseline){
     await fits();
     await press(panel.getByRole('button',{name:'연락처 수정'}));
     await phone.fill('010-8888-1111');
     await page.route('**/api/work/staff-directory',route=>route.fulfill({status:503,json:{error:'저장 실패 검사'}}),{times:1});
     await press(save);
     await panel.getByRole('alert').waitFor();
     assert.equal(await phone.inputValue(),'010-8888-1111');
     assert.equal((await call('work/staff-directory')).profiles.find(p=>p.id===staffIds[1]).phone,edited);
   }
   await call('work/staff-directory','PUT',{...updated,phone:'010-5555-1001'});
   assert.deepEqual(errors,[]);
   await page.close();
 }
}finally{await zoom?.close();await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
