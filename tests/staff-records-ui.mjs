import assert from 'node:assert/strict';
import {guideShot} from './guide-shot.mjs';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
const {default:ExcelJS}=await import('exceljs');
// A 롱텀케어 "근무내역 조회" sheet for September 2026: weekdays 09:00–18:00, the 3rd from noon, the 4th off.
async function longtermSheet(name){
  const book=new ExcelJS.Workbook(),ws=book.addWorksheet('Page 1');
  const fixed=['NO','성명','생년월일','직종','의무사복','사복가산제외','근무형태','총계','합계','주간','야간','휴가','사유','일수','시간(시)','퇴직(시)','근무인정','근무동'];
  const days=Array.from({length:30},(_,i)=>i+1),labels=days.map(String);
  const cell=day=>{const weekday=new Date(Date.UTC(2026,8,day)).getUTCDay();return day===3?'1200\n1800':day===4?'':weekday===0||weekday===6?'':'0900\n1800';};
  ws.addRow([]);ws.addRow(['','','','대상년월','202609']);for(let i=0;i<3;i++)ws.addRow([...fixed,...labels]);
  ws.addRow(['1',name,'90-01-01','3.사회복지사','O','','전임','','','165시간0분','0시간0분','0시간0분','','','','','','',...days.map(cell)]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-staff-ui-'));
const auth=httpServer((req,res)=>{const token=req.headers.authorization?.split(' ')[1]??'a';res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:`google-${token}`,email:`${token}@example.com`,email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:`직원 ${token}`}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'records.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com,b@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',chunk=>{if(chunk.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});api.once('error',reject);});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const staffTargets=new Map();
 async function call(token,path,method='GET',body){if(path.startsWith('work/records/')&&!path.includes('?'))path+='?staffId='+encodeURIComponent(staffTargets.get(token));const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert(response.ok,JSON.stringify(value));return value;}
 async function verifyPrint(page,button,title,minimum,maximum){const before=await page.locator('iframe[title="근무기록 인쇄"]').count();await button.click();await page.waitForFunction(count=>document.querySelectorAll('iframe[title="근무기록 인쇄"]').length>count,before);const iframe=page.locator('iframe[title="근무기록 인쇄"]').last();const frame=await(await iframe.elementHandle()).contentFrame();await frame.getByText(title,{exact:false}).first().waitFor({state:'attached'});const paper=await browser.newPage();await paper.setContent(await frame.content());await paper.evaluate(()=>document.fonts.ready);const pdf=await paper.pdf({format:'A4',printBackground:true});const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;assert(pages>=minimum&&pages<=maximum,`Print ${title}: ${pages} pages`);await paper.close();return pages;}
 // The board's calendar: each day is a button named '9월 1일 화요일 · 09–18'.
 const day=(page,d)=>page.getByRole('button',{name:new RegExp(`^9월 ${d}일 .요일( ·|$)`)});
 const dayText=async(page,d)=>(await day(page,d).getAttribute('aria-label')).split(' · ')[1]??'';
 // The floating guide covers the board's bottom bar until it is closed (closing is remembered per user).
 const closeGuide=async page=>{const guide=page.getByRole('complementary',{name:'안내'});if(await guide.count())await guide.getByRole('button',{name:'닫기',exact:true}).click();};
 // On a phone the day panel is a modal sheet; close it to reach the rest of the screen.
 const closePanel=async page=>{if(page.viewportSize().width<768)await page.locator('aside.ds-panel').getByRole('button',{name:'닫기',exact:true}).click();};
 for(const [index,viewport]of[{width:1400,height:900},{width:390,height:844}].entries()){
  const token=index?'b':'a',page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept(dialog.type()==='prompt'?'근무시간 정정 사유':undefined));
  await page.addInitScript(()=>{window.print=()=>{};});
  await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:`export const getAuthHeaders=async()=>({Authorization:'Bearer ${token}'});export const authFailureEvent='test';`}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/staff-records-ui.html`);
  const context=await call(token,'work/context');const staff=context.assignees[index];staffTargets.set(token,staff.id);
  await page.getByLabel('기록 대상 직원',{exact:true}).selectOption(staff.id);await page.getByLabel('서류 성명',{exact:true}).fill(`테스트 직원 ${token}`);await page.getByLabel('기관명',{exact:true}).fill('테스트 기관');await page.getByRole('button',{name:'기본정보 저장',exact:true}).click();
  await page.locator('.work-operation-status.is-busy').getByText('처리 중',{exact:true}).waitFor();
  await page.locator('.work-operation-status.is-success').getByText('완료',{exact:true}).waitFor();
  await page.getByRole('button',{name:'출근부',exact:true}).waitFor();
  await call(token,'work/executions','POST',{requestId:randomUUID(),date:'2026-09-01',assigneeId:staff.id,period:'morning',content:'수급자 서류 확인',category:'operations',related:[]});
  const longText='오후 업무 내용을 확인하고 서류를 정리합니다. '.repeat(85);
  await call(token,'work/executions','POST',{requestId:randomUUID(),date:'2026-09-01',assigneeId:staff.id,period:'unknown',content:longText,category:'operations',related:[]});
  if(index===0){
    await page.getByRole('button',{name:'출근부',exact:true}).click();
    await page.getByLabel('작성 월',{exact:true}).fill('2026-09');await day(page,1).waitFor();await closeGuide(page);
    await page.getByLabel('롱텀케어 근무내역 불러오기',{exact:true}).setInputFiles({name:'근무내역 조회_202609.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await longtermSheet(`테스트 직원 ${token}`)});
    await page.getByText('롱텀케어 근무내역으로 저장했습니다. 출근 21일 165시간, 연차 0일. 롱텀케어 근무시간 합계와 같습니다.',{exact:true}).waitFor();await guideShot(page,null,'worklog/done',[page.locator('label,div').filter({hasText:/^작성 대상 직원/}).locator('select')]);
    assert.deepEqual([await dayText(page,3),await dayText(page,4)],['12–18','휴무']);
    {const row=(await call(token,'work/records/attendance/2026-09')).document.payload.rows[2];assert.deepEqual([row.start,row.hours],['12:00',5]);}
    await page.getByRole('button',{name:'근거로 빈 날짜 채우기',exact:true}).click();await page.getByText('빈 날짜를 근거로 채우고 저장했습니다.',{exact:false}).waitFor();assert.equal(await dayText(page,1),'09–18');assert.equal(await dayText(page,5),'휴무');await page.getByRole('button',{name:'이달 확정',exact:true}).click();await page.getByText('이달 기록을 확정했습니다.',{exact:true}).waitFor();
  }else{
    await page.getByRole('button',{name:'상근 근로자 등록',exact:true}).click();
    await page.getByRole('button',{name:'상근 근로자 정보 추가',exact:true}).click();
    await page.getByLabel('입사일',{exact:true}).fill('2024-09-01');
    await page.getByRole('button',{name:'직함 변경 추가',exact:true}).click();
    await page.getByLabel('발령일',{exact:true}).last().fill('2026-09-02');
    await page.getByRole('button',{name:'기본정보 저장',exact:true}).click();
    await page.getByRole('button',{name:'출근부',exact:true}).click();
    await page.getByLabel('작성 월',{exact:true}).fill('2026-09');
    await day(page,1).waitFor();await closeGuide(page);
    await page.getByRole('button',{name:'사무원',exact:true}).click();
    assert.equal(await dayText(page,2),'');assert.notEqual(await dayText(page,1),'');
    await page.getByRole('button',{name:'사회복지사',exact:true}).click();
    assert.equal(await dayText(page,1),'');assert.notEqual(await dayText(page,2),'');
    await page.getByRole('button',{name:'전체 근태',exact:true}).click();
    await page.getByRole('button',{name:'근거로 빈 날짜 채우기',exact:true}).click();await page.getByText('빈 날짜를 근거로 채우고 저장했습니다.',{exact:false}).waitFor();
    await page.getByRole('button',{name:'이달 확정',exact:true}).click();await page.getByText('이달 기록을 확정했습니다.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'업무수행일지',exact:true}).click();
    await page.getByLabel('오전 업무',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('오전 업무',{exact:true}).inputValue(),'수급자 서류 확인');
    await page.getByRole('button',{name:'출근부',exact:true}).click();
    assert.equal(await dayText(page,1),'09–18');
    assert.equal(await dayText(page,5),'휴무');
  }
  await page.getByRole('button',{name:'서식 미리보기',exact:true}).click();await page.locator('dialog.staff-preview-modal').getByText('출근부',{exact:false}).first().waitFor();await page.keyboard.press('Escape');await page.locator('dialog.staff-preview-modal').waitFor({state:'detached'});
  assert.equal(await verifyPrint(page,page.getByRole('button',{name:'인쇄',exact:true}),'출근부',1,1),1);
  await page.getByLabel('롱텀 제출',{exact:true}).click();await page.getByText('롱텀 제출을 기록했습니다.',{exact:true}).waitFor();assert.ok((await call(token,'work/records/attendance/2026-09')).document.payload.submittedAt);
  // Reopen, then set the 1st to 09:00–17:00 (7h) through the day panel.
  await page.getByRole('button',{name:'수정 사유 남기고 다시 열기',exact:true}).click();await page.getByText('수정 사유를 남기고 다시 열었습니다.',{exact:true}).waitFor();assert.equal(await page.getByLabel('롱텀 제출',{exact:true}).isChecked(),false);
  await day(page,1).click();await page.getByLabel('직접 입력 출근',{exact:true}).fill('09:00');await page.getByLabel('직접 입력 퇴근',{exact:true}).fill('17:00');await page.getByRole('button',{name:'직접 입력',exact:true}).click();await closePanel(page);assert.equal(await dayText(page,1),'09–17');await page.getByRole('button',{name:'근거로 빈 날짜 채우기',exact:true}).click();await page.getByText('빈 날짜를 근거로 채우고 저장했습니다.',{exact:false}).waitFor();assert.equal(await dayText(page,1),'09–17');await page.getByRole('button',{name:'이달 확정',exact:true}).click();await page.getByText('이달 기록을 확정했습니다.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'업무수행일지',exact:true}).click();await page.getByLabel('오전 업무',{exact:true}).waitFor();
  if(index===0){
    const talk={kind:'talk-journal',worker:`테스트 직원 ${token}`,month:'2026-09',days:[{date:'2026-09-02',morning:['RFID 확인','급여대장 산출작업'],afternoon:['본인부담금 명세서 작성'],other:['확인 필요: 라운딩']}]};
    await page.getByLabel('카톡 초안 불러오기',{exact:true}).setInputFiles({name:'journal-2026-09.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(talk))});
    await page.getByText('카톡 초안으로 1일을 채우고 저장했습니다.',{exact:false}).waitFor();
    // The whole row opens that day, not only the date button.
    await page.locator('tr.staff-journal-row',{hasText:'2일 ('}).first().locator('td').nth(2).click();
    assert.equal(await page.getByLabel('오전 업무',{exact:true}).inputValue(),'RFID 확인, 급여대장 산출작업');
    await page.getByRole('button',{name:'업무수행일지 사용법',exact:true}).click();
    await page.getByRole('dialog',{name:'업무수행일지 사용법'}).getByText('카톡 초안 불러오기',{exact:true}).waitFor();
    await page.getByRole('button',{name:'사용법 닫기',exact:true}).click();
    await page.getByRole('dialog',{name:'업무수행일지 사용법'}).waitFor({state:'detached'});
    await page.locator('tr.staff-journal-row',{hasText:'1일 ('}).first().locator('td').nth(1).click();
  }assert.equal(await page.getByLabel('오전 업무',{exact:true}).inputValue(),'수급자 서류 확인');
  await page.getByLabel('오후 업무',{exact:true}).fill(longText);await page.getByLabel('시간대 미확인 업무',{exact:true}).fill('');await page.getByRole('button',{name:'검토하고 일지 확정',exact:true}).click();await page.getByText('이달 기록을 확정했습니다.',{exact:true}).waitFor();
  const journalPages=await verifyPrint(page,page.getByRole('button',{name:'선택일 인쇄',exact:true}),'업 무 일 지',2,8);
  await page.getByRole('button',{name:'연차대장',exact:true}).click();await page.getByText('연차 일수 직접 등록',{exact:true}).waitFor();
  if(!await page.getByLabel('부여 일수',{exact:true}).isVisible())await page.getByText('연차 일수 직접 등록',{exact:true}).click();await page.getByLabel('부여 일수',{exact:true}).fill(String(15+index));await page.getByLabel('기존 사용분',{exact:true}).fill('2');await page.getByRole('button',{name:'일수 저장',exact:true}).click();await page.getByText('연차 일수를 저장했습니다.',{exact:true}).waitFor();
  await page.locator('.staff-metrics strong').getByText(String(15+index)+'일',{exact:true}).first().waitFor();
  if(!await page.getByLabel('부여 일수',{exact:true}).isVisible())await page.getByText('연차 일수 직접 등록',{exact:true}).click();
  await page.getByLabel('부여 일수',{exact:true}).fill('99');
  await page.getByLabel('휴가 사유',{exact:true}).fill('버릴 입력');
  await page.getByRole('button',{name:'다시 불러오기',exact:true}).click();
  await page.getByText('연차대장을 다시 불러왔습니다.',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('부여 일수',{exact:true}).inputValue(),String(15+index));
  assert.equal(await page.getByLabel('휴가 사유',{exact:true}).inputValue(),'');
  await page.getByLabel('연차 날짜',{exact:true}).fill('2026-09-10');await page.getByLabel('휴가 사유',{exact:true}).fill('개인사유');await page.getByLabel('업무 대행자',{exact:true}).fill('대행 직원');await page.getByRole('button',{name:'계획 확정',exact:true}).click();await page.getByRole('button',{name:'사용 완료',exact:true}).click();await page.getByText('연차 계획을 저장했습니다.',{exact:true}).waitFor();
  await verifyPrint(page,page.getByRole('button',{name:'확정 서류 인쇄',exact:true}),'연 차 사 용 계 획 서',1,1);
  await page.getByLabel('서명본 첨부',{exact:false}).setInputFiles({name:'signed.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')});
  await page.getByText('서명본을 저장했습니다.',{exact:true}).waitFor();
  const [signedDownload]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/서명본 다운로드/}).click()]);
  assert.equal(signedDownload.suggestedFilename(),'signed.pdf');
  const [formDownload]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'계획서 파일 다운로드',exact:true}).click()]);
  assert.match(formDownload.suggestedFilename(),/연차사용계획서\.html$/);
  await page.getByRole('button',{name:'출근부',exact:true}).click();
  await page.getByRole('button',{name:'수정 사유 남기고 다시 열기',exact:true}).click();
  await page.getByText('수정 사유를 남기고 다시 열었습니다.',{exact:true}).waitFor();
  if(index){for(const d of [10,11]){await day(page,d).click();await page.getByRole('button',{name:'연차',exact:true}).click();await closePanel(page);}}
  else{await day(page,10).click();await day(page,11).click({modifiers:['Shift']});await page.getByRole('dialog',{name:'2일 선택'}).waitFor();await page.getByRole('button',{name:'연차',exact:true}).click();}assert.deepEqual([await dayText(page,10),await dayText(page,11)],['연차','연차']);
  await page.getByRole('button',{name:'이달 확정',exact:true}).click();await page.getByText('이달 기록을 확정했습니다.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'연차대장',exact:true}).click();
  await verifyPrint(page,page.getByRole('button',{name:'연차대장 인쇄',exact:true}),'연차대장',1,1);
  const ledger=await call(token,'work/records/leave/2026');assert.equal(ledger.totals.used,4);assert.equal(ledger.totals.remaining,11+index);assert.equal(ledger.attendanceUses.length,2);
  await page.getByRole('button',{name:/2026-09-11.*사용계획서 작성·확인/}).click();assert.equal(await page.getByLabel('연차 날짜',{exact:true}).inputValue(),'2026-09-11');
  const document=await call(token,'work/records/attendance/2026-09');assert.equal(document.document.payload.rows[0].hours,7);assert.equal(document.sourceChanged,false);
  const another=context.assignees[2];
  await page.getByLabel('기록 대상 직원',{exact:true}).selectOption(another.id);
  await page.getByRole('button',{name:'기본정보 저장',exact:true}).or(page.locator('.staff-metrics')).first().waitFor();
  if(await page.getByRole('button',{name:'기본정보 저장',exact:true}).isVisible()){
    await page.getByRole('button',{name:'기본정보 저장',exact:true}).click();
    await page.locator('.staff-metrics').waitFor();
  }
  await page.getByRole('button',{name:'연차대장',exact:true}).click();
  assert.equal((await call(token,'work/records/leave/2026?staffId='+another.id)).totals.granted,0);
  await page.getByLabel('기록 대상 직원',{exact:true}).selectOption(staff.id);
  await page.getByRole('button',{name:'연차대장',exact:true}).click();await page.locator('.staff-metrics strong').first().waitFor();
  assert.equal(await page.locator('.staff-metrics strong').first().textContent(),String(15+index)+'일');
  if(index){await page.getByLabel('기록 대상 직원',{exact:true}).selectOption(context.assignees[0].id);await page.getByRole('button',{name:'연차대장',exact:true}).click();await page.locator('.staff-metrics strong').first().waitFor();assert.equal(await page.locator('.staff-metrics strong').first().textContent(),'15일');}
  assert.deepEqual(errors,[]);console.log(`PASS ${viewport.width}px: profile, attendance/reopen, journal, leave; A4 attendance=1, journal=${journalPages}, leave form=1, ledger=1`);await page.close();
 }
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
