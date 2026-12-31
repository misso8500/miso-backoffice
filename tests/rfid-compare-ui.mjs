// R6c RFID 확인 새 화면: 재료 줄, 명단, 숫자 줄, 달력·목록 탭. 모든 API는 가상 응답(가상 이름)이다.
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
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
// 첫 묶음은 청구 규칙 전 달(2026-11)이 지금과 같은지 본다. 일정 변경 묶음과 청구 묶음은 2026-12.
let M='2026-11';
const shots='.superpowers/sdd/2026-12-30-rfid-claim-reasons/shots';mkdirSync(shots,{recursive:true});
const plan=(d,start,end)=>({date:`${M}-${d}`,start,end,kind:'방문요양',worker:'가상요원'});
const person=(id,name,careNumber,schedule)=>({id,name,careNumber,schedule,careGrade:'4등급',reductionType:'일반',identityLabel:'',enabled:true,selected:true,serviceStartDate:'2026-01-01',serviceEndDate:'2026-12-31',document:{version:0,settings:emptyRfidSettings(),records:{}}});
const sent=(number,name,d,start,end)=>({number,name,worker:'가상요원',kind:'정상',service:'방문요양',minutes:end?180:null,start:`${M}-${d} ${start}:00`,end:end?`${M}-${d} ${end}:00`:null,active:true});
const freshPeople=()=>[
  person('a','가상하나','L1111111111',[plan('01','09:00','12:00'),plan('02','09:00','12:00'),plan('03','09:00','12:00'),plan('08','09:00','12:00')]),
  person('b','가상둘','L2222222222',[plan('04','14:00','17:00'),plan('05','14:00','17:00'),plan('06','09:00','10:00'),plan('06','14:00','15:00')]),
  person('c','가상셋','L3333333333',[]),
];
const freshTransfers=()=>[sent('L1111111111','가상하나','01','09:01','12:02'),sent('L1111111111','가상하나','02','09:00',null),sent('L1111111111','가상하나','08','09:00','12:00'),
  sent('L2222222222','가상둘','04','14:00','17:00'),sent('L2222222222','가상둘','05','15:00','17:00'),sent('L2222222222','가상둘','06','09:00','10:00'),{...sent('L2222222222','가상둘','06','14:00','15:00'),service:'방문목욕'}];
