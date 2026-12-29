// R6c RFID 확인 새 화면: 재료 줄, 명단, 숫자 줄, 달력·목록 탭. 모든 API는 가상 응답(가상 이름)이다.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import {openScreen} from './ui-navigation.mjs';
import {emptyRfidSettings} from '../shared/work-rfid.mjs';
import {initialRecord} from '../shared/manual-record.mjs';
import {calendarFile,calendarBundle} from './fixtures/service-calendar.mjs';
import ExcelJS from 'exceljs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP rfid-compare ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const M='2026-12';
const plan=(d,start,end)=>({date:`${M}-${d}`,start,end,kind:'방문요양',worker:'가상요원'});
const person=(id,name,careNumber,schedule)=>({id,name,careNumber,schedule,identityLabel:'',enabled:true,selected:true,serviceStartDate:'2026-01-01',serviceEndDate:'2026-12-31',document:{version:0,settings:emptyRfidSettings(),records:{}}});
const sent=(number,name,d,start,end)=>({number,name,worker:'가상요원',kind:'정상',service:'방문요양',minutes:end?180:null,start:`${M}-${d} ${start}:00`,end:end?`${M}-${d} ${end}:00`:null,active:true});
const freshPeople=()=>[
  person('a','가상하나','L1111111111',[plan('01','09:00','12:00'),plan('02','09:00','12:00'),plan('03','09:00','12:00'),plan('08','09:00','12:00')]),
  person('b','가상둘','L2222222222',[plan('04','14:00','17:00'),plan('05','14:00','17:00'),plan('06','09:00','10:00'),plan('06','14:00','15:00')]),
  person('c','가상셋','L3333333333',[]),
];
const freshTransfers=()=>[sent('L1111111111','가상하나','01','09:01','12:02'),sent('L1111111111','가상하나','02','09:00',null),sent('L1111111111','가상하나','08','09:00','12:00'),
  sent('L2222222222','가상둘','04','14:00','17:00'),sent('L2222222222','가상둘','05','15:00','17:00'),sent('L2222222222','가상둘','06','09:00','10:00'),sent('L2222222222','가상둘','06','14:00','15:00')];
