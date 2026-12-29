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
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
import {viewTitles} from '../src/lib/navigation.ts';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-prospects-ui-')),dbPath=join(dir,'prospects.sqlite');
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'센터장 테스트'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
let api,server,browser;
async function startApi(){api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PROSPECT_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64'),PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',chunk=>{if(chunk.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});api.once('error',reject);});}
async function call(path,method='GET',body){const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert(response.ok,JSON.stringify(value));return value;}
try{
 await startApi();assert.equal((await fetch(`http://127.0.0.1:${port}/api/work/prospects`)).status,401);
 // A contracted recipient is an explicit connection target, never created by a prospect save.
 await call('recipients/bulk-drafts','POST',{rows:[{id:randomUUID(),name:'연결할 계약 고객'}]});
 const db=new DatabaseSync(dbPath);let recipientId;try{recipientId=db.prepare("SELECT id FROM recipients WHERE name='연결할 계약 고객'").get().id;db.prepare("UPDATE recipients SET is_draft=0,service_start_date='2026-01-01',service_end_date='2026-12-31' WHERE id=?").run(recipientId);}finally{db.close();}
 const recipientCount=(await call('recipients')).length;
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 if(process.argv.includes('--shots')){
  // 시안 비교용 스크린샷: tmp/r8b2-impl-{detail,hold,list}-{1440,390}.png
  const base={residentRegistrationNumber:'',contactResidentRegistrationNumber:'',registeredAddress:'',driveFolderId:'',documents:[],phone:'010-1111-2222',contactName:'',contactRelation:'',contactPhone:'',address:'',source:'보호자 문의',needs:'',stage:'intake',stageReason:'',ownerId:'staff-shin-suyeon',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0};
  const make=async(name,extra)=>(await call('work/prospects','POST',{...base,...extra,name,requestId:randomUUID()})).prospect;
  const a=await make('이시험',{residentRegistrationNumber:'4403122345678',address:'서울 가상구 시험로 12, 301호',contactName:'이보호',contactRelation:'자녀',contactPhone:'010-2345-6789'});
  const b=await make('윤테스트',{residentRegistrationNumber:'4609092345678',address:'서울 가상구 테스트로 21',contactName:'윤보호',contactRelation:'자녀',contactPhone:'010-8901-2345'});
  const c=await make('최샘플',{residentRegistrationNumber:'3911022345678',address:'서울 가상구 샘플길 7'});
  const done=(ids,extra={})=>Object.fromEntries(ids.map(id=>[id,{doneAt:'2026-12-10T01:00:00Z',filedAt:'2026-12-10T01:00:00Z',...extra}]));
  const early=['fax','customerId','agentId','surveyNotice','gradeReceived','certificate','carePlanUse','recruit'];
  const docs=kinds=>kinds.map((kind,i)=>({fileId:'file_'+kind+'_'+i,kind,name:kind+'.pdf',mimeType:'application/pdf'}));
  const seed=new DatabaseSync(dbPath);try{const put=(id,checklist,documents)=>{const row=seed.prepare('SELECT payload FROM work_prospects WHERE id=?').get(id),payload=JSON.parse(row.payload);Object.assign(payload,{checklist,documents});seed.prepare('UPDATE work_prospects SET payload=?,version=version+1 WHERE id=?').run(JSON.stringify(payload),id);};
   put(a.id,{...done(['bundle.r.emergencyContact','bundle.r.emergencyGuide','bundle.r.certificate','bundle.r.carePlanUse','bundle.c.certificate']),'bundle.r.welfareEquipment':{na:true},...done(early),surveyDate:{date:'2026-11-20'},...done(['contract','assessment','servicePlan']),privacyConsent:{doneAt:'2026-12-10T01:00:00Z'},calendar:{doneAt:'2026-12-10T01:00:00Z'},matching:{na:true}},docs(['application','customerIdentity','agentIdentity','certificate','carePlanUse','contract','privacyConsent','servicePlan']));
   put(b.id,{...done(['fax','customerId','agentId','surveyNotice']),surveyDate:{date:'2026-11-20'}},docs(['application','customerIdentity','agentIdentity']));
   put(c.id,{...done(['fax','customerId','agentId','surveyNotice']),surveyDate:{date:'2026-12-17'}},docs(['application','customerIdentity','agentIdentity']));
   const pa=JSON.parse(seed.prepare('SELECT payload FROM work_prospects WHERE id=?').get(a.id).payload);Object.assign(pa,{linkedRecipientId:recipientId,linkedRecipientName:'이시험',contractSchedule:{rows:[{label:'이용시간1',days:{mon:'09:00~12:00',tue:'',wed:'09:00~12:00',thu:'',fri:'09:00~12:00',sat:'',sun:''}},{label:'이용시간2',days:{mon:'',tue:'14:00~16:00',wed:'',thu:'14:00~16:00',fri:'',sat:'',sun:''}}],note:''}});seed.prepare('UPDATE work_prospects SET payload=? WHERE id=?').run(JSON.stringify(pa),a.id);
   seed.prepare("UPDATE recipients SET name='이시험',birth_date='1944-03-12',care_grade='2등급',long_term_care_number='L1234567890',address='서울 가상구 시험로 12, 301호',phone='02-000-1234',representative_name='이보호',representative_relation='자녀',representative_phone='010-2345-6789',service_end_date='' WHERE id=?").run(recipientId);
  }finally{seed.close();}
  const held=await call('work/prospects/'+b.id);await call('work/prospects/'+b.id+'/hold','POST',{reason:'ungraded',note:'등급외 판정 (12/20 통보)',recontactDate:recurrenceToday(),version:held.prospect.version,requestId:randomUUID()});
  for(const viewport of [{width:1440,height:1100},{width:390,height:844}]){
   const page=await browser.newPage({viewport});await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
   await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);await openScreen(page,'잠재고객 관리');await page.getByRole('button',{name:'이시험 잠재고객 상세',exact:true}).waitFor();
   await page.screenshot({path:`tmp/r8b2-impl-list-${viewport.width}.png`,fullPage:true,animations:'disabled'});
   const detail=page.getByRole('dialog',{name:'잠재고객 상세',exact:true});
   for(const [who,file]of [['이시험','detail'],['윤테스트','hold']]){await page.getByRole('button',{name:who+' 잠재고객 상세',exact:true}).click();await detail.getByRole('group',{name:'센터용 계약자 카드'}).waitFor();await page.waitForTimeout(400);
    const body=detail.locator('.prospect-dialog-body');const h=await body.evaluate(n=>{const end=n.querySelector('.prospect-steps,.prospect-hold-panel');return end.offsetTop+end.offsetHeight+30;});await body.evaluate((n,h)=>{n.style.height=h+'px';n.style.flex='none';n.closest('dialog').style.height='auto';},h);await page.setViewportSize({width:viewport.width,height:Math.max(viewport.height,h+120)});
    await detail.screenshot({path:`tmp/r8b2-impl-${file}-${viewport.width}.png`,animations:'disabled'});
    if(file==='detail'){ // R8b-3 시안 비교: ⑥ 묶음, ④ [위임장], 목차 표지
     for(const [label,shot]of [['⑥ 파일 묶음','bundle'],['④ 판정','grade']]){await detail.getByRole('tab',{name:new RegExp('^'+label)}).click();await page.waitForTimeout(300);const h2=await body.evaluate(n=>{const end=n.querySelector('.prospect-steps');return end.offsetTop+end.offsetHeight+30;});await body.evaluate((n,h)=>{n.style.height=h+'px';},h2);await page.setViewportSize({width:viewport.width,height:Math.max(viewport.height,h2+120)});await detail.screenshot({path:`tmp/r8b3-impl-${shot}-${viewport.width}.png`,animations:'disabled'});}
     await page.setViewportSize(viewport);await body.evaluate(n=>{n.style.height='';n.style.flex='';n.closest('dialog').style.height='';});
     await detail.getByRole('tab',{name:/^⑥ 파일 묶음/}).click();await detail.getByRole('button',{name:'목차 표지 인쇄',exact:true}).first().click();const toc=page.getByRole('dialog',{name:'목차 표지 인쇄 미리보기',exact:true});await toc.locator('.bundle-toc-page img').first().evaluate(img=>img.complete||new Promise(r=>img.onload=r));
     const th=await toc.locator('.bundle-toc-pages').evaluate(n=>n.scrollHeight+60);await page.setViewportSize({width:viewport.width,height:Math.max(viewport.height,th)});await page.waitForTimeout(200);await page.screenshot({path:`tmp/r8b3-impl-toc-${viewport.width}.png`,animations:'disabled'});
     await page.emulateMedia({media:'print'});await page.screenshot({path:`tmp/r8b3-impl-toc-printmedia-${viewport.width}.png`,animations:'disabled'});await page.emulateMedia({media:'screen'});
     await page.setViewportSize(viewport);await toc.getByRole('button',{name:'닫기',exact:true}).click();
     // R8b-3b 시안 비교: 묶음 인쇄 창 tmp/r8b3b-impl-{1440,1440-duplex,390}.png
     {await page.setViewportSize(viewport.width===1440?{width:1440,height:900}:viewport);await page.evaluate(()=>localStorage.removeItem('bundlePrint.duplex'));
      await detail.getByRole('button',{name:'묶음 인쇄',exact:true}).click();const bundle=page.getByRole('dialog',{name:'묶음 인쇄',exact:true});await bundle.locator('canvas[data-page]').first().waitFor({timeout:30000});await page.waitForTimeout(1500);
      await page.screenshot({path:`tmp/r8b3b-impl-${viewport.width}.png`,animations:'disabled'});
      if(viewport.width===1440){await bundle.getByRole('radio',{name:/서류마다 새 종이/}).check();await bundle.locator('.bundle-print-blank').first().waitFor();await bundle.locator('canvas[data-page]').first().waitFor();await page.waitForTimeout(2500);await page.screenshot({path:'tmp/r8b3b-impl-1440-duplex.png',animations:'disabled'});await bundle.getByRole('radio',{name:/빈 쪽 없음/}).check();}
      else{await bundle.locator('.bundle-print-body').evaluate(n=>n.scrollTop=1500);await page.waitForTimeout(800);await page.screenshot({path:'tmp/r8b3b-impl-390-preview.png',animations:'disabled'});}
      await bundle.getByRole('button',{name:'닫기',exact:true}).click();await bundle.waitFor({state:'detached'});await page.setViewportSize(viewport);}
     await body.evaluate((n,h)=>{n.style.height=h+'px';n.style.flex='none';n.closest('dialog').style.height='auto';},h);}await page.setViewportSize(viewport);await body.evaluate(n=>{n.style.height='';n.style.flex='';n.closest('dialog').style.height='';});await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();}
   await page.close();
  }
  console.log('SHOTS tmp/r8b2-impl-*.png');process.exitCode=0;
 }else
 for(const [index,viewport]of [{width:1400,height:900},{width:390,height:844}].entries()){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  if(process.argv.includes('--details-qa')){
   await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copiedAddress=text;}},configurable:true}));
   await page.route('**/api/work/prospect-document-files**',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({folderId:'prospect_folder_12345',folderName:'상담 서류',files:[{id:'application_pdf_12345',name:'장기요양신청서.pdf',mimeType:'application/pdf'},{id:'identity_image_12345',name:'고객 신분증.jpg',mimeType:'image/jpeg'}]})}));
  }
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await openScreen(page,'잠재고객 관리');
  await page.getByRole('button',{name:'새 잠재고객',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'잠재고객 등록',exact:true}),name=`상담 고객 ${index}`;
  await dialog.getByLabel('고객 이름',{exact:true}).fill(name);const phone=dialog.getByLabel('고객 연락처',{exact:true});await phone.pressSequentially('0101234');assert.equal(await phone.inputValue(),'010-1234');await phone.pressSequentially('5678');assert.equal(await phone.inputValue(),'010-1234-5678');await dialog.getByText('보호자·주요 연락자',{exact:true}).click();await dialog.getByLabel('연락자 전화번호',{exact:true}).fill('01000001111');assert.equal(await dialog.getByLabel('연락자 전화번호',{exact:true}).inputValue(),'010-0000-1111');
  await dialog.getByLabel('유입 경로',{exact:true}).fill('병원 소개');await dialog.getByLabel('잠재고객 담당자',{exact:true}).selectOption('staff-shin-suyeon');
  await dialog.getByLabel('상담 요청·현재 상황',{exact:true}).fill('방문요양 문의. 보호자 상담 필요.');
  await dialog.getByLabel('다음 업무',{exact:true}).fill('센터장 실사 방문');const followUp=dialog.getByLabel('다음 확인일',{exact:true});await followUp.fill('123456-11-04');assert.equal(await followUp.inputValue(),'1234-11-04');assert.equal(await followUp.getAttribute('max'),'9999-12-31');await followUp.fill(recurrenceToday());
  if(process.argv.includes('--details-qa')){
   await dialog.getByLabel('고객 주민번호',{exact:true}).fill('9001011234567');assert.equal(await dialog.getByLabel('고객 주민번호',{exact:true}).inputValue(),'900101-1234567');await dialog.getByLabel('보호자 주민번호',{exact:true}).fill('6001012345678');
   await dialog.getByLabel('주민등록지 주소',{exact:true}).fill('광주 주민등록지 1');await dialog.getByRole('button',{name:name+' 주민등록지 주소 복사',exact:true}).click();assert.equal(await page.evaluate(()=>window.__copiedAddress),'광주 주민등록지 1');await dialog.getByRole('button',{name:'주민등록지와 동일',exact:true}).click();assert.equal(await dialog.getByLabel('실제 거주지 주소',{exact:true}).inputValue(),'광주 주민등록지 1');await dialog.getByLabel('실제 거주지 주소',{exact:true}).fill('광주 실제 거주지 2');
  }
  await dialog.getByRole('button',{name:'잠재고객 저장',exact:true}).click();
  const detail=page.getByRole('dialog',{name:'잠재고객 상세',exact:true});await detail.getByText('잠재고객을 등록했습니다.',{exact:true}).waitFor();
  const initial=(await call('work/prospects')).prospects.find(row=>row.name===name);assert(initial);assert.equal(initial.stage,'intake');assert.equal(initial.progress.step,'application');assert.equal(initial.phone,'010-1234-5678');assert.equal(initial.contactPhone,'010-0000-1111');assert.equal(initial.nextDate,recurrenceToday());
  assert.equal((await call('recipients')).length,recipientCount,'prospect registration must not create recipient records');
  if(process.argv.includes('--details-qa')){
   assert.equal(initial.residentRegistrationNumber,'');
   const personal=(await call('work/prospects/'+initial.id)).prospect;assert.equal(personal.residentRegistrationNumber,'900101-1234567');assert.equal(personal.contactResidentRegistrationNumber,'600101-2345678');assert.equal(personal.registeredAddress,'광주 주민등록지 1');assert.equal(personal.address,'광주 실제 거주지 2');
   assert(!(await detail.innerText()).includes('900101-1234567'));await detail.getByRole('button',{name:'고객 주민번호 보기',exact:true}).click();await detail.getByText('900101-1234567',{exact:true}).waitFor();await detail.getByRole('button',{name:'고객 주민번호 숨기기',exact:true}).click();
   await detail.getByRole('button',{name:name+' 실제 거주지 주소 복사',exact:true}).click();assert.equal(await page.evaluate(()=>window.__copiedAddress),'광주 실제 거주지 2');
   await detail.getByRole('button',{name:'정보·일정 수정',exact:true}).click();const edit=page.getByRole('dialog',{name:'잠재고객 수정',exact:true});await edit.getByLabel('구글드라이브 폴더 링크',{exact:true}).fill('https://drive.google.com/drive/folders/prospect_folder_12345');await edit.getByRole('button',{name:'파일 목록 불러오기',exact:true}).click();await edit.getByRole('checkbox',{name:'장기요양신청서.pdf',exact:true}).check();await edit.getByRole('checkbox',{name:'고객 신분증.jpg',exact:true}).check();assert.equal(await edit.getByLabel('장기요양신청서.pdf 서류 종류',{exact:true}).inputValue(),'application');assert.equal(await edit.getByLabel('고객 신분증.jpg 서류 종류',{exact:true}).inputValue(),'customerIdentity');await edit.getByLabel('고객 신분증.jpg 서류 종류',{exact:true}).selectOption('guardianIdentity');await edit.getByText('연결할 파일 2개',{exact:true}).waitFor();assert.equal(await edit.getByRole('link',{name:'파일 열기',exact:true}).first().getAttribute('href'),'https://drive.google.com/file/d/application_pdf_12345/view');
   // Server persistence/authorization is tested with an injected Drive reader in prospect-details.test.mjs.
   await edit.getByLabel('구글드라이브 폴더 링크',{exact:true}).fill('');await edit.getByRole('button',{name:'잠재고객 저장',exact:true}).click();await detail.getByRole('status').filter({hasText:'정보를 저장했습니다.'}).waitFor();await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();
   const fixtureDb=new DatabaseSync(dbPath);try{const row=fixtureDb.prepare('SELECT payload FROM work_prospects WHERE id=?').get(initial.id),payload=JSON.parse(row.payload);payload.driveFolderId='prospect_folder_12345';payload.documents=[{fileId:'application_pdf_12345',kind:'application',name:'장기요양신청서.pdf',mimeType:'application/pdf'},{fileId:'identity_image_12345',kind:'guardianIdentity',name:'보호자 신분증.jpg',mimeType:'image/jpeg'}];fixtureDb.prepare('UPDATE work_prospects SET payload=?,version=version+1 WHERE id=?').run(JSON.stringify(payload),initial.id);}finally{fixtureDb.close();}
   await page.reload();await openScreen(page,'잠재고객 관리');await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).click();await detail.getByRole('link',{name:'장기요양신청서.pdf',exact:true}).waitFor();assert.equal(await detail.getByRole('link',{name:'보호자 신분증.jpg',exact:true}).getAttribute('target'),'_blank');assert(await detail.evaluate(node=>node.scrollWidth<=node.clientWidth+2));assert(!(await detail.innerText()).includes('600101-2345678'));await detail.screenshot({path:`/private/tmp/miso-prospect-details-${viewport.width}.png`,animations:'disabled'});assert.deepEqual(errors,[]);console.log(`PASS ${viewport.width}px: identity numbers, masking, separate addresses and copy, Drive picker and saved-file links`);await page.close();continue;
  }
  if(process.argv.includes('--input-qa')){
   await detail.getByRole('button',{name:'정보·일정 수정',exact:true}).click();const edit=page.getByRole('dialog',{name:'잠재고객 수정',exact:true});
   assert.equal(await edit.getByLabel('고객 연락처',{exact:true}).inputValue(),'010-1234-5678');await edit.getByLabel('고객 연락처',{exact:true}).fill('01000001111');assert.equal(await edit.getByLabel('고객 연락처',{exact:true}).inputValue(),'010-0000-1111');
   const date=edit.getByLabel('다음 확인일',{exact:true});await date.fill('123456-11-04');assert.equal(await date.inputValue(),'1234-11-04');await date.fill(recurrenceToday());
   await edit.getByRole('button',{name:'잠재고객 저장',exact:true}).click();await detail.getByRole('status').filter({hasText:'정보를 저장했습니다.'}).waitFor();const latest=await call('work/prospects/'+initial.id);assert.equal(latest.prospect.phone,'010-0000-1111');assert.equal(latest.prospect.contactPhone,'010-0000-1111');assert.equal(latest.prospect.nextDate,recurrenceToday());assert.deepEqual(errors,[]);
   console.log(`PASS ${viewport.width}px: customer/contact live phone separators, four-digit follow-up year, create/edit and persisted values`);await page.close();continue;
  }
  await detail.getByLabel('잠재고객 기록 종류',{exact:true}).selectOption('visit');await detail.getByLabel('활동 내용',{exact:true}).fill('실사 방문 완료. 보호자와 상담한 후 대기하기로 함.');
  await detail.getByRole('checkbox',{name:/이 기록으로/}).check();await detail.getByRole('button',{name:'활동 기록 저장',exact:true}).click();
  await detail.getByText('활동 기록을 저장했습니다. 진행 단계는 변경하지 않았습니다.',{exact:true}).waitFor();
  let saved=await call('work/prospects/'+initial.id);assert.equal(saved.prospect.stage,'intake');assert.equal(saved.prospect.nextAction,'');assert.equal(saved.events[0].kind,'visit');
  // R8b-2: 계약자 카드 + 서류철 탭. 체크 → 남은 수 감소, 해당 없음 → 다음 단계, 보류 → 보류 탭, 재신청 → ②.
  const card=detail.getByRole('group',{name:'센터용 계약자 카드',exact:true});await card.getByText('판정 전',{exact:true}).waitFor();assert(!(await card.innerText()).includes('1234567'));
  const tab=label=>detail.getByRole('tab',{name:new RegExp('^'+label)});assert.equal(await tab('② 신청서').getAttribute('aria-selected'),'true');
  const left=async()=>(await call('work/prospects/'+initial.id)).prospect.progress.missing.length,before=await left();
  await card.getByText(/남은 3 \(전체/).waitFor();
  await detail.getByRole('button',{name:'고객 신분증 했음',exact:true}).click();await detail.getByRole('button',{name:'고객 신분증 했음',exact:true,pressed:true}).waitFor();assert.equal(await left(),before);await card.getByText(/남은 3 \(전체/).waitFor();
  await detail.getByRole('button',{name:'장기요양신청서 팩스 했음',exact:true}).click();await card.getByText(/남은 4 \(전체/).waitFor();
  await detail.getByRole('button',{name:'장기요양신청서 팩스 철함',exact:true}).click();await card.getByText(/남은 3 \(전체/).waitFor();assert.equal(await left(),before);
  await detail.getByRole('button',{name:'고객 신분증 파일 고르기',exact:true}).waitFor();
  for(const label of ['장기요양신청서 팩스','고객 신분증','대리인 신분증']){await detail.getByRole('button',{name:label+' 해당 없음',exact:true}).click();await detail.getByRole('button',{name:label+' 해당 없음 되돌리기',exact:true}).waitFor();}
  await card.getByText('③ 실사',{exact:true}).waitFor();assert.equal((await call('work/prospects/'+initial.id)).prospect.progress.step,'survey');
  await detail.getByRole('button',{name:'장기요양신청서 팩스 해당 없음 되돌리기',exact:true}).click();await card.getByText('② 신청서',{exact:true}).waitFor();await detail.getByRole('button',{name:'장기요양신청서 팩스 해당 없음',exact:true}).click();await card.getByText('③ 실사',{exact:true}).waitFor();
  await tab('③ 실사').click();await detail.getByRole('button',{name:'실사 안내 문자 보냄 했음',exact:true}).click();await card.getByText(/남은 1 \(전체/).waitFor();
  assert(await detail.getByRole('button',{name:'수급자 카드 발급',exact:true}).isDisabled());
  await detail.getByRole('button',{name:'보류',exact:true}).click();const holdDialog=page.getByRole('dialog',{name:'보류',exact:true});await holdDialog.getByLabel('등급외',{exact:true}).check();await holdDialog.getByLabel('메모',{exact:true}).fill('등급외 판정 통보');await holdDialog.getByRole('button',{name:'보류하기',exact:true}).click();
  await detail.getByLabel('보류 도장',{exact:true}).waitFor();await detail.getByText(/님, 지난번 장기요양 등급 판정 결과가 아쉬웠습니다/).waitFor();
  await page.evaluate(()=>{window.__copiedPhrase='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copiedPhrase=text;}},configurable:true});});await detail.getByRole('button',{name:'문구 복사',exact:true}).click();await detail.getByText('문구를 복사했습니다.',{exact:true}).waitFor();assert.match(await page.evaluate(()=>window.__copiedPhrase),new RegExp('^'+name+'님'));
  await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();await page.getByRole('navigation',{name:'잠재고객 진행 단계'}).getByRole('button',{name:/^보류/}).click();await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).waitFor();assert.match(await page.locator('.prospect-row',{hasText:name}).innerText(),/보류 · 등급외/);
  await page.getByRole('navigation',{name:'잠재고객 진행 단계'}).getByRole('button',{name:/^전체/}).click();
  await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).click();await detail.getByLabel('결과 한 줄',{exact:true}).fill('재통화, 재신청 원함');await detail.getByRole('button',{name:'재신청 → ②',exact:true}).click();await detail.getByText('② 신청서로 돌아갔습니다.',{exact:true}).waitFor();
  assert.equal(await tab('② 신청서').getAttribute('aria-selected'),'true');saved=await call('work/prospects/'+initial.id);assert.equal(saved.prospect.stage,'intake');assert.equal(saved.prospect.progress.step,'application');assert(saved.events.some(e=>e.kind==='reapplied'));
  await detail.getByText('재신청',{exact:true}).first().waitFor();await detail.getByText('할 일 체크',{exact:true}).first().waitFor();
  // R8b-3: ⑥ 파일 묶음 줄 넣음/해당 없음, 서식 없음 비활성, 드라이브 → 탭 이동, ④ [위임장], 목차 표지.
  {const bName=`묶음 고객 ${index}`,bp=(await call('work/prospects','POST',{residentRegistrationNumber:'4403122345678',contactResidentRegistrationNumber:'',registeredAddress:'서울 가상구 시험로 12',driveFolderId:'',documents:[],phone:'010-1111-2222',contactName:'',contactRelation:'',contactPhone:'',address:'',source:'',needs:'',stage:'intake',stageReason:'',ownerId:'staff-shin-suyeon',receivedDate:recurrenceToday(),nextAction:'',nextDate:'',linkedRecipientId:'',archived:false,version:0,name:bName,requestId:randomUUID()})).prospect;
   const seed=new DatabaseSync(dbPath);try{const row=seed.prepare('SELECT payload FROM work_prospects WHERE id=?').get(bp.id),payload=JSON.parse(row.payload);payload.driveFolderId='prospect_folder_12345';payload.documents=[{fileId:'cert_file_1',kind:'certificate',name:'인정서.pdf',mimeType:'application/pdf'}];seed.prepare('UPDATE work_prospects SET payload=?,version=version+1 WHERE id=?').run(JSON.stringify(payload),bp.id);}finally{seed.close();}
   await page.route('**/templates/new-recipient/contract.hwp',route=>route.fulfill({status:404,body:''}));
   if(index===0)await page.addInitScript(()=>{const make=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type!=='application/pdf')return make(blob);window.__printed=blob;return make(new Blob(['<p>pdf</p>'],{type:'text/html'}));};});
   await page.reload();await openScreen(page,'잠재고객 관리');await page.getByRole('button',{name:bName+' 잠재고객 상세',exact:true}).click();
   await tab('⑥ 파일 묶음').click();const binder=copy=>detail.getByRole('region',{name:copy+' 파일 묶음',exact:true});
   const count=async copy=>Number((await binder(copy).locator('.prospect-binder-count').innerText()).replace(/\D/g,''));
   const r0=await count('수급자용');assert.equal(r0,11);assert.equal(await count('센터용'),7);
   await detail.getByRole('button',{name:'수급자용 비상 연락망 넣음',exact:true}).click();await detail.getByRole('button',{name:'수급자용 비상 연락망 넣음',exact:true,pressed:true}).waitFor();assert.equal(await count('수급자용'),r0-1);
   const contractRow=binder('수급자용').getByRole('listitem',{name:'수급자용 계약서(개인정보동의서 포함)',exact:true});await contractRow.getByRole('button',{name:'서식 준비 중',exact:true}).waitFor();assert(await contractRow.getByRole('button',{name:'서식 준비 중',exact:true}).isDisabled());
   assert.equal(await detail.getByRole('link',{name:'수급자용 응급상황 대응지침 서식 받기',exact:true}).getAttribute('download'),'응급상황 대응지침.hwp');
   await binder('수급자용').getByRole('listitem',{name:'수급자용 장기요양 인정서',exact:true}).getByText('연결됨').waitFor();
   await binder('수급자용').getByRole('listitem',{name:'수급자용 월별 방문요양 제공달력',exact:true}).getByText('매월 · 꽂을 자리').waitFor();
   await binder('수급자용').getByRole('listitem',{name:'수급자용 복지용구 급여확인서',exact:true}).getByRole('button',{name:/파일 없음 → ④ 판정/}).click();assert.equal(await tab('④ 판정').getAttribute('aria-selected'),'true');
   await detail.getByRole('article',{name:'장기요양인정서',exact:true}).getByRole('button',{name:'위임장',exact:true}).click();const deleg=page.getByRole('dialog',{name:'위임장',exact:true});await deleg.getByRole('button',{name:'저장하고 인쇄',exact:true}).waitFor();await deleg.getByRole('button',{name:'닫기',exact:true}).click();await deleg.waitFor({state:'detached'});
   assert.equal(await detail.locator('.prospect-detail-actions').getByRole('button',{name:'위임장',exact:true}).count(),0);
   await tab('⑥ 파일 묶음').click();await detail.getByRole('button',{name:'수급자용 응급상황 대응지침 해당 없음',exact:true}).click();await detail.getByRole('button',{name:'수급자용 응급상황 대응지침 해당 없음 되돌리기',exact:true}).waitFor();assert.equal(await count('수급자용'),r0-2);
   await binder('수급자용').getByRole('button',{name:'목차 표지 인쇄',exact:true}).click();const toc=page.getByRole('dialog',{name:'목차 표지 인쇄 미리보기',exact:true});
   const rPage=toc.getByRole('region',{name:'수급자용 목차 표지',exact:true}),rText=await rPage.innerText();assert(!rText.includes('응급상황 대응지침'));assert.match(rText,/2\s*계약서\(개인정보동의서 포함\)/);assert.match(rText,/16\s*본인부담금 영수증/);assert(rText.includes(bName)&&rText.includes('1944.03.12'));
   assert.equal(await toc.getByRole('region',{name:'센터용 목차 표지',exact:true}).locator('li i').count(),11);assert.equal(await toc.locator('.bundle-toc-page img').first().evaluate(n=>n.getAttribute('src').endsWith('/brand/miso-logo.jpg')),true);
   await toc.getByRole('button',{name:'닫기',exact:true}).click();await toc.waitFor({state:'detached'}).catch(()=>toc.waitFor({state:'hidden'}));
   // R8b-3b: [묶음 인쇄] 창 — 이용시간 저장·다시 열기, 양면 선택 기억, 확인할 것·빠지는 서류, 인쇄 프레임, 가로 넘침 없음.
   {const bundle=page.getByRole('dialog',{name:'묶음 인쇄',exact:true});
    const openBundle=async()=>{await detail.getByRole('button',{name:'묶음 인쇄',exact:true}).click();await bundle.waitFor();await bundle.locator('canvas[data-page]').first().waitFor({timeout:30000});};
    const closeBundle=async()=>{await bundle.getByRole('button',{name:'닫기',exact:true}).click();await bundle.waitFor({state:'detached'});};
    await page.evaluate(()=>localStorage.removeItem('bundlePrint.duplex'));
    await openBundle();
    assert.equal(await bundle.getByRole('radio',{name:/빈 쪽 없음/}).isChecked(),true);assert.equal(await bundle.getByLabel('대표 연락처',{exact:true}).inputValue(),'062-952-8500');
    const checks=bundle.getByRole('list',{name:'확인할 것',exact:true});
    await checks.getByText('요일별 이용시간이 모두 비어 있음',{exact:true}).waitFor();await checks.getByText('보호자 성명 없음',{exact:true}).waitFor();await checks.getByText('담당 요양보호사가 한 명으로 정해지지 않음',{exact:true}).waitFor();
    assert.match(await bundle.getByRole('group',{name:'PDF 준비 중',exact:true}).innerText(),/욕구사정/);
    assert.match(await bundle.getByRole('group',{name:'공단 서류 — 원본 넣기',exact:true}).innerText(),/장기요양 인정서/);
    assert.match(await bundle.getByRole('group',{name:'해당 없음',exact:true}).innerText(),/응급상황 대응지침/);
    assert.match(await bundle.getByRole('group',{name:'매월',exact:true}).innerText(),/본인부담금 영수증/);
    await bundle.getByRole('region',{name:'수급자용 미리보기',exact:true}).getByText(/계약서/).first().waitFor();await bundle.getByRole('region',{name:'센터용 미리보기',exact:true}).waitFor();
    const single=await bundle.locator('.bundle-print-count').innerText();assert.match(single,/단면/);
    await bundle.getByLabel('이용시간1 월',{exact:true}).fill('09:00~12:00');await bundle.getByLabel('이용시간2 수',{exact:true}).fill('14:00~16:00');
    await checks.getByText('이용시간을 바꿨지만 저장하지 않았습니다',{exact:true}).waitFor();assert.equal(await checks.getByText('요일별 이용시간이 모두 비어 있음',{exact:true}).count(),0);
    await bundle.getByRole('button',{name:'저장',exact:true}).click();await bundle.getByText('✓ 요일별 이용시간을 저장했습니다. 다음에 불러옵니다.',{exact:true}).waitFor();
    assert.equal(await checks.getByText('이용시간을 바꿨지만 저장하지 않았습니다',{exact:true}).count(),0);
    assert.equal((await call('work/prospects/'+bp.id)).prospect.contractSchedule.rows[0].days.mon,'09:00~12:00');
    await bundle.getByRole('radio',{name:/서류마다 새 종이/}).check();await bundle.locator('.bundle-print-count').filter({hasText:'양면'}).waitFor();await bundle.getByText(/\+ 빈 쪽 1/).first().waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('bundlePrint.duplex')),'item');
    await closeBundle();await openBundle();
    assert.equal(await bundle.getByLabel('이용시간1 월',{exact:true}).inputValue(),'09:00~12:00');assert.equal(await bundle.getByLabel('이용시간2 수',{exact:true}).inputValue(),'14:00~16:00');
    assert.equal(await bundle.getByRole('radio',{name:/서류마다 새 종이/}).isChecked(),true);
    assert(await bundle.evaluate(n=>[...n.querySelectorAll('.bundle-print-inputs,.bundle-print-preview,.bundle-print-body')].every(e=>e.scrollWidth<=e.clientWidth+2)),'bundle print horizontal overflow');
    await bundle.getByRole('radio',{name:/빈 쪽 없음/}).check();
    if(index===0){await bundle.getByRole('button',{name:'인쇄',exact:true}).click();await page.locator('iframe[title="인쇄할 신규 파일 묶음"]').waitFor({state:'attached'});assert.equal(await page.evaluate(()=>window.__printed?.type),'application/pdf');}
    await closeBundle();}
   // 모든 줄 해당 없음 → ⑥ 완료, 목차 표지는 "넣을 서류가 없습니다".
   let cur=(await call('work/prospects/'+bp.id)).prospect;for(const t of ['r','c'])for(const id of Object.keys(cur.progress.cells).filter(k=>k.startsWith(`bundle.${t}.`))){if(cur.checklist?.[id]?.na)continue;cur=(await call(`work/prospects/${bp.id}/tasks`,'POST',{taskId:id,field:'na',value:true,version:cur.version,requestId:randomUUID()})).prospect;}
   await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();await page.getByRole('button',{name:bName+' 잠재고객 상세',exact:true}).click();await tab('⑥ 파일 묶음').click();
   await detail.getByText('이 단계는 모두 끝났습니다',{exact:true}).waitFor();await binder('수급자용').getByText('완료',{exact:true}).waitFor();await binder('센터용').getByText('완료',{exact:true}).waitFor();
   await binder('센터용').getByRole('button',{name:'목차 표지 인쇄',exact:true}).click();await toc.getByText('넣을 서류가 없습니다',{exact:true}).waitFor();assert(await toc.getByRole('button',{name:'인쇄',exact:true}).isDisabled());await toc.getByRole('button',{name:'닫기',exact:true}).click();
   assert(await detail.evaluate(node=>node.querySelector('.prospect-dialog-body').scrollWidth<=node.querySelector('.prospect-dialog-body').clientWidth+2),'bundle horizontal overflow');
   await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();await page.getByLabel('잠재고객 검색',{exact:true}).fill('');await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).click();await detail.getByRole('button',{name:'보관',exact:true}).waitFor();assert.deepEqual(errors,[]);}
  assert(await detail.evaluate(node=>node.querySelector('.prospect-dialog-body').scrollWidth<=node.querySelector('.prospect-dialog-body').clientWidth+2),'detail horizontal overflow');
  if(viewport.width===390){const box=await card.boundingBox();assert(box.width>=330,'card full width on mobile');assert.equal(await detail.locator('.prospect-docs').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length),1);}
  await detail.getByRole('button',{name:'보관',exact:true}).click();await detail.getByRole('button',{name:'복원',exact:true}).waitFor();
  await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();
  await page.getByLabel('잠재고객 명단 범위',{exact:true}).selectOption('archived');await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).click();
  await detail.getByRole('button',{name:'복원',exact:true}).click();await detail.getByRole('status').filter({hasText:'명단을 복원했습니다.'}).waitFor();
  // A stale edit cannot overwrite another user's work, and the typed values remain visible.
  await detail.getByRole('button',{name:'정보·일정 수정',exact:true}).click();const edit=page.getByRole('dialog',{name:'잠재고객 수정',exact:true});await edit.getByLabel('상담 요청·현재 상황',{exact:true}).fill('현재 화면의 작성 내용');
  saved=await call('work/prospects/'+initial.id);await call('work/prospects/'+initial.id,'PUT',{...saved.prospect,source:'다른 화면에서 수정',requestId:randomUUID()});
  await edit.getByRole('button',{name:'잠재고객 저장',exact:true}).click();await edit.getByRole('alert').waitFor();assert.equal(await edit.getByLabel('상담 요청·현재 상황',{exact:true}).inputValue(),'현재 화면의 작성 내용');
  await edit.getByRole('button',{name:'최신 기록 다시 불러오기',exact:true}).click();await detail.getByRole('button',{name:'정보·일정 수정',exact:true}).waitFor();
  await detail.getByRole('button',{name:'잠재고객 창 닫기',exact:true}).click();await page.getByLabel('잠재고객 명단 범위',{exact:true}).selectOption('all');
  await page.getByLabel('잠재고객 검색',{exact:true}).fill(name);assert.equal(await page.locator('.prospect-row').count(),1);
  await page.screenshot({path:`/private/tmp/miso-prospects-${viewport.width}.png`,fullPage:true,animations:'disabled'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'mobile horizontal overflow');assert.deepEqual(errors,[]);
  await page.reload();await openScreen(page,'잠재고객 관리');await page.getByRole('button',{name:name+' 잠재고객 상세',exact:true}).waitFor();
  // 오늘 탭의 신규 고객 줄을 누르면 그 고객 상세가 열린다(ref 전달).
  if(!index){await openScreen(page,viewTitles.work);const line=page.locator('.today-board-todo li',{hasText:name});await line.getByRole('button',{name:'잠재고객 관리 열기',exact:true}).click();await page.getByRole('dialog',{name:'잠재고객 상세',exact:true}).getByRole('heading',{name,exact:true}).waitFor();}
  console.log(`PASS ${viewport.width}px: prospect menu, create, independent visit/follow-up completion, card, folder tabs, check/na/hold/reapply, ⑥ bundle rows/TOC cover/bundle print/④ delegation, archive/restore, conflict preservation, reload, no overflow`);await page.close();
 }
 const before=await call('work/prospects');api.kill();await once(api,'exit');await startApi();const after=await call('work/prospects');assert.deepEqual(after.prospects,before.prospects);console.log('PASS API restart: prospect records and history persist');
}finally{await browser?.close();await server?.close();if(api&&api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
