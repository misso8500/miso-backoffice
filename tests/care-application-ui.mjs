// 신청서 작성 → 저장 → 인쇄 → 발송 기록 → 수급자 연결·등록. PC와 모바일을 함께 돌린다.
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
const dir=await mkdtemp(join(tmpdir(),'miso-care-app-ui-')),dbPath=join(dir,'app.sqlite'),shots=process.env.CARE_APP_SHOTS;
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'센터장 테스트'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
let api,server,browser;
async function call(path,method='GET',body){const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert(response.ok,JSON.stringify(value));return value;}
async function scenario(label,viewport,index){
 const name=`신청 고객 ${label}`,other=`새 고객 ${label}`,base={phone:'010-1111-222'+index,contactName:'홍보호',contactRelation:'자녀',contactPhone:'010-3333-444'+index,address:'',registeredAddress:'',residentRegistrationNumber:'400101-100000'+index,contactResidentRegistrationNumber:'',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0};
 await call('recipients/bulk-drafts','POST',{rows:[{id:randomUUID(),name,birthDate:'1940-01-01',phone:'010-9999-9999'}]});
 for(const customer of [name,other])await call('work/prospects','POST',{...base,name:customer,requestId:randomUUID()});
 const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 // Playwright가 PDF 뷰어 프레임에서 멈추므로, 인쇄 프레임에는 빈 문서를 넣고 만든 PDF는 따로 받아 검사한다.
 await page.addInitScript(()=>{const make=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type!=='application/pdf')return make(blob);window.__printed=blob;return make(new Blob(['<p>pdf</p>'],{type:'text/html'}));};});
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);await openScreen(page,'잠재고객 관리');
 const open=customer=>page.getByRole('button',{name:customer+' 잠재고객 상세',exact:true}).click();
 await open(name);const detail=page.getByRole('dialog',{name:'잠재고객 상세',exact:true});
 await detail.getByRole('button',{name:'장기요양신청서',exact:true}).click();
 const app=page.getByRole('dialog',{name:'장기요양신청서',exact:true});
 await app.locator('canvas[data-page="1"]').waitFor({timeout:30000});
 await app.getByLabel('③ 주민등록지',{exact:true}).fill('가상특별시 견본구 시험로 1');
 await app.getByLabel('⑬ 주소',{exact:true}).fill('가상특별시 견본구 시험로 3');
 await app.getByLabel('보호자 주민등록번호',{exact:true}).fill('700202200000'+index);
 for(const group of ['⑱ 전염성 질환','⑱ 정신 질환'])await app.getByRole('group',{name:group,exact:true}).getByLabel('아니오',{exact:true}).check();
 await app.getByText(/모든 칸을 채웠습니다/).waitFor();
 await page.waitForTimeout(1200);
 assert(await app.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'dialog must not scroll sideways');
 if(shots)await page.screenshot({path:join(shots,`care-app-${label}.png`)});
 await app.getByRole('button',{name:'2쪽',exact:true}).click();await app.locator('canvas[data-page="2"]').waitFor();
 await app.getByRole('button',{name:'저장하고 인쇄',exact:true}).click();await page.locator('iframe[title="인쇄할 신청서"]').waitFor({state:'attached'});
 const printed=await PDFDocument.load(new Uint8Array(await page.evaluate(async()=>[...new Uint8Array(await window.__printed.arrayBuffer())])));assert.equal(printed.getPageCount(),2);
 await app.getByRole('button',{name:'팩스 보냄 기록',exact:true}).click();await app.getByText('✓ 팩스 보낸 날짜를 기록했습니다.',{exact:true}).waitFor();
 let list=(await call('work/prospects')).prospects,saved=(await call('work/prospects/'+list.find(row=>row.name===name).id));
 assert.equal(saved.prospect.address,'가상특별시 견본구 시험로 1');assert.equal(saved.prospect.contactResidentRegistrationNumber,'700202-200000'+index);assert.equal(saved.prospect.application.infectious,'no');assert.equal(saved.events[0].kind,'application_sent');
 await app.getByRole('button',{name:'닫기',exact:true}).click();
 // 기존 수급자와 연결: 비어 있던 칸만 미리 골라져 있다.
 const link=detail.getByRole('region',{name:'수급자 연결',exact:true});
 await link.getByRole('button',{name:'같은 사람 찾기',exact:true}).click();await link.getByText(/같은 사람으로 보임: 이름 같음, 생년월일 같음/).waitFor();
 await link.getByRole('button',{name:`${name} 1940-01-01 선택`,exact:true}).click();
 assert.equal(await link.getByLabel('전화번호',{exact:true}).isChecked(),false);assert.equal(await link.getByLabel('주소',{exact:true}).isChecked(),true);
 await link.scrollIntoViewIfNeeded();if(shots)await page.screenshot({path:join(shots,`care-link-${label}.png`)});
 await link.getByRole('button',{name:'연결하고 4개 옮기기',exact:true}).click();await link.getByText(/연결되어 있습니다/).waitFor();
 const linked=(await call('recipients')).find(row=>row.name===name);assert.equal(linked.address,'가상특별시 견본구 시험로 1');assert.equal(linked.phone,'010-9999-9999');assert.equal(linked.representativeName,'홍보호');
 await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();
 // 없는 사람은 새 수급자로 등록한다.
 await open(other);await link.getByRole('button',{name:'새 수급자로 등록',exact:true}).click();await link.getByRole('button',{name:'수급자로 등록',exact:true}).click();await link.getByText(/연결되어 있습니다/).waitFor();
 const created=(await call('recipients')).find(row=>row.name===other);assert.equal(created.isDraft,true);assert.equal(created.birthDate,'1940-01-01');assert.equal(created.representativePhone,'010-3333-444'+index);
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${label}: 신청서 저장·인쇄·발송 기록, 수급자 연결과 신규 등록`);
}
try{
 api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64'),PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','inherit']});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),15000);api.stdout.once('data',()=>{clearTimeout(timer);resolve();});api.once('exit',()=>reject(Error('API exited')));});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 await Promise.all([scenario('PC',{width:1440,height:900},1),scenario('모바일',{width:390,height:844},2)]);
 const db=new DatabaseSync(dbPath);try{const raw=JSON.stringify([db.prepare('SELECT * FROM work_prospects').all(),db.prepare('SELECT * FROM work_prospect_events').all(),db.prepare('SELECT * FROM recipients').all()]);assert(!/400101-1\d{6}|700202-2\d{6}/.test(raw),'주민번호가 평문으로 저장되면 안 된다');}finally{db.close();}
}finally{
 await browser?.close();await server?.close();if(api&&api.exitCode===null){const exited=once(api,'exit');api.kill();await exited;}auth.close();await rm(dir,{recursive:true,force:true});
}
