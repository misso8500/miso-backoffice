// 위임장 작성 → 저장 → 인쇄. 수급자 칸을 고치면 고객 정보가 바뀌고, 위임장에는 주민번호가 없다. PC와 모바일.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {PDFDocument} from 'pdf-lib';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-delegation-ui-')),dbPath=join(dir,'app.sqlite'),shots=process.env.DELEGATION_SHOTS;
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'센터장 테스트'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
let api,server,browser;
async function call(path,method='GET',body){const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert(response.ok,JSON.stringify(value));return value;}
async function scenario(label,viewport,index){
 const name=`위임 고객 ${label}`,base={phone:'010-1111-222'+index,contactName:'',contactRelation:'',contactPhone:'',address:'가상시 견본구 시험로 '+index,registeredAddress:'',residentRegistrationNumber:'400101-100000'+index,contactResidentRegistrationNumber:'',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'staff-shin-suyeon',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0};
 await call('work/prospects','POST',{...base,name,requestId:randomUUID()});
 const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 await page.addInitScript(()=>{const make=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type!=='application/pdf')return make(blob);window.__printed=blob;return make(new Blob(['<p>pdf</p>'],{type:'text/html'}));};});
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);await openScreen(page,'잠재고객 관리');
 await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).click();const detail=page.getByRole('dialog',{name:'잠재고객 상세',exact:true});
 await detail.getByRole('tab',{name:/^④ 판정/}).click();await detail.getByRole('article',{name:'장기요양인정서',exact:true}).getByRole('button',{name:'위임장',exact:true}).click();
 const form=page.getByRole('dialog',{name:'위임장',exact:true});
 await form.locator('canvas[data-page="1"]').waitFor({timeout:30000});
 assert.equal(await form.getByLabel('대리인 직원',{exact:true}).inputValue(),'staff-shin-suyeon');
 assert.equal(await form.getByLabel('복지용구급여확인서',{exact:true}).isChecked(),true);
 await form.getByText(/비어 있는 칸 .*위임사유.*대리인 생년월일/).waitFor();
 await form.getByLabel('주소',{exact:true}).fill('가상시 견본구 바뀐로 '+index);
 await form.getByLabel('위임사유',{exact:true}).fill('거동이 불편하여 직접 수령이 어려움');
 await form.getByLabel('대리인 생년월일',{exact:true}).fill('1990-01-02');
 await form.getByLabel('복지용구급여확인서',{exact:true}).uncheck();
 await form.getByText(/모든 칸을 채웠습니다/).waitFor();
 await page.waitForTimeout(1200);
 assert(await form.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'dialog must not scroll sideways');
 if(shots)await page.screenshot({path:join(shots,`delegation-${label}.png`)});
 await form.getByRole('button',{name:'저장하고 인쇄',exact:true}).click();await page.locator('iframe[title="인쇄할 위임장"]').waitFor({state:'attached'});
 const printed=await PDFDocument.load(new Uint8Array(await page.evaluate(async()=>[...new Uint8Array(await window.__printed.arrayBuffer())])));assert.equal(printed.getPageCount(),1);
 const id=(await call('work/prospects')).prospects.find(row=>row.name===name).id,saved=await call('work/prospects/'+id);
 assert.equal(saved.prospect.address,'가상시 견본구 바뀐로 '+index);
 assert.deepEqual(saved.prospect.delegation,{staffId:'staff-shin-suyeon',staffName:'신수연',reason:'거동이 불편하여 직접 수령이 어려움',scopes:{certificate:true,carePlanUse:true,welfareEquipment:false},date:recurrenceToday()});
 await form.getByRole('button',{name:'닫기',exact:true}).click();await form.waitFor({state:'detached'});
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${label}: 위임장 저장·인쇄, 고객 주소 갱신`);
}
try{
 api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64'),PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','inherit']});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),15000);api.stdout.once('data',()=>{clearTimeout(timer);resolve();});api.once('exit',()=>reject(Error('API exited')));});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 await Promise.all([scenario('PC',{width:1440,height:900},1),scenario('모바일',{width:390,height:844},2)]);
 const db=new DatabaseSync(dbPath);try{const raw=JSON.stringify([db.prepare('SELECT * FROM work_prospects').all(),db.prepare('SELECT * FROM work_prospect_events').all()]);assert(!/400101-1\d{6}|1990-01-02/.test(raw),'주민번호·직원 생년월일이 저장되면 안 된다');}finally{db.close();}
}finally{
 await browser?.close();await server?.close();if(api&&api.exitCode===null){const exited=once(api,'exit');api.kill();await exited;}auth.close();await rm(dir,{recursive:true,force:true});
}
