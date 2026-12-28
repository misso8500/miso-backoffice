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
 // 포스트잇 정리 uses the design-v1 GuideSlide card instead of the PageHeading box; every other view stays strict.
 const slides=page.locator('.ds-guide:visible');
 const slideView=[viewTitles.memoSort,viewTitles.rfidLegacy,viewTitles.records].includes(title);
 for(let i=0;i<150&&await boxes.count()!==1&&!(slideView&&await slides.count()===1);i++)await page.waitForTimeout(100);
 if(slideView&&await boxes.count()===0){assert.equal(await slides.count(),1,`${title}: exactly one visible GuideSlide`);return slides.first();}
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
  // 이번 달 점검 cards sit in a collapsed <details> under the 오늘 board; open it after every return.
  const today=page.locator('details.today-dashboard');
  const openCheck=async()=>{await today.waitFor();if(!await today.evaluate(e=>e.open))await today.locator('summary').click();};
  await openCheck();
  await today.getByText('달력 미등록',{exact:true}).waitFor({timeout:12000});
  await page.waitForFunction(()=>!document.querySelector('.today-dashboard button:disabled'));
  assert.equal(await today.getByRole('alert').count(),0,await today.innerText());
  assert.equal(await today.locator('div button').count(),6);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await today.getByRole('button',{name:/라운딩 남은 대상/}).click();
  await page.locator('.visit-month-roster h3:focus',{hasText:'남은 대상'}).waitFor({timeout:8000});
  await page.goBack();
  await openCheck();
  for(const group of ['직원','수급자']){
   await today.getByRole('button',{name:new RegExp(group)}).click();
   assert.equal(await page.getByLabel('대상 구분',{exact:true}).inputValue(),group);
   await page.locator('.register-filters [aria-pressed=true]',{hasText:'만료 임박'}).waitFor();
   await page.goBack();
   await openCheck();
  }
  await today.getByRole('button',{name:/본인부담금 미수.*미등록/}).waitFor();
  await page.route('**/api/work/copay?*',async route=>{
   const response=await route.fetch(),data=await response.json();
   const row={id:1,name:'미수예시',grade:'4',rate:'15%',copay:100,usage:500,extra:0,sourceTotal:100,month:data.month};
   await route.fulfill({json:{...data,version:1,rows:[row,{...row,id:2,name:'완납예시',payment:{amount:100}}]}});
  });
  await today.getByRole('button',{name:'새로고침'}).click();
  await today.getByRole('button',{name:/본인부담금 미수.*1명/}).click({timeout:8000});
  const frame=page.frameLocator('iframe[title="본인부담금 관리"]');
  assert.equal(await frame.getByLabel('수납 상태',{exact:true}).inputValue({timeout:8000}),'balance');
  await frame.getByText('미수예시',{exact:true}).first().waitFor({timeout:6000});
  assert.equal(await frame.getByText('완납예시',{exact:true}).count(),0);
  await page.unroute('**/api/work/copay?*');
  await page.goBack();
  await openCheck();
  await page.route('**/api/work/month-overview?*',r=>r.fulfill({status:500,json:{error:'임시 오류'}}),{times:1});
  await today.getByRole('button',{name:'새로고침'}).click();
  await today.getByRole('alert').waitFor({timeout:8000});
  await today.getByRole('button',{name:'새로고침'}).click();
  await today.getByText('달력 미등록',{exact:true}).waitFor({timeout:8000});
  for(const [index,title] of titles.entries()){
   await openScreen(page,title);
   // 새 RFID 확인 화면은 설명 상자를 두지 않는다(R6c §4.8). 옛 화면(RFID 확인(이전))이 GuideSlide를 유지한다.
   if(title===viewTitles.rfid){await page.getByRole('region',{name:'RFID 대조'}).waitFor({timeout:8000});assert.equal(await page.locator(`section[aria-label="${NAME}"]:visible, .ds-guide:visible`).count(),0);continue;}
   const box=await visibleGuide(page,title);
   if([viewTitles.memoSort,viewTitles.rfidLegacy,viewTitles.records].includes(title)){await page.evaluate(()=>window.scrollTo(0,0));await shot(page,`${S}/${label}-${String(index+1).padStart(2,'0')}-${title.replace(/[^\p{L}\p{N}]+/gu,'_')}.png`);continue;}
   if(['수급자 기초정보','직원 기초정보','서비스 관리','서비스 매칭','사용 설명서','개발 티켓','사용자 점검표'].includes(title)){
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
    // Measure both after the scroll above; the taller 오늘 board can leave the page scrolled.
    const first=await action.locator('button,a,select').first().boundingBox(),now=await box.boundingBox();
    if(first)assert(now.y+now.height<=first.y,`${title}: box (${Math.round(now.y)}) comes before the heading buttons (${Math.round(first.y)}) at 390`);
   }
   if(label==='pc'&&await action.count()){
    const first=await action.locator('button,a,select').first().boundingBox();
    if(first)assert(first.y<rect.y,`${title}: on PC the heading buttons stay beside the title, above the box`);
   }
   // 본인부담금 draws its title inside its frame, below the box.
   if(title!=='본인부담금'){const heading=await page.locator('.page-heading h1:visible').first().boundingBox();assert(heading.y<rect.y,`${title}: box under the title`);}
   // 본인부담금 draws its own screen in a frame below the box; wait for it so the picture shows both.
   if(title==='본인부담금')await page.frameLocator('iframe[title="본인부담금 관리"]').locator('h1').first().waitFor({timeout:15000});
   await page.evaluate(()=>window.scrollTo(0,0));
   await shot(page,`${S}/${label}-${String(index+1).padStart(2,'0')}-${title.replace(/[^\p{L}\p{N}]+/gu,'_')}.png`);
  }
  await openScreen(page,'사용 설명서');
  const manual=page.locator('.user-manual');
  await manual.locator('article h2',{hasText:'한 달 업무 순서'}).waitFor();
  const search=manual.getByLabel('설명서 검색');
  await search.fill('찾을 수 없는 설명');
  await manual.getByText(/일치하는 설명이 없습니다/).waitFor();
  await search.fill('셀 오류');
  await manual.locator('article h2',{hasText:'셀 오류와 중복 번호 해결'}).waitFor();
  await manual.getByRole('button',{name:'급여대장 열기'}).click();
  await page.getByLabel('귀속월',{exact:true}).waitFor();
  await page.goBack();
  await manual.waitFor();
  assert.equal(await search.inputValue(),'셀 오류');
  await manual.getByText('검색 초기화').click();
  if(width===390)await manual.getByRole('combobox',{name:'설명서 목차'}).selectOption('compare');
  else await manual.getByRole('button',{name:'청구·지급 엑셀 원본 비교'}).press('Enter');
  await manual.locator('article h2',{hasText:'청구·지급 엑셀 원본 비교'}).waitFor();
  await manual.getByRole('button',{name:'셀 오류 목록',exact:true}).click();
  const enlarge=manual.getByRole('button',{name:'크게 보기',exact:true});
  await enlarge.click();
  const dialog=page.getByRole('dialog',{name:'셀 오류 목록 미리보기'});
  await dialog.locator('img').evaluate(img=>img.decode());
  await dialog.getByRole('button',{name:'확대'}).click();
  assert(await dialog.locator('.manual-zoom').evaluate(el=>el.scrollWidth>el.clientWidth));
  await page.keyboard.press('Escape');
  assert(await enlarge.evaluate(el=>document.activeElement===el));
  if(width===390){
   const picker=manual.getByRole('combobox',{name:'설명서 목차'});
   const topics=await picker.locator('option').evaluateAll(opts=>opts.map(o=>o.value));
   assert.equal(topics.length,32);
   for(const topic of topics){
    await picker.selectOption(topic);
    await manual.locator('.manual-thumb img').evaluate(img=>img.decode());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),topic);
   }
  }
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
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
