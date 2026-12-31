// 청구 밑작업(R6): summary (2026-12~ 요약 줄과 그 전 달 칩), unresolved warning line, marked-only toggle, print bundle, material line without RFID data.
// Real API on a throwaway SQLite; only /api/work/claim-prep is replaced with fictional data.
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP claim-prep ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-claim-ui-'));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:join(dir,'test.sqlite'),SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
const day=(date,o={})=>({date,plan:{start:'09:00',end:'10:00',worker:'직원'},actual:{start:'09:00',end:'10:00',minutes:60,worker:'직원'},mark:null,flags:[],reason:'',review:{signature:'s-'+date,previous:0,orphan:false,open:false,status:''},...o});
const mgr=(date,o={})=>({key:'k-'+date,noteKey:'manager|k-'+date,manager:'관리자',name:'가상 가',number:'L0000000001',worker:'직원',service:'요양',minutes:20,date,start:'09:10',end:'09:30',plans:[{start:'09:00',end:'10:00',worker:'직원'}],result:'ok',mark:null,reason:'',note:'',...o});
let notes=[];
const att=(month,mark)=>Array.from({length:28},(_,i)=>({date:`${month}-${String(i+1).padStart(2,'0')}`,mark:i===2?'연':i===3?mark:'8'}));
let checks={};
const longterm=month=>({
  attendance:{people:[{staffId:'s1',name:'가상센터장',title:'센터장',status:'confirmed',confirmedAt:'x',submittedAt:`${month}-28T09:00:00Z`,days:att(month,'8'),workDays:19,leaveDays:1,hours:152,pending:0},
    {staffId:'s2',name:'가상복지',title:'사회복지사',status:'draft',confirmedAt:null,submittedAt:null,days:att(month,'?'),workDays:18,leaveDays:1,hours:144,pending:1}],counts:{total:2,confirmed:1,submitted:1}},
  insurance:{join:[{key:'p1',name:'가상요원A',reason:'방문요양 시작 · 가상 가'}],leave:[{key:'p2',name:'가상요원C',reason:'15일 근로계약 종료'}],keep:[{key:'p3',name:'가상요원B'}],counts:{previous:2,current:2,join:1,leave:1,keep:1}},
  over60:{status:'calendar',ambiguous:0,below:[{workerKey:'w3',name:'가상요원E',hours:1.5,visit:0,family:1.5}],list:[{workerKey:'w1',name:'가상요원B',details:[{recipientId:'a',name:'가상가',care:'방문',count:16,minutes:1920},{recipientId:'b',name:'가상나',care:'가족',count:30,minutes:3600}],hours:92,visit:32,family:60,monthsOver60:null,longevity:null}],near:[{workerKey:'w2',name:'가상요원D',hours:58,visit:58,family:0,monthsOver60:null,longevity:null}]},
  laborCost:{month:'2000-01',status:'ready',groups:{센터장:{count:1,gross:3000000,employer:300000},사회복지사:{count:1,gross:2500000,employer:250000},요양보호사:{count:3,gross:4000000,employer:300000},사무원:{count:0,gross:0,employer:0}},unset:[],accidentZero:true},
  checks});
const data=month=>({month,through:`${month}-28T23:59`,rfidVersion:1,longterm:longterm(month),
  manager:{version:1,fileName:'관리자.xlsx',updatedAt:'',counts:{total:2,ok:1,open:1,reasoned:0}},missingManager:[{name:'가상 라',careNumber:'L0000000004'}],
  recipients:[
  {key:'L1',name:'가상 가',careNumber:'L0000000001',hasCalendar:true,open:1,reasoned:0,corrected:1,managerOpen:1,managerReasoned:0,
    changes:[{id:'c1',date:`${month}-05`,kind:'time',before:{date:`${month}-05`,start:'09:00',end:'10:00'},after:{date:`${month}-05`,start:'13:00',end:'14:00'},reason:'병원 동행',actorName:'직원A',createdAt:'2026-01-01T00:00:00Z'}],
    manager:[mgr(`${month}-04`,{start:'08:30',end:'08:50',result:'outside',mark:'open'}),mgr(`${month}-11`)],
    days:[day(`${month}-02`,{mark:'open',flags:['전송기록 없음'],actual:null,color:'red',label:'미전송',review:{signature:'s2',previous:0,orphan:false,open:true,status:''}}),day(`${month}-04`),
      day(`${month}-05`,{plan:{start:'13:00',end:'14:00',worker:'직원',original:{start:'09:00',end:'10:00',worker:'직원'},changeId:'c1'}}),
      day(`${month}-08`,{mark:'open',flags:['수정 전송'],color:'orange',label:'사유 필요',sticker:'done',corrected:{at:`${month}-09 10:00`,key:'corrected|x',reason:'',note:''}})],
    claims:[{date:`${month}-06`,kind:'시작미전송',start:'10:00',end:'12:00',worker:'가상요원',reason:'병원 동행',note:'',direct:true}],
    reasonLog:[{date:`${month}-02`,flags:['전송 없음'],time:'09:00–10:00',reason:'',note:'',actor:'',at:''},{date:`${month}-04`,flags:['관리자 방문 · 달력 시간 밖'],time:'08:30–08:50 · 관리자',reason:'',note:'',actor:'',at:''}],
    autoIncluded:[{date:`${month}-08`,time:'09:00–10:00',correctedAt:`${month}-09 10:00`}],missingReasons:2},
  {key:'L2',name:'가상 나',careNumber:'L0000000002',hasCalendar:true,open:0,reasoned:1,days:[day(`${month}-03`,{mark:'reason',flags:['시각 차이'],reason:'수기 제공기록'})],changes:[],manager:[],
    claims:[],reasonLog:[{date:`${month}-03`,flags:['시각 차이'],time:'09:00–10:00',reason:'수기 제공기록',note:'',actor:'직원A',at:`${month}-20T01:00:00.000Z`}],autoIncluded:[],missingReasons:0},
  {key:'L3',name:'가상 다',careNumber:'L0000000003',hasCalendar:true,open:0,reasoned:0,days:[day(`${month}-04`)],changes:[],manager:[]}]});