// 2026-12부터 같은 급여 두 번은 1일 2회로 판정한다. 06일은 '같은 날 두 방문' 배치만 보려고 급여를 달리 둔다(1일 2회 화면은 Task 7).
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
  rows.forEach(([kind,who,number,d,fixed],i)=>sheet.addRow([i+1,kind,who+'\n\n(N)',number,'가상요원\n\n(Y)',...[`09:00`,`12:00`,`09:00`,`12:00`].map(t=>`${M.replace('-','.')}.${d}\n\n${t}`),fixed?`${M.replace('-','.')}.${fixed}\n\n18:53`:'']));
  return {name,mimeType:xlsxType,buffer:Buffer.from(await book.xlsx.writeBuffer())};
}
const row=(name,number,d,ps,pe,as,ae)=>[name,number,'가상요원','정상',`${M.replace('-','.')}.${d} ${ps}`,`${M.replace('-','.')}.${d} ${pe}`,`${M.replace('-','.')}.${d} ${as}`,`${M.replace('-','.')}.${d} ${ae}`];
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1400,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    M='2026-11';
    const people=freshPeople();let transfers=freshTransfers(),rfidVersion=1;const events=[],recipientPuts=[];
    await page.clock.install({time:new Date('2026-11-20T03:00:00Z')});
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
        return route.fulfill({json:{version:rfidVersion,updatedAt:`${M}-20T03:00:00Z`,rows:transfers,replaced:{number:body.number,before,after:body.rows.length}}});
      }
      if(p.endsWith('/rfid-imports'))return route.fulfill({json:month===M?{version:rfidVersion,updatedAt:'2026-12-19T01:00:00Z',through:`${M}-19T23:59`,rows:transfers,replacements:[]}:{version:0,updatedAt:null,rows:[],replacements:[]}});
      if(p.endsWith('/calendar-reviews')){
        if(method==='PUT'){
          const body=route.request().postDataJSON();
          const [number,name,date,plan,actual,flags]=JSON.parse(body.signature);
          const id=body.previous?events.find(e=>e.seq===body.previous).id:events.length+1;
          events.push({...body,seq:events.length+1,id,item:{number,name,date,plan,actual,flags},at:`${M}-20T03:00:00Z`,actor:'담당자'});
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
    // 청구 규칙 전 달: 서비스관리자 RFID 칸은 있고 일정 없는 날 기입은 없다.
    await screen.locator('.ds-file-drop').filter({hasText:'서비스관리자 RFID'}).getByText('등록 전',{exact:false}).waitFor();
    assert.equal(await screen.getByRole('button',{name:'일정 없는 날 기입'}).count(),0);
    // 명단
    const list=screen.getByRole('navigation',{name:'수급자 명단'});
    const items=list.locator('li button');
    await items.first().getByText('가상둘').waitFor();
    // 가나다순: 열린 건이 많은 가상하나(2건)도 위로 올라가지 않는다.
    assert.deepEqual(await items.locator('.rfid-cmp-name').allTextContents(),['가상둘','가상셋','가상하나']);
    assert.equal((await items.nth(0).locator('.rfid-cmp-badge').textContent()).trim(),'1');
    assert.equal((await items.nth(1).locator('.rfid-cmp-badge').textContent()).trim(),'달력 없음');
    assert.equal((await items.nth(2).locator('.rfid-cmp-badge').textContent()).trim(),'2');
    assert.equal(await items.nth(0).getAttribute('aria-current'),'true');
    await items.nth(2).click();
    assert.equal(await items.nth(2).getAttribute('aria-current'),'true');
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
    assert.equal((await side.locator('h3').textContent()).trim(),`${Number(M.slice(5))}월 3일`);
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
    assert.equal((await log(side).first().textContent()).trim(),`${M.slice(5)}/20 담당자 · 일정 변경 · 가상 메모`);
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
    await screen.locator('tr.rfid-cmp-row').filter({hasText:`${M.slice(5)}/05`}).click();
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
    assert.equal((await screen.locator('.rfid-cmp-main .rfid-cmp-empty').textContent()).trim(),`이 수급자의 ${Number(M.slice(5))}월 달력이 없습니다.`);
    const pick=async(button,file)=>{const c=page.waitForEvent('filechooser');await screen.getByRole('button',{name:button}).click();await (await c).setFiles(file);};
    // 그 수급자 파일을 골랐으므로 확인 없이 바로 등록·교체하고 바뀐 날을 알린다.
    await pick('이 수급자 달력 올리기',await calendarFile({month:Number(M.slice(5)),name:'가상셋',number:'L3333333333'}));
    await screen.getByText(/가상셋 달력을 교체했습니다 · 바뀐 날 \d+일/).first().waitFor();
    assert.equal(await screen.getByRole('button',{name:'달력 1명 등록'}).count(),0);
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
    // 수정 전송: 전송수정일이 있는 전송수정 건은 누락이 아니라 수정 전송으로 따로 센다(2026-12부터 구분이 종료미전송이면 수정일이 있어도 종료미전송으로 남는다)
    await who('가상하나').click();
    await pick('이 수급자 RFID 올리기',await workerFile('worker.xlsx',[['자동전송','가상하나','L1111111111','01'],['전송수정','가상하나','L1111111111','02','04'],['자동전송','가상하나','L1111111111','03'],['자동전송','가상하나','L1111111111','08']]));
    await tally.getByRole('button').filter({hasText:'수정 전송'}).locator('strong').getByText('1').waitFor();
    assert.equal(await value('정상 전송'),'3');
    assert.equal(await value('미전송'),'0');
    assert.equal(recipientPuts.at(-1).rows[1].correctedAt,`${M}-04 18:53`);
    assert.equal(await cell('02').getAttribute('data-tone'),'fixed');
    await cell('02').getByText(`수정 ${Number(M.slice(5))}/4`).waitFor();
    await cell('02').click();
    await side.getByText(`수정 전송 · ${Number(M.slice(5))}/4`).waitFor();
    await page.screenshot({path:`tmp/rfid-corrected-${viewport.width}.png`,fullPage:true});
    await cell('02').click();
    await screen.getByRole('tab',{name:'목록'}).click();
    await screen.locator('.rfid-cmp-table tbody tr.rfid-cmp-row').filter({hasText:`${M.slice(5)}/02`}).getByText(`수정 전송 · ${Number(M.slice(5))}/4`).waitFor();
    await screen.getByRole('tab',{name:'달력'}).click();
    // 이 수급자 달력 올리기: 다른 수급자 달력은 등록 대상에서 뺀다
    await who('가상하나').click();
    await pick('이 수급자 달력 올리기',await calendarBundle([{month:Number(M.slice(5)),name:'가상하나',number:'L1111111111',time:'07:00'},{month:Number(M.slice(5)),name:'가상둘',number:'L2222222222',time:'07:00'}]));
    await screen.getByText(/가상하나 달력을 교체했습니다 · 바뀐 날 \d+일/).first().waitFor();
    assert.equal(await screen.getByRole('button',{name:'달력 1명 등록'}).count(),0);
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
  // 일정 변경: 시간 변경·취소·대체·되돌리기, 사유 없으면 저장 막힘, 서버 409 안내, 같은 시간 충돌(클라이언트 검사)
  for(const viewport of [{width:1400,height:1000},{width:390,height:844}]){
    M='2026-12';
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    const people=[person('a','가상하나','L1111111111',[plan('01','09:00','12:00'),plan('03','09:00','12:00'),plan('08','09:00','12:00'),plan('10','09:00','12:00')])];
    const transfers=[sent('L1111111111','가상하나','01','09:00','12:00'),sent('L1111111111','가상하나','03','14:00','17:00'),sent('L1111111111','가상하나','10','09:00','12:00')];
    const changes=[],posts=[],shares=[],sharePosts=[];let clock=0;
    await page.clock.install({time:new Date('2026-12-20T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,month=url.searchParams.get('month'),method=route.request().method();
      if(p.endsWith('/schedule-changes')){
        if(method==='GET'){assert.equal(url.searchParams.get('recipientId'),null,'일정 변경은 수급자별이 아니라 그 달 전체를 한 번에 받는다');return route.fulfill({json:{changes:month===M?changes:[],shares:month===M?shares:[]}});}
        const body=route.request().postDataJSON();posts.push(body);
        if(body.reason==='충돌')return route.fulfill({status:409,json:{error:'이 변경 요청은 이미 다른 내용으로 처리되었습니다.'}});
        const change={id:body.requestId,month:body.month,recipientId:body.recipientId,date:body.date,kind:body.kind,before:body.before,after:body.after,...(body.targetId?{targetId:body.targetId}:{}),reason:body.reason,actorId:'u',actorName:'담당자',createdAt:new Date(Date.UTC(2026,11,20,3,10+clock++)).toISOString()};
        changes.push(change);return route.fulfill({json:{change}});
      }
      if(p.endsWith('/service-workers'))return route.fulfill({json:{workers:[{id:'c1',name:'가상요원',enabled:true,isDraft:false},{id:'c2',name:'박가상',enabled:true,isDraft:false},{id:'c3',name:'퇴사가상',enabled:false,isDraft:false}]}});
      if(p.endsWith('/schedule-change-shares')){
        const body=route.request().postDataJSON();sharePosts.push(body);
        const share={id:body.requestId,recipientId:body.recipientId,changeIds:body.changeIds,actorName:'담당자',createdAt:new Date(Date.UTC(2026,11,20,4,clock++)).toISOString()};
        shares.push(share);return route.fulfill({json:{share}});
      }
      if(p.endsWith('/rfid'))return route.fulfill({json:{month,rows:month===M?people:people.map(r=>({...r,schedule:[]}))}});
      if(p.endsWith('/rfid-imports'))return route.fulfill({json:month===M?{version:1,updatedAt:'2026-12-19T01:00:00Z',through:`${M}-19T23:59`,rows:transfers,replacements:[]}:{version:0,updatedAt:null,rows:[],replacements:[]}});
      if(p.endsWith('/calendar-reviews'))return route.fulfill({json:[]});
      if(p.endsWith('/service-month'))return route.fulfill({json:{month,version:1,updatedAt:null,rows:people.map(r=>({id:r.id,name:r.name,schedule:month===M?r.schedule:[]}))}});
      if(p.endsWith('/claim-prep'))return route.fulfill({json:{month,through:'',rfidVersion:1,recipients:[]}});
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
    const screen=page.getByRole('region',{name:'RFID 대조'}),cal=screen.locator('.rfid-cmp-cal'),cell=d=>cal.locator(`[data-date="${M}-${d}"]`);
    const side=screen.getByRole('complementary',{name:'그날 패널'}),dlg=page.getByRole('dialog',{name:'일정 변경'});
    const tally=screen.getByRole('group',{name:'결과 숫자'});
    const value=async label=>(await tally.getByRole('button').filter({hasText:label}).locator('strong').textContent()).trim();
    await screen.getByText('이번 달 변경 0건').waitFor({timeout:15000});
    assert.notEqual(await cell('03').getAttribute('data-tone'),'ok');
    // 시간 변경
    await cell('03').click();
    await side.getByText('이 날의 변경 기록은 없습니다.').waitFor();
    await side.getByRole('button',{name:'일정 변경'}).click();
    await dlg.waitFor();
    await dlg.getByText('지난 날짜도 기록할 수 있어요 · 기록한 시각이 함께 남습니다').waitFor();
    assert.equal(await dlg.getByRole('radio',{name:'시간 변경'}).getAttribute('aria-checked'),'true');
    const save=dlg.getByRole('button',{name:'저장'});
    assert.equal(await save.isDisabled(),true);
    await dlg.getByLabel('시작').fill('14:00');await dlg.getByLabel('끝').fill('17:00');
    assert.equal(await save.isDisabled(),true);
    await dlg.getByLabel(/사유/).fill('   ');
    assert.equal(await save.isDisabled(),true);
    await dlg.getByLabel(/사유/).fill('보호자 병원 동행');
    if(viewport.width===1400)await page.screenshot({path:'tmp/schedule-change-impl-1440-dialog.png'});
    await save.click();
    await dlg.waitFor({state:'hidden'});
    assert.equal(posts.at(-1).kind,'time');assert.deepEqual(posts.at(-1).after,{date:`${M}-03`,start:'14:00',end:'17:00'});
    await screen.getByText('이번 달 변경 1건').waitFor();
    await cell('03').locator('.rfid-cmp-tag').getByText('변경').waitFor();
    assert.equal(await cell('03').getAttribute('data-tone'),'ok','verdict uses the new time');
    if(viewport.width===1400){
      assert.equal((await cell('03').locator('.rfid-cmp-old').textContent()).trim(),'09:00–12:00');
      assert.equal(await cell('03').locator('.rfid-cmp-old').evaluate(e=>getComputedStyle(e).textDecorationLine),'line-through');
      assert.equal((await cell('03').locator('.rfid-cmp-new').textContent()).trim(),'14:00–17:00');
    }else assert.equal((await cell('03').locator('.rfid-cmp-mk').textContent()).trim(),'시간');
    const hist=side.locator('.sc-hist li');
    assert.equal(await hist.count(),1);
    assert.match(await hist.first().textContent(),/시간 변경적용 중09:00–12:00 → 14:00–17:00사유 보호자 병원 동행바꾼 사람 담당자 · 기록 12\/20 12:10/);
    // 같은 시간 충돌은 저장 전에 막는다
    await side.getByRole('button',{name:'일정 변경'}).click();
    await dlg.getByRole('radio',{name:'방문 추가'}).click();
    await dlg.getByLabel('시작').fill('14:00');await dlg.getByLabel('끝').fill('17:00');
    await dlg.getByLabel(/사유/).fill('중복');
    const count=posts.length;
    await dlg.getByRole('button',{name:'저장'}).click();
    await dlg.getByRole('alert').getByText('같은 날 같은 시간 방문이 이미 있어요').waitFor();
    assert.equal(posts.length,count);
    // 서버 409 안내
    await dlg.getByLabel('시작').fill('18:00');await dlg.getByLabel('끝').fill('19:00');
    await dlg.getByLabel(/사유/).fill('충돌');
    await dlg.getByRole('button',{name:'저장'}).click();
    await dlg.getByRole('alert').getByText('이 변경 요청은 이미 다른 내용으로 처리되었습니다.').waitFor();
    await dlg.getByRole('button',{name:'취소'}).click();
    await dlg.waitFor({state:'hidden'});
    // 방문 취소
    await cell('08').click();
    await side.getByRole('button',{name:'일정 변경'}).click();
    await dlg.getByRole('radio',{name:'방문 취소'}).click();
    assert.equal(await dlg.getByLabel('시작').count(),0);
    await dlg.getByLabel(/사유/).fill('보호자 입원');
    await dlg.getByRole('button',{name:'저장'}).click();
    await dlg.waitFor({state:'hidden'});
    if(viewport.width===1400)await cell('08').getByText('취소됨').waitFor();else await cell('08').locator('.rfid-cmp-mk').getByText('취소').waitFor();
    if(viewport.width===1400)assert.equal(await value('취소'),'1');
    assert.equal(await value('미전송'),'0');
    // 요양보호사 대체
    await cell('10').click();
    await side.getByRole('button',{name:'일정 변경'}).click();
    await dlg.getByRole('radio',{name:'요양보호사 대체'}).click();
    assert.deepEqual(await dlg.getByLabel('요양보호사').locator('option').allTextContents(),['박가상'],'roster only, without the current worker or retired staff');
    await dlg.getByLabel('요양보호사').selectOption({label:'박가상'});
    await dlg.getByLabel(/사유/).fill('요양보호사 병가');
    await dlg.getByRole('button',{name:'저장'}).click();
    await dlg.waitFor({state:'hidden'});
    assert.deepEqual(posts.at(-1).after.worker,{id:'c2',name:'박가상'});
    await cell('10').getByText('요원 박가상').waitFor();
    await screen.getByText('이번 달 변경 3건').waitFor();
    await cell('03').click();
    await page.screenshot({path:viewport.width===1400?'tmp/schedule-change-impl-1440-main.png':'tmp/schedule-change-impl-390.png',fullPage:viewport.width!==1400});
    // 되돌리기
    let asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
    await side.locator('.sc-hist li').first().getByRole('button',{name:'되돌리기'}).click();
    await side.locator('.sc-hist li.is-rev').waitFor();
    assert.match(asked,/되돌릴까요/);
    assert.equal(posts.at(-1).kind,'revert');assert.equal(posts.at(-1).targetId,posts[0].requestId);
    assert.match(await side.locator('.sc-hist li.is-rev').textContent(),/되돌림 12\/20 12:/);
    assert.equal(await side.locator('.sc-hist li').count(),1,'revert records are not listed');
    assert.equal(await side.getByRole('button',{name:'되돌리기'}).count(),0);
    await screen.getByText('이번 달 변경 2건').waitFor();
    assert.equal(await cell('03').locator('.rfid-cmp-tag').count(),0);
    assert.notEqual(await cell('03').getAttribute('data-tone'),'ok');
    // 카톡용 이미지: 보내지 않은 변경만 기본 체크, 내려받으면 보냄 기록, 다음 이미지는 그 뒤 변경만
    const img=page.getByRole('dialog',{name:'카톡용 이미지'});
    const checked=async()=>(await img.getByRole('checkbox').evaluateAll(list=>list.map(e=>[e.closest('label').textContent.trim(),e.checked])));
    await screen.getByRole('button',{name:'카톡용 이미지'}).click();
    await img.getByRole('img').waitFor();
    assert.deepEqual((await checked()).map(([t,c])=>[t.slice(0,5).trim(),c]),[['12/8',true],['12/10',true]],'reverted unsent change is not offered');
    if(viewport.width===1400)await page.screenshot({path:'tmp/schedule-change-image-impl-1440-dialog.png'});
    else await page.screenshot({path:'tmp/schedule-change-image-impl-390-dialog.png'});
    let download=page.waitForEvent('download');
    await img.getByRole('button',{name:'내려받기'}).click();
    assert.equal((await download).suggestedFilename(),`${M}_가상하나_일정변경.png`);
    await img.getByRole('status').getByText('변경 2건을 보냄으로 기록했어요',{exact:false}).waitFor();
    assert.deepEqual(sharePosts.at(-1).changeIds,changes.filter(c=>['2026-12-08','2026-12-10'].includes(c.date)&&c.kind!=='revert').map(c=>c.id));
    if(viewport.width===1400){
      const src=await img.getByRole('img').getAttribute('src');
      const b64=await page.evaluate(async u=>{const b=await (await fetch(u)).blob();return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(String(f.result).split(',')[1]);f.readAsDataURL(b);});},src);
      writeFileSync('tmp/schedule-change-image-impl-first.png',Buffer.from(b64,'base64'));
    }
    await img.getByRole('button',{name:'닫기'}).click();await img.waitFor({state:'hidden'});
    await cell('01').click();
    await side.getByRole('button',{name:'일정 변경'}).click();
    await dlg.getByLabel('시작').fill('10:00');await dlg.getByLabel('끝').fill('13:00');
    await dlg.getByLabel(/사유/).fill('병원 진료');
    await dlg.getByRole('button',{name:'저장'}).click();await dlg.waitFor({state:'hidden'});
    await screen.getByRole('button',{name:'카톡용 이미지'}).click();
    await img.getByRole('img').waitFor();
    const second=await checked();
    assert.deepEqual(second.map(([t,c])=>[t.slice(0,5).trim(),c]),[['12/1',true],['12/8',false],['12/10',false]],'only the change after the last image is picked');
    assert.ok(second[1][0].includes('보냄'));
    if(viewport.width===1400){
      await page.waitForTimeout(300);
      const src=await img.getByRole('img').getAttribute('src');
      const b64=await page.evaluate(async u=>{const b=await (await fetch(u)).blob();return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(String(f.result).split(',')[1]);f.readAsDataURL(b);});},src);
      writeFileSync('tmp/schedule-change-image-impl-second.png',Buffer.from(b64,'base64'));
    }
    download=page.waitForEvent('download');
    await img.getByRole('button',{name:'내려받기'}).click();await download;
    await img.getByRole('status').getByText('변경 1건을',{exact:false}).waitFor();
    assert.deepEqual(sharePosts.at(-1).changeIds,[changes.at(-1).id]);
    await img.getByRole('button',{name:'닫기'}).click();await img.waitFor({state:'hidden'});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,`horizontal overflow ${overflow}px at ${viewport.width}`);
    assert.deepEqual(errors,[]);await page.close();
  }
  // 청구 규칙 달(2026-12~): 두 파일 한 번에 받기, 항목별 사유·청구 입력, 일정 없는 날 기입, 서비스관리자 RFID. 모두 가상 자료.
  for(const viewport of [{width:1400,height:1000},{width:390,height:844}]){
    M='2026-12';
    const wide=viewport.width===1400;
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    const people=[person('a','가상하나','L1111111111',[plan('01','09:00','12:00'),plan('03','09:00','12:00'),plan('04','09:00','12:00'),plan('09','09:00','12:30'),plan('11','09:00','12:00'),plan('12','09:00','11:00'),plan('12','14:00','15:30'),plan('15','09:00','11:00'),plan('15','14:00','15:30'),plan('16','09:00','12:00')]),
      person('b','가상둘','L2222222222',[plan('05','09:00','12:00')])];
    const L1='L1111111111';
    const transfers=[sent(L1,'가상하나','01','09:01','12:02'),{...sent(L1,'가상하나','03','09:07','12:02'),worker:'박가상',outside:true},
      {...sent(L1,'가상하나','04','09:02','11:58'),kind:'전송수정',correctedAt:`${M}-05 10:00`},
      {...sent(L1,'가상하나','09','08:55','12:40'),minutes:225,kind:'전송수정',correctedAt:`${M}-10 09:00`},
      sent(L1,'가상하나','11','09:00','12:00'),{...sent(L1,'가상하나','12','09:00','11:00'),minutes:120},{...sent(L1,'가상하나','12','14:00','15:30'),minutes:90},
      // 15일: 1일 2회 두 방문 중 첫 방문은 요양보호사도 달라(그 밖의 차이) 입력 칸을 둘째 방문에 둔다.
      {...sent(L1,'가상하나','15','09:00','10:59'),minutes:119,kind:'자동전송',worker:'박가상'},{...sent(L1,'가상하나','15','14:00','15:30'),minutes:90},
      {...sent(L1,'가상하나','16','09:45',null),kind:'종료미전송'},{...sent(L1,'가상하나','21','13:10','15:05'),outside:true,active:false},
      sent('L2222222222','가상둘','05','09:00','12:00')];
    let version=3;
    let sources=wide?{worker:{fileName:'w.xlsx',updatedAt:`${M}-19T05:20:00Z`,count:9}}:{realtime:{fileName:'r.xlsx',updatedAt:`${M}-19T05:21:00Z`,count:10}};
    const events=[],puts=[],reviewPuts=[],reviewCancels=[],directPosts=[],cancelPosts=[],notePuts=[],managerPuts=[];
    const mgrVisit={key:'k11',noteKey:'manager|k11',manager:'가상관리자',name:'가상하나',number:L1,worker:'가상요원',service:'방문요양',minutes:20,date:`${M}-11`,start:'08:50',end:'09:10',plans:[{start:'09:00',end:'12:00',worker:'가상요원'}],result:'outside',mark:'open',reason:'',note:''};
    const prep=()=>({month:M,through:'',rfidVersion:version,manager:{version:1,fileName:'m.xlsx',updatedAt:`${M}-19T06:00:00Z`,counts:{total:1,ok:0,open:mgrVisit.mark==='open'?1:0,reasoned:mgrVisit.mark==='reason'?1:0}},
      missingManager:[{name:'가상둘',careNumber:'L2222222222'}],
      recipients:[{key:L1,name:'가상하나',careNumber:L1,hasCalendar:true,open:0,reasoned:0,days:[],changes:[],manager:[mgrVisit],claims:[],reasonLog:[],autoIncluded:[],missingReasons:0}]});
    const {compareCalendar}=await import('../shared/calendar-comparison.mjs');
    const {reviewCases,evidence}=await import('../shared/calendar-exceptions.mjs');
    await page.clock.install({time:new Date('2026-12-20T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,month=url.searchParams.get('month'),method=route.request().method();
      const at=`${M}-20T03:00:00Z`;
      if(p.endsWith('/rfid'))return route.fulfill({json:{month,rows:month===M?people:people.map(r=>({...r,schedule:[]}))}});
      if(p.endsWith('/rfid-imports')){
        if(method==='PUT'){
          const body=route.request().postDataJSON();puts.push(body);
          assert.equal(body.version,version);
          version++;sources={...sources,[body.source]:{fileName:body.fileName,updatedAt:`${M}-20T03:0${puts.length}:00Z`,count:body.rows.length}};
          return route.fulfill({json:{version,updatedAt:at,rows:transfers,sources,replacedRecipientsDropped:body.source==='realtime'?1:0}});
        }
        return route.fulfill({json:month===M?{version,updatedAt:`${M}-19T05:21:00Z`,through:`${M}-19T23:59`,rows:transfers,sources,replacements:[]}:{version:0,updatedAt:null,rows:[],replacements:[]}});
      }
      if(p.endsWith('/calendar-reviews/cancel')){
        const body=route.request().postDataJSON();reviewCancels.push(body);
        const last=events.filter(e=>e.id===body.id).at(-1);
        assert.equal(last.seq,body.previous);
        events.push({id:body.id,seq:events.length+1,item:last.item,orphan:last.orphan,cancelled:true,reason:'',note:'',done:false,at,actor:'담당자'});
        return route.fulfill({json:events});
      }
      if(p.endsWith('/calendar-reviews/direct/cancel')){
        const body=route.request().postDataJSON();cancelPosts.push(body);
        const last=events.filter(e=>e.id===body.id).at(-1);
        assert.equal(last.seq,body.previous);
        events.push({...last,seq:events.length+1,cancelled:true,at});
        return route.fulfill({json:events});
      }
      if(p.endsWith('/calendar-reviews/direct')){
        const body=route.request().postDataJSON();directPosts.push(body);
        const seq=events.length+1,worker={c1:'가상요원',c2:'박가상'}[body.claim.workerId];
        events.push({id:seq,seq,item:{number:body.number,name:'가상하나',date:body.date,plan:null,actual:null,flags:['직접 입력']},orphan:true,direct:true,
          claim:{kind:body.claim.kind,start:body.claim.start,end:body.claim.end,worker:{id:body.claim.workerId,name:worker}},reason:body.reason,note:body.note,done:true,at,actor:'담당자',requestId:body.requestId});
        return route.fulfill({json:events});
      }
      if(p.endsWith('/calendar-reviews')){
        if(method==='PUT'){
          const body=route.request().postDataJSON();reviewPuts.push(body);
          assert.ok(!(body.claim&&body.sameDay),'claim and sameDay never together');
          const report=compareCalendar(people,transfers,'2026-12-20T12:00:00',`${M}-19T23:59`,{claimRules:true});
          const cases=reviewCases(report,events,{claimRules:true});
          const target=cases.find(c=>evidence(c.item)===body.signature);
          const targets=body.sameDay?[target,...cases.filter(c=>c!==target&&c.open&&c.item.date===target.item.date&&c.item.flags.includes('1일 2회'))]:[target];
          for(const t of targets){const seq=events.length+1;events.push({id:t.history[0]?.id??seq,seq,item:t.item,orphan:false,reason:body.reason,note:body.note,done:body.done,at,actor:'담당자',...(body.fix?{fix:body.fix}:{}),...(body.excluded?{excluded:true}:{}),...(body.claim?{claim:{...body.claim,worker:{id:body.claim.workerId,name:'가상요원'}}}:{})});}
        }
        return route.fulfill({json:month===M?events:[]});
      }
      if(p.endsWith('/service-workers'))return route.fulfill({json:{workers:[{id:'c1',name:'가상요원',enabled:true,isDraft:false},{id:'c2',name:'박가상',enabled:true,isDraft:false},{id:'c3',name:'퇴사가상',enabled:false,isDraft:false}]}});
      if(p.endsWith('/claim-prep-notes')){
        const body=route.request().postDataJSON();notePuts.push(body);
        Object.assign(mgrVisit,{mark:body.reason?'reason':'open',reason:body.reason,note:body.note});
        return route.fulfill({json:prep()});
      }
      if(p.endsWith('/manager-rfid')){managerPuts.push(route.request().postDataJSON());return route.fulfill({json:prep()});}
      if(p.endsWith('/claim-prep'))return route.fulfill({json:month===M?prep():{month,through:'',rfidVersion:0,manager:null,missingManager:[],recipients:[]}});
      if(p.endsWith('/schedule-changes'))return route.fulfill({json:{changes:[],shares:[]}});
      if(p.endsWith('/service-month'))return route.fulfill({json:{month,version:1,updatedAt:null,rows:people.map(r=>({id:r.id,name:r.name,schedule:month===M?r.schedule:[]}))}});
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
    const screen=page.getByRole('region',{name:'RFID 대조'}),cal=screen.locator('.rfid-cmp-cal'),cell=d=>cal.locator(`[data-date="${M}-${d}"]`);
    const side=screen.getByRole('complementary',{name:'그날 패널'}),list=screen.getByRole('navigation',{name:'수급자 명단'});
    const tally=screen.getByRole('group',{name:'결과 숫자'});
    const value=async label=>(await tally.getByRole('button').filter({hasText:label}).locator('strong').textContent()).trim();
    // 재료 줄: 출처별 올린 시각과 건수, 한쪽이 없을 때 안내
    const transferDrop=screen.locator('.ds-file-drop').filter({hasText:'월 전체 전송내역'});
    await transferDrop.locator('.rfid-cmp-files li').first().waitFor({timeout:15000});
    const files=async()=>(await transferDrop.locator('.rfid-cmp-files li').allTextContents()).map(t=>t.replace(/\s+/g,' ').trim());
    if(wide){
      assert.deepEqual(await files(),['✓요양요원전송내역 롱텀에서 고친 시간·전송수정일12/19 14:20 · 9건','–실시간전송내용 계획 외 전송 확인용없음']);
      await transferDrop.getByRole('note').getByText('실시간전송내용을 함께 올리면 계획 외 전송도 확인합니다.',{exact:true}).waitFor();
    }else{
      await transferDrop.getByRole('note').getByText('요양요원전송내역을 올리면 롱텀에서 고친 시간과 전송수정일을 함께 봅니다.',{exact:true}).waitFor();
    }
    const managerDrop=screen.locator('.ds-file-drop').filter({hasText:'서비스관리자 RFID'});
    await managerDrop.getByText('12/19 등록 · 1건',{exact:false}).waitFor();
    await managerDrop.getByText('달력 시간 밖 1 · 방문 없음 1명',{exact:false}).waitFor();
    // 명단은 가나다순(#90)이라 처음엔 가상둘이 골라진다. 판정이 많은 가상하나로 옮겨 본다.
    await list.getByRole('button').filter({hasText:'가상하나'}).click();
    // 숫자 줄(청구 규칙 달)
    assert.deepEqual(await tally.getByRole('button').locator('span').allTextContents(),['계획','정상 전송','전송수정','사유 필요','미전송']);
    assert.deepEqual([await value('계획'),await value('정상 전송'),await value('전송수정'),await value('사유 필요'),await value('미전송')],['8일','2','2','7','3']);
    assert.equal(await cell('11').locator('.rfid-cmp-mg').textContent(),'관 08:50–09:10');
    assert.equal(await cell('11').getAttribute('data-tone'),'mgr');
    // 색과 스티커(2026-12-31 시안): 미전송 빨강, 종료미전송·전송수정 주황, ! 롱텀 수정 필요, ✓ 수정됨.
    assert.equal(await cell('16').getAttribute('data-tone'),'orange');
    assert.equal(await cell('16').locator('.rfid-cmp-stk').getAttribute('data-k'),'need');
    assert.equal(await cell('04').getAttribute('data-tone'),'orange');
    assert.equal(await cell('04').locator('.rfid-cmp-stk').getAttribute('data-k'),'done');
    await cell('11').getByText('관리자 달력 시간 밖').waitFor();
    // 두 파일을 한 번에: 형식을 보고 요양요원전송내역 먼저
    const realtime=await (async()=>{const b=new ExcelJS.Workbook(),s=b.addWorksheet('전송');s.addRow(['구분','수급자 성명','인정번호','요양요원','급여종류','총시간','시작시간','종료시간','사용여부']);
      s.addRow(['자동전송','가상하나',L1,'가상요원','방문요양','180',`${M}-01 09:01:00`,`${M}-01 12:02:00`,'사용']);return {name:'realtime.xlsx',mimeType:xlsxType,buffer:Buffer.from(await b.xlsx.writeBuffer())};})();
    const worker=await (async()=>{const b=new ExcelJS.Workbook(),s=b.addWorksheet('전송');
      const top=['NO','구분','수급자\n성명\n(서명)','인정관리번호','요양\n요원\n(서명)','급여\n종류','총시간','급여계약통보','급여계약통보','서비스제공','서비스제공','전송\n수정일','사용여부'];
      s.addRow(top);s.addRow(top.map((v,i)=>[7,9].includes(i)?'시작':[8,10].includes(i)?'종료':v));
      s.addRow([1,'자동전송','가상하나 (Y)',L1,'가상요원 (Y)','요양','181분','2026.12.01 09:00:00','2026.12.01 12:00:00','2026.12.01 09:01:00','2026.12.01 12:02:00','','사용']);
      s.addRow([2,'자동전송','가상하나 (Y)',L1,'가상요원 (Y)','요양','180분','2026.12.11 09:00:00','2026.12.11 12:00:00','2026.12.11 09:00:00','2026.12.11 12:00:00','','사용']);
      return {name:'worker.xlsx',mimeType:xlsxType,buffer:Buffer.from(await b.xlsx.writeBuffer())};})();
    await transferDrop.getByLabel('월 전체 전송내역',{exact:true}).setInputFiles([realtime,worker]);
    await screen.getByRole('status').getByText('요양요원전송내역 2건 · 실시간전송내용 1건 등록',{exact:false}).waitFor();
    assert.deepEqual(puts.map(b=>[b.source,b.fileName,b.rows.length]),[['worker','worker.xlsx',2],['realtime','realtime.xlsx',1]]);
    assert.ok(puts.every(b=>!b.rows.some(r=>'source' in r)));
    await screen.getByText('이 수급자 RFID 올리기로 바꾼 내용 1건은 새 월 전체 자료로 바뀌었습니다.',{exact:false}).waitFor();
    assert.equal(await transferDrop.getByRole('note').count(),0);
    // 파일 하나만 놓아도 된다
    await transferDrop.getByLabel('월 전체 전송내역',{exact:true}).setInputFiles([worker]);
    await screen.getByRole('status').getByText('요양요원전송내역 2건 등록',{exact:false}).waitFor();
    assert.deepEqual(puts.at(-1).source,'worker');
    // 미전송: 태그미전송·시작미전송 → 시간·요양보호사·사유 → 저장 한 번에 claim과 사유
    await cell('03').click();
    // 서비스 취소·입원·일시중지는 청구 입력 없이 사유만 남긴다.
    // 03일에는 미전송 방문과 일정에 없던 전송이 함께 있다. 첫 방문(미전송)에서 본다.
    const firstVisit=side.locator('.rfid-cmp-visit').first();
    const cancelBox=firstVisit.locator('.rfid-cmp-box[data-tone=miss]');
    await cancelBox.getByLabel('사유',{exact:true}).selectOption('서비스 취소');
    await cancelBox.getByText('취소한 방문은 일정 변경에서 취소로 기록해 주세요.',{exact:true}).waitFor();
    assert.equal(await cancelBox.getByLabel('시작',{exact:true}).count(),0);
    assert.equal(await cancelBox.getByLabel('요양보호사',{exact:true}).count(),0);
    const puts0=reviewPuts.length;
    await cancelBox.getByRole('button',{name:'사유 남기기',exact:true}).click();
    await side.getByRole('button',{name:'사유 고치기'}).click();
    assert.equal(reviewPuts.length,puts0+1);
    assert.equal(reviewPuts.at(-1).reason,'서비스 취소');assert.equal('claim' in reviewPuts.at(-1),false);
    const missBox=firstVisit.locator('.rfid-cmp-box').filter({hasText:'롱텀 급여청구에 직접 넣을 시간'});
    await missBox.waitFor();
    const kindGroup=missBox.getByRole('group',{name:'구분'});
    assert.equal(await kindGroup.getByRole('button',{name:'태그미전송'}).getAttribute('aria-pressed'),'true');
    assert.equal(await missBox.getByLabel('시작',{exact:true}).inputValue(),'09:00');
    assert.equal(await missBox.getByLabel('종료',{exact:true}).inputValue(),'12:00');
    await page.waitForFunction(()=>document.querySelector('.rfid-cmp-side select option[value=c1]'));
    assert.equal(await missBox.getByLabel('요양보호사',{exact:true}).inputValue(),'c1');
    await kindGroup.getByRole('button',{name:'시작미전송'}).click();
    await missBox.getByText('롱텀 실전송내역에서 시작 시각을 확인해 적어 주세요.',{exact:false}).waitFor();
    assert.equal(await missBox.getByLabel('시작',{exact:true}).inputValue(),'09:07','같은 날 계획 외 전송 시각');
    assert.equal(await missBox.getByLabel('종료',{exact:true}).inputValue(),'12:02');
    await kindGroup.getByRole('button',{name:'태그미전송'}).click();
    assert.equal(await missBox.getByLabel('시작',{exact:true}).inputValue(),'09:00');
    const saveMiss=missBox.getByRole('button',{name:'기입하고 사유 남기기',exact:true});
    assert.equal(await saveMiss.isDisabled(),true);
    // 미전송 사유 목록: 새 네 가지가 맨 위. 태그 오류는 오류 지정일이 있어야 저장된다.
    assert.deepEqual((await missBox.getByLabel('사유',{exact:true}).locator('option').allTextContents()).slice(1,5),['서비스하느라 깜빡함','일정 착오하여 전송함','기기 오류로 전송되지 않음','태그 오류']);
    await missBox.getByLabel('사유',{exact:true}).selectOption('태그 오류');
    assert.equal(await missBox.getByLabel('오류 지정일').count(),1);
    assert.equal(await saveMiss.isDisabled(),true);
    await missBox.getByLabel('오류 지정일').fill(`${M}-03`);
    assert.equal(await saveMiss.isDisabled(),false);
    await missBox.getByLabel('사유',{exact:true}).selectOption('태그 미전송');
    assert.equal(await missBox.getByLabel('오류 지정일').count(),0);
    await missBox.getByLabel('메모',{exact:true}).fill('카드 두고 옴');
    if(wide)await page.screenshot({path:`${shots}/rfid-claim-miss-1400.png`,fullPage:true});
    await saveMiss.click();
    // 03일 칸은 아직 남은 일정 없는 전송(미전송)을 먼저 보인다. 미전송 방문은 그날 패널에서 사유 기록됨.
    await side.locator('.rfid-cmp-visit').first().getByText('태그미전송',{exact:true}).waitFor();
    await side.locator('.rfid-cmp-visit').first().getByRole('button',{name:'사유 고치기'}).waitFor();
    await cell('03').getByText('미전송',{exact:true}).waitFor();
    assert.equal(await cell('03').getByText('계획 외 전송').count(),0);
    const missPut=reviewPuts.at(-1);
    assert.deepEqual(missPut.claim,{kind:'태그미전송',start:'09:00',end:'12:00',workerId:'c1'});
    assert.equal(missPut.reason,'태그 미전송');assert.equal(missPut.note,'카드 두고 옴');assert.equal(missPut.done,true);assert.equal(missPut.sameDay,undefined);
    await side.getByText('태그미전송 · 09:00–12:00 · 가상요원',{exact:false}).waitFor();
    assert.equal(await value('미전송'),'2');
    // 전송수정만: 사유를 남겨야 끝난다(소명용). 남기면 칸은 흰 바탕 + 띠, ✓ 스티커는 그대로.
    await cell('04').click();
    await side.getByText('전송수정 · 12/05 수정',{exact:true}).waitFor();
    await cell('04').getByText('사유 필요',{exact:true}).waitFor();
    await side.getByLabel('사유',{exact:true}).selectOption('전산 정정');
    await side.getByRole('button',{name:'사유 남기기',exact:true}).click();
    await cell('04').getByText('사유 · 전산 정정').first().waitFor({state:'attached'});
    assert.equal(reviewPuts.at(-1).reason,'전산 정정');
    assert.equal(await cell('04').getAttribute('data-done'),'true');
    assert.equal(await cell('04').locator('.rfid-cmp-stk').getAttribute('data-k'),'done');
    await side.getByRole('button',{name:'사유 고치기'}).waitFor();
    // 사유 취소: 묻고 → 취소 이벤트 → 다시 사유 필요, 이력에 '사유 취소'.
    let cancelAsked='';page.once('dialog',d=>{cancelAsked=d.message();void d.accept();});
    await side.getByRole('button',{name:'사유 취소'}).click();
    await cell('04').getByText('사유 필요',{exact:true}).waitFor();
    assert.match(cancelAsked,/취소할까요/);
    assert.equal(reviewCancels.length,1);
    await side.getByText('사유 취소',{exact:false}).last().waitFor();
    assert.equal(await side.getByRole('button',{name:'사유 취소'}).count(),0);
    await side.getByLabel('사유',{exact:true}).selectOption('전산 정정');
    await side.getByRole('button',{name:'사유 남기기',exact:true}).click();
    await side.getByRole('button',{name:'사유 고치기'}).waitFor();
    // 210분 이상 + 전송수정: 사유·메모 → 사유 남기기
    await cell('09').click();
    await cell('09').getByText('전송수정',{exact:true}).waitFor();
    await cell('09').getByText('210분 이상',{exact:true}).waitFor();
    await side.getByText('전송수정(12/10 수정)도 이 사유로 함께 남습니다.',{exact:true}).waitFor();
    await side.getByLabel('사유',{exact:true}).selectOption('병원 동행');
    await side.getByRole('button',{name:'사유 남기기',exact:true}).click();
    await cell('09').getByText('사유 · 병원 동행').first().waitFor({state:'attached'});
    assert.equal(reviewPuts.at(-1).claim,undefined);assert.equal(reviewPuts.at(-1).sameDay,undefined);
    // 1일 2회: 그날 방문 모두에 한 번에
    await cell('12').click();
    assert.equal(await side.getByRole('button',{name:'그날 방문 모두에 사유 남기기'}).count(),1);
    await side.getByLabel('사유',{exact:true}).selectOption('장보기 동행');
    await side.getByRole('button',{name:'그날 방문 모두에 사유 남기기'}).click();
    await cell('12').getByText('사유 · 장보기 동행').first().waitFor({state:'attached'});
    assert.equal(reviewPuts.at(-1).sameDay,true);assert.equal(reviewPuts.at(-1).claim,undefined);
    assert.equal(await side.locator('.rfid-cmp-visit').count(),2);
    assert.equal(await side.getByRole('button',{name:'그날 방문 모두에 사유 남기기'}).count(),0);
    // 1일 2회 첫 방문이 그 밖의 차이여도 그날 버튼은 하나 남는다
    await cell('15').click();
    assert.equal(await side.locator('.rfid-cmp-visit').count(),2);
    assert.equal(await side.getByRole('button',{name:'그날 방문 모두에 사유 남기기'}).count(),1);
    await side.locator('.rfid-cmp-visit').first().getByRole('button',{name:'롱텀에서 수정함'}).waitFor();
    // 수기 수정: 롱텀에서 고쳤지만 자료에 안 남은 시각을 적는다.
    const editVisit=side.locator('.rfid-cmp-visit').first();
    await editVisit.getByRole('button',{name:'수기로 시간 고치기'}).click();
    await editVisit.getByLabel('고친 시작').waitFor();
    await editVisit.getByRole('button',{name:'고친 시간과 사유 남기기'}).waitFor();
    await editVisit.getByRole('button',{name:'수기로 시간 고치기'}).click();
    assert.equal(await editVisit.getByLabel('고친 시작').count(),0);
    await editVisit.getByText('계획 120분 → 실제 119분.',{exact:false}).waitFor();
    await editVisit.getByRole('button',{name:'롱텀에서 수정함'}).click();
    await editVisit.getByRole('button',{name:'고친 시간과 사유 남기기'}).click();
    await editVisit.getByText('수정 기록 09:00–11:00',{exact:false}).waitFor();
    assert.deepEqual(reviewPuts.at(-1).fix,{start:'09:00',end:'11:00'});
    // 종료미전송: 롱텀에서 종료 먼저
    await cell('16').click();
    await cell('16').getByText('종료미전송',{exact:true}).waitFor();
    await cell('16').getByText('시작 시각 차이',{exact:true}).waitFor();
    await side.getByText('시작 45분 늦음',{exact:false}).waitFor();
    assert.equal(await side.getByText('미만전송',{exact:true}).count(),0);
    await side.getByText('롱텀에서 종료 시각을 먼저 입력해 주세요.',{exact:false}).waitFor();
    await side.getByRole('button',{name:'사유 남기기',exact:true}).waitFor();
    // 일정에 없던 전송: 태그미전송·시작미전송을 골라 청구 시간과 사유를 남긴다('계획 외 전송' 이름 없음).
    await cell('21').click();
    const outsideBox=side.locator('.rfid-cmp-box').filter({hasText:'롱텀 급여청구에 직접 넣을 시간'});
    await outsideBox.getByRole('group',{name:'구분'}).getByRole('button',{name:'시작미전송'}).waitFor();
    assert.equal(await outsideBox.getByLabel('시작',{exact:true}).inputValue(),'13:10');
    assert.equal(await side.getByText('계획 외 전송').count(),0);
    // 서비스관리자 방문: 그날 패널에서 사유 저장
    await cell('11').click();
    const mgrBox=side.locator('.rfid-cmp-box').filter({hasText:'서비스관리자 방문'});
    await mgrBox.getByText('08:50–09:10 · 가상관리자',{exact:false}).waitFor();
    await mgrBox.getByText('그날 달력 09:00–12:00 · 요양보호사 가상요원',{exact:true}).waitFor();
    assert.deepEqual(await mgrBox.getByLabel('관리자 방문 사유',{exact:true}).locator('option').allTextContents(),['롱텀에서 수정함','달력 수정함','기타']);
    await mgrBox.getByRole('button',{name:'사유 저장'}).click();
    await mgrBox.getByText('사유: 롱텀에서 수정함',{exact:false}).waitFor();
    assert.deepEqual(notePuts,[{key:'manager|k11',reason:'롱텀에서 수정함',note:''}]);
    assert.equal(await cell('11').getByText('관리자 달력 시간 밖').count(),0);
    await mgrBox.getByRole('button',{name:'사유 지우기'}).click();
    await cell('11').getByText('관리자 달력 시간 밖').waitFor();
    assert.deepEqual(notePuts.at(-1),{key:'manager|k11',reason:'',note:''});
    assert.equal(await mgrBox.getByRole('button',{name:'사유 지우기'}).count(),0);
    // 일정이 없는 날을 누르면 그날 패널에서 바로 태그미전송·시작미전송을 고른다(구분·날짜가 채워진 창).
    await cell('24').click();
    const dayBox=side.locator('.rfid-cmp-direct-day');
    await dayBox.getByRole('button',{name:'시작미전송',exact:true}).click();
    const quick=page.getByRole('dialog',{name:'일정 없는 날 기입'});
    await quick.waitFor();
    assert.equal(await quick.getByLabel('날짜').inputValue(),`${M}-24`);
    assert.equal(await quick.getByLabel('구분').inputValue(),'시작미전송');
    await quick.getByRole('button',{name:'닫기'}).click();
    await quick.waitFor({state:'hidden'});
    // 일정 없는 날 기입: 저장 → 달력 칸 → 기입 취소
    await list.getByRole('button',{name:'일정 없는 날 기입'}).click();
    const dlg=page.getByRole('dialog',{name:'일정 없는 날 기입'});
    await dlg.waitFor();
    await dlg.getByText('가상하나 · 달력에 일정이 없지만 서비스를 한 날입니다.',{exact:false}).waitFor();
    // 적은 내용이 있으면 닫기 전에 묻는다
    await dlg.getByLabel('메모').fill('지울 메모');
    page.once('dialog',d=>void d.dismiss());
    await dlg.getByRole('button',{name:'닫기'}).click();
    await dlg.waitFor();
    await dlg.getByLabel('메모').fill('');
    await dlg.getByLabel('날짜').fill(`${M}-27`);
    await dlg.getByLabel('구분').selectOption('시작미전송');
    await dlg.getByLabel('시작').fill('10:00');await dlg.getByLabel('종료').fill('12:00');
    // 요양보호사는 미리 고르지 않는다. 고르기 전에는 저장 버튼이 막혀 있다.
    assert.equal(await dlg.getByLabel('요양보호사').inputValue(),'');
    assert.equal(await dlg.getByRole('button',{name:'요양보호사를 골라 주세요'}).isDisabled(),true);
    await dlg.getByLabel('요양보호사').selectOption({label:'박가상'});
    assert.deepEqual(await dlg.getByLabel('요양보호사').locator('option').allTextContents(),['요양보호사 선택','가상요원','박가상']);
    await dlg.getByLabel('사유').selectOption('병원 동행');
    await page.screenshot({path:`${shots}/rfid-claim-direct-${viewport.width}.png`});
    await dlg.getByRole('button',{name:'기입 저장'}).click();
    await dlg.waitFor({state:'hidden'});
    const direct=directPosts.at(-1);
    assert.match(direct.requestId,/^[0-9a-f-]{36}$/);
    assert.deepEqual({...direct,requestId:''},{number:L1,date:`${M}-27`,claim:{kind:'시작미전송',start:'10:00',end:'12:00',workerId:'c2'},reason:'병원 동행',note:'',requestId:''});
    await cell('27').getByText('직접 입력 10:00–12:00').waitFor();
    await cell('27').click();
    const directBox=side.locator('.rfid-cmp-box').filter({hasText:'급여청구 직접 입력'});
    await directBox.getByText('시작미전송 · 10:00–12:00 · 박가상',{exact:false}).waitFor();
    let asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
    await directBox.getByRole('button',{name:'기입 취소'}).click();
    await cell('27').getByText('직접 입력 10:00–12:00').waitFor({state:'detached'});
    assert.match(asked,/취소할까요/);
    const first=events.find(e=>e.direct);
    assert.deepEqual(cancelPosts,[{id:first.id,previous:first.seq}]);
    // 하나로 확정: 같은 날 전송 둘(12일) → 하나 고르고 확정 → 나머지는 '확정 안 함', 확정 칸은 사라진다.
    await cell('12').click();
    const confirmBox=side.locator('.rfid-cmp-confirm');
    await confirmBox.getByText('이 날 전송이 2건입니다',{exact:false}).waitFor();
    assert.equal(await confirmBox.getByRole('button',{name:'이 전송으로 확정'}).isDisabled(),true);
    await confirmBox.getByRole('radio').first().check();
    const before=reviewPuts.length;
    page.once('dialog',d=>void d.accept());
    await confirmBox.getByRole('button',{name:'이 전송으로 확정'}).click();
    await side.getByText('확정 안 함',{exact:true}).waitFor();
    assert.equal(reviewPuts.length,before+1);
    assert.deepEqual([reviewPuts.at(-1).excluded,reviewPuts.at(-1).reason],[true,'다른 전송으로 확정']);
    assert.equal(await side.locator('.rfid-cmp-confirm').count(),0);
    await side.getByText('하나로 확정에서 뺀 전송입니다',{exact:false}).waitFor();
    // 달력 칸은 확정한 전송 하나로 보인다(외 n건 없음).
    assert.equal(await cell('12').locator('.rfid-cmp-extra').count(),0);
    await cell('04').click();
    page.once('dialog',d=>void d.accept());
    await side.getByRole('button',{name:'미사용 처리',exact:true}).click();
    await side.getByRole('button',{name:'일정 복원'}).waitFor();
    assert.equal(reviewPuts.at(-1).reason,'미사용 처리');
    assert.ok(await cell('04').evaluate(el=>el.classList.contains('is-none')));
    page.once('dialog',d=>void d.accept());
    await side.getByRole('button',{name:'일정 복원'}).click();
    await side.getByRole('button',{name:'미사용 처리',exact:true}).waitFor();
    assert.ok(!await cell('04').evaluate(el=>el.classList.contains('is-none')));
    // 화면 찍기: 미전송 날 열림
    await cell('03').click();
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,`horizontal overflow ${overflow}px at ${viewport.width}`);
    await page.screenshot({path:`${shots}/rfid-claim-${viewport.width}.png`,fullPage:true});
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: rfid compare view materials, roster, tally filter, calendar/list tabs, day actions and history, per-recipient calendar/RFID upload, corrected transmissions, empty month, legacy menu, schedule changes, kakao image, claim months: two-file upload, per-item reasons and claims, direct entry, manager visits (1400, 390)');
}finally{await browser?.close();await server.close();}
