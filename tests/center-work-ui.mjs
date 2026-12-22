import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.WORK_UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href : 'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();let browser;
try {
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined),headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
    const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install({time:new Date('2026-10-30T03:00:00Z')});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    const t={id:'m',title:'Contract',kind:'event',category:'staff',steps:[{id:'s',title:'Calculate hours',guide:''}]};
    const salary={...t,id:'salary',title:'Payroll',kind:'monthly'};
    let starts=0,reads=0;
    let savedDesign=null;let memoPost=null;
    const memo=(id,title,extra={})=>({id,title,relatedName:'',category:'staff',authorName:'A',createdAt:'2026-10-29T03:00:00Z',closedAt:null,closedByName:null,stampAssigneeId:null,dueDate:null,dueKind:null,assigneeId:null,inboxItemId:null,sourceLabel:null,canDelete:true,...extra});
    const memos=[memo('m1','Late memo',{dueDate:'2026-10-20',assigneeId:'staff-park-jungyu'}),memo('m2','Soon memo',{serviceChange:'renewal',authorName:'서비스 변동 자동 생성',dueDate:'2026-11-02'}),memo('m3','Plain memo'),
      memo('m4','District memo',{sourceLabel:'구청',inboxItemId:'inbox-1',createdAt:'2026-09-28T03:00:00Z',dueDate:'2026-11-20'}),
      memo('m5','Effect memo',{dueDate:'2026-10-20',dueKind:'effective'})];
    let run={...t,id:'run',templateId:'m',version:1,date:'2026-10-30',assigneeId:'a',related:[]};
    await page.route('**/api/work/**',route=>{
      const u=new URL(route.request().url());
      if(u.pathname.endsWith('/task-maps/start')) { const input=route.request().postDataJSON();starts++;if(input.templateId==='salary')return route.fulfill({json:{...salary,id:'salary-run',templateId:'salary',date:input.date,assigneeId:'a',related:[],version:1}});assert.equal(input.related.length,2);return route.fulfill({json:run}); }
      if(u.pathname.endsWith('/task-maps') && route.request().method()==='GET') reads++;
      if(u.pathname.endsWith('/task-maps') && route.request().method()==='POST') {savedDesign=route.request().postDataJSON();return route.fulfill({json:{...savedDesign,id:'new',version:1}});}
      if(u.pathname.endsWith('/runs/run/check')) { assert.equal(route.request().postDataJSON().version,run.version);run={...run,version:2,steps:run.steps.map(s=>({...s,completedAt:'2026-10-30T03:00:00Z'}))};return route.fulfill({json:run}); }
      if(u.pathname.endsWith('/quick-memos') && route.request().method()==='POST') {memoPost=route.request().postDataJSON();return route.fulfill({json:memo(memoPost.requestId,memoPost.title,{dueDate:memoPost.dueDate??null,assigneeId:memoPost.assigneeId??null})});}
      const data=u.pathname.endsWith('/quick-memos')?{items:u.searchParams.get('closed')?[]:memos,next:null}:u.pathname.endsWith('/context')?{me:{id:'a',name:'A'},assignees:[{id:'a',name:'A'}],members:[],references:[{id:'r',type:'recipient',name:'Sample recipient',info:''},{id:'w',type:'worker',name:'Sample worker',info:''}],categories:['staff']}:
      u.pathname.endsWith('/task-maps')?{templates:[t,salary],runs:[run],today:'2026-10-30',nodes:[{template:t,state:'idle',runs:[run],cells:[],completed:0,due:0,expected:0},{template:salary,state:'idle',runs:[],cells:[],completed:0,due:0,expected:0}]}:
      u.pathname.endsWith('/day')?{date:u.searchParams.get('date'),assignee:u.searchParams.get('assignee'),plans:[],executions:[]}:
      u.pathname.endsWith('/tasks')?[{id:'task',title:'Simple task',description:'',category:'staff',related:[],status:'open',assigneeId:'a',dueDate:null,version:1,canEdit:true}]:[];
      return route.fulfill({json:data});
    });
    await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/work-detail-ui.html');
    await page.getByRole('button', { name: '업무 지도·설계', exact: true }).click();
    await page.locator('.traffic-root').waitFor();
    const fold=page.locator('.traffic-fold-toggle').first();await fold.click();assert.equal(await fold.getAttribute('aria-expanded'),'false');await fold.click();
    const initialReads=reads;
    await page.locator('.traffic-node').filter({hasText:'Payroll'}).getByRole('button',{name:'이번 달 업무 시작',exact:true}).click();
    await page.getByLabel('시작일',{exact:true}).fill('2026-10-01');
    await page.locator('.traffic-action-start .primary-button').evaluate(button=>{button.click();button.click();});
    await page.locator('.traffic-action-execution').waitFor();
    assert.equal(starts,1);assert.equal(reads,initialReads,'creation must use response instead of refetching the board');
    await page.locator('.traffic-node').filter({hasText:'Payroll'}).getByRole('button',{name:'업무 열기',exact:true}).click();
    assert.equal(starts,1,'opening an existing monthly run must not POST again');
    await page.locator('.traffic-node').filter({hasText:'Contract'}).getByRole('button',{name:'업무 선택',exact:true}).click();
    await page.getByLabel('관계자 검색').fill('Sample');
    for(const checkbox of await page.locator('.traffic-reference-list input').all()) await checkbox.check();
    assert.equal(await page.locator('.traffic-reference-list input:checked').count(),2);
    await page.locator('.traffic-action-start .primary-button').click();
    await page.locator('.traffic-action-execution').waitFor();
    await page.getByRole('button', { name: '월간·사건형 업무 설계', exact: true }).click();await page.locator('.bau-designer').waitFor();
    assert.equal(await page.locator('.traffic-action-start').count(),0,'design view does not create occurrences');
    await page.locator('.bau-designer > fieldset > label input[maxlength="200"]').fill('New payroll');
    await page.locator('.bau-design-step input[maxlength="200"]').fill('New step');
    await page.locator('.bau-step-settings select').selectOption('a');
    await page.locator('.bau-step-settings input[type="number"]').fill('2');
    await page.locator('.bau-design-actions button[type="submit"]').click();
    await page.locator('.bau-designer').waitFor({state:'hidden'});
    assert.equal(savedDesign.steps[0].assigneeId,'a');assert.equal(savedDesign.steps[0].dueOffsetDays,2);
    await page.getByRole('button', { name: '이 달의 할 일', exact: true }).click();
    await page.getByRole('region', { name: '이 달의 할 일 코르크 보드' }).waitFor();
    const board=page.getByRole('region',{name:'이 달의 할 일 코르크 보드'});
    await board.getByText('마감 지남',{exact:true}).waitFor();
    assert.ok(await board.getByText('D-3').count()>=1,'D-3 badge');
    assert.equal(await board.locator('.work-note').filter({hasText:'Late memo'}).locator('.memo-due.is-overdue').count(),1);
    assert.equal(await board.locator('.work-note').filter({hasText:'Soon memo'}).locator('.memo-due.is-d3').count(),1);
    assert.equal(await board.locator('.work-note').filter({hasText:'Plain memo'}).locator('.memo-due').count(),0);
    assert.equal(await board.locator('.work-note').filter({hasText:'Soon memo'}).getByText('미배정').count(),1);
    const effect=board.locator('.work-note').filter({hasText:'Effect memo'}).locator('.memo-due');
    assert.equal(await effect.getAttribute('class'),'memo-due is-later','past 시행일 is neutral, not red');
    assert.equal((await effect.textContent()).trim(),'시행 10/20');
    assert.equal(await board.locator('.work-note').filter({hasText:'District memo'}).locator('.memo-source').innerText(),'구청');
    assert.equal(await board.locator('.work-note').filter({hasText:'District memo'}).getByText('9월에 붙임').count(),1);
    assert.equal(await board.locator('.work-note').filter({hasText:'Late memo'}).getByText('9월에 붙임').count(),0);
    assert.equal(await board.getByRole('button',{name:'원래 연락 보기'}).count(),0,'hidden without onOpenInbox');
    await board.getByLabel('공동 메모 한 줄').fill('With deadline');
    await board.getByLabel('마감일 (선택)').fill('2026-11-05');
    await board.getByLabel('담당자 (선택)').selectOption('staff-park-jungyu');
    await board.getByRole('button',{name:'붙이기'}).click();
    await board.getByText('포스트잇을 붙였습니다.').waitFor({state:'attached'});
    assert.equal(memoPost.dueDate,'2026-11-05');assert.equal(memoPost.assigneeId,'staff-park-jungyu');
    memoPost=null;
    await board.getByLabel('공동 메모 한 줄').fill('No deadline');
    await board.getByRole('button',{name:'붙이기'}).click();
    while(!memoPost) await page.waitForTimeout(20);
    assert.ok(!memoPost.dueDate,'no dueDate when blank');
    assert.equal(await page.locator('.work-capture, .work-task-detail, .work-calendar').count(), 0);
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 2);
    assert.deepEqual(errors,[]);
    if(process.env.WORK_UI_SCREENSHOTS) await page.screenshot({path:`tmp/center-work-${viewport.width}.png`,fullPage:true});
    await page.close();
  }
  console.log('PASS: desktop/mobile navigation, structure folding, design, cork board, no page overflow');
} finally {await browser?.close();await server.close();}