try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',b=>{if(b.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});});
  server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
    let empty=false;notes=[];checks={};const saved=[];
    await page.route('**/api/work/claim-prep-checks?*',r=>{const b=JSON.parse(r.request().postData());saved.push(b);if(b.done)checks[b.key]={doneOn:b.doneOn,note:b.note,updatedBy:'a',updatedAt:''};else delete checks[b.key];return r.fulfill({json:data(new URL(r.request().url()).searchParams.get('month'))});});
    await page.route('**/api/work/claim-prep?*',r=>{const m=new URL(r.request().url()).searchParams.get('month');return r.fulfill({json:empty?{month:m,through:'',rfidVersion:0,manager:null,missingManager:[],recipients:[]}:data(m)});});
    await page.route('**/api/work/claim-prep-notes?*',r=>{notes.push(JSON.parse(r.request().postData()));const m=new URL(r.request().url()).searchParams.get('month');const d=data(m);d.recipients[0].manager[0]={...d.recipients[0].manager[0],mark:'reason',reason:'롱텀에서 수정함'};d.recipients[0].managerOpen=0;d.recipients[0].managerReasoned=1;return r.fulfill({json:d});});
    await page.addInitScript(()=>{window.__bundles=[];const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){if(n instanceof HTMLIFrameElement&&n.title.includes('청구 밑작업')){window.__bundles.push(n.srcdoc);return n;}return append.call(this,n);};});
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/copay-ui.html`);
    await openScreen(page,'청구 밑작업');
    const main=page.locator('.claim-prep');
    await main.getByText('수급자 3명 · 확인 끝 2명').waitFor();
    // 2026-12~ 요약 줄: 사유 미기록 · 급여청구 직접 입력 · 사유 기록 · 전송수정 · 관리자 방문 확인 필요.
    const sum=main.getByLabel('이번 달 요약',{exact:true});
    assert.equal(await sum.textContent(),'사유 미기록 2 · 급여청구 직접 입력 1 · 사유 기록 1 · 전송수정 1 · 관리자 방문 확인 필요 1');
    assert.equal(await main.getByLabel('가상 가 요약',{exact:true}).textContent(),'사유 미기록 2 · 급여청구 직접 입력 1 · 사유 기록 0 · 전송수정 1 · 관리자 방문 확인 필요 1');
    assert.equal(await main.getByText('RFID 미해결 1',{exact:true}).count(),0);
    await main.getByText('관리자 방문 없음 1명').waitFor();
    await main.getByText('일정 변경 1',{exact:true}).first().waitFor();
    // 일정 없는 날 직접 입력은 달력 칸과 그날 창에 보인다.
    await main.locator('.rfid-cmp-cell[data-date$="-06"]').getByText('직접 입력 10:00–12:00').waitFor();
    // 2026-12~ 달력은 RFID 확인과 같은 칸·색·스티커.
    const cal=main.locator('.claim-rfid-cal');
    assert.equal(await cal.locator('[data-date$="-02"]').getAttribute('data-tone'),'miss');
    assert.equal(await cal.locator('[data-date$="-04"]').getAttribute('data-tone'),'mgr');
    assert.equal(await cal.locator('[data-date$="-04"] .rfid-cmp-mg').textContent(),'관 08:30–08:50');
    assert.equal(await cal.locator('[data-date$="-08"]').getAttribute('data-tone'),'orange');
    assert.equal(await cal.locator('[data-date$="-08"] .rfid-cmp-stk').getAttribute('data-k'),'done');
    assert.equal(await cal.locator('[data-date$="-06"]').getAttribute('data-tone'),'miss');
    // Marked-only roster: 가 and 나; 다 has nothing to look at.
    const roster=main.getByRole('list',{name:'수급자'});
    assert.equal(await roster.getByRole('button').count(),2);
    // The first recipient's calendar is shown; open the manager-problem day.
    await main.getByRole('region',{name:'가상 가 달력'}).waitFor();
    await main.locator('.rfid-cmp-cell[data-date$="-04"]').click();
    const panel=main.getByRole('complementary');
    await panel.getByText('달력 시간 밖',{exact:true}).waitFor();
    await panel.getByText('08:30–08:50 · 관리자 · 요양요원 직원').waitFor();
    // 관리자 방문 사유는 RFID 확인에서 남긴다. 여기서는 읽기만 한다.
    assert.equal(await panel.locator('.claim-item').filter({hasText:'08:30–08:50'}).getByRole('button',{name:'사유 저장'}).count(),0);
    await panel.getByText('관리자 방문 사유는 RFID 확인에서 남깁니다.').waitFor();
    // 재료 세 칸 모두 [RFID 확인]으로 간다. 관리자 RFID 올리기는 RFID 확인으로 옮겼다.
    const materials=main.locator('.claim-materials');
    assert.equal(await materials.getByRole('button',{name:'RFID 확인',exact:true}).count(),3);
    assert.equal(await materials.locator('input[type=file]').count(),0);
    await materials.getByText('서비스관리자 RFID',{exact:false}).first().waitFor();
    await materials.getByText('3명 중 3명 등록',{exact:false}).waitFor();
    await page.screenshot({path:`.superpowers/sdd/2026-12-30-rfid-claim-reasons/shots/claim-prep-${viewport.width}.png`,fullPage:true});
    // Schedule change day shows the change and its reason.
    await main.locator('.rfid-cmp-cell[data-date$="-05"]').click();
    await panel.getByText('사유: 병원 동행 · 직원A').waitFor();
    // Corrected transmission day: 2026-12~ no reason input, it is included automatically.
    await main.locator('.rfid-cmp-cell[data-date$="-08"]').click();
    await panel.getByText(/✎ 수정 전송/).waitFor();
    await panel.getByText('전송수정 사유는 RFID 확인에서 남깁니다.').waitFor();
    assert.equal(await panel.locator('.claim-sub').getByRole('button',{name:'사유 저장'}).count(),0);
    await main.locator('.rfid-cmp-cell[data-date$="-06"]').click();
    await panel.getByText('급여청구 직접 입력',{exact:true}).waitFor();
    await panel.getByText('사유: 병원 동행').waitFor();
    // 2026-12~ 미전송 방문: 여기서 사유만 닫지 않고 RFID 확인에서 청구 시간과 함께 남긴다.
    await main.locator('.rfid-cmp-cell[data-date$="-02"]').click();
    await panel.getByText('미전송 방문은 청구 시간과 함께 RFID 확인에서 남깁니다.',{exact:false}).waitFor();
    assert.equal(await panel.locator('.claim-reason').count(),0);
    await panel.getByRole('button',{name:'RFID 확인에서 기입',exact:true}).waitFor();
    if(process.env.CLAIM_SHOTS)await page.screenshot({path:`tmp/claim-prep-${viewport.width}.png`,fullPage:true});
    // 롱텀 청구 전 입력 네 칸.
    const lt=main.getByRole('region',{name:'롱텀 청구 전 입력'});
    await lt.getByText('상근 2명 · 확정 1 · 롱텀 제출 1').waitFor();
    await lt.getByRole('button',{name:/출근부/}).click();
    await lt.getByText('초안 · 미입력 1일').waitFor();
    await lt.getByRole('button',{name:/배상책임보험/}).click();
    assert.equal(await lt.getByText('초안 · 미입력 1일').count(),0);
    await lt.getByText('가입 필요',{exact:true}).waitFor();
    await lt.getByRole('row',{name:/가상요원A/}).getByLabel('처리함').click();
    await main.getByText('처리 기록을 저장했습니다.').waitFor();
    assert.equal(saved[0].key,'insurance|join|p1');assert.equal(saved[0].done,true);assert.match(saved[0].doneOn,/^\d{4}-\d{2}-\d{2}$/);
    await lt.getByLabel('처리함 날짜').first().waitFor();
    await lt.getByRole('button',{name:/60시간 이상/}).click();
    await lt.getByRole('row',{name:/가상요원B.*92시간.*32시간.*60시간/}).waitFor();
    const expandHours=lt.getByRole('button',{name:'가상요원B',exact:true});
    await expandHours.click();
    const detail=lt.getByRole('table',{name:'가상요원B 수급자별 급여일정'});
    await detail.getByRole('row',{name:/가상가.*방문요양.*16회.*32시간/}).waitFor();
    await detail.getByRole('row',{name:/가상나.*가족요양.*30회.*60시간/}).waitFor();
    await expandHours.click();
    await detail.waitFor({state:'hidden'});
    await lt.getByText('급여일정 달력 기준',{exact:true}).waitFor();
    await lt.getByText('50시간 이상 60시간 미만 · 1명').waitFor();
    await lt.getByText('1시간 30분').first().waitFor();
    await lt.getByRole('button',{name:/인건비 비율/}).click();
    await lt.getByText('3,000,000').waitFor();
    await lt.getByText('산재(회사) 0원 — 급여 설정의 산재 요율을 확인해 주세요.').waitFor();
    assert.equal(await lt.getByRole('cell',{name:'사무원',exact:true}).count(),0);
    if(process.env.CLAIM_SHOTS){await lt.getByRole('button',{name:/출근부/}).click();await page.screenshot({path:`tmp/claim-prep-longterm-${viewport.width}.png`,fullPage:false});}
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,'no horizontal page overflow: '+overflow);
    // Unresolved anomalies warn but never block printing.
    const print=main.getByRole('button',{name:'인쇄 묶음 만들기',exact:true});
    assert.equal(await print.isDisabled(),false);
    await print.click();
    await page.waitForFunction(()=>window.__bundles.length===1);
    let html=await page.evaluate(()=>window.__bundles[0]);
    assert.equal(html.match(/class="pb-section"/g).length,3,'longterm page + marked-only recipients');
    assert.ok(html.includes('롱텀 청구 전 입력')&&html.includes('가상요원A'));
    assert.ok(html.includes('관리자 방문')&&html.includes('병원 동행')&&html.includes('수기 제공기록')&&html.includes('가상 라'));
    // 2026-12~ 인쇄: 두 표 머리글과 사유 미기록 배지, 자동 포함 줄.
    assert.ok(html.includes('급여청구 직접 입력 <small>')&&html.includes('사유 기록 <small>'),'both claim tables');
    assert.ok(html.includes('사유 미기록 2건')&&html.includes('자동 포함(전송수정)')&&html.includes('<th>기록한 사람</th>'));
    await main.getByLabel('확인할 것 있는 수급자만',{exact:true}).uncheck();
    await print.click();
    await page.waitForFunction(()=>window.__bundles.length===2);
    html=await page.evaluate(()=>window.__bundles[1]);
    assert.equal(html.match(/class="pb-section"/g).length,4);
    // 2026-11 이전 달은 예전 칩과 수정 전송 사유 입력을 그대로 쓴다.
    const back=(()=>{const [y,m]=new Date(Date.now()+9*3600000).toISOString().slice(0,7).split('-').map(Number);return (y-2026)*12+m-11;})();
    for(let i=0;i<back;i++)await main.getByRole('button',{name:'이전 달'}).click();
    await main.getByText('2026년 11월',{exact:true}).waitFor();
    await main.getByText('RFID 미해결 1',{exact:true}).waitFor();
    await main.getByText('관리자 방문 확인 필요 1',{exact:true}).waitFor();
    await main.getByText('수정 전송 1',{exact:true}).first().waitFor();
    assert.equal(await main.getByLabel('이번 달 요약',{exact:true}).count(),0);
    await main.locator('.claim-day[data-date$="-08"]').click();
    await panel.locator('.claim-sub').getByRole('button',{name:'사유 저장'}).waitFor();
    // No RFID data → material line pointing at RFID 확인; the manager box points there too.
    empty=true;
    await page.reload();
    await openScreen(page,'청구 밑작업');
    await page.locator('.claim-prep').getByText('RFID 전송 자료 없음 → RFID 판정').waitFor();
    await page.locator('.claim-materials').getByText('등록 전 · RFID 확인에서 올립니다').waitFor();
    assert.equal(await page.locator('.claim-materials input[type=file]').count(),0);
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: claim prep calendar, day panel reasons, manager visits, changes, print bundle, material line (desktop/mobile)');
}finally{await browser?.close();await server?.close();const exit=once(api,'exit').catch(()=>{});api.kill();await exit;await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
