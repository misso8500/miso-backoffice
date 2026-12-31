import {calendarFile} from './fixtures/service-calendar.mjs';
import {guideShot} from './guide-shot.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();let browser;
try{browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 for(const viewport of [{width:1400,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport});await page.clock.install({time:new Date('2026-10-30T03:00:00Z')});const errors=[];page.on('pageerror',e=>errors.push(e.message));const months=new Map();let completed=0,batches=[];
  const empty={status:'unplanned',date:'',assigneeId:'',version:0,taskId:null,taskVersion:null};
  const assignees=[{id:'staff-park-jungyu',name:'사회복지사 A'}];
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
  await page.route('**/api/work/manager-rfid?*',route=>{
    const month=new URL(route.request().url()).searchParams.get('month');
    return route.fulfill({json:month==='2026-10'?{month,registered:true,visits:['02','09'].map(day=>({recipientId:'A',date:month+'-'+day,start:'09:10',end:'09:30',manager:'가상담당'}))}:{month,registered:false}});
  });
  let failOverview=true;
  await page.route('**/api/work/month-overview?*',r=>failOverview?r.fulfill({status:503,json:{error:'조회 실패'}}):r.fulfill({json:{version:0,through:'',manual:0,open:0,provided:0,payroll:null}}));
  await page.route('**/api/work/calendar-directory?*',route=>route.fulfill({json:['A','B'].map((id,i)=>({id,name:id,number:'L123456789'+i,previous:true}))}));
  await page.route('**/api/work/care-settings/*',r=>r.fulfill({json:{year:2026,rates:{verified:true,visit:{60:1000000},limits:{'1등급':1500000}}}}));
  await page.route('**/api/work/service-month?*',async route=>{
    const month=new URL(route.request().url()).searchParams.get('month');
    if(route.request().method()==='PUT'){
      // Rounding edits arrive together; the selection is untouched on this screen.
      const body=route.request().postDataJSON(),data=months.get(month);if(body.calendars){
        for(const file of body.calendars)Object.assign(data.rows.find(r=>r.id===file.recipientId),{checked:true,schedule:file.entries});
        data.version++;
        return route.fulfill({json:data});
      }
      batches.push(body);
      assert.equal(body.recipientIds,undefined);
      for(const item of body.roundings){const row=data.rows.find(r=>r.id===item.recipientId);assert.equal(item.version,row.rounding.version);assert.notEqual(item.status,'visited');const {recipientId,...rounding}=item;row.rounding={...rounding,version:item.version+1};}
      return route.fulfill({json:data});
    }
    assert.equal(route.request().method(),'GET');
    const data=months.get(month)||{month,assignees,version:0,updatedAt:null,rows:['A','B','C'].map(id=>({
      id,name:id,careGrade:id==='A'?'1등급':'',operationalName:'',serviceStartDate:'',serviceEndDate:'',enabled:true,isDraft:false,
      servicePaused:month==='2026-11'&&id==='A',
      checked:month==='2026-10'&&id!=='C',workers:id==='B'?[]:[{workerId:'worker',serviceType:'방문'}],rounding:{...empty}
    }))};
    months.set(month,data);return route.fulfill({json:data});
  });
  await page.route('**/api/work/service-rounding?*',async route=>{const month=new URL(route.request().url()).searchParams.get('month'),body=route.request().postDataJSON(),data=months.get(month),row=data.rows.find(r=>r.id===body.recipientId);assert.equal(body.version,row.rounding.version);if(body.status==='visited'){assert.equal(body.confirmComplete,true);assert.equal(body.date,'2026-10-01');assert.equal(body.assigneeId,assignees[0].id);completed++;}row.rounding={...body,version:body.version+1,taskId:body.status==='visited'?'visit-task':null,taskVersion:body.status==='visited'?1:null};return route.fulfill({json:{month,recipientId:body.recipientId,rounding:row.rounding}});});
  await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/recipient-service-month.html');
  const roster=page.locator('.service-month-table tbody');
  await roster.getByRole('rowheader',{name:'A',exact:true}).waitFor();
  await roster.getByText('10/02 전송').waitFor();
  await roster.getByText('10/09 전송').waitFor();
  assert.equal(await roster.getByText('09:10–09:30 · 가상담당').count(),2);
  const statusFilter=page.getByRole('combobox',{name:'월별 서비스 상태'});
  await statusFilter.selectOption('absent');
  assert.equal(await roster.getByRole('row').count(),0);
  await statusFilter.selectOption('all');
  const help=page.getByRole('region',{name:'이 화면에서 하는 일'});
  const show=help.getByRole('button',{name:'이 화면에서 하는 일 보기'});
  await show.waitFor();
  const failure=page.locator('.month-overview [role=alert]');
  await failure.waitFor();
  failOverview=false;
  await failure.getByRole('button',{name:'다시 조회'}).click();
  await failure.waitFor({state:'hidden'});
  await page.locator('.month-overview').getByText('미등록',{exact:true}).first().waitFor();
  assert.equal(await roster.getByRole('row').count(),1);
  assert.equal(await roster.getByRole('checkbox').count(),0);
  await page.getByRole('button',{name:'A 일정조율',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="A 일정조율"]').getAttribute('aria-pressed')==='true');
  const impact=page.getByText(/방문완료는 확인 즉시 반영됩니다/);
  await impact.waitFor();
  await show.click();
  await help.getByRole('button',{name:'접기',exact:true}).click();
  assert(await impact.isVisible());
  assert(await page.getByText('1명 변경됨',{exact:true}).isVisible());
  // The app leaves room under the screen for the tab bar (styles.css); give this bare fixture the same room and scroll down as a person would.
  await page.addStyleTag({content:'@media(max-width:620px){#root{padding-bottom:calc(var(--tabbar-height) + env(safe-area-inset-bottom))}}'});
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.getByRole('button',{name:'A 라운딩 일자 수정'}).click();
  const dateInput=page.getByRole('textbox',{name:'A 라운딩 일자 입력'});assert.equal(await dateInput.getAttribute('maxlength'),'8');await dateInput.fill('20261001');await page.getByRole('button',{name:'A 라운딩 일자 저장'}).click();await dateInput.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'A 담당자 수정'}).click();await page.getByRole('combobox',{name:'A 담당자 선택'}).selectOption(assignees[0].id);await page.getByRole('combobox',{name:'A 담당자 선택'}).waitFor({state:'hidden'});
  await roster.getByText('라운딩 일자와 다름').waitFor();
  // Status, date and assignee wait on screen and are sent once.
  assert.equal(batches.length,0);
  const applyBar=page.getByRole('region',{name:'적용하지 않은 변경'});
  await applyBar.getByText('1명 변경됨',{exact:true}).waitFor();
  await page.locator('.rounding-pending').waitFor();
  await applyBar.getByRole('button',{name:'라운딩 1명 한 번에 저장',exact:true}).click();
  await applyBar.waitFor({state:'detached'});
  assert.equal(batches.length,1);assert.deepEqual(batches[0].roundings.map(r=>[r.recipientId,r.status,r.date,r.assigneeId]),[['A','coordinating','2026-10-01',assignees[0].id]]);
  await page.getByText('라운딩 1명의 변경을 한 번에 저장했습니다.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'A 방문완료',exact:true}).click();await page.getByRole('dialog').waitFor();assert.equal(completed,0);await page.getByRole('dialog').getByRole('button',{name:'취소',exact:true}).click();assert.equal(completed,0);
  await page.getByRole('button',{name:'A 방문완료',exact:true}).click();await page.getByRole('button',{name:'확인 · 할일 완료'}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(completed,1);await page.waitForFunction(()=>document.querySelector('[aria-label="A 방문완료"]').getAttribute('aria-pressed')==='true');
  await page.getByRole('button',{name:'11월',exact:true}).click();
  await page.getByText('이 달 자료 미등록',{exact:false}).waitFor();
  assert.equal(await roster.getByText('10/02 전송').count(),0);
  await page.getByText('이달 달력을 등록하거나 서비스 매칭에서 배정을 적용하세요.',{exact:false}).waitFor();
  const box=page.locator('.service-calendar-import');
  // R6b: 달력이 0명인 달은 재료 줄이 먼저 보이고, [달력 올리기]가 등록 상자를 열고 파일 선택을 연다.
  await page.getByText('급여제공 달력 없음 → RFID 대조·한도 점검').waitFor();
  const chooser=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'달력 올리기',exact:true}).click();
  await chooser;assert.ok(await box.evaluate(el=>el.open));
  await box.evaluate(el=>{el.open=false;});
  const overview=page.getByRole('region',{name:'월별 업무 현황'});
  const flow=overview.getByRole('region',{name:'월간 업무 안내'});
  await flow.getByRole('button',{name:'개인별 달력 등록'}).click();
  assert.ok(await box.evaluate(el=>el.open));
  await overview.getByRole('button',{name:/달력 미등록 후보.*2명/}).click();
  await box.getByText('A · 전월 이용').waitFor();await guideShot(page,box,'calendar/before');
  assert.ok(await overview.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await overview.getByRole('button',{name:/RFID 최종 등록.*미등록/}).waitFor();
  const input=box.locator('input[type=file]').first();
  const a=await calendarFile(),b=await calendarFile({name:'B',number:'L1234567891'});
  await input.setInputFiles([a,b,await calendarFile({name:'제외',schedule:'메모만 있음'})]);
  await box.getByText(/확인 필요 1건/).waitFor();
  // 미리보기는 목록이 아니라 달력판이다.
  const board=box.locator('.calendar-plan-list .ds-cal[aria-label="2026-11 달력"]').first();
  await board.waitFor({state:'attached'});
  assert.ok((await board.locator('.ds-cal-day').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')))).some(l=>/ · (\d\d:\d\d–\d\d:\d\d|\d+건)$/.test(l)));
  await box.getByText('한도 초과 예상',{exact:true}).waitFor();await box.getByText('한도 확인 필요',{exact:true}).waitFor();await guideShot(page,box,'calendar/preview');
  await box.getByRole('button',{name:'달력 2명 등록'}).click();
  await box.getByText(/4건 등록 완료/).waitFor();await guideShot(page,box,'calendar/done');
  await flow.getByRole('button',{name:'전체 전송내용 등록'}).waitFor();
  await overview.getByRole('button',{name:/달력 등록.*2명/}).click();
  await box.getByText('등록한 달력 조회').waitFor();
  assert.equal(await page.getByText('급여제공 달력 없음 → RFID 대조·한도 점검').count(),0);
  assert.equal(await roster.getByRole('row').count(),2);
  assert.equal(await roster.getByRole('rowheader').first().innerText(),'B\n예정 2회');
  const stateFilter=page.getByLabel('월별 서비스 상태');
  await stateFilter.selectOption('paused');
  assert.equal(await roster.getByRole('rowheader').innerText(),'A\n예정 2회');
  await stateFilter.selectOption('all');
  await input.setInputFiles([a,b]);
  await box.getByText(/기존과 동일 2명/).waitFor();
  await input.setInputFiles([a,await calendarFile({time:'08:15'})]);
  await box.getByText(/일정이 서로 다릅니다/).waitFor();await guideShot(page,box,'calendar/error');
  await input.setInputFiles(await calendarFile({time:'08:15'}));
  const replace=box.getByRole('button',{name:'달력 1명 등록'});
  await replace.waitFor();assert(await replace.isDisabled());
  assert(await show.isVisible());
  assert(await box.getByText(/이달 일정 전체를 새 파일로 교체합니다/).isVisible());
  // 교체할 때는 기존 달력과 새 달력 두 판을 나란히 보여준다.
  assert.equal(await box.locator('.calendar-plan-pair').first().locator('.ds-cal').count(),2);
  await box.getByRole('checkbox').check();await replace.click();
  await box.getByText(/2건 등록 완료/).waitFor();
  assert.equal(await roster.getByRole('row').count(),2);
  await page.getByRole('button',{name:'10월',exact:true}).click();
  await roster.getByRole('rowheader',{name:'A',exact:true}).waitFor();
  await page.getByRole('button',{name:'2025년',exact:true}).click();
  await page.getByText('이달 달력을 등록하거나 서비스 매칭에서 배정을 적용하세요.',{exact:false}).waitFor();
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);await page.close();
 }console.log('PASS: matched-only management, rounding edits, year/month navigation, desktop/mobile');
}finally{await browser?.close();await server.close();}
