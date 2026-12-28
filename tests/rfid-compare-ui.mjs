// R6c RFID 확인 새 화면: 재료 줄, 명단, 숫자 줄, 달력·목록 탭. 모든 API는 가상 응답(가상 이름)이다.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import {openScreen} from './ui-navigation.mjs';
import {emptyRfidSettings} from '../shared/work-rfid.mjs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP rfid-compare ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const M='2026-12';
const plan=(d,start,end)=>({date:`${M}-${d}`,start,end,kind:'방문요양',worker:'가상요원'});
const person=(id,name,careNumber,schedule)=>({id,name,careNumber,schedule,identityLabel:'',enabled:true,selected:true,serviceStartDate:'2026-01-01',serviceEndDate:'2026-12-31',document:{version:0,settings:emptyRfidSettings(),records:{}}});
const sent=(number,name,d,start,end)=>({number,name,worker:'가상요원',kind:'정상',service:'방문요양',minutes:end?180:null,start:`${M}-${d} ${start}:00`,end:end?`${M}-${d} ${end}:00`:null,active:true});
const people=[
  person('a','가상하나','L1111111111',[plan('01','09:00','12:00'),plan('02','09:00','12:00'),plan('03','09:00','12:00'),plan('08','09:00','12:00')]),
  person('b','가상둘','L2222222222',[plan('04','14:00','17:00')]),
  person('c','가상셋','L3333333333',[]),
];
const transfers=[sent('L1111111111','가상하나','01','09:01','12:02'),sent('L1111111111','가상하나','02','09:00',null),sent('L1111111111','가상하나','08','09:00','12:00'),sent('L2222222222','가상둘','04','14:00','17:00')];
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1400,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install({time:new Date('2026-12-20T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,month=url.searchParams.get('month');
      if(p.endsWith('/rfid'))return route.fulfill({json:{month,rows:month===M?people:people.map(r=>({...r,schedule:[]}))}});
      if(p.endsWith('/rfid-imports'))return route.fulfill({json:month===M?{version:1,updatedAt:'2026-12-19T01:00:00Z',through:`${M}-19T23:59`,rows:transfers,replacements:[]}:{version:0,updatedAt:null,rows:[],replacements:[]}});
      if(p.endsWith('/calendar-reviews'))return route.fulfill({json:[]});
      if(p.endsWith('/service-month'))return route.fulfill({json:{month,version:1,updatedAt:null,rows:[]}});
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
    await transferDrop.getByText(/등록 · 4건/).waitFor({timeout:15000});
    assert.equal(await transferDrop.getAttribute('data-done'),'true');
    await calendarDrop.getByText(/3명 중 2명 등록/).waitFor();
    // 명단
    const list=screen.getByRole('navigation',{name:'수급자 명단'});
    const items=list.locator('li button');
    await items.first().getByText('가상하나').waitFor();
    assert.deepEqual(await items.locator('.rfid-cmp-name').allTextContents(),['가상하나','가상둘','가상셋']);
    assert.equal((await items.nth(0).locator('.rfid-cmp-badge').textContent()).trim(),'2');
    assert.equal((await items.nth(1).locator('.rfid-cmp-badge').textContent()).trim(),'✓');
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
    // 넘침 검사와 스크린샷
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,`horizontal overflow ${overflow}px at ${viewport.width}`);
    await page.screenshot({path:`/private/tmp/miso-rfid-compare-${viewport.width}.png`,fullPage:true});
    // 달력 없는 수급자
    await items.nth(2).click();
    await screen.locator('.rfid-cmp-main .rfid-cmp-empty').waitFor();
    assert.equal((await screen.locator('.rfid-cmp-main .rfid-cmp-empty').textContent()).trim(),'이 수급자의 12월 달력이 없습니다.');
    // 자료 없는 달
    await screen.getByRole('button',{name:'다음 달'}).click();
    await transferDrop.getByText(/등록 전/).waitFor();
    assert.equal(await transferDrop.getAttribute('data-done'),null);
    assert.equal(await calendarDrop.getAttribute('data-done'),null);
    await screen.getByRole('button',{name:'이전 달'}).click();
    await transferDrop.getByText(/등록 · 4건/).waitFor();
    // 개발자 메뉴의 옛 화면
    await openScreen(page,'RFID 확인(이전)');
    await page.getByRole('region',{name:'RFID 업무 관리'}).waitFor();
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: rfid compare view materials, roster, tally filter, calendar/list tabs, empty month, legacy menu (1400, 390)');
}finally{await browser?.close();await server.close();}