const xlsxType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// 롱텀 급여계약통보비교(수급자 한 명) 견본: 두 줄 머리글.
async function compareFile(name,rows){
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('전송');
  sheet.addRow(['','','','','급여계약통보','급여계약통보','서비스제공','서비스제공']);
  sheet.addRow(['수급자성명(서명)','인정관리번호','요양요원(서명)','구분','시작','종료','시작','종료']);
  for(const r of rows)sheet.addRow(r);
  return {name,mimeType:xlsxType,buffer:Buffer.from(await book.xlsx.writeBuffer())};
}
// 롱텀 요양요원 전송내역 견본 모양: 두 줄 머리글, 칸 안 줄바꿈, 전송수정일 열.
async function workerFile(name,rows){
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('전송');
  sheet.addRow(['NO','구분','수급자\n성명\n(서명)','인정관리번호','요양\n요원\n(서명)','급여계약통보','급여계약통보','서비스제공','서비스제공','전송\n수정일']);
  sheet.addRow(['NO','구분','수급자\n성명\n(서명)','인정관리번호','요양\n요원\n(서명)','시작','종료','시작','종료','전송\n수정일']);
  rows.forEach(([kind,who,number,d,fixed],i)=>sheet.addRow([i+1,kind,who+'\n\n(N)',number,'가상요원\n\n(Y)',...[`09:00`,`12:00`,`09:00`,`12:00`].map(t=>`2026.12.${d}\n\n${t}`),fixed?`2026.12.${fixed}\n\n18:53`:'']));
  return {name,mimeType:xlsxType,buffer:Buffer.from(await book.xlsx.writeBuffer())};
}
const row=(name,number,d,ps,pe,as,ae)=>[name,number,'가상요원','정상',`2026.12.${d} ${ps}`,`2026.12.${d} ${pe}`,`2026.12.${d} ${as}`,`2026.12.${d} ${ae}`];
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1400,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    const people=freshPeople();let transfers=freshTransfers(),rfidVersion=1;const events=[],recipientPuts=[];
    await page.clock.install({time:new Date('2026-12-20T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,month=url.searchParams.get('month');
      if(p.endsWith('/rfid'))return route.fulfill({json:{month,rows:month===M?people:people.map(r=>({...r,schedule:[]}))}});
      const method=route.request().method();
      if(p.endsWith('/rfid-imports/recipient')){
        const body=route.request().postDataJSON();recipientPuts.push(body);
        assert.equal(body.version,rfidVersion);
        const before=transfers.filter(t=>t.number===body.number).length;
        transfers=[...transfers.filter(t=>t.number!==body.number),...body.rows];rfidVersion++;
        return route.fulfill({json:{version:rfidVersion,updatedAt:'2026-12-20T03:00:00Z',rows:transfers,replaced:{number:body.number,before,after:body.rows.length}}});
      }
      if(p.endsWith('/rfid-imports'))return route.fulfill({json:month===M?{version:rfidVersion,updatedAt:'2026-12-19T01:00:00Z',through:`${M}-19T23:59`,rows:transfers,replacements:[]}:{version:0,updatedAt:null,rows:[],replacements:[]}});
      if(p.endsWith('/calendar-reviews')){
        if(method==='PUT'){
          const body=route.request().postDataJSON();
          const [number,name,date,plan,actual,flags]=JSON.parse(body.signature);
          const id=body.previous?events.find(e=>e.seq===body.previous).id:events.length+1;
          events.push({...body,seq:events.length+1,id,item:{number,name,date,plan,actual,flags},at:'2026-12-20T03:00:00Z',actor:'담당자'});
        }
        return route.fulfill({json:month===M?events:[]});
      }
      if(p.endsWith('/calendar-directory'))return route.fulfill({json:people.map(r=>({id:r.id,name:r.name,number:r.careNumber,previous:true}))});
      if(p.endsWith('/service-month')){
        if(method==='PUT'){for(const c of route.request().postDataJSON().calendars)people.find(r=>r.id===c.recipientId).schedule=c.entries;}
        return route.fulfill({json:{month,version:1,updatedAt:null,rows:people.map(r=>({id:r.id,name:r.name,schedule:month===M?r.schedule:[]}))}});
      }
      if(p.endsWith('/manual-record')){
        const [number,name,date,plan,actual,flags]=JSON.parse(route.request().postDataJSON().signature);
        return route.fulfill({json:{version:0,draft:initialRecord({number,name,date,plan,actual,flags},{birth_date:'1940-01-01',care_grade:'4등급'},{provider:'가상 센터',code:'1234567890'})}});
      }
      if(p.endsWith('/claim-prep'))return route.fulfill({json:{month,through:'',rfidVersion:month===M?1:0,recipients:[]}});
      if(p.endsWith('/manual-records'))return route.fulfill({json:[]});
      if(p.endsWith('/inbox/summary'))return route.fulfill({json:{unreviewed:0,failures:[],lastSuccessAt:{mail:null,notices:null,digest:null}}});
      if(p.endsWith('/context'))return route.fulfill({json:{me:{id:'u',name:'담당자'},assignees:[],members:[],references:[]}});
      if(p.endsWith('/today'))return route.fulfill({json:{todo:[],duties:[],rfidUnchecked:0}});
      if(p.endsWith('/quick-memos'))return route.fulfill({json:{items:[],next:null}});
      if(p.endsWith('/task-maps'))return route.fulfill({json:{templates:[],runs:[],nodes:[],today:'2026-12-20'}});
      if(p.endsWith('/day'))return route.fulfill({json:{date:url.searchParams.get('date'),assignee:'all',plans:[],executions:[]}});
      if(p.endsWith('/month-overview'))return route.fulfill({json:{month,provided:false,payroll:null,missing:0,calendarCount:0}});
      return route.fulfill({json:p.endsWith('/tasks')||p.endsWith('/scheduled-recipients')||p.endsWith('/recipient-document-register')?[]:{rows:[]}});
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'RFID 확인');
    const screen=page.getByRole('region',{name:'RFID 대조'});
    // 재료 줄
    const transferDrop=screen.locator('.ds-file-drop').filter({hasText:'월 전체 전송내역'});
    const calendarDrop=screen.locator('.ds-file-drop').filter({hasText:'급여제공 달력'});
    await transferDrop.getByText(/등록 · 7건/).waitFor({timeout:15000});
    assert.equal(await transferDrop.getAttribute('data-done'),'true');
    await calendarDrop.getByText(/3명 중 2명 등록/).waitFor();
    // 명단
    const list=screen.getByRole('navigation',{name:'수급자 명단'});
    const items=list.locator('li button');
    await items.first().getByText('가상하나').waitFor();
    assert.deepEqual(await items.locator('.rfid-cmp-name').allTextContents(),['가상하나','가상둘','가상셋']);
    assert.equal((await items.nth(0).locator('.rfid-cmp-badge').textContent()).trim(),'2');
    assert.equal((await items.nth(1).locator('.rfid-cmp-badge').textContent()).trim(),'1');
    assert.equal((await items.nth(2).locator('.rfid-cmp-badge').textContent()).trim(),'달력 없음');
    assert.equal(await items.nth(0).getAttribute('aria-current'),'true');
    // 숫자 줄
    const tally=screen.getByRole('group',{name:'결과 숫자'});
    const value=async label=>(await tally.getByRole('button').filter({hasText:label}).locator('strong').textContent()).trim();
    assert.equal(await value('계획'),'4일');
    assert.equal(await value('정상 전송'),'2');
    assert.equal(await value('일정 수정'),'0');
    assert.equal(await value('미전송'),'2');
    // 달력 탭
    assert.equal(await screen.getByRole('tab',{name:'달력'}).getAttribute('aria-selected'),'true');
    const cal=screen.locator('.rfid-cmp-cal');
    assert.deepEqual((await cal.locator('.rfid-cmp-wd').allTextContents()),['월','화','수','목','금','토','일']);
    await cal.locator(`[data-date="${M}-02"]`).getByText('종료 누락').waitFor();
    await cal.locator(`[data-date="${M}-03"]`).getByText('태그 누락').waitFor();
    assert.equal(await cal.locator(`[data-date="${M}-01"]`).getAttribute('data-tone'),'ok');
    const missBtn=tally.getByRole('button').filter({hasText:'미전송'});
    await missBtn.click();
    assert.equal(await missBtn.getAttribute('aria-pressed'),'true');
    assert.deepEqual([...new Set(await cal.locator('[data-tone]').evaluateAll(els=>els.map(e=>e.dataset.tone)))],['miss']);
    await missBtn.click();
    assert.equal(await missBtn.getAttribute('aria-pressed'),'false');
    assert.equal(await cal.locator(`[data-date="${M}-01"]`).getAttribute('data-tone'),'ok');
    // 목록 탭
    await screen.getByRole('tab',{name:'목록'}).click();
    assert.deepEqual((await screen.locator('.rfid-cmp-table thead th').allTextContents()).map(s=>s.trim()),['날짜','계획','전송','비교','결과']);
    assert.equal(await screen.locator('.rfid-cmp-table tbody tr.rfid-cmp-row').count(),4);
    await screen.getByRole('tab',{name:'달력'}).click();
    // 그날 패널과 조치
    const who=name=>list.locator('li button').filter({hasText:name});
    const badge=async name=>(await who(name).locator('.rfid-cmp-badge').textContent()).trim();
    const side=screen.getByRole('complementary',{name:'그날 패널'});
    const cell=d=>cal.locator(`[data-date="${M}-${d}"]`);
    const log=scope=>scope.locator('.rfid-cmp-log li');
    await cell('03').click();
    assert.equal((await side.locator('h3').textContent()).trim(),'12월 3일');
    assert.deepEqual(await side.locator('dt').allTextContents(),['계획','전송','요원']);
    for(const name of ['수기 기록지','롱텀에서 수정함','사유 남기기','처리 중으로 저장'])await side.getByRole('button',{name}).waitFor();
    assert.equal(await side.getByRole('button',{name:'사유 남기기'}).isDisabled(),true);
    await side.getByLabel('사유').selectOption('기타');
    assert.equal(await side.getByRole('button',{name:'사유 남기기'}).isDisabled(),true);
    await side.getByLabel('사유').selectOption('일정 변경');
    await side.getByLabel('메모').fill('가상 메모');
    // 쓰는 중에 다른 수급자를 누르면 확인창, 취소하면 그대로
    let asked='';page.once('dialog',d=>{asked=d.message();void d.dismiss();});
    await who('가상둘').click();
    assert.match(asked,/저장하지 않은/);
    assert.equal(await who('가상하나').getAttribute('aria-current'),'true');
    assert.equal(await side.getByLabel('메모').inputValue(),'가상 메모');
    await side.getByRole('button',{name:'사유 남기기'}).click();
    await cell('03').getByText('조치함').waitFor();
    assert.equal(await cell('03').getAttribute('data-tone'),'resolved');
    await log(side).filter({hasText:'일정 변경 · 가상 메모'}).waitFor();
    assert.equal((await log(side).first().textContent()).trim(),'12/20 담당자 · 일정 변경 · 가상 메모');
    assert.equal(await badge('가상하나'),'1');
    await cell('02').click();
    await side.getByRole('button',{name:'롱텀에서 수정함'}).click();
    await cell('02').getByText('조치함').waitFor();
    await log(side).filter({hasText:'전산 정정'}).waitFor();
    assert.equal(await badge('가상하나'),'✓');
    // 수기 기록지
    await side.getByRole('button',{name:'수기 기록지'}).click();
    const manual=page.getByRole('dialog',{name:'수기 제공기록지 작성'});
    await manual.waitFor();
    await manual.getByRole('button',{name:'닫기'}).click();
    await manual.waitFor({state:'hidden'});
    // 정상 칸
    await cell('01').click();
    await side.getByText('정상 전송').waitFor();
    assert.equal(await side.getByRole('button',{name:'사유 남기기'}).count(),0);
    // 가상둘: 일정 수정 → 처리 중, 같은 날 두 방문
    await who('가상둘').click();
    assert.equal(await cell('05').getAttribute('data-tone'),'edit');
    await cell('05').getByText('일정 수정').waitFor();
    await cell('05').click();
    await side.getByLabel('사유').selectOption('대체 근무');
    await side.getByRole('button',{name:'처리 중으로 저장'}).click();
    await cell('05').getByRole('img',{name:'처리 중'}).waitFor();
    await cell('05').getByText('일정 수정').waitFor();
    assert.equal(await cell('05').getAttribute('data-tone'),'edit');
    assert.equal(await badge('가상둘'),'1');
    await log(side).filter({hasText:'대체 근무'}).waitFor();
    assert.match(await cell('06').textContent(),/외 1건/);
    await cell('06').click();
    assert.equal(await side.locator('.rfid-cmp-visit').count(),2);
    await cell('05').click();
    // 넘침 검사와 스크린샷 (그날 패널 열림): 칸의 시간은 잘리지 않고 칩은 한 줄
    const clipped=await cal.evaluate(el=>[...el.querySelectorAll('.rfid-cmp-plan,.rfid-cmp-sent')].filter(t=>t.offsetParent&&t.scrollWidth>t.clientWidth).map(t=>t.textContent));
    assert.deepEqual(clipped,[],`clipped times at ${viewport.width}`);
    const tall=await cal.evaluate(el=>[...el.querySelectorAll('.rfid-cmp-cell .rfid-cmp-chip')].filter(c=>c.offsetParent&&c.getBoundingClientRect().height>parseFloat(getComputedStyle(c).lineHeight)*1.5+6).map(c=>c.textContent));
    assert.deepEqual(tall,[],`multi-line chips at ${viewport.width}`);
    if(viewport.width===1400){
      const [calRight,sideLeft]=await Promise.all([cal.evaluate(e=>e.getBoundingClientRect().right),side.evaluate(e=>e.getBoundingClientRect().left)]);
      assert.ok(sideLeft>=calRight,`day panel beside calendar (${sideLeft} vs ${calRight})`);
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,`horizontal overflow ${overflow}px at ${viewport.width}`);
    await page.screenshot({path:`/private/tmp/miso-rfid-compare-${viewport.width}.png`,fullPage:true});
    // 목록 탭 펼침
    await screen.getByRole('tab',{name:'목록'}).click();
    await screen.locator('tr.rfid-cmp-row').filter({hasText:'12/05'}).click();
    const act=screen.locator('tr.rfid-cmp-act');
    for(const name of ['수기 기록지','롱텀에서 수정함','사유 남기기'])await act.getByRole('button',{name}).waitFor();
    await log(act).filter({hasText:'대체 근무'}).waitFor();
    const listOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(listOverflow<=1,`list overflow ${listOverflow}px at ${viewport.width}`);
    await page.screenshot({path:`/private/tmp/miso-rfid-compare-list-${viewport.width}.png`,fullPage:true});
    await screen.getByRole('tab',{name:'달력'}).click();
    // 이 수급자 달력 올리기
    await who('가상셋').click();
    await screen.locator('.rfid-cmp-main .rfid-cmp-empty').waitFor();
    assert.equal((await screen.locator('.rfid-cmp-main .rfid-cmp-empty').textContent()).trim(),'이 수급자의 12월 달력이 없습니다.');
    const pick=async(button,file)=>{const c=page.waitForEvent('filechooser');await screen.getByRole('button',{name:button}).click();await (await c).setFiles(file);};
    await pick('이 수급자 달력 올리기',await calendarFile({month:12,name:'가상셋',number:'L3333333333'}));
    await screen.getByRole('button',{name:'달력 1명 등록'}).click();
    await page.waitForFunction(()=>{const b=[...document.querySelectorAll('.rfid-cmp-roster li button')].find(b=>b.textContent.includes('가상셋'));return b&&!b.textContent.includes('달력 없음');});
    // 이 수급자 RFID 올리기
    await who('가상하나').click();
    assert.equal(await value('정상 전송'),'2');
    await pick('이 수급자 RFID 올리기',await compareFile('other.xlsx',[row('가상둘','L2222222222','04','14:00','17:00','14:00','17:00')]));
    await screen.getByRole('alert').getByText(/다른 수급자/).waitFor();
    assert.equal(recipientPuts.length,0);
    let dialogs=0;const onDialog=d=>{dialogs++;void d.dismiss();};page.on('dialog',onDialog);
    await pick('이 수급자 RFID 올리기',await compareFile('bad.xlsx',[row('가상하나','L1111111111','01','09:00','12:00','25:00','12:00')]));
    await screen.getByRole('alert').getByText(/읽지 못한 행 1건/).waitFor();
    assert.equal(recipientPuts.length,0);assert.equal(dialogs,0);page.off('dialog',onDialog);
    await pick('이 수급자 RFID 올리기',await compareFile('good.xlsx',['01','02','03','08'].map(d=>row('가상하나','L1111111111',d,'09:00','12:00','09:00','12:00'))));
    await screen.getByRole('status').getByText(/가상하나 전송내역/).waitFor();
    assert.equal(recipientPuts.length,1);
    assert.equal(recipientPuts[0].fileName,'good.xlsx');
    assert.equal(await value('정상 전송'),'4');
    assert.equal(await value('미전송'),'0');
    await who('가상둘').click();
    assert.equal(await value('정상 전송'),'3');
    assert.equal(await value('일정 수정'),'1');
    assert.equal(await value('미전송'),'0');
    // 수정 전송: 전송수정일이 있는 종료미전송 건은 누락이 아니라 수정 전송으로 따로 센다
    await who('가상하나').click();
    await pick('이 수급자 RFID 올리기',await workerFile('worker.xlsx',[['자동전송','가상하나','L1111111111','01'],['종료미전송','가상하나','L1111111111','02','04'],['자동전송','가상하나','L1111111111','03'],['자동전송','가상하나','L1111111111','08']]));
    await tally.getByRole('button').filter({hasText:'수정 전송'}).locator('strong').getByText('1').waitFor();
    assert.equal(await value('정상 전송'),'3');
    assert.equal(await value('미전송'),'0');
    assert.equal(recipientPuts.at(-1).rows[1].correctedAt,'2026-12-04 18:53');
    assert.equal(await cell('02').getAttribute('data-tone'),'fixed');
    await cell('02').getByText('수정 12/4').waitFor();
    await cell('02').click();
    await side.getByText('수정 전송 · 12/4').waitFor();
    await page.screenshot({path:`tmp/rfid-corrected-${viewport.width}.png`,fullPage:true});
    await cell('02').click();
    await screen.getByRole('tab',{name:'목록'}).click();
    await screen.locator('.rfid-cmp-table tbody tr.rfid-cmp-row').filter({hasText:'12/02'}).getByText('수정 전송 · 12/4').waitFor();
    await screen.getByRole('tab',{name:'달력'}).click();
    // 이 수급자 달력 올리기: 다른 수급자 달력은 등록 대상에서 뺀다
    await who('가상하나').click();
    await pick('이 수급자 달력 올리기',await calendarBundle([{month:12,name:'가상하나',number:'L1111111111',time:'07:00'},{month:12,name:'가상둘',number:'L2222222222',time:'07:00'}]));
    await screen.getByText(/다른 수급자 1명 제외/).waitFor();
    await screen.getByRole('button',{name:'달력 1명 등록'}).waitFor();
    await screen.getByRole('button',{name:'닫기'}).click();
    // 자료 없는 달
    await screen.getByRole('button',{name:'다음 달'}).click();
    await transferDrop.getByText(/등록 전/).waitFor();
    assert.equal(await transferDrop.getAttribute('data-done'),null);
    assert.equal(await calendarDrop.getAttribute('data-done'),null);
    await screen.getByRole('button',{name:'이전 달'}).click();
    await transferDrop.getByText(/등록 · \d+건/).waitFor();
    // 개발자 메뉴의 옛 화면
    await openScreen(page,'RFID 확인(이전)');
    await page.getByRole('region',{name:'RFID 업무 관리'}).waitFor();
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: rfid compare view materials, roster, tally filter, calendar/list tabs, day actions and history, per-recipient calendar/RFID upload, corrected transmissions, empty month, legacy menu (1400, 390)');
}finally{await browser?.close();await server.close();}
