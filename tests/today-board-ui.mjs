// 오늘 보드: 해야 할 것 줄(다음 행동·사유 달고 닫기), 진행표 칸 토글, 자동 완료 칸 잠김, 빈 목록 문구.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();let browser;
try {
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install({time:new Date('2026-12-28T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    let empty=false;const puts=[],dismissals=[];
    const todo=[
      {kind:'rfid',id:'rfid',title:'RFID 점검 안 한 날 3일',due:'2026-12-01',tone:'warn',mine:false,target:'rfid'},
      {kind:'memo',id:'m1',title:'지난 포스트잇',due:'2026-12-20',tone:'late',mine:true,related:'가나다',target:'memoSort'},
      {kind:'duty',id:'duty:insurance:',title:'사회보험 가입확인',due:'2026-12-22',tone:'late',mine:false,target:'employmentContracts'},
      {kind:'memo',id:'m3',title:'오늘 포스트잇',due:'2026-12-28',tone:'warn',mine:false,target:'memoSort'},
      {kind:'service',id:'m2',title:'재계약 확인',due:'2026-12-29',tone:'warn',mine:false,related:'라마바',target:'recipients'}];
    const duties=[
      {id:'payroll',title:'급여계산',due:'2026-12-23',kind:'monthly',doneAt:'2026-12-20T01:00:00Z',source:'auto',tone:'done'},
      {id:'insurance',title:'사회보험 가입확인',due:'2026-12-22',kind:'monthly',doneAt:null,source:null,tone:'late'},
      {id:'hireReport',title:'입사보고',due:'2026-12-31',kind:'event',ref:'가나다',doneAt:null,source:null,tone:'warn'}];
    await page.route('**/api/work/**',route=>{
      const u=new URL(route.request().url()),m=route.request().method();
      if(u.pathname==='/api/work/today'){assert.equal(u.searchParams.get('date'),'2026-12-28');return route.fulfill({json:empty?{todo:[],duties,rfidUnchecked:0}:{todo,duties,rfidUnchecked:3}});}
      if(m==='PUT'&&u.pathname.startsWith('/api/work/duties/')){puts.push([u.pathname,route.request().postDataJSON()]);return route.fulfill({json:{doneAt:'x'}});}
      if(m==='POST'&&u.pathname.endsWith('/dismiss')){dismissals.push([u.pathname,route.request().postDataJSON()]);empty=true;return route.fulfill({json:{}});}
      return route.fulfill({json:{}});
    });
    await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/today-board-ui.html');
    const board=page.getByRole('region',{name:'오늘',exact:true});
    const list=board.locator('.today-board-todo > li');
    await list.first().waitFor();
    assert.equal(await list.count(),5);
    const row=t=>list.filter({hasText:t});
    // Order: overdue oldest first (RFID 12/01, still warn) -> today -> within 3 days.
    assert.deepEqual(await list.locator('.today-board-title').allTextContents(),['RFID 점검 안 한 날 3일','지난 포스트잇','사회보험 가입확인','오늘 포스트잇','재계약 확인']);
    assert.equal(await list.first().locator('.ds-chip').getAttribute('data-tone'),'warn','RFID row is always warn');
    assert.equal(await list.nth(1).locator('.ds-chip').getAttribute('data-tone'),'late');
    assert.equal(await list.last().locator('.today-board-title').textContent(),'재계약 확인');
    // 다음 행동 buttons go to each row's screen.
    await row('RFID 점검 안 한 날 3일').getByRole('button',{name:'RFID 확인',exact:true}).click();
    await row('지난 포스트잇').getByRole('button',{name:'포스트잇 정리',exact:true}).click();
    await row('재계약 확인').getByRole('button',{name:'수급자 기초정보 열기',exact:true}).click();
    await row('사회보험 가입확인').getByRole('button',{name:'근로계약서 열기',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.navigated),['rfid','memoSort','recipients','employmentContracts']);
    // 사유 달고 닫기: only overdue memos and service rows.
    assert.equal(await row('지난 포스트잇').getByRole('button',{name:'사유 달고 닫기'}).count(),1);
    assert.equal(await row('재계약 확인').getByRole('button',{name:'사유 달고 닫기'}).count(),1);
    assert.equal(await row('오늘 포스트잇').getByRole('button',{name:'사유 달고 닫기'}).count(),0);
    assert.equal(await row('사회보험 가입확인').getByRole('button',{name:'사유 달고 닫기'}).count(),0);
    assert.equal(await row('RFID').getByRole('button',{name:'사유 달고 닫기'}).count(),0);
    // 진행표: event label, done-column texts, auto cell is locked with its reason.
    const grid=board.getByRole('grid');
    await grid.getByRole('rowheader',{name:'입사보고 · 가나다',exact:true}).waitFor();
    const auto=grid.getByRole('button',{name:/^급여계산 완료/});
    assert.equal(await auto.getAttribute('aria-disabled'),'true');
    assert.match(await auto.getAttribute('title'),/급여대장이 확정/);
    await auto.dispatchEvent('click');
    assert.equal(await grid.getByRole('button',{name:'사회보험 가입확인 완료 6일 지남'}).count(),1);
    assert.equal(await grid.getByRole('button',{name:'입사보고 · 가나다 완료 3일 남음'}).count(),1);
    await grid.getByRole('button',{name:'입사보고 · 가나다 완료 3일 남음'}).click();
    await page.waitForTimeout(200);
    assert.deepEqual(puts,[['/api/work/duties/2026-12/hireReport',{ref:'가나다',done:true}]],'auto cell click sends nothing; manual cell toggles');
    // Dismiss with a reason; the list then reloads empty.
    await row('지난 포스트잇').getByRole('button',{name:'사유 달고 닫기'}).click();
    await page.getByLabel('지난 포스트잇 닫는 사유').fill('이미 처리함');
    await row('지난 포스트잇').getByRole('button',{name:'닫기',exact:true}).click();
    await board.getByText('오늘 할 일이 없습니다.',{exact:true}).waitFor();
    assert.deepEqual(dismissals,[['/api/work/quick-memos/m1/dismiss',{reason:'이미 처리함'}]]);
    assert.equal(await grid.locator('xpath=ancestor::*[contains(@class,"ds-grid-scroll")]').count(),1,'duty grid sits in a scroll container');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),`no horizontal overflow at ${viewport.width}`);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: today board (todo actions, dismiss with reason, duty grid toggle, auto cell locked, empty text)');
} finally { await browser?.close(); await server.close(); }
