import {DatabaseSync} from 'node:sqlite';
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
 const ids=[randomUUID(),randomUUID()];await call('recipients/bulk-drafts','POST',{rows:ids.map((id,index)=>({id,name:`서비스매칭 ${index?'B':'A'}`}))});
 const workerId=randomUUID(), secondId=randomUUID();await call('employment-contracts','POST',{id:workerId,workerName:'기존 요양보호사',workerBirthDate:'1970-01-01',isDraft:true,jobTitle:'요양보호사'});
 await call('employment-contracts','POST',{id:secondId,workerName:'추가 요양보호사',workerBirthDate:'1980-02-02',isDraft:true,jobTitle:'요양보호사'});
 const month=recurrenceToday().slice(0,7),alternate=month.slice(0,5)+(month.endsWith('12')?'11':'12');
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 for(const viewport of [{width:1400,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];let confirms=true,writes=0;page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>void(confirms?dialog.accept():dialog.dismiss()));page.on('request',request=>{if(request.method()==='PUT'&&request.url().includes('/api/work/service-month?'))writes++;});
  await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html');
  await openScreen(page,'서비스 매칭');
  const table=page.locator('.staff-compact-month .directory-table');
  const row=table.getByRole('row').filter({hasText:'서비스매칭 A'});
  const other=table.getByRole('row').filter({hasText:'서비스매칭 B'});
  await row.waitFor();await other.waitFor();
  for(const header of ['수급자','동명이인 구분','등급','요양보호사 · 서비스 구분','담당자']) await table.getByRole('columnheader',{name:header,exact:true}).waitFor();
  // 시인성: 본문 16px, 바깥 테두리와 머리글 아래 선만 진하고 칸 선은 옅게 하나로, 이름 열만 다른 바탕 없음,
  // 비활성 '선택·매칭 적용'은 흐리게 겹치지 않고 글자가 읽히며, 작은 아이콘·연필 버튼 크기는 그대로.
  const look=await page.evaluate(()=>{
   const box=document.querySelector('.staff-compact-month .directory-table'),cs=element=>getComputedStyle(element);
   const head=box.querySelector('thead th'),name=box.querySelector('tbody th'),cell=box.querySelector('tbody td:nth-child(3)');
   const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number).map(c=>{c/=255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;});
   const lum=value=>{const [r,g,b]=rgb(value);return 0.2126*r+0.7152*g+0.0722*b;};
   const contrast=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05);};
   const apply=[...document.querySelectorAll('.service-apply button')].find(button=>button.textContent.trim()==='선택·매칭 적용');
   let faded=false;for(let node=apply;node;node=node.parentElement)if(Number(cs(node).opacity)<1)faded=true;
   const size=element=>{const rect=element.getBoundingClientRect();return [Math.round(rect.width),Math.round(rect.height)];};
   return {
    body:cs(cell).fontSize,name:cs(name).fontSize,head:parseFloat(cs(head).fontSize),headWeight:Number(cs(head).fontWeight),
    headRule:cs(head).borderBottomColor,headRuleWidth:parseFloat(cs(head).borderBottomWidth),cellLine:cs(cell).borderBottomColor,nameLine:cs(name).borderBottomColor,
    frame:cs(box).borderTopColor,nameBackground:cs(name).backgroundColor,cellBackground:cs(cell).backgroundColor,
    applyDisabled:apply.disabled,faded,applyContrast:contrast(cs(apply).color,cs(apply).backgroundColor),
    checkbox:size(box.querySelector('tbody input[type=checkbox]')),
    pencil:size(box.querySelector('tbody button[aria-label$="담당자 수정"]'))
   };
  });
  assert.equal(look.body,'16px','table body text is 16px');
  assert.equal(look.name,'16px','recipient name text is 16px');
  assert(look.head>=14&&look.headWeight>=700,'header cells are at least 14px and bold');
  assert.notEqual(look.headRule,look.cellLine,'the rule under the header is stronger than the cell lines');
  assert(look.headRuleWidth>=2,'the rule under the header is at least 2px');
  assert.equal(look.nameLine,look.cellLine,'cell lines are one light color');
  assert.notEqual(look.frame,look.cellLine,'the outer frame is stronger than the cell lines');
  assert.equal(look.nameBackground,look.cellBackground,'the name column has no separate background');
  assert(look.applyDisabled,'apply starts disabled');
  assert(!look.faded&&look.applyContrast>=4.5,`disabled apply reads clearly (opacity 1, contrast ${look.applyContrast.toFixed(2)} >= 4.5)`);
  assert(look.checkbox[0]>=22,'table checkbox is at least 22px');
  assert.deepEqual(look.pencil,[28,28],'owner pencil keeps its size');
  await row.getByRole('checkbox').check();
  const person=await row.locator('.service-assignment-edit').boundingBox();
  assert.deepEqual([Math.round(person.width),Math.round(person.height)],[32,30],'person link button keeps its size');
  await row.getByRole('button',{name:'서비스매칭 A 요양보호사 연결'}).click();
  const dialog=page.getByRole('dialog',{name:'서비스매칭 A 직원 검색'});
  const search=dialog.getByRole('searchbox',{name:'직원 검색'});
  await search.fill('19700101');
  await dialog.getByRole('button',{name:/기존 요양보호사/}).click();
  await dialog.getByLabel('기존 요양보호사 서비스 구분').selectOption('가족');
  await search.fill('추가 요양보호사');
  await dialog.getByRole('button',{name:/추가 요양보호사/}).click();
  await dialog.getByRole('button',{name:'반영',exact:true}).click();
  assert.equal(writes,0);
  await other.getByRole('checkbox').check();
  const apply=page.getByRole('button',{name:'선택·매칭 적용',exact:true});
  await apply.click();await page.getByRole('status').filter({hasText:'선택과 요양보호사 매칭을 적용'}).waitFor();
  assert.equal(writes,1);
  const saved=await call('work/service-month?month='+month);
  assert.deepEqual(saved.rows.find(person=>person.id===ids[0]).workers.map(item=>[item.workerId,item.serviceType]),[[workerId,'가족'],[secondId,'방문']]);
  await openScreen(page,'서비스 관리');
  const management=page.locator('.service-month-table');
  await management.getByRole('row').filter({hasText:'서비스매칭 A'}).waitFor();
  assert.equal(await management.getByRole('row').filter({hasText:'서비스매칭 B'}).count(),0);
  assert.equal(await management.getByRole('checkbox').count(),0);
  assert.equal(await management.getByRole('columnheader',{name:'요양보호사 · 서비스 구분'}).count(),0);
  await openScreen(page,'서비스 매칭');
  const monthInput=page.getByLabel('서비스 월');
  await monthInput.fill(alternate);
  await row.waitFor();
  assert.equal(await row.getByRole('checkbox').isChecked(),false);
  await monthInput.fill(month);
  await row.getByRole('button',{name:'서비스매칭 A 연결 관리'}).click();
  await dialog.getByLabel('기존 요양보호사 서비스 구분').selectOption('방문');
  await dialog.getByRole('button',{name:'반영',exact:true}).click();
  confirms=false;await monthInput.fill(alternate);assert.equal(await monthInput.inputValue(),month);confirms=true;
  await call('work/service-month?month='+month,'PUT',{version:saved.version,recipientIds:ids});
  await apply.click();await page.getByRole('alert').filter({hasText:'다른 사용자'}).waitFor();
  await row.getByRole('button',{name:'서비스매칭 A 연결 관리'}).click();
  assert.equal(await dialog.getByLabel('기존 요양보호사 서비스 구분').inputValue(),'방문');
  await dialog.getByRole('button',{name:'취소',exact:true}).click();
  await page.getByRole('button',{name:'새로고침',exact:true}).click();
  await row.getByRole('button',{name:'서비스매칭 A 연결 관리'}).click();
  assert.equal(await dialog.getByLabel('기존 요양보호사 서비스 구분').inputValue(),'가족');
  await dialog.getByRole('button',{name:'기존 요양보호사 연결 해제',exact:true}).click();
  await dialog.getByRole('button',{name:'추가 요양보호사 연결 해제',exact:true}).click();
  await dialog.getByRole('button',{name:'반영',exact:true}).click();
  await apply.click();await page.getByRole('status').filter({hasText:'선택과 요양보호사 매칭을 적용'}).waitFor();
  assert.deepEqual((await call('work/service-month?month='+month)).rows.find(person=>person.id===ids[0]).workers,[]);
  await openScreen(page,'서비스 관리');
  await page.getByText('이달 달력을 등록하거나 서비스 매칭에서 배정을 적용하세요.',{exact:false}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'table overflow must stay inside its scroller');
  // Start with the selected recipient, then continue the new worker's contract without retyping the name.
  await openScreen(page,'서비스 매칭');
  const quickName='간편등록'+viewport.width;
  await row.getByRole('checkbox').check();
  const selection=page.getByLabel('수급자 체크 필터');
  await selection.selectOption('unchecked');
  assert.equal(await row.count(),0);
  await page.getByRole('button',{name:'검색·필터 해제'}).press('Enter');
  assert.equal(await selection.inputValue(),'all');
  assert(await row.getByRole('checkbox').isChecked(),'filter reset preserves the unsaved selection');
  await row.locator('.service-assignment-edit').click();
  await search.fill(quickName);
  await dialog.getByText('요양보호사 간편 등록').click();
  await dialog.getByText('등록하고 선택').click();
  await dialog.getByLabel(quickName+' 서비스 구분').waitFor();
  await dialog.getByText('반영',{exact:true}).click();
  await apply.click();
  await page.getByRole('status').filter({hasText:'선택과 요양보호사 매칭을 적용'}).waitFor();
  const matched=await call('work/service-month?month='+month);
  assert.equal(matched.rows.find(r=>r.id===ids[0]).workers[0].workerName,quickName);
  await openScreen(page,'근로계약서');
  const panel=page.locator('.contract-split');
  await panel.locator('aside button').filter({hasText:quickName}).click();
  assert.equal(await panel.getByLabel('근로자 이름').inputValue(),quickName);
  assert.equal(await panel.getByText('주민번호',{exact:true}).count(),0);
  await panel.getByText('전체 입력',{exact:true}).click();
  await panel.getByText('주민번호',{exact:true}).waitFor();
  await panel.getByText('간편 입력',{exact:true}).click();
  await panel.getByRole('button',{name:'임시 저장',exact:true}).click();
  await panel.locator('article h2').filter({hasText:quickName}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await call('work/service-month?month='+month,'PUT',{version:matched.version,recipientIds:matched.rows.filter(r=>r.checked).map(r=>r.id),workerAssignments:[{recipientId:ids[0],workers:[]}]});
  assert.deepEqual(errors,[]);
  console.log(`PASS ${viewport.width}px: checkbox selection, search matching, matched-only service management, month isolation, conflicts and unlink`);
  await page.close();
 }
 // Use the isolated test database to give the drafts verified identities.
 const third=randomUUID();
 await call('recipients/bulk-drafts','POST',{rows:[{id:third,name:'자동배정 테스트'}]});
 const fixture=new DatabaseSync(dbPath);
 fixture.prepare("UPDATE recipients SET long_term_care_number=?,enabled=1,is_draft=0 WHERE id=?").run('L1234567890',ids[0]);
 fixture.prepare("UPDATE employment_contracts SET job_title='요양보호사',is_draft=0,contract_start_date=?,contract_end_date=? WHERE id=?").run(month+'-01',month+'-28',workerId);
 fixture.prepare("UPDATE recipients SET long_term_care_number='L1234567891',enabled=1,is_draft=0,service_start_date=?,service_end_date=? WHERE id=?").run(month+'-01',month+'-28',third);
 const conditions=[{recipientId:third,matchingStatus:'active',documentStatus:'confirmed',effectiveStartDate:month+'-01',effectiveEndDate:month+'-28',familyCare:false,serviceType:'방문요양'}];
 fixture.prepare("UPDATE employment_contracts SET enabled=1,is_draft=0,contract_start_date=?,contract_end_date=?,work_conditions=? WHERE id=?").run(month+'-01',month+'-28',JSON.stringify({conditions}),secondId);
 fixture.prepare("UPDATE employment_contracts SET contract_end_date=NULL WHERE id=?").run(secondId);
 fixture.close();
 const visit={number:'L1234567890',name:'서비스매칭 A',worker:'기존 요양보호사',service:'방문요양',minutes:60,kind:'자동전송',active:true,start:month+'-01 09:00:00',end:month+'-01 10:00:00'};
 const imported=await call('work/rfid-imports?month='+month,'PUT',{version:0,rows:[visit,{...visit,start:month+'-01 15:00:00',end:month+'-01 16:00:00'},{...visit,worker:'미확인',end:null},{...visit,number:'L1234567891',name:'자동배정 테스트',worker:'추가 요양보호사'},
   ...['02','03'].map(day=>({...visit,number:'L1234567891',name:'자동배정 테스트',start:month+'-'+day+' 09:00:00',end:month+'-'+day+' 10:00:00'}))]});
 assert.equal(imported.addedAssignments,1);
 for(const width of [1400,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(6000);
   await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
   await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/center-practice-ui.html');
   await openScreen(page,'서비스 매칭');
   const box=page.locator('.rfid-pairs');
   await box.locator('summary').first().click();
   await box.getByRole('button',{name:'전송 차이 1건'}).click();
   await box.locator('.rfid-pair').getByText(/시간 확인 1건/).waitFor();
   await box.getByRole('button',{name:'대체 후보 1건'}).click();
   await box.locator('.rfid-pair .pair-history summary').click();
   await box.locator('.pair-history p').filter({hasText:'RFID 자동 1회차'}).waitFor();
   await box.getByLabel('RFID 근무 필터').selectOption('자동 반영');
   await box.locator('.rfid-pair').filter({hasText:'자동배정 테스트'}).waitFor();
   const automatic=box.locator('.rfid-pair').filter({hasText:'자동배정 테스트'});
   await automatic.getByText('배정 근거와 처리 방법').click();
   await automatic.getByText(/RFID 자동 1회차에 연결/).waitFor();
   await box.locator('.assignment-history summary').click();
   await box.locator('.assignment-history p').filter({hasText:'RFID 자동 1회차'}).waitFor();
   await box.locator('.assignment-history summary').click();
   await box.getByRole('button',{name:'요양보호사별'}).click();
   await box.getByLabel('RFID 근무 필터').selectOption('하루 근무');
   await box.getByLabel('RFID 매칭 검색').fill('미확인');
   await box.getByText('확인 이유와 처리 방법').click();
   await box.getByText(/직원 이름과 계약 시작/).waitFor();
   // 계약 종료일이 빈 직원은 근로계약 기간 미등록 표시가 붙지만 조합은 그대로 나온다.
   await box.getByLabel('RFID 매칭 검색').fill('추가');
   await box.locator('.rfid-pair').getByText('근로계약 기간 미등록',{exact:true}).waitFor();
   await box.getByLabel('RFID 매칭 검색').fill('기존');
   await box.getByText('1일 · 2회 · 120분').click();
   assert.equal(await box.locator('.rfid-pair').count(),1);
   // 기초정보(계약기간·담당·연락처)가 비어 있어도 조합은 나타나고 표시만 붙는다.
   for(const label of ['계약기간 미등록','담당 미배정','연락처 없음'])await box.locator('.rfid-pair').getByText(label,{exact:true}).waitFor();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   if(width===1400){
     await box.locator('.rfid-pair select').selectOption('가족');
     await box.getByRole('button',{name:/RFID로 월별 배정 채우기/}).click();
     await page.getByRole('button',{name:'선택·매칭 적용',exact:true}).click();
     await page.getByRole('status').filter({hasText:'선택과 요양보호사 매칭을 적용'}).waitFor();
     const result=await call('work/service-month?month='+month);
     assert.equal(result.rows.find(row=>row.id===ids[0]).workers[0].workerId,workerId);
     assert.deepEqual(result.rows.find(row=>row.id===ids[0]).basics,['계약기간 미등록','담당 미배정','연락처 없음']);
     await page.getByRole('row').filter({hasText:'서비스매칭 A'}).getByText('담당 미배정',{exact:true}).waitFor();
   }else await box.getByText('가족 · 배정됨').waitFor();
   if(width===390){
     const roster=await call('work/service-month?month='+month);
     await call('work/service-month?month='+month,'PUT',{version:roster.version,
       recipientIds:roster.rows.filter(r=>r.checked).map(r=>r.id),workerAssignments:[{recipientId:third,workers:[]}]});
     await page.reload();
     await openScreen(page,'서비스 매칭');
     await box.locator('summary').first().click();
     await box.getByRole('button',{name:'직접 해제 1건'}).click();
     await box.getByText('직접 해제한 배정',{exact:true}).waitFor();
     await box.locator('.pair-history summary').click();
     assert.equal(await box.locator('.pair-history p').count(),2);
     await box.locator('.pair-history p').filter({hasText:'방문 → 미배정'}).waitFor();
   }
   await page.close();
   console.log('RFID matching PASS',width);
 }
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
