// 급여 화면 UI 시나리오: 임시 SQLite + 인증 모의 + Vite + Playwright. 가명 합성 자료만 쓴다.
// 서버·브라우저는 한 번 띄우고 시나리오마다 새 페이지를 연다. 다음 작업은 scenarios 배열에 함수를 더한다.
import assert from 'node:assert/strict';
import {guideShot} from './guide-shot.mjs';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import JSZip from 'jszip';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
import {workerKeyOf} from '../src/lib/payroll.ts';
import ExcelJS from 'exceljs';
import {JAN,OCT,FIX,ledger,janRows,octRows,fixRows,endRow} from './payroll-history-fixture.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');

const dir=await mkdtemp(join(tmpdir(),'miso-payroll-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();assert(r.ok,`${method} ${path}: ${JSON.stringify(d)}`);return d;}

// ---- 공용 준비 ----
const term=(id,wageType,wageAmount,extra={})=>({id,wageType,wageAmount,nonTaxableMealAllowance:0,nonTaxableVehicleAllowance:0,otherNonTaxablePay:0,...extra});
function contract(extra){
  return {workerPhone:'010-0000-0000',residentRegistrationNumber:'700101-1000000',primaryBank:'가명은행',bankAccountNumber:'000-000',workerAddress:'가명시',
    jobTitle:'요양보호사',employmentType:'시간제',workplaceType:'recipient_home',workplace:'수급자 자택',recipientAssignments:[],
    contractStartDate:'2026-01-01',contractEndDate:'2026-12-31',workDays:'월~금',workStartTime:'09:00',workEndTime:'12:00',breakMinutes:0,
    paymentDate:'다음 달 25일',insuranceStatus:'가입',insuranceSnapshots:[],isDraft:false,enabled:true,...extra};
}
const hourRow=extra=>({id:crypto.randomUUID(),workerKey:'',workerName:'',birth:'',contractId:'',recipientId:'',recipientName:'',care:'방문',fixed:false,
  hours:null,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms:null,...extra});
async function openMonth(page,month){
  await openScreen(page,'급여대장');
  const input=page.getByLabel('귀속월',{exact:true});await input.waitFor();
  await input.fill(month);
  await page.getByRole('table',{name:`${month} 근무시간`}).waitFor();
}

// 지난 급여 가져오기용 급여대장 모음(가명): 1월은 원본 '계' 행 지급총액을 일부러 다르게, 10월은 원본과 같게, 11월은 작성 중. 10월 착오분 1건.
async function historyWorkbook(){
  const w=new ExcelJS.Workbook();
  ledger(w,'2026년 1월',JAN,janRows.map(r=>r.values['번호']==='계'?{values:{...r.values,'지급총액':1550000}}:r));
  ledger(w,'2026년 10월',OCT,octRows);
  ledger(w,'2026년 11월',OCT,[octRows[0],endRow(670000,605280)]);
  const t=w.addWorksheet('갑근세');
  for(let d=1;d<=11;d++)t.getCell(5,d+2).value=d;
  t.getRow(7).values=[770,775,1000,500,0,0,0,0,0,0,0,0,0];
  t.getRow(8).values=[775,780,1100,550,0,0,0,0,0,0,0,0,0];
  t.getRow(9).values=['10,000천원 초과'];
  ledger(w,'2026년 급여 착오분',FIX,fixRows.map(r=>({...r,values:{...r.values,'번호':r.values['번호'].replace('4월','10월')}}))).getCell('A7').value='귀속';
  return Buffer.from(await w.xlsx.writeBuffer());
}
const seoulMonth=(delta=0)=>{const [y,m]=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).format(new Date()).split('-').map(Number);
  const d=new Date(Date.UTC(y,m-1+delta,1));return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;};

const scenarios=[
 async function ticketRoundTrip({page}){
  for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  await openScreen(page,'개발 티켓');
  const ticket=page.locator('#QA-14');
  await ticket.locator('summary').click();
  await ticket.getByText('급여대장 열기').click();
  await page.getByRole('button',{name:'1 근무시간',exact:true}).waitFor();
  await page.getByText('← QA-14 돌아가기').click();
  await ticket.locator('details[open]').waitFor();
  await openScreen(page,'급여대장');
  await page.getByRole('button',{name:'1 근무시간',exact:true}).waitFor();
  assert.equal(await page.locator('.ticket-return').count(),0);
  }
 },
 async function monthOverview({page}){
  const month='2025-03';
  await call('work/rfid-imports?month='+month,'PUT',{version:0,rows:[{
    number:'L1234567890',name:'가명대상',worker:'가명직원',service:'방문요양',kind:'자동전송',
    start:month+'-02 08:00:00',end:month+'-02 09:00:00',minutes:60,active:true
  }]});
  await call('work/payroll?month='+month,'PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:workerKeyOf('타직원','1970-01-01'),workerName:'타직원',birth:'1970-01-01',recipientName:'가명대상',hours:1})
  ]});
  await openScreen(page,'서비스 관리');
  await page.getByRole('button',{name:'2025년',exact:true}).click();
  await page.getByRole('button',{name:'3월',exact:true}).click();
  const overview=page.getByRole('region',{name:'월별 업무 현황'});
  const select=label=>overview.getByRole('button',{name:label}).click({timeout:8000});
  await select(/월별 배정 미연결.*1건/);
  await page.getByLabel('RFID 근무 필터').waitFor({timeout:8000});
  assert.equal(await page.getByLabel('RFID 근무 필터').inputValue(),'배정 미연결');
  await openScreen(page,'서비스 관리');
  await select(/전체 확인 필요.*1건/);
  await page.getByLabel('점검 항목').waitFor({timeout:8000});
  assert.equal(await page.getByLabel('점검 항목').inputValue(),'확인 필요');
  await openScreen(page,'서비스 관리');
  await select(/저장 급여대장 미반영.*1건/);
  await page.getByRole('button',{name:'저장 대장 미반영',pressed:true}).waitFor({timeout:8000});
  assert.equal(await page.getByLabel('귀속월',{exact:true}).inputValue(),month);
 },

 async function guidedPayroll({page}){
  const month='2025-03';
  let payroll=null;
  await page.route('**/api/work/service-month?month=2025-03',async route=>{
    const response=await route.fetch();
    const data=await response.json();
    data.rows=[{id:'demo',name:'가명대상',enabled:true,checked:false,workers:[],rounding:{status:'',date:'',assigneeId:'',version:0},serviceStartDate:'',serviceEndDate:'',operationalName:''}];
    data.rows[0].schedule=[{date:month+'-02',kind:'방문',worker:'가명직원',start:'08:00',end:'09:00'}];
    await route.fulfill({response,json:data});
  });
  await page.route('**/api/work/month-overview?month=2025-03',route=>route.fulfill({json:{
    version:1,through:month+'-31T23:59',provided:1,missing:0,open:0,manual:0,unlinked:0,payroll
  }}));
  for(const [action,step] of [['근무시간 확인','1 근무시간'],['청구 자료 확인','4 누락 점검']]){
    await openScreen(page,'서비스 관리');
    await page.getByRole('button',{name:'2025년',exact:true}).click();
    await page.getByRole('button',{name:'3월',exact:true}).click();
    await page.locator('.month-flow button').filter({hasText:action}).click({timeout:8000});
    await page.getByRole('button',{name:step,exact:true}).waitFor();
    assert.equal(await page.getByLabel('귀속월',{exact:true}).inputValue(),month);
    await page.getByText(payroll===null?'RFID 실적 조회':'월별 청구 자료 등록',{exact:true}).first().waitFor({timeout:8000});
    payroll=0;
  }
 },
 async function auditImport({page}){
  await openMonth(page,'2026-08');
  const tab=page.getByRole('button',{name:'4 누락 점검'});
  await tab.click();
  await page.getByText('월별 청구 자료 등록').click();await guideShot(page,null,'claim/before');
  const downloading=page.waitForEvent('download');
  await page.getByText('청구 대조 양식 다운로드').click();
  const book=new ExcelJS.Workbook();
  await book.xlsx.readFile(await (await downloading).path());
  book.worksheets[0].addRow(['L1234567890','가명수급','가명근로','2026-08-01',1,60]);
  await page.getByLabel('청구 엑셀 선택').setInputFiles({name:'audit.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await book.xlsx.writeBuffer()});
  await page.getByRole('button',{name:'청구 자료 등록',exact:true}).click();
  await page.getByText(/청구 v1/).waitFor();await guideShot(page,null,'claim/done');
  await page.getByRole('button',{name:'1 근무시간',exact:true}).click();
  await tab.click();
  await page.getByText('가명근로',{exact:true}).waitFor();
  const comparison=page.locator('.payment-comparison');
  await comparison.locator('summary').click();
  let original;
  for(const label of ['청구자료','지급자료']){
    const file=new ExcelJS.Workbook();
    const sheet=file.addWorksheet('자료');
    file.addWorksheet('빈 시트');
    const invalid=file.addWorksheet('오류 자료');
    invalid.addRow(['청구번호','제공월',label==='청구자료'?'청구액':'지급액']);
    invalid.addRow([null,'202607','private-invalid']);
    invalid.addRow(['private-number','잘못된 날짜',0]);
    sheet.addRow(['원본 비교 테스트']);
    sheet.addRow(['청구번호','제공월',label==='청구자료'?'청구액':'지급금액(원)']);
    sheet.addRow(['private-key-1','202608',label==='청구자료'?1000000000:999999900]);
    sheet.addRow([label,'202608',0]);
    sheet.addRow(['private-split','202608',label==='청구자료'?500:200]);
    if(label==='지급자료')sheet.addRow(['private-split','202608',300]);
    const upload={name:label+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await file.xlsx.writeBuffer()};
    if(!original)original=upload;
    await comparison.getByLabel(label+' 원본 엑셀').setInputFiles(upload);
    const group=comparison.getByRole('group',{name:label});
    await group.getByLabel('열 제목 행').waitFor();
    assert.equal(await group.getByLabel('열 제목 행').inputValue(),'2');
    for(const [i,field] of ['대조 번호','귀속월','금액'].entries()){
      const select=comparison.getByLabel(label+' '+field+' 열');
      assert.equal(await select.inputValue(),String(i+1));
      assert.match(await select.locator('option:checked').innerText(),/추천/);
    }
  }
  await comparison.getByRole('button',{name:'금액 비교'}).click();
  await comparison.getByText('-100원',{exact:true}).waitFor({timeout:5000});await guideShot(page,comparison,'compare/result');
  assert.equal(await comparison.locator('tbody tr').count(),3);
  assert(!(await comparison.innerText()).includes('private-key'));
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await comparison.getByText('중복 1 · 청구 1행 · 지급 2행').click();
  await comparison.getByText('6행 · 300원').waitFor();
  await comparison.getByText(/중복 번호 제외 · 청구 합계 1,000,000,000원/).waitFor();
  assert(!(await comparison.innerText()).includes('private-split'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  const rowSearch=comparison.getByLabel('원본 행 번호');
  const resultFilter=comparison.getByLabel('비교 결과',{exact:true});
  await resultFilter.selectOption('금액 차이');
  assert.equal(await comparison.locator('tbody tr').count(),1);
  await rowSearch.fill('4');
  await comparison.getByText(/선택한 조건에 맞는 결과가 없습니다/).waitFor();
  const exportResults=comparison.getByRole('button',{name:/검색 결과 엑셀 다운로드/});
  assert(await exportResults.isDisabled());
  await resultFilter.selectOption('확인 필요');
  assert.equal(await comparison.locator('tbody tr').count(),2);
  await comparison.getByLabel('원본 파일',{exact:true}).selectOption('지급');
  assert.equal(await comparison.locator('tbody tr').count(),1);
  await comparison.locator('tbody th').filter({hasText:'지급자료에만 있음'}).waitFor();
  await rowSearch.fill('6');
  await comparison.getByText('6행 · 300원').waitFor();
  await comparison.getByText(/중복 번호 제외 · 청구 합계 1,000,000,000원/).waitFor();
  const [review]=await Promise.all([page.waitForEvent('download'),exportResults.click()]);
  assert.equal(review.suggestedFilename(),'2026-08-청구지급-검토.xlsx');
  const reviewBook=new ExcelJS.Workbook();
  await reviewBook.xlsx.readFile(await review.path());
  assert.deepEqual(reviewBook.worksheets.map(s=>s.name),['검토 범위','중복 번호']);
  assert.equal(reviewBook.worksheets[1].rowCount,4);
  assert.equal(reviewBook.worksheets[1].getCell('D4').value,300);
  assert(!JSON.stringify(reviewBook.worksheets.map(s=>s.getSheetValues())).includes('private-'));
  await comparison.getByText('검색·필터 초기화').click();
  assert.equal(await comparison.locator('tbody tr').count(),3);
  const paymentSheet=comparison.getByLabel('지급자료 시트',{exact:true});
  const claimSheet=comparison.getByLabel('청구자료 시트',{exact:true});
  await claimSheet.selectOption('2');
  await paymentSheet.selectOption('2');
  await comparison.getByRole('button',{name:'금액 비교'}).click();
  const problems=comparison.getByRole('region',{name:'원본 오류 목록'});
  await problems.getByRole('alert').filter({hasText:'청구자료 4건 · 지급자료 4건'}).waitFor();
  assert.deepEqual(await problems.locator('li b').allTextContents(),['A2','B2','C2','B3','A2','B2','C2','B3']);
  assert(!(await problems.innerText()).includes('private-'));
  assert.equal(await exportResults.count(),0);
  const [issueFile]=await Promise.all([page.waitForEvent('download'),problems.getByRole('button',{name:/셀 오류 엑셀 다운로드 · 8건/}).click()]);
  assert.equal(issueFile.suggestedFilename(),'2026-08-청구지급-셀오류.xlsx');
  const issueBook=new ExcelJS.Workbook();
  await issueBook.xlsx.readFile(await issueFile.path());
  const issueSheet=issueBook.worksheets[0];
  assert.equal(issueSheet.rowCount,9);
  assert.equal(issueSheet.getCell('B9').value,'지급자료');
  assert.equal(issueSheet.getCell('C9').value,'B3');
  assert.equal(issueSheet.getCell('D9').value,'귀속월');
  assert(!JSON.stringify(issueSheet.getSheetValues()).includes('private-'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await claimSheet.selectOption('0');
  assert.equal(await problems.count(),0);
  await paymentSheet.selectOption('1');
  await comparison.getByRole('alert').filter({hasText:'빈 시트'}).waitFor();
  assert.equal(await comparison.locator('table').count(),0);
  await paymentSheet.selectOption('0');
  assert.equal(await comparison.getByLabel('지급자료 금액 열').inputValue(),'3');
  await comparison.getByLabel('지급자료 금액 열').selectOption('2');
  assert.equal(await comparison.locator('table').count(),0);
  await comparison.getByRole('button',{name:'금액 비교'}).click();
  await comparison.getByRole('alert').filter({hasText:'다르게'}).waitFor();
  await comparison.getByLabel('지급자료 원본 엑셀').setInputFiles(original);
  await comparison.getByRole('button',{name:'금액 비교'}).click();
  await comparison.getByRole('alert').filter({hasText:'같은 파일'}).waitFor();
  await comparison.getByText('파일과 결과 지우기').click();
  assert(await comparison.getByRole('button',{name:'금액 비교'}).isDisabled());
  assert.equal((await call('work/payroll-audit?month=2026-08')).version,1);
 },

 // 1: 근로계약 2건(방문 1 — 수급자 2명, 월급 1)과 서비스 대상 매칭으로 행 자동 준비, 시간 입력·엔터 이동·저장·지난달 비교.
 async function hoursFirstOpen({page}){
  const [ra,rb]=['pay-r-a','pay-r-b'];
  await call('recipients/bulk-drafts','POST',{rows:[{id:ra,name:'가명수급 가'},{id:rb,name:'가명수급 나'}]});
  await call('employment-contracts','POST',contract({id:'pay-c-visit',workerName:'가명보호',workerBirthDate:'1970-01-01',recipientAssignments:[ra,rb],contractTerms:[term('pay-t-visit','시급',13000)]}));
  await call('employment-contracts','POST',contract({id:'pay-c-month',workerName:'나명상근',workerBirthDate:'1980-02-02',residentRegistrationNumber:'800202-2000000',
    workplaceType:'office',workplace:'기관',employmentType:'상근',contractTerms:[term('pay-t-month','월급',2156880,{nonTaxableMealAllowance:200000})]}));
  await call('work/service-month?month=2026-11','PUT',{version:0,recipientIds:[ra,rb],workerAssignments:[
    {recipientId:ra,workers:[{workerId:'pay-c-visit',serviceType:'방문'}]},{recipientId:rb,workers:[{workerId:'pay-c-visit',serviceType:'방문'}]}]});
  const key=workerKeyOf('가명보호','1970-01-01');
  await call('work/payroll?month=2026-10','PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:ra,recipientName:'가명수급 가',hours:40}),
    hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:rb,recipientName:'가명수급 나',hours:30})]});

  const fixture=new DatabaseSync(join(dir,'test.sqlite'));
  fixture.prepare("UPDATE recipients SET long_term_care_number=?,is_draft=0 WHERE id=?").run('L1234567891',ra);
  fixture.close();
  const source={rfidVersion:1,through:'',records:[{name:'가명수급 가',number:'L1234567891',worker:'가명보호',date:'2026-11-01',care:'방문',service:'방문요양',minutes:90,flag:''}]};
  await page.route('**/api/work/payroll-audit?month=2026-11&hours=1',route=>route.fulfill({json:source}));
  await openMonth(page,'2026-11');
  const table=page.getByRole('table',{name:'2026-11 근무시간'});
  // 서버 기본 자료(예시 계약)도 행이 될 수 있어 이 시나리오의 근로자만 센다.
  const rowsOf=name=>table.locator('tbody tr[data-row]').filter({hasText:name});
  assert.equal(await rowsOf('가명보호').count(),2,'두 수급자의 방문 행이 자동으로 준비된다');
  assert.equal(await rowsOf('나명상근').count(),1,'월급 계약은 한 행');
  await table.locator('tbody tr[data-row]').filter({hasText:'나명상근'}).filter({hasText:'월급'}).waitFor();
  await page.getByText('지급일 2026-12-25').waitFor();
  await page.getByText('상태 작성 중').waitFor();
  assert.equal(await page.getByRole('button',{name:'저장',exact:true}).isEnabled(),true,'처음 준비한 행은 저장할 수 있다');
  await page.getByText('간이세액표가 비어 있습니다 — 연도 설정에서 채워 주세요').waitFor();
  // 서버 예시 계약(오하늘)은 다른 이유로 확인 필요일 수 있어, 세는 이유에 간이세액표가 없는지만 본다.
  const headerIssue=page.getByText(/^확인 필요 \d+명$/);
  if(await headerIssue.count())assert.doesNotMatch(await headerIssue.getAttribute('title'),/간이세액표/,'간이세액표가 비어 있는 동안 그 문제는 확인 필요로 세지 않는다');
  const first=table.getByLabel('가명보호 가명수급 가 근무시간',{exact:true});
  const second=table.getByLabel('가명보호 가명수급 나 근무시간',{exact:true});
  assert.equal(await first.getAttribute('step'),'0.5');
  const panel=page.locator('.payroll-rfid');
  await panel.locator('summary').first().click();
  await panel.getByText('RFID 실적 조회').click();
  await panel.getByText('빈칸만 선택').click({timeout:5000});
  source.rfidVersion=2;
  await panel.getByText('초안에 반영 (1행)').click();
  await panel.getByText(/실적이 바뀌어/).waitFor({timeout:5000});
  assert.equal(await first.inputValue(),'');
  await panel.getByText('빈칸만 선택').click();
  await panel.getByText('초안에 반영 (1행)').click();
  await panel.getByText(/초안에 반영했습니다/).waitFor();
  assert.equal(await first.inputValue(),'1.5');
  assert.equal((await call('work/payroll?month=2026-11')).version,0);
  await first.fill('54');
  await panel.getByLabel('RFID 초안 필터').selectOption('기존 값 차이');
  await panel.locator('.rfid-hour-option').waitFor();
  assert.equal(await panel.getByRole('checkbox').isChecked(),false);
  await panel.locator('summary').first().click();
  await first.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'가명보호 가명수급 나 근무시간','엔터로 다음 행 근무시간 칸');
  await second.fill('30');
  await page.getByText('지난달과 차이 큰 행 1',{exact:true}).waitFor();
  await page.getByText('입력 2 / 2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'저장',exact:true}).click();
  await page.getByText('저장했습니다.').waitFor();
  const saved=await call('work/payroll?month=2026-11');
  assert.equal(saved.rows.filter(r=>['가명보호','나명상근'].includes(r.workerName)).length,3);
  assert.equal(saved.rows.find(r=>r.recipientId===ra).hours,54);
  assert.equal(saved.rows.find(r=>r.recipientId===ra).visits,1);
  assert.equal(saved.rows.find(r=>r.recipientId===ra).terms.wage,13000);
  assert.equal(saved.rows.find(r=>r.workerName==='나명상근').terms.wage,2156880);
  await page.reload();
  await openMonth(page,'2026-11');
  assert.equal(await page.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).inputValue(),'54','새로 고침 후 54 유지');
  assert.equal(await page.getByRole('button',{name:'저장',exact:true}).isDisabled(),true,'다시 열어도 바뀐 것이 없으면 저장할 것이 없다');
 },
 // 2: 계약이 연결되지 않은 행은 "확인 필요만"으로 모이고, 연결 수정 창에서 계약을 고르면 계약 값이 채워진다.
 async function linkFix({page}){
  await call('recipients/bulk-drafts','POST',{rows:[{id:'pay-r-c',name:'가명수급 다'}]});
  await call('employment-contracts','POST',{id:'pay-c-draft',workerName:'다명초안',workerBirthDate:'1990-03-03',isDraft:true,jobTitle:'요양보호사'});
  await call('work/service-month?month=2026-09','PUT',{version:0,recipientIds:['pay-r-c'],workerAssignments:[
    {recipientId:'pay-r-c',workers:[{workerId:'pay-c-draft',serviceType:'방문'}]}]});
  await openMonth(page,'2026-09');
  await page.getByLabel('확인 필요만',{exact:true}).check();
  const table=page.getByRole('table',{name:'2026-09 근무시간'});
  const row=table.locator('tbody tr[data-row]').filter({hasText:'다명초안'});
  await row.getByRole('button',{name:'근로계약 연결 필요',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:/다명초안 · 가명수급 다 연결/});await dialog.waitFor();
  await dialog.getByLabel('근로계약',{exact:true}).selectOption('pay-c-visit');
  await dialog.getByText('계약 시급 13,000원을 씁니다.').waitFor();
  await dialog.getByRole('button',{name:'적용',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.equal(await table.locator('tbody tr[data-row]').filter({hasText:'가명수급 다'}).count(),0,'고친 행은 확인 필요 목록에서 빠진다');
  await page.getByLabel('확인 필요만',{exact:true}).uncheck();
  const fixed=table.locator('tbody tr[data-row]').filter({hasText:'가명수급 다'});
  assert.match(await fixed.innerText(),/가명보호/);
  await fixed.getByRole('button',{name:'가명보호 가명수급 다 더보기',exact:true}).click();
  const holiday=page.getByLabel('가명보호 가명수급 다 휴일 시간',{exact:true});
  assert.equal(await holiday.inputValue(),'0','휴일 시간은 늘 숫자(기본 0)');
  await page.getByLabel('가명보호 가명수급 다 만근 여부',{exact:true}).selectOption('false');
  await page.getByLabel('가명보호 가명수급 다 기준 횟수',{exact:true}).waitFor();
  await holiday.fill('');
  await page.getByLabel('가명보호 가명수급 다 근무시간',{exact:true}).fill('12');
  await page.getByRole('button',{name:'저장',exact:true}).click();await page.getByText('저장했습니다.').waitFor();
  const saved=(await call('work/payroll?month=2026-09')).rows.find(r=>r.recipientId==='pay-r-c');
  assert.equal(saved.contractId,'pay-c-visit');assert.equal(saved.terms.wage,13000);assert.equal(saved.holidayHours,0);assert.equal(saved.fullAttendance,false);
 },
 // 3: 확정한 달은 읽기 전용.
 async function confirmedReadOnly({page}){
  const key=workerKeyOf('가명보호','1970-01-01');
  const terms={wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0};
  const draft=await call('work/payroll?month=2026-08','PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',hours:10,terms})]});
  await call(`work/payroll/profiles?key=${encodeURIComponent(key)}`,'PUT',{version:0,profile:{dependents:1,longevity:false,severe:{},insured:{pension:false,health:false,employment:false},severance:null,fixedDeductions:{},position:''}});
  await call('work/payroll/confirm?month=2026-08','POST',{version:draft.version});
  await openMonth(page,'2026-08');
  await page.getByText('상태 확정').waitFor();
  await page.getByText('확정한 달이라 고칠 수 없습니다.',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'저장',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'서비스 대상 다시 확인',exact:true}).count(),0);
 },
 // 4: 준비만 한 달은 이동해도 묻지 않고, 시간을 적으면 저장하지 않은 입력으로 묻는다.
 async function preparedIsNotDirty({page,dialogs}){
  await call('work/service-month?month=2026-07','PUT',{version:0,recipientIds:['pay-r-a'],workerAssignments:[
    {recipientId:'pay-r-a',workers:[{workerId:'pay-c-visit',serviceType:'방문'}]}]});
  await openMonth(page,'2026-07');
  await openScreen(page,'근로계약서');
  assert.deepEqual(dialogs,[],'준비한 행만 있으면 이동할 때 묻지 않는다');
  await openMonth(page,'2026-07');
  await page.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).fill('20');
  await openScreen(page,'근로계약서');
  assert.equal(dialogs.length,1);assert.match(dialogs[0],/저장하지 않은 급여 입력/);
 },
 // 5: 2단계 급여대장 — 실지급 표시, 칸 직접 입력·유지, 근로자 급여 정보, 연도 설정, 확정·해제, 엑셀.
 async function ledgerConfirm({page}){
  const key=workerKeyOf('가명보호','1970-01-01'),draftKey=workerKeyOf('다명초안','1990-03-03');
  await call('work/payroll?month=2026-05','PUT',{version:0,overrides:{},rows:[
   hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',hours:100}),
   hourRow({workerKey:draftKey,workerName:'다명초안',birth:'1990-03-03',contractId:'',recipientId:'pay-r-c',recipientName:'가명수급 다',hours:10})]});
  const profiles=(await call('work/payroll/profiles')).profiles;
  const insured={dependents:1,longevity:false,severe:{},insured:{pension:true,health:true,employment:true},severance:null,fixedDeductions:{},position:''};
  await call(`work/payroll/profiles?key=${encodeURIComponent(key)}`,'PUT',{version:profiles[key]?.version??0,profile:insured});
  // 입사·퇴사 칩: 가명보호의 계약을 5월 입사·5월 퇴사로 바꿔 내려준다(저장 자료는 그대로).
  await page.route('**/api/employment-contracts',async route=>{
    if(route.request().method()!=='GET')return route.fallback();
    const response=await route.fetch(),list=await response.json();
    return route.fulfill({response,json:list.map(item=>item.id==='pay-c-visit'?{...item,contractStartDate:'2026-05-10',contractEndDate:'2026-05-31'}:item)});
  });
  await openMonth(page,'2026-05');
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  const table=page.getByRole('table',{name:'2026-05 급여대장'});await table.waitFor();
  const chipRow=table.locator('tbody tr[data-worker]').filter({hasText:'가명보호'});
  await chipRow.getByText('입사',{exact:true}).waitFor();await chipRow.getByText('퇴사',{exact:true}).waitFor();
  assert.equal(await table.locator('tbody tr[data-worker]').filter({hasText:'다명초안'}).getByText('입사',{exact:true}).count(),0,'초안 계약은 칩 없음');
  // 연도 설정: 간이세액표가 비어 있으면 안내, 산재 요율 0이면 안내.
  await page.getByRole('button',{name:'연도 설정',exact:true}).click();
  let settingsDialog=page.getByRole('dialog',{name:'2026년 급여 설정'});await settingsDialog.waitFor();
  await settingsDialog.getByText(/간이세액표가 비어 있습니다.*지난 급여 가져오기로 채우거나 직접 입력/).waitFor();
  await settingsDialog.getByText(/산재 요율이 0/).waitFor();
  await settingsDialog.getByRole('button',{name:'닫기',exact:true}).click();await settingsDialog.waitFor({state:'hidden'});
  const current=await call('work/payroll/settings?year=2026');
  await call('work/payroll/settings?year=2026','PUT',{version:current.version,settings:{...current.settings,accident:0.009,taxTable:[{from:770,to:100000,amounts:[20000,10000]}]}});
  await page.getByRole('button',{name:'다시 조회',exact:true}).click();
  await page.getByRole('table',{name:'2026-05 급여대장'}).waitFor();
  await page.getByRole('button',{name:'연도 설정',exact:true}).click();
  settingsDialog=page.getByRole('dialog',{name:'2026년 급여 설정'});
  await settingsDialog.getByText('간이세액표 1행 · 770~100,000천원',{exact:true}).waitFor();
  await settingsDialog.getByRole('button',{name:'닫기',exact:true}).click();

  // 방문 근로자의 실지급: 100시간 × 13,000원, 4대보험 가입, 공제가족 1명.
  const row=name=>table.locator('tbody tr[data-worker]').filter({hasText:name});
  const visit=row('가명보호');
  const net=(1300000-20000-2000-61750-46730-6140-11700);
  assert.match(await visit.innerText(),new RegExp(net.toLocaleString('ko-KR')),'실지급액 표시');
  // 계약 미연결 행이 있으면 확정할 수 없다.
  assert.equal(await page.getByRole('button',{name:'확정',exact:true}).isDisabled(),true,'확인 필요가 있으면 확정 비활성');
  // 급여 정보가 없는 근로자: 표시하고, 창에서 그대로 한 번에 저장할 수 있다.
  await row('다명초안').getByText('급여 정보 필요',{exact:true}).waitFor();
  // 급여 정보가 없거나 가입하지 않은 사람에게는 "다음 달에도 이 금액"이 없다(급여 정보를 새로 만들지 않는다).
  await page.getByRole('button',{name:'다명초안 국민연금',exact:true}).click();
  let noKeep=page.getByRole('dialog',{name:'다명초안 · 국민연금'});await noKeep.waitFor();
  assert.equal(await noKeep.getByLabel('다음 달에도 이 금액').count(),0,'급여 정보 없음 → 체크 없음');
  await noKeep.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'다명초안 급여 정보',exact:true}).click();
  let profileDialog=page.getByRole('dialog',{name:'다명초안 급여 정보'});
  await profileDialog.getByRole('button',{name:'이대로 저장',exact:true}).click();await profileDialog.waitFor({state:'hidden'});
  assert.equal(await row('다명초안').getByText('급여 정보 필요',{exact:true}).count(),0);
  await page.getByRole('button',{name:'다명초안 장기요양',exact:true}).click();
  noKeep=page.getByRole('dialog',{name:'다명초안 · 장기요양'});await noKeep.waitFor();
  assert.equal(await noKeep.getByLabel('다음 달에도 이 금액').count(),0,'미가입 → 체크 없음');
  await noKeep.getByRole('button',{name:'닫기',exact:true}).click();

  // 국민연금 칸을 고친다.
  await page.getByRole('button',{name:'가명보호 국민연금',exact:true}).click();
  const cell=page.getByRole('dialog',{name:'가명보호 · 국민연금'});await cell.waitFor();
  await cell.getByText(/과세대상 1,300,000원 × 4\.75%/).waitFor();
  assert.equal(await cell.getByLabel('다음 달에도 이 금액').count(),1,'가입한 사람은 체크가 있다');
  await cell.getByLabel('금액',{exact:true}).fill('121790');
  await cell.getByRole('button',{name:'적용',exact:true}).click();await cell.waitFor({state:'hidden'});
  const pension=page.getByRole('button',{name:'가명보호 국민연금',exact:true});
  assert.match(await pension.innerText(),/121,790[\s\S]*직접 입력[\s\S]*61,750/,'직접 입력 표시와 원래 값');
  await page.getByRole('button',{name:'저장',exact:true}).click();await page.getByText('저장했습니다.').waitFor();
  await page.reload();
  await openMonth(page,'2026-05');
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  assert.match(await page.getByRole('button',{name:'가명보호 국민연금',exact:true}).innerText(),/121,790[\s\S]*직접 입력/,'새로 고침 후 유지');

  // 근로자 급여 정보: 고용보험 가입 해제 → 고용보험 0
  await page.getByRole('button',{name:'가명보호 급여 정보',exact:true}).click();
  profileDialog=page.getByRole('dialog',{name:'가명보호 급여 정보'});
  await profileDialog.getByText(/근로계약 4대보험: 가입/).waitFor();
  await profileDialog.getByLabel('고용보험 가입',{exact:true}).uncheck();
  await profileDialog.getByRole('button',{name:'저장',exact:true}).click();await profileDialog.waitFor({state:'hidden'});
  assert.equal((await page.getByRole('button',{name:'가명보호 고용보험',exact:true}).innerText()).trim().split('\n')[0],'0');

  // 엑셀 내려받기
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'엑셀 내려받기',exact:true}).click()]);
  assert.equal(download.suggestedFilename(),'급여대장-2026-05.xlsx');

  const exported=new ExcelJS.Workbook();
  await exported.xlsx.readFile(await download.path());
  const sheet=exported.worksheets[0];
  const footer=await table.locator('tfoot tr > *').allTextContents();
  sheet.lastRow.eachCell((cell,col)=>assert.equal(footer[col-1].replaceAll(',',''),String(cell.value)));
  await page.setViewportSize({width:390,height:844});
  await table.evaluate(t=>{t.parentElement.scrollLeft=800;});
  assert(await table.evaluate(t=>Math.abs(t.tBodies[0].rows[0].cells[1].getBoundingClientRect().left-t.parentElement.getBoundingClientRect().left-t.tHead.rows[0].cells[0].offsetWidth)<3));
  await page.setViewportSize({width:1440,height:1000});
  // 1단계에서 계약을 연결하면 확정할 수 있다.
  await page.getByRole('button',{name:'1 근무시간',exact:true}).click();
  await page.getByLabel('확인 필요만',{exact:true}).check();
  await page.getByRole('table',{name:'2026-05 근무시간'}).locator('tbody tr[data-row]').filter({hasText:'다명초안'}).getByRole('button',{name:'근로계약 연결 필요',exact:true}).click();
  const link=page.getByRole('dialog',{name:/다명초안 · 가명수급 다 연결/});
  await link.getByLabel('근로계약',{exact:true}).selectOption('pay-c-visit');
  await link.getByRole('button',{name:'적용',exact:true}).click();await link.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  const confirm=page.getByRole('button',{name:'확정',exact:true});
  assert.equal(await confirm.isEnabled(),true,'확인 필요가 없으면 확정 가능');
  await confirm.click();
  await page.getByText('상태 확정').waitFor();
  const saved=await call('work/payroll?month=2026-05');
  assert.equal(saved.status,'confirmed');
  await page.locator('.ledger-context').filter({hasText:'귀속월 2026-05 · 확정'}).waitFor();
  const line=saved.snapshot.lines.find(item=>item.workerKey===key);
  assert.equal(line.deductions.pension,121790);assert.equal(line.deductions.employment,0);
  await page.getByRole('button',{name:'1 근무시간',exact:true}).click();
  assert.equal(await page.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).isDisabled(),true,'확정하면 1단계는 읽기 전용');

  // 확정한 달의 급여 정보는 읽기 전용이다.
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  await page.getByRole('button',{name:'가명보호 급여 정보',exact:true}).click();
  const frozen=page.getByRole('dialog',{name:'가명보호 급여 정보'});await frozen.waitFor();
  await frozen.getByText(/확정할 때 쓴 값입니다/).waitFor();
  assert.equal(await frozen.getByLabel('고용보험 가입',{exact:true}).isDisabled(),true);
  assert.equal(await frozen.getByRole('button',{name:'저장',exact:true}).count(),0);
  await frozen.getByRole('button',{name:'닫기',exact:true}).click();
  // 확정 해제는 사유가 있어야 한다.
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  await page.getByRole('button',{name:'확정 해제',exact:true}).click();
  const reopen=page.getByRole('dialog',{name:'확정 해제'});await reopen.waitFor();
  assert.equal(await reopen.getByRole('button',{name:'해제',exact:true}).isDisabled(),true,'사유 없이 해제 불가');
  await reopen.getByLabel('사유',{exact:true}).fill('근무시간 정정');
  await reopen.getByRole('button',{name:'해제',exact:true}).click();
  await page.getByText('상태 작성 중').waitFor();
  assert.equal((await call('work/payroll?month=2026-05')).history.at(-1).reason,'근무시간 정정');
 },
 // 6: 본인부담금·연도 설정·근로자 급여 정보를 못 불러오면 알리고 확정·설정 저장·급여 정보 저장을 막는다. 가족요양 수급자 중복은 확인 필요.
 async function loadFailureAndFamilyDuplicate({page}){
  const [a,b]=[workerKeyOf('가명보호','1970-01-01'),workerKeyOf('라명가족','1975-05-05')];
  await call('work/payroll?month=2026-04','PUT',{version:0,overrides:{},rows:[
   hourRow({workerKey:a,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',care:'가족',hours:20}),
   hourRow({workerKey:b,workerName:'라명가족',birth:'1975-05-05',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',care:'가족',hours:20})]});
  let failing=true;
  await page.route(/\/api\/work\/(copay\?month=2026-04|payroll\/settings\?year=2026|payroll\/profiles$)/,route=>failing?route.fulfill({status:500,contentType:'application/json',body:'{"error":"test"}'}):route.continue());
  await openMonth(page,'2026-04');
  await page.getByText('본인부담금·연도 설정·근로자 급여 정보를 불러오지 못했습니다 — 다시 조회해 주세요.').first().waitFor();
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'확정',exact:true}).isDisabled(),true,'불러오지 못하면 확정 불가');
  await page.getByRole('button',{name:'가명보호 급여 정보',exact:true}).click();
  const profileDialog=page.getByRole('dialog',{name:'가명보호 급여 정보'});await profileDialog.waitFor();
  await profileDialog.getByText(/근로자 급여 정보를 불러오지 못했습니다/).waitFor();
  assert.equal(await profileDialog.getByRole('button',{name:/저장/}).isDisabled(),true,'불러오지 못하면 급여 정보 저장 불가');
  await profileDialog.getByRole('button',{name:'닫기',exact:true}).click();await profileDialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'연도 설정',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'2026년 급여 설정'});
  assert.equal(await settings.getByRole('button',{name:'설정 저장',exact:true}).isDisabled(),true,'불러오지 못하면 설정 저장 불가');
  await settings.getByRole('button',{name:'닫기',exact:true}).click();
  failing=false;
  await page.getByRole('button',{name:'다시 조회',exact:true}).click();
  await page.getByText(/[을를] 불러오지 못했습니다 — 다시 조회/).first().waitFor({state:'hidden'});
  const table=page.getByRole('table',{name:'2026-04 급여대장'});await table.waitFor();
  assert.equal(await page.getByText(/[을를] 불러오지 못했습니다 — 다시 조회/).count(),0,'다시 조회하면 안내가 사라진다');
  for(const name of ['가명보호','라명가족'])
   assert.match(await table.locator('tbody tr[data-worker]').filter({hasText:name}).innerText(),/가족요양 수급자 중복/);
  assert.equal(await page.getByRole('button',{name:'확정',exact:true}).isDisabled(),true,'중복이 있으면 확정 불가');
 },
 // 7: 3단계 명세서 — 작성 중이면 확정 후 안내, 확정하면 사람별 PNG와 전체 zip을 내려받는다.
 async function slipsDownload({page}){
  // 기관명은 본인부담금 화면의 기관 공통정보에서 온다: 가명 기관명을 시험 DB에 직접 넣는다.
  const db=new DatabaseSync(join(dir,'test.sqlite'));
  try{db.prepare('INSERT INTO copay_months(month,version,payload,updated_by,updated_at) VALUES(?,?,?,?,?)').run('2099-12',1,JSON.stringify({rows:[],meta:{provider:'가명 재가복지센터'}}),'test','2099-12-01T00:00:00.000Z');}
  finally{db.close();}
  const key=workerKeyOf('가명보호','1970-01-01');
  const terms={wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0};
  const draft=await call('work/payroll?month=2026-03','PUT',{version:0,overrides:{},rows:[
   hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',hours:54,laborDayHours:8,terms}),
   hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-b',recipientName:'가명수급 나',hours:30,terms})]});
  assert.equal((await call('work/payroll?month=2026-03')).institution.name,'가명 재가복지센터');
  await openMonth(page,'2026-03');
  await page.getByRole('button',{name:'3 명세서',exact:true}).click();
  await page.getByText(/확정 후 만들 수 있습니다/).waitFor();
  await call('work/payroll/confirm?month=2026-03','POST',{version:draft.version});
  await page.getByRole('button',{name:'다시 조회',exact:true}).click();
  await page.getByText('상태 확정').waitFor();
  const table=page.getByRole('table',{name:'2026-03 명세서'});await table.waitFor();
  assert.equal(await page.getByText(/기관명이 비어 있습니다/).count(),0,'기관명이 있으면 안내하지 않는다');
  const row=table.locator('tbody tr[data-slip]').filter({hasText:'가명보호'});
  const line=(await call('work/payroll?month=2026-03')).snapshot.lines.find(item=>item.workerKey===key);
  assert.match(await row.innerText(),new RegExp(line.net.toLocaleString('ko-KR')),'실지급액 표시');
  const [download]=await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:'이미지 내려받기',exact:true}).click()]);
  assert.equal(download.suggestedFilename(),'2026-03_가명보호_급여명세서.png');
  const png=await readFile(await download.path());
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10],'PNG 파일(image/png)');
  assert.equal(png.readUInt32BE(16),1240,'가로 1240px');
  if(process.env.PAYROLL_SLIP_SAMPLE)await writeFile(process.env.PAYROLL_SLIP_SAMPLE,png);
  // 미리보기는 창에 같은 이미지를 보여 준다.
  await row.getByRole('button',{name:'미리보기',exact:true}).click();
  const preview=page.getByRole('dialog',{name:'가명보호 명세서'});await preview.waitFor();
  const image=preview.getByRole('img',{name:'가명보호 2026-03 급여명세서'});
  await page.waitForFunction(()=>document.querySelector('.payroll-slip-preview img')?.naturalWidth===1240);
  assert.equal(await image.evaluate(node=>node.src.startsWith('blob:')),true);
  await preview.getByRole('button',{name:'닫기',exact:true}).click();await preview.waitFor({state:'hidden'});
  // 전체 zip: 만드는 동안 버튼에 진행을 보인다.
  await page.evaluate(()=>{const seen=window.__zipTexts=[];const button=[...document.querySelectorAll('button')].find(b=>b.textContent==='전체 이미지 내려받기(zip)');
   new MutationObserver(()=>seen.push(button.textContent)).observe(button,{childList:true,characterData:true,subtree:true});});
  const [zipDownload]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'전체 이미지 내려받기(zip)',exact:true}).click()]);
  assert.equal(zipDownload.suggestedFilename(),'급여명세서-2026-03.zip');
  const zip=await JSZip.loadAsync(await readFile(await zipDownload.path()));
  assert.ok(Object.keys(zip.files).includes('2026-03_가명보호_급여명세서.png'),'zip에 사람별 PNG');
  const total=(await call('work/payroll?month=2026-03')).snapshot.lines.length;
  assert.equal(Object.keys(zip.files).length,total,'확정한 사람 수만큼');
  assert.ok((await page.evaluate(()=>window.__zipTexts)).includes(`1 / ${total} 만드는 중…`),'zip 진행 표시');
  await page.getByRole('button',{name:'전체 이미지 내려받기(zip)',exact:true}).waitFor();
  // 확정 후 정정: 원래 금액은 스냅샷 실지급액, 스냅샷은 그대로.
  const form=page.locator('.payroll-corrections-form');
  await form.getByLabel('직원').selectOption(key);
  assert.equal(await form.getByLabel('원래 금액').inputValue(),String(Math.round(line.net)));
  await form.getByLabel('정정 금액').fill(String(Math.round(line.net)+10000));
  await form.getByLabel('사유',{exact:true}).fill('시간 누락');
  await form.getByRole('button',{name:'정정 추가',exact:true}).click();
  await page.getByText('정정 1건',{exact:true}).waitFor();
  const after=await call('work/payroll?month=2026-03');
  assert.deepEqual(after.snapshot.lines.find(item=>item.workerKey===key),line,'스냅샷 그대로');
  const fixRow=page.locator('tr[data-correction-slip]').filter({hasText:'가명보호 1차'});
  const [fixDownload]=await Promise.all([page.waitForEvent('download'),fixRow.getByRole('button',{name:'이미지 내려받기',exact:true}).click()]);
  assert.equal(fixDownload.suggestedFilename(),'2026-03_가명보호_급여정정_1차.png');
  await page.getByRole('button',{name:'이체 완료',exact:true}).click();
  await page.getByRole('button',{name:'확인',exact:true}).click();
  await page.locator('li[data-correction] .ds-chip').filter({hasText:'확인'}).waitFor();
  assert.equal((await call('work/payroll?month=2026-03')).corrections[0].status,'checked');
  await page.setViewportSize({width:390,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'정정 폼 390px 가로 넘침 없음');
  await page.setViewportSize({width:1440,height:1000});
  const [zip2]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'전체 이미지 내려받기(zip)',exact:true}).click()]);
  assert.ok(Object.keys((await JSZip.loadAsync(await readFile(await zip2.path()))).files).includes('2026-03_가명보호_급여정정_1차.png'),'zip에 정정 명세서');
 },
 // 8: 수급자가 많아도 이름을 자르지 않는다(칸이 커진다). 기관명을 못 받으면 빈 칸 안내 대신 오류.
 async function slipsLongRecipients({page}){
  const key=workerKeyOf('가명보호','1970-01-01');
  const terms={wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,vehicleMonthly:0};
  const names=['가명수급 가','가명수급 나','가명수급 다','가명수급 라','가명수급 마','가명수급 바'];
  await call('recipients/bulk-drafts','POST',{rows:names.slice(2).map((name,i)=>({id:`pay-r-long-${i}`,name}))});
  const ids=['pay-r-a','pay-r-b',...names.slice(2).map((_,i)=>`pay-r-long-${i}`)];
  const draft=await call('work/payroll?month=2026-02','PUT',{version:0,overrides:{},rows:names.map((name,i)=>
   hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:ids[i],recipientName:name,hours:12,terms}))});
  await call('work/payroll/confirm?month=2026-02','POST',{version:draft.version});
  assert.deepEqual((await call('work/payroll?month=2026-02')).snapshot.lines.find(l=>l.workerKey===key).recipients,names);
  await openMonth(page,'2026-02');
  await page.getByRole('button',{name:'3 명세서',exact:true}).click();
  const row=page.getByRole('table',{name:'2026-02 명세서'}).locator('tbody tr[data-slip]').filter({hasText:'가명보호'});
  const [download]=await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:'이미지 내려받기',exact:true}).click()]);
  const png=await readFile(await download.path());
  assert.equal(png.readUInt32BE(16),1240);
  if(process.env.PAYROLL_SLIP_SAMPLE_LONG)await writeFile(process.env.PAYROLL_SLIP_SAMPLE_LONG,png);
  // 기관명이 응답에 없으면(불러오기 실패) 빈 칸 안내가 아니라 오류를 보인다.
  await page.route(/\/api\/work\/payroll\?month=2026-02$/,async route=>{const response=await route.fetch();const body=await response.json();delete body.institution;await route.fulfill({response,json:body});});
  await page.getByRole('button',{name:'다시 조회',exact:true}).click();
  await page.getByText('기관명을 불러오지 못했습니다 — 다시 조회해 주세요.').waitFor();
  assert.equal(await page.getByText(/기관명이 비어 있습니다/).count(),0);
  // 기관명을 못 불러온 동안에는 내려받지 못한다.
  assert.equal(await page.getByRole('button',{name:'전체 이미지 내려받기(zip)',exact:true}).isDisabled(),true,'기관명 없이 zip 불가');
  assert.equal(await page.getByRole('table',{name:'2026-02 명세서'}).locator('tbody tr[data-slip]').filter({hasText:'가명보호'})
   .getByRole('button',{name:'이미지 내려받기',exact:true}).isDisabled(),true,'기관명 없이 이미지 불가');
 },
 // 9: 지난 급여 가져오기 — 미리보기(가져올 예정·제외, 원본과 다른 달 강조), 확인 체크 두 가지, 가져온 달은 읽기 전용이고 명세서를 내려받는다.
 async function historyImport({page}){
  // 1번 시나리오가 2026-10에 작성 중 행을 저장했다. 행을 비운 달만 가져온다.
  const oct=await call('work/payroll?month=2026-10');
  await call('work/payroll?month=2026-10','PUT',{version:oct.version,overrides:{},rows:[]});
  const file=join(dir,'지난급여-가명.xlsx');await writeFile(file,await historyWorkbook());
  await openMonth(page,'2026-10');
  await page.getByRole('button',{name:'지난 급여 가져오기',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'지난 급여 가져오기'});await dialog.waitFor();
  const upTo=dialog.getByLabel('가져올 마지막 달',{exact:true});
  assert.equal(await upTo.inputValue(),seoulMonth(-2),'기본값은 이번 달의 두 달 전(지난달은 제품에서 계산)');
  await upTo.fill('2026-10');
  await dialog.getByLabel('급여대장 모음 파일',{exact:true}).setInputFiles(file);
  const preview=dialog.getByRole('table',{name:'지난 급여 미리보기'});
  const row=month=>preview.locator(`tbody tr[data-month="${month}"]`);
  await row('2026-01').waitFor();
  assert.match(await row('2026-01').innerText(),/가져올 예정/);
  assert.match(await row('2026-10').innerText(),/가져올 예정/);
  assert.match(await row('2026-10').innerText(),/1,390,000/,'10월 지급총액');
  assert.match(await row('2026-11').innerText(),/제외: 2026-10 이후 달은 가져오지 않습니다/,'건너뛰는 이유는 서버 문구 그대로');
  assert.match(await row('2026-01').getAttribute('class')??'',/is-different/,'원본 합계와 다른 달은 강조');
  assert.doesNotMatch(await row('2026-10').getAttribute('class')??'',/is-different/);
  await dialog.getByText('착오분 정정 1건',{exact:false}).first().waitFor();
  await dialog.getByText('간이세액표 2행',{exact:false}).first().waitFor();await guideShot(page,dialog,'history/preview');
  assert.doesNotMatch(await dialog.innerText(),/\d{6}-\d{7}/,'주민번호는 보이지 않는다');
  const importButton=dialog.getByRole('button',{name:'가져오기',exact:true});
  assert.equal(await importButton.isEnabled(),false,'확인 체크 없이는 가져올 수 없다');
  await dialog.getByLabel('월별 합계와 건너뛰는 달을 확인했습니다',{exact:true}).check();
  assert.equal(await importButton.isEnabled(),false,'원본 합계와 다른 달은 따로 확인해야 한다');
  await row('2026-01').getByLabel('원본 합계와 다른 걸 확인했습니다').check();
  assert.equal(await importButton.isEnabled(),true);
  await importButton.click();
  await dialog.getByText('2개월을 가져왔습니다.',{exact:false}).waitFor();
  assert.equal((await call('work/payroll?month=2026-01')).status,'imported');
  const saved=await call('work/payroll?month=2026-10');
  assert.equal(saved.status,'imported');assert.equal(saved.corrections.length,1,'10월 착오분 정정 기록');
  assert.notEqual((await call('work/payroll?month=2026-11')).status,'imported','11월은 가져오지 않는다');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();await dialog.waitFor({state:'hidden'});
  // 보던 달을 다시 불러온다: 가져온 달은 1단계가 읽기 전용이다.
  await page.getByText('상태 지난 지급 가져옴').waitFor();
  await page.getByText('지난 지급 기록(가져옴)이라 고칠 수 없습니다.').waitFor();
  await page.getByRole('button',{name:'3 명세서',exact:true}).click();
  const slip=page.getByRole('table',{name:'2026-10 명세서'}).locator('tbody tr[data-slip]').filter({hasText:'가명갑'});
  const [download]=await Promise.all([page.waitForEvent('download'),slip.getByRole('button',{name:'이미지 내려받기',exact:true}).click()]);
  assert.equal(download.suggestedFilename(),'2026-10_가명갑_급여명세서.png');
 },
 // 날짜별 근로시간 달력: 하루 조정 → 월 합계와 2단계 금액이 바뀐다. 사유가 없으면 저장 비활성.
 // 급여 적용 요청: 급여대장 위 목록, [반영함]→[점검함], 반영 전 요청이 있으면 확정 옆 경고(막지는 않음).
 async function payrollRequests({page}){
  const key=workerKeyOf('가명요청','1971-02-02');
  await call('work/payroll?month=2025-06','PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:key,workerName:'가명요청',birth:'1971-02-02',contractId:'',recipientId:'pay-r-a',recipientName:'가명수급 가',hours:10})]});
  const listed=await call('work/payroll/requests?month=2025-06');
  assert.deepEqual(listed.workers,[{key,name:'가명요청'}]);
  assert.equal(JSON.stringify(listed).includes('700101'),false,'주민번호 없음');
  await call('work/payroll/requests','POST',{month:'2025-06',workerKey:key,item:'차량동행',amount:12000,note:'가명 메모'});
  await call('work/payroll/requests','POST',{month:'2025-06',workerKey:key,item:'공제'});
  await openMonth(page,'2025-06');
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  const box=page.getByRole('region',{name:'급여 적용 요청'});
  await box.getByText('적용 요청 2건').waitFor();
  await box.getByText('차량동행 12,000원').waitFor();
  await page.getByText('반영 안 한 급여 적용 요청 2건',{exact:true}).waitFor();
  await box.getByRole('button',{name:'반영함'}).first().click();
  await page.getByText('반영 안 한 급여 적용 요청 1건',{exact:true}).waitFor();
  await box.getByRole('button',{name:'점검함'}).click();
  await box.getByRole('button',{name:'점검함'}).waitFor({state:'detached'});
  await box.getByText('점검함',{exact:true}).waitFor();
  const saved=(await call('work/payroll/requests?month=2025-06')).requests;
  assert.deepEqual(saved.map(r=>r.status).sort(),['checked','requested']);
  // 다른 사람이 먼저 넘긴 경우: 409 문장을 보이고 목록을 다시 읽는다.
  const left=saved.find(r=>r.status==='requested');
  await call(`work/payroll/requests/${left.id}`,'PUT',{status:'applied',version:left.version});
  await box.getByRole('button',{name:'반영함'}).click();
  await page.getByRole('alert').getByText(/먼저 바꿨습니다/).waitFor();
  await box.getByRole('button',{name:'점검함'}).waitFor();
  await page.setViewportSize({width:390,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'390px에서 가로 넘침 없음');
 },
 async function dayCalendar({page}){
  const key=workerKeyOf('가명보호','1970-01-01');
  await call('work/payroll?month=2026-06','PUT',{version:0,overrides:{},rows:[
    hourRow({workerKey:key,workerName:'가명보호',birth:'1970-01-01',contractId:'pay-c-visit',recipientId:'pay-r-a',recipientName:'가명수급 가',hours:null})]});
  const source={rfidVersion:1,through:'',records:['02','03'].map((d,i)=>({name:'가명수급 가',number:'L1234567891',worker:'가명보호',date:'2026-06-'+d,care:'방문',service:'방문요양',minutes:i?60:90,flag:''}))};
  const audit='**/api/work/payroll-audit?month=2026-06&hours=1';
  await page.route(audit,route=>route.fulfill({status:500,json:{error:'가명 조회 실패'}}));
  await openMonth(page,'2026-06');
  await page.getByRole('button',{name:'날짜별 보기',exact:true}).click();
  const grid=page.getByRole('grid');await grid.waitFor();
  await grid.getByRole('button',{name:/^가명보호 · 가명수급 가 5일/}).click();
  const early=page.getByRole('dialog',{name:/5일$/});
  await early.getByText('전송내역 불러오지 못함').waitFor();
  await early.getByLabel('사유',{exact:true}).fill('가명 사유');
  assert.equal(await early.getByRole('button',{name:'저장',exact:true}).isDisabled(),true,'전송내역이 없으면 저장 비활성');
  await early.getByRole('button',{name:'닫기',exact:true}).click();
  await page.unroute(audit);await page.route(audit,route=>route.fulfill({json:source}));
  await page.getByRole('button',{name:'다시 조회',exact:true}).click();
  await page.getByRole('table',{name:'2026-06 근무시간'}).waitFor();
  const toggle=page.getByRole('button',{name:'날짜별 보기',exact:true});
  if(await toggle.getAttribute('aria-pressed')!=='true')await toggle.click();
  await grid.waitFor();
  const cell=day=>grid.getByRole('button',{name:new RegExp('^가명보호 · 가명수급 가 '+day+'일')});
  await cell(2).getByText('1.5시간').waitFor();
  assert.equal(await cell(2).locator('[data-tone]').getAttribute('data-tone'),'done','조정 전에는 전송 시간 그대로');
  assert.equal(await cell(5).locator('[data-tone]').count(),0,'전송 없는 날은 빈 칸');
  await cell(2).click();
  const panel=page.getByRole('dialog',{name:/2일$/});await panel.waitFor();
  await panel.getByText('90분',{exact:false}).first().waitFor();
  const save=panel.getByRole('button',{name:'저장',exact:true});
  await panel.getByLabel('지급 시간',{exact:true}).fill('3');
  assert.equal(await save.isDisabled(),true,'사유가 없으면 저장 비활성');
  await panel.getByLabel('사유',{exact:true}).fill('  ');
  assert.equal(await save.isDisabled(),true,'공백 사유도 저장 비활성');
  await panel.getByLabel('사유',{exact:true}).fill('가명 사유');
  assert.equal(await save.isEnabled(),true);
  await save.click();
  assert.equal(await cell(2).locator('[data-tone]').getAttribute('data-tone'),'warn','전송과 지급이 다르면 warn');
  await cell(2).getByText('3시간').waitFor();
  await page.getByRole('button',{name:'날짜별 보기',exact:true}).click();
  const table=page.getByRole('table',{name:'2026-06 근무시간'});
  assert.equal(await table.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).inputValue(),'4','월 합계 = 3 + 1(전송)');
  await page.getByRole('button',{name:'저장',exact:true}).click();await page.getByText('저장했습니다.').waitFor();
  const saved=await call('work/payroll?month=2026-06');
  assert.equal(saved.rows[0].hours,4);assert.equal(saved.dayAdjustBase[saved.rows[0].id],null);assert.equal(saved.dayAdjust[saved.rows[0].id]['2026-06-02'].reason,'가명 사유');
  // RFID 초안은 날짜별 조정이 있는 행을 건너뛴다.
  const rfid=page.locator('.payroll-rfid');
  await rfid.locator('summary').first().click();
  await rfid.getByText('RFID 실적 조회').click();
  await rfid.getByText(/날짜별 조정 있음/).first().waitFor();
  assert.equal(await rfid.getByRole('checkbox').isDisabled(),true);
  await page.getByRole('button',{name:'2 급여대장',exact:true}).click();
  const ledger=page.getByRole('table',{name:'2026-06 급여대장'});await ledger.waitFor();
  assert.match(await ledger.locator('tbody tr[data-worker]').filter({hasText:'가명보호'}).innerText(),/52,000/,'4시간 × 13,000원');
  await page.getByRole('button',{name:'1 근무시간',exact:true}).click();
  await page.getByRole('button',{name:'날짜별 보기',exact:true}).click();
  await page.getByRole('grid').waitFor();
  // 마지막 조정을 지우면 조정 전 시간(비어 있음)으로 돌아간다.
  await cell(2).click();
  await page.getByRole('dialog',{name:/2일$/}).getByRole('button',{name:'조정 지우기',exact:true}).click();
  await cell(2).getByText('1.5시간').waitFor();
  assert.equal(await cell(2).locator('[data-tone]').getAttribute('data-tone'),'done');
  await page.getByRole('button',{name:'날짜별 보기',exact:true}).click();
  assert.equal(await page.getByLabel('가명보호 가명수급 가 근무시간',{exact:true}).inputValue(),'','조정 전(비어 있음)으로 복원');
  await page.getByRole('button',{name:'날짜별 보기',exact:true}).click();
  await page.setViewportSize({width:390,height:900});
  await page.getByRole('grid').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'390px에서 가로 넘침 없음');
 },
];

try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 for(const scenario of scenarios){
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());void d.accept();});
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await scenario({page,call,dialogs});
  assert.deepEqual(errors,[],scenario.name);
  await page.close();
  console.log(`ok: ${scenario.name}`);
 }
 console.log(`PASS: payroll UI ${scenarios.length} scenario(s)`);
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
