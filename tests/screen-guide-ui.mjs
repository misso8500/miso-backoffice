import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {navGroups,viewTitles} from '../src/lib/navigation.ts';
import {openScreen} from './ui-navigation.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-screen-guide-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',TRAINING_CREDENTIAL_KEY:Buffer.alloc(32,7).toString('base64'),TRAINING_UNLOCK_PASSWORD:'test-unlock',DRIVE_STAFF_ROOT_IDS:''},stdio:['ignore','pipe','pipe']});
let server,browser;
const S=process.env.SCREEN_GUIDE_SHOTS;
const NAME='이 화면에서 하는 일';
const titles=navGroups.flatMap(group=>group.views.map(view=>viewTitles[view]));
async function open(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
 await page.route(/\/api\/work\/training\/\d+\/certificates/,r=>r.fulfill({json:{year:0,workers:{},errors:[]}}));
 await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
 return errors;
}
/** The one visible guide box on the current screen (hidden screens such as a kept 본인부담금 panel do not count). */
async function visibleGuide(page,title){
 const boxes=page.locator(`section[aria-label="${NAME}"]:visible`);
 for(let i=0;i<150&&await boxes.count()!==1;i++)await page.waitForTimeout(100);
 assert.equal(await boxes.count(),1,`${title}: exactly one visible '${NAME}' box`);
 return boxes.first();
}
async function shot(page,path){if(!S)return;await page.locator('.work-operation-status').waitFor({state:'hidden',timeout:6000}).catch(()=>{});await page.screenshot({path,animations:'disabled'});}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 if(S)await mkdir(S,{recursive:true});
 const heights={};
 for(const [width,height,label] of [[1440,1000,'pc'],[390,844,'phone']]){
  const page=await browser.newPage({viewport:{width,height}}),errors=await open(page);
  for(const [index,title] of titles.entries()){
   await openScreen(page,title);
   const box=await visibleGuide(page,title);
   if(['수급자 기초정보','직원 기초정보','서비스 관리','서비스 매칭','개발 티켓'].includes(title)){
    const show=box.getByRole('button',{name:NAME+' 보기',exact:true});
    await show.waitFor({timeout:5000});
    assert.equal(await box.locator('ol').count(),0);
    await show.press('Enter');
   }
   await box.getByRole('button',{name:'접기',exact:true}).waitFor();
   assert.equal(await box.getByRole('button',{name:'접기',exact:true}).getAttribute('aria-expanded'),'true',`${title}: 접기 says it is open`);
   assert(await box.locator('ol > li').count()>=2,`${title}: numbered steps`);
   const rect=await box.boundingBox();
   assert(rect.x>=0&&rect.x+rect.width<=width,`${title} (${label}): the box fits the screen width`);
   // Nothing covers the box: the point in its middle belongs to the box.
   await box.scrollIntoViewIfNeeded();
   const covered=await box.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+Math.min(r.height/2,30));return hit&&!el.contains(hit)?(hit.className||hit.tagName):'';});
   assert.equal(covered,'',`${title} (${label}): the box is not covered`);
   if(label==='phone')heights[title]=Math.round(rect.height);
   // Phones: the box sits right under the title, above the screen's own heading buttons.
   const action=page.locator('.workspace-page-heading-actions:visible').first();
   if(label==='phone'&&await action.count()){
    const first=await action.locator('button,a').first().boundingBox();
    if(first)assert(rect.y+rect.height<=first.y,`${title}: box (${Math.round(rect.y)}) comes before the heading buttons (${Math.round(first.y)}) at 390`);
   }
   if(label==='pc'&&await action.count()){
    const first=await action.locator('button,a').first().boundingBox();
    if(first)assert(first.y<rect.y,`${title}: on PC the heading buttons stay beside the title, above the box`);
   }
   // 본인부담금 draws its title inside its frame, below the box.
   if(title!=='본인부담금'){const heading=await page.locator('.page-heading h1:visible').first().boundingBox();assert(heading.y<rect.y,`${title}: box under the title`);}
   // 본인부담금 draws its own screen in a frame below the box; wait for it so the picture shows both.
   if(title==='본인부담금')await page.frameLocator('iframe[title="본인부담금 관리"]').locator('h1').first().waitFor({timeout:15000});
   await page.evaluate(()=>window.scrollTo(0,0));
   await shot(page,`${S}/${label}-${String(index+1).padStart(2,'0')}-${title.replace(/[^\p{L}\p{N}]+/gu,'_')}.png`);
  }
  assert.deepEqual(errors,[],`${label}: no page errors`);
  await page.close();
 }
 // A guide on a phone stays a short read so the screen's own work starts near the top.
 for(const [title,h] of Object.entries(heights))assert(h<=240,`${title}: box is ${h}px tall at 390`);
 console.log('phone box heights',JSON.stringify(heights));

 // Folding is remembered per screen after a reload.
 for(const [width,height,label] of [[1440,1000,'pc'],[390,844,'phone']]){
  const page=await browser.newPage({viewport:{width,height}}),errors=await open(page);
  await openScreen(page,'법정의무교육');
  let box=await visibleGuide(page,'법정의무교육');
  await box.getByRole('button',{name:'접기',exact:true}).click();
  const show=box.getByRole('button',{name:`${NAME} 보기`,exact:true});
  await show.waitFor();
  assert.equal(await show.getAttribute('aria-expanded'),'false');
  assert.equal(await box.locator('ol').count(),0,'folded box hides the steps');
  assert(await show.evaluate(el=>el===document.activeElement),'focus stays on the box button after folding');
  await page.reload();
  await page.locator('.page-heading h1',{hasText:'법정의무교육'}).waitFor({timeout:15000});
  box=await visibleGuide(page,'법정의무교육');
  await box.getByRole('button',{name:`${NAME} 보기`,exact:true}).waitFor();
  assert.equal(await box.locator('ol').count(),0,'still folded after reload');
  await shot(page,`${S}/${label}-training-folded.png`);
  await openScreen(page,'정기 평가 현황');
  box=await visibleGuide(page,'정기 평가 현황');
  await box.getByRole('button',{name:'접기',exact:true}).waitFor();
  assert(await box.locator('ol > li').count()>=2,'another screen stays open');
  // Opening it again brings the steps back and is remembered too.
  await openScreen(page,'법정의무교육');
  box=await visibleGuide(page,'법정의무교육');
  await box.getByRole('button',{name:`${NAME} 보기`,exact:true}).click();
  await box.getByRole('button',{name:'접기',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('miso.guide.training')),null);
  assert.deepEqual(errors,[],`${label}: no page errors`);
  await page.close();
 }
 // Two screens drawn in the same spot keep their own fold state.
 {
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=await open(page);
  await openScreen(page,'수급자 기초정보');
  let box=await visibleGuide(page,'수급자 기초정보');
  await box.getByRole('button',{name:NAME+' 보기',exact:true}).click();
  await page.reload();
  await page.locator('.page-heading h1',{hasText:'수급자 기초정보'}).waitFor();
  box=await visibleGuide(page,'수급자 기초정보');
  await box.getByRole('button',{name:'접기',exact:true}).click();
  await box.getByRole('button',{name:`${NAME} 보기`,exact:true}).waitFor();
  await openScreen(page,'근로계약서');
  await page.locator('.page-heading h1',{hasText:'근로계약서'}).waitFor();
  box=await visibleGuide(page,'근로계약서');
  await box.getByRole('button',{name:'접기',exact:true}).waitFor();
  assert(await box.locator('ol > li').count()>=2,'근로계약서 stays open after folding 수급자 기초정보');
  await openScreen(page,'수급자 기초정보');
  await page.locator('.page-heading h1',{hasText:'수급자 기초정보'}).waitFor();
  box=await visibleGuide(page,'수급자 기초정보');
  await box.getByRole('button',{name:`${NAME} 보기`,exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: screen guides');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
