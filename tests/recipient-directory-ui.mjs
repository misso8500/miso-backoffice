import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-recipient-directory-')),dbPath=join(dir,'directory.sqlite');
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'사회복지사 테스트'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert(response.ok,JSON.stringify(value));return value;}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',chunk=>{if(chunk.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});api.once('error',reject);});
 const baseline=(await call('recipients')).length;
 const ids=[randomUUID(),randomUUID(),randomUUID()];
 await call('recipients/bulk-drafts','POST',{rows:ids.map((id,index)=>({id,name:index<2?'김확인':'정보 보완 대상'}))});
 const currentMonth=recurrenceToday().slice(0,7),monthEnd=new Date(Date.UTC(Number(currentMonth.slice(0,4)),Number(currentMonth.slice(5)),0)).toISOString().slice(0,10);
 const db=new DatabaseSync(dbPath);try{for(const [index,id]of ids.slice(0,2).entries())db.prepare("UPDATE recipients SET is_draft=0,long_term_care_number=?,operational_name=?,birth_date='1940-01-01',care_grade='3등급',phone=?,address=?,representative_name='김보호',representative_relation='자녀',representative_phone='010-3333-3333',medical_history='방문 시 보행 유의',caregiver_requirements='오전 근무 조건',service_start_date='2026-01-01',service_end_date='2027-12-31',contract_registered_date='2026-01-01',contract_expired_date='2027-12-31' WHERE id=?").run(index?'L0987654321':'1234567890','김확인 / '+index,index?'010-2222-2222':'010-1111-1111','광주 테스트 주소 '+index,id);db.prepare("UPDATE recipients SET service_start_date=?,service_end_date='2028-12-31',contract_expired_date='2028-12-31' WHERE id=?").run(currentMonth+'-01',ids[1]);db.prepare("UPDATE recipients SET service_end_date=?,contract_expired_date=? WHERE id='recipient-003'").run(monthEnd,monthEnd);
 // The seeded end date of recipient-001 (2026-12-31) would tie with this month's end in December; keep it clearly later.
 const laterEnd=`${Number(currentMonth.slice(0,4))+1}-06-30`;db.prepare("UPDATE recipients SET service_end_date=?,contract_expired_date=? WHERE id='recipient-001'").run(laterEnd,laterEnd);}finally{db.close();}
 const month=recurrenceToday().slice(0,7);await call('work/service-month?month='+month,'PUT',{version:0,recipientIds:ids.slice(0,2)});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 for(const [index,viewport]of[{width:1400,height:900},{width:390,height:844}].entries()){
  const pause=await call('work/recipient-services/'+ids[1]+'/pause','POST',{startDate:recurrenceToday(),reason:'기초정보 신호등 확인'});
  assert.equal((await call('recipients')).find(person=>person.id===ids[1]).servicePaused,true);assert.equal((await call('recipients/'+ids[1])).servicePaused,true);
  const page=await browser.newPage({viewport}),errors=[];let confirm=true,confirms=0,planReads=0,documentReads=0,basicWrites=0,legacyWrites=0;
  page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{confirms++;void(confirm?dialog.accept():dialog.dismiss());});
  page.on('request',request=>{if(request.method()==='PUT'&&/\/recipients\/[^/]+\/basic-info$/.test(request.url()))basicWrites++;if(request.method()==='PUT'&&/\/recipients\/[^/]+\/(contact|care-number|service-period)$/.test(request.url()))legacyWrites++;if(request.url().endsWith(`/recipients/${ids[0]}/plan`))planReads++;if(request.url().endsWith(`/recipients/${ids[0]}/documents`))documentReads++;});
  await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copiedAddress=text;}},configurable:true}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await page.locator('.recipient-directory-row').first().waitFor();assert.equal(await page.locator('.recipient-directory-row').count(),baseline+3);
  // Payroll reads the same directory. Reuse the fresh snapshot without sharing mutable rows.
  let sharedReads = 0;
  const countReads = request => { if(request.url().endsWith('/api/recipients')) sharedReads++; };
  page.on('request', countReads);
  assert(await page.evaluate(async () => {
    const {loadRecipients} = await import('/src/storage.ts');
    const one = await loadRecipients();
    one[0].name = 'changed only in the consumer';
    return (await loadRecipients())[0].name !== one[0].name;
  }));
  assert.equal(sharedReads, 0);
  await page.evaluate(async () => {
    const {loadRecipients} = await import('/src/storage.ts');
    window.dispatchEvent(new Event('miso-work-session-change'));
    await Promise.all([loadRecipients(), loadRecipients()]);
  });
  assert.equal(sharedReads, 1);
  page.off('request', countReads);
  const recipientsTab = '수급자 기초정보', employmentTab = '근로계약서';
  const selectTab = tab => openScreen(page, tab);
  const recipientSearch = page.getByLabel('수급자 검색', { exact: true });
  await recipientSearch.fill('김확인');
  let employmentReads = 0;
  await page.route('**/api/employment-contracts', route => {
    employmentReads++;
    return route.continue();
  });
  await selectTab(employmentTab, '직원');
  const employmentSearch = page.getByPlaceholder('이름, 주민번호, 전화번호 검색');
  await employmentSearch.fill('명부 재방문');
  await page.getByText('검색 결과가 없습니다.', { exact: true }).waitFor();
  let reads = 0;
  let releaseRefresh;
  const pendingRefresh = new Promise(resolve => { releaseRefresh = resolve; });
  await page.route('**/api/recipients', async route => {
    reads++;
    await pendingRefresh;
    await route.fulfill({ status: 503, json: { error: '테스트 갱신 실패' } });
  });
  await selectTab(recipientsTab, '수급자');
  assert.equal(await recipientSearch.inputValue(), '김확인');
  assert.equal(await page.locator('.recipient-directory-row').count(), 2);
  assert.equal(reads, 0);
  await selectTab(employmentTab, '직원');
  assert.equal(await employmentSearch.inputValue(), '명부 재방문');
  assert.equal(employmentReads, 1);
  await page.unroute('**/api/employment-contracts');
  await page.clock.setFixedTime(new Date(Date.now() + 31_000));
  const refresh = page.waitForRequest(request => request.url().endsWith('/api/recipients'));
  await selectTab(recipientsTab, '수급자');
  await refresh;
  try {
    assert.equal(await page.locator('.recipient-directory-row').count(), 2);
    assert.equal(await page.locator('.app-data-loading').count(), 0);
  } finally { releaseRefresh(); }
  await page.getByText('최신 정보를 불러오지 못했습니다.', { exact: true }).waitFor();
  assert.equal(await page.locator('.recipient-directory-row').count(), 2);
  await page.unroute('**/api/recipients');
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await page.getByText('최신 정보를 불러오지 못했습니다.', { exact: true }).waitFor({ state: 'hidden' });
  await recipientSearch.fill('');
  const sort=page.getByRole('combobox',{name:'수급자 정렬 기준',exact:true}),asc=page.getByRole('button',{name:'↑ 오름차순',exact:true}),desc=page.getByRole('button',{name:'↓ 내림차순',exact:true});
  const names=()=>page.locator('.recipient-directory-identity>strong').evaluateAll(nodes=>nodes.map(node=>node.firstChild.textContent));
  assert.equal(await sort.inputValue(),'serviceEndDate');assert.equal(await asc.getAttribute('aria-pressed'),'true');
  await sort.selectOption('name');await asc.click();assert.deepEqual(await names(),['김미소','김확인','김확인','이미래','정바른','정보 보완 대상']);
  await desc.click();assert.deepEqual(await names(),['정보 보완 대상','정바른','이미래','김확인','김확인','김미소']);
  await sort.selectOption('careGrade');await asc.click();assert.equal(await page.locator('.recipient-directory-identity em').first().innerText(),'2등급');assert.equal((await names()).at(-1),'정보 보완 대상');await desc.click();assert.equal(await page.locator('.recipient-directory-identity em').first().innerText(),'4등급');assert.equal((await names()).at(-1),'정보 보완 대상');
  for(const field of ['serviceStartDate','serviceEndDate']){await sort.selectOption(field);await desc.click();assert(await page.locator('.recipient-directory-row').first().innerText().then(text=>text.includes('010-2222-2222')));assert.equal((await names()).at(-1),'정보 보완 대상');}
  await sort.selectOption('serviceEndDate');await asc.click();assert.equal((await names())[0],'정바른');
  await sort.selectOption('name');await desc.click();await page.reload();await page.locator('.recipient-directory-row').first().waitFor();assert.equal(await sort.inputValue(),'name');assert.equal(await desc.getAttribute('aria-pressed'),'true');assert.equal((await names())[0],'정보 보완 대상');
  await sort.selectOption('serviceEndDate');await asc.click();
  const starting=page.locator('.recipient-directory-row').filter({hasText:'010-2222-2222'}),ending=page.locator('.recipient-directory-row').filter({hasText:'010-4444-5555'});
  assert.match(await starting.getAttribute('class'),/is-contract-start-month/);assert.equal(await starting.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(237, 245, 255)');
  assert.match(await ending.getAttribute('class'),/is-contract-end-month/);assert.equal(await ending.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 240, 241)');
  await starting.locator('.recipient-directory-contract-period time').filter({hasText:currentMonth+'-01'}).waitFor();assert.equal(await starting.locator('.recipient-directory-contract-period').getByText('이번 달',{exact:true}).count(),1);assert.equal(await ending.locator('.recipient-directory-contract-period time').last().innerText(),monthEnd);
  await page.locator('.recipient-directory-row').filter({hasText:'010-2222-2222'}).getByRole('img',{name:'김확인 서비스 상태: 서비스 일시정지',exact:true}).waitFor();
  await page.getByRole('img',{name:'정보 보완 대상 서비스 상태: 기초 정보 입력 중',exact:true}).waitFor();
  await page.getByRole('button',{name:/정보 보완 필요/}).click();assert.equal(await page.locator('.recipient-directory-row').count(),1);await page.getByRole('button',{name:/등록 명부/}).click();assert.equal(await page.locator('.recipient-directory-row').count(),baseline+3);
  await page.getByRole('button',{name:'정보 보완 대상 수급자 상세',exact:true}).click();
  const draftPanel=page.getByRole('dialog',{name:'정보 보완 대상 상세 정보',exact:true});
  const draftSave=draftPanel.getByRole('button',{name:'입력한 내용 함께 저장',exact:true});
  await draftPanel.getByLabel('장기요양인정번호',{exact:true}).fill('1234567890');await draftSave.click();await draftPanel.getByRole('alert').waitFor();assert.match(await draftPanel.getByRole('alert').innerText(),/다른 수급자/);
  await draftPanel.getByLabel('장기요양인정번호',{exact:true}).fill(index?'5555555556':'5555555555');
  await draftPanel.getByLabel('수급자 연락처',{exact:true}).fill(index?'01044440001':'01044440000');
  await draftPanel.getByLabel('업무식별명',{exact:true}).fill('통합 입력 테스트');
  const beforeSave=basicWrites;await draftSave.click();await draftPanel.getByText('기초정보·연락처·담당자·계약정보를 함께 저장했습니다.',{exact:true}).waitFor();assert.equal(basicWrites,beforeSave+1);assert.equal(legacyWrites,0);
  const partial=await call('recipients/'+ids[2]);assert.equal(partial.longTermCareNumber,index?'L5555555556':'L5555555555');assert.equal(partial.operationalName,'통합 입력 테스트');assert.equal(partial.isDraft,true);assert(await draftPanel.getByRole('button',{name:'저장하고 등록 완료',exact:true}).isDisabled());
  await draftPanel.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  assert.equal(await page.getByText('오전 근무 조건',{exact:true}).count(),0,'long care notes should not be in the default directory');
  const open=async()=>{const before=await call('recipients/'+ids[0]);await page.locator('.recipient-directory-row').filter({hasText:before.phone}).getByRole('button',{name:'김확인 수급자 상세',exact:true}).click();};
  const current=await call('recipients/'+ids[0]);const row=page.locator('.recipient-directory-row').filter({hasText:current.phone});
  await row.getByText('L1234567890',{exact:true}).waitFor();await row.getByRole('button',{name:'김확인 주소 복사',exact:true}).click();assert.equal(await page.evaluate(()=>window.__copiedAddress),current.address);assert.equal(await page.getByRole('dialog').count(),0);
  await open();const panel=page.getByRole('dialog',{name:'김확인 상세 정보',exact:true});
  assert.equal(planReads,0,'opening the overview must not load the plan editor');assert.equal(documentReads,0,'opening the overview must not load document lists');
  assert.equal(await panel.getByLabel('대표 연락자 연락처',{exact:true}).inputValue(),'010-3333-3333');assert.equal(await panel.getByText('내부 ID',{exact:true}).count(),0);
  const nextPhone=index?'010-7777-7777':'010-8888-8888';
  const phoneInput=panel.getByLabel('수급자 연락처',{exact:true});await phoneInput.fill('');await phoneInput.pressSequentially('0100000');assert.equal(await phoneInput.inputValue(),'010-0000');await phoneInput.pressSequentially('1111');assert.equal(await phoneInput.inputValue(),'010-0000-1111');
  await phoneInput.evaluate(node=>node.setSelectionRange(4,4));await phoneInput.press('Backspace');assert.equal(await phoneInput.inputValue(),'010-0001-111');assert.equal(await phoneInput.evaluate(node=>node.selectionStart),2);
  const guardian=panel.getByLabel('대표 연락자 연락처',{exact:true});await guardian.fill('0212345678');assert.equal(await guardian.inputValue(),'02-1234-5678');await guardian.fill('01033333333');assert.equal(await guardian.inputValue(),'010-3333-3333');
  await phoneInput.fill(nextPhone.replaceAll('-',''));assert.equal(await phoneInput.inputValue(),nextPhone);

  const contactResponse=page.waitForResponse(response=>response.url().endsWith('/api/recipients/'+ids[0]+'/basic-info')&&response.request().method()==='PUT');
  await panel.getByRole('button',{name:'변경사항 함께 저장',exact:true}).click();const response=await contactResponse;assert(response.ok(),await response.text());await panel.getByText('기초정보·연락처·담당자·계약정보를 함께 저장했습니다.',{exact:true}).waitFor();
  const saved=await call('recipients/'+ids[0]);assert.equal(saved.phone,nextPhone);assert.equal(saved.caregiverRequirements,'오전 근무 조건');assert.equal(saved.medicalHistory,'방문 시 보행 유의');assert.equal(saved.serviceEndDate,'2027-12-31');
  // Contact conflicts must preserve the typed values and offer a usable reload.
  await panel.getByLabel('수급자 연락처',{exact:true}).fill('010-9999-9999');
  await call('recipients/'+ids[0]+'/contact','PUT',{phone:saved.phone,address:saved.address+' 최신',representativeName:saved.representativeName,representativeRelation:saved.representativeRelation,representativePhone:saved.representativePhone,updatedAt:saved.updatedAt});
  await panel.getByRole('button',{name:'변경사항 함께 저장',exact:true}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByLabel('수급자 연락처',{exact:true}).inputValue(),'010-9999-9999');
  await panel.getByRole('button',{name:'최신 기초정보 불러오기',exact:true}).click();await panel.getByText('최신 정보를 불러왔습니다. 다시 수정해 주세요.',{exact:true}).waitFor();assert.equal(await panel.getByLabel('수급자 연락처',{exact:true}).inputValue(),nextPhone);
  await panel.getByRole('button',{name:'관련 서류',exact:true}).click();await panel.getByText('수급자 서류',{exact:true}).waitFor();assert(documentReads>0);
  await panel.getByRole('button',{name:'돌봄·계획',exact:true}).click();await panel.getByRole('button',{name:'계획 작성·변경',exact:true}).waitFor();assert(planReads>0);
  await panel.getByRole('button',{name:'계획 작성·변경',exact:true}).click();if(errors.length)throw new Error(errors.join(' / '));await panel.getByLabel('병력 · 건강 메모',{exact:true}).fill('저장하지 않은 계획 메모');
  confirm=false;await panel.getByRole('button',{name:'연락·요약',exact:true}).click();assert.equal(await panel.getByLabel('병력 · 건강 메모',{exact:true}).inputValue(),'저장하지 않은 계획 메모');
  confirm=true;await panel.getByRole('button',{name:'연락·요약',exact:true}).click();await panel.getByLabel('수급자 연락처',{exact:true}).waitFor();assert(confirms>=2);
  await panel.getByRole('button',{name:'이력·관리',exact:true}).click();await panel.getByRole('button',{name:'기초정보·계약 함께 수정',exact:true}).waitFor();
  await panel.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.waitForFunction(()=>!document.querySelector('.recipient-directory-workspace .heading-actions button:disabled'));
  await page.screenshot({path:`/private/tmp/miso-recipient-directory-${viewport.width}.png`,fullPage:true,animations:'disabled'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'directory horizontal overflow');
  await open();await panel.getByRole('button',{name:'이 달의 서비스 매칭',exact:false}).click();
  await page.locator('.staff-compact-month .directory-table tbody tr').first().waitFor();assert.equal(await page.locator('.staff-compact-month .directory-table tbody tr').count(),1,'duplicate names must still focus the selected recipient ID');
  assert.equal((await call('work/service-month?month='+month)).rows.filter(row=>row.checked).length,2,'handoff must not modify service selection');
  await openScreen(page,'수급자 기초정보');await open();
  await panel.getByRole('button',{name:'라운딩 계획·방문 확인',exact:false}).click();
  const roster=page.getByRole('region',{name:'월간 라운딩 명단'});await roster.locator('.visit-person').first().waitFor();assert.equal(await roster.locator('.visit-person').count(),1);
  assert.equal((await call('work/visits/'+month)).rows.length,2,'handoff must not alter the monthly visit roster');
  await call('work/recipient-services/'+ids[1]+'/resume','POST',{returnedDate:recurrenceToday(),pauseId:pause.id,version:pause.version});
  assert.equal((await call('recipients/'+ids[1])).servicePaused,false);
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 31_000));
  await openScreen(page,'수급자 기초정보');
  await page.locator('.recipient-directory-row').filter({hasText:'010-2222-2222'}).getByRole('img',{name:'김확인 서비스 상태: 서비스 진행 중',exact:true}).waitFor();
  await page.getByRole('button',{name:'정보 보완 대상 수급자 상세',exact:true}).click();
  await draftPanel.getByLabel('수급자 연락처',{exact:true}).fill('01012345678');await draftPanel.getByRole('button',{name:'수급자 본인이 연락자',exact:true}).click();
  await draftPanel.getByLabel('생년월일',{exact:true}).fill('1940-01-01');await draftPanel.getByLabel('장기요양등급',{exact:true}).selectOption('3등급');await draftPanel.getByLabel('방문 주소',{exact:true}).fill('통합저장 주소');
  await draftPanel.getByLabel('이용계약 시작일',{exact:true}).fill('2026-01-01');await draftPanel.getByLabel('이용계약 만료일',{exact:true}).fill('2028-12-31');
  await draftPanel.getByLabel('업무식별명',{exact:true}).fill('');
  await draftPanel.getByLabel('대표 연락자 연락처',{exact:true}).fill('01098765432');const requestsBeforeCopy=basicWrites;
  await draftPanel.getByRole('button',{name:'보호자와 연락처 동일',exact:true}).click();assert.equal(await draftPanel.getByLabel('수급자 연락처',{exact:true}).inputValue(),'010-9876-5432');assert.equal(basicWrites,requestsBeforeCopy,'copy is local until unified save');
  const phoneBox=await draftPanel.getByLabel('수급자 연락처',{exact:true}).boundingBox(),addressBox=await draftPanel.getByLabel('방문 주소',{exact:true}).boundingBox();assert.equal(phoneBox.height,addressBox.height,'phone and address inputs have equal heights');if(!index)assert(Math.abs(phoneBox.y-addressBox.y)<2,'desktop first-row inputs align');
  await draftPanel.getByText('등록 준비 · 필수정보 10/10개 입력',{exact:true}).waitFor();const statusGuide=draftPanel.getByLabel('신호등 상태 안내',{exact:true});assert.match(await statusGuide.innerText(),/현재 신호등: 기초 정보 입력 중/);assert.match(await statusGuide.innerText(),/등록 완료 후 예상: 서비스 진행 중/);assert.match(await statusGuide.innerText(),/초록색 신호등 조건/);assert(await statusGuide.getByRole('button',{name:'등록 완료하고 상태 반영',exact:true}).isEnabled());

  const footer=draftPanel.locator('.recipient-basic-save-footer');const box=await footer.boundingBox();assert(box.y>=0&&box.y+box.height<=viewport.height,'save footer remains visible');assert(await draftPanel.evaluate(node=>node.scrollWidth<=node.clientWidth+2),'dialog horizontal overflow');
  await page.screenshot({path:`/private/tmp/miso-recipient-unified-${viewport.width}.png`,animations:'disabled'});
  if(index){const writes=basicWrites;await draftPanel.getByRole('button',{name:'저장하고 등록 완료',exact:true}).click();await draftPanel.getByText('기초정보와 계약정보를 저장하고 등록을 완료했습니다.',{exact:true}).waitFor();assert.equal(basicWrites,writes+1);const complete=await call('recipients/'+ids[2]);assert.equal(complete.isDraft,false);assert.equal(complete.operationalName??'','');assert.equal(complete.serviceEndDate,'2028-12-31');assert.equal(legacyWrites,0);await draftPanel.getByRole('button',{name:'이력·관리',exact:true}).click();await draftPanel.getByRole('button',{name:'등록·계약 변경 이력 보기',exact:true}).click();await draftPanel.getByText('기초정보 등록 완료',{exact:true}).waitFor();}else{confirm=false;await draftPanel.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();assert(await draftPanel.isVisible());confirm=true;}
  await draftPanel.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
  assert.deepEqual(errors,[]);console.log(`PASS ${viewport.width}px: live phone formatting and cursor editing, contract dates and monthly shading, sorting and saved preference, unified save in one request, explicit registration completion, conflicts without data loss, draft editing, lazy plan/documents, unsaved-change protection, contract controls, exact-recipient service/visit handoff, no overflow`);await page.close();
 }
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
