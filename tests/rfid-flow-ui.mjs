// R6b RFID 흐름: 진행 줄, 재료 줄, 저장된 대조 결과로 칠한 수급자 달력, 날짜에서 대조 결과로 이동.
// 모든 API는 가상 응답(가상 이름)이다.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import {openScreen} from './ui-navigation.mjs';
import {emptyRfidSettings} from '../shared/work-rfid.mjs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP rfid-flow ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const M='2026-11';
const sched=(days)=>days.map(d=>({date:`${M}-${d}`,start:'09:00',end:'10:00',kind:'방문',worker:'직원'}));
const person=(id,name,number,days)=>({id,name,careNumber:number,schedule:sched(days),identityLabel:'',enabled:true,selected:true,serviceStartDate:'2026-01-01',serviceEndDate:'2026-12-31',document:{version:0,settings:emptyRfidSettings(),records:{}}});
const day=(date,o={})=>({date:`${M}-${date}`,plan:{start:'09:00',end:'10:00'},actual:{start:'09:00',end:'10:00',minutes:60,worker:'직원'},mark:null,flags:[],reason:'',...o});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install({time:new Date('2026-11-20T03:00:00Z')});
    let stage='empty',claimReads=0,resolved=false,events=[];
    const claim=()=>({month:M,through:'',rfidVersion:stage==='empty'?0:1,recipients:stage==='full'?[
      {key:'L1',name:'가상가',careNumber:'L1',hasCalendar:true,open:resolved?0:1,reasoned:resolved?1:0,days:[day('02'),day('03',{mark:resolved?'reason':'open',reason:resolved?'태그 미전송':'',flags:['종료 미전송'],actual:{start:'09:00',end:'',minutes:null,worker:'직원'}}),day('03',{plan:{start:'14:00',end:'15:00'},actual:{start:'14:00',end:'15:00',minutes:60,worker:'직원'}}),day('25',{actual:null})]},
      {key:'L2',name:'가상나',careNumber:'L2',hasCalendar:true,open:0,reasoned:1,days:[day('04',{mark:'reason',flags:['시각 차이'],reason:'일정 변경'})]}]
      :stage==='transfers'?[{key:'L1',name:'가상가',careNumber:'L1',hasCalendar:false,open:1,reasoned:0,days:[day('02',{plan:null,mark:'open',flags:['계획 없음']})]}]:[]});
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/recipients',r=>r.fulfill({json:[]}));
    await page.route('**/api/employment-contracts',r=>r.fulfill({json:[]}));
    await page.route('**/api/backoffice-users',r=>r.fulfill({json:{users:[]}}));
    await page.route('**/api/work/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname;
      if(p.endsWith('/claim-prep')){claimReads++;return route.fulfill({json:claim()});}
      if(p.endsWith('/rfid'))return route.fulfill({json:{month:url.searchParams.get('month'),rows:stage==='full'?[person('a','가상가','L1',['02','03','25']),person('b','가상나','L2',['04'])]:[person('a','가상가','L1',[])]}});
      if(p.endsWith('/rfid-imports'))return route.fulfill({json:{version:stage==='empty'?0:1,through:`${M}-19T23:59`,rows:stage==='full'?[{number:'L1',name:'가상가',worker:'직원',kind:'시작전송',service:'방문요양',minutes:null,start:`${M}-03 09:00:00`,end:null,active:true}]:[]}});
      if(p.endsWith('/calendar-reviews')){
        if(route.request().method()==='PUT'){const b=route.request().postDataJSON();const [number,name,date,plan,actual,flags]=JSON.parse(b.signature);events.push({...b,seq:events.length+1,id:1,item:{number,name,date,plan,actual,flags},at:new Date().toISOString(),actor:'테스트'});resolved=true;}
        return route.fulfill({json:events});
      }
      if(p.endsWith('/inbox/summary'))return route.fulfill({json:{unreviewed:0,failures:[],lastSuccessAt:{mail:null,notices:null,digest:null}}});
      if(p.endsWith('/context'))return route.fulfill({json:{me:{id:'u',name:'담당자'},assignees:[],members:[],references:[]}});
      if(p.endsWith('/today'))return route.fulfill({json:{todo:[],duties:[],rfidUnchecked:0}});
      if(p.endsWith('/quick-memos'))return route.fulfill({json:{items:[],next:null}});
      if(p.endsWith('/task-maps'))return route.fulfill({json:{templates:[],runs:[],nodes:[],today:'2026-11-20'}});
      if(p.endsWith('/day'))return route.fulfill({json:{date:url.searchParams.get('date'),assignee:'all',plans:[],executions:[]}});
      return route.fulfill({json:p.endsWith('/tasks')||p.endsWith('/scheduled-recipients')||p.endsWith('/recipient-document-register')?[]:{rows:[]}});
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'RFID 확인(이전)');
    const flow=page.getByRole('list',{name:'RFID 진행'});
    // Task 1: 아무것도 없는 달 → 진행 줄 세 칸과 전송 쪽 재료 줄 하나. 설명 문단과 파일 하나 검사는 보이지 않는다.
    await flow.getByText('올리지 않음').waitFor();
    await flow.getByText('등록 0명').waitFor();
    await flow.getByText('앞 단계 필요').waitFor();
    await page.getByText('RFID 전송내역 없음 → 대조 시작').waitFor();
    assert.equal(await page.getByText('급여제공 달력 없음 → 전송내역과 대조').count(),0);
    assert.equal(await page.locator('.rfid-guidance').count(),0);
    assert.equal(await page.getByLabel('수급자 전송파일 (.xlsx)').isVisible(),false,'file-only check is folded away');
    const chooser=page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'월 전체 파일 올리기',exact:true}).click();
    await chooser;
    // 전송만 있는 달 → 달력 쪽 재료 줄, 누르면 서비스 관리로.
    stage='transfers';
    await page.getByRole('button',{name:'새로고침'}).first().click();
    await flow.getByText('등록됨').waitFor();
    await page.getByText('급여제공 달력 없음 → 전송내역과 대조').waitFor();
    assert.equal(await page.getByText('RFID 전송내역 없음 → 대조 시작').count(),0);
    // Task 2·3 단계는 아래에 이어 붙인다.
    stage='full';
    await page.getByRole('button',{name:'새로고침'}).first().click();
    await flow.getByText('미해결 1건').waitFor();
    // Task 2: 수급자 줄 칩과 펼친 달력의 칸 표시, 날짜 패널의 그날 대조.
    const rowA=page.locator('.rfid-recipient').filter({hasText:'가상가'});
    await rowA.locator('.rfid-recipient-toggle').getByText('미해결 1').waitFor();
    await rowA.locator('.rfid-recipient-toggle').getByText('전송 1일').waitFor();
    await page.locator('.rfid-recipient').filter({hasText:'가상나'}).locator('.rfid-recipient-toggle').getByText('사유 1').waitFor();
    await rowA.locator('.rfid-recipient-toggle').click();
    const cell=n=>rowA.locator('.rfid-date').filter({has:page.locator(`.rfid-mark[data-date="${M}-${n}"]`)});
    assert.equal(await rowA.locator(`.rfid-mark[data-date="${M}-02"]`).getAttribute('data-tone'),'done');
    assert.equal(await rowA.locator(`.rfid-mark[data-date="${M}-03"]`).getAttribute('data-tone'),'late','open beats done on the same day');
    assert.equal(await rowA.locator(`.rfid-mark[data-date="${M}-25"]`).getAttribute('data-tone'),'todo');
    await cell('03').click();
    const evidence=page.getByRole('region',{name:'그날 대조'});
    await evidence.getByText('09:00–10:00').first().waitFor();
    await evidence.getByText('종료 미전송').waitFor();
    assert.equal(await evidence.locator('li').count(),2,'both visits of the day are listed');
    // Task 3: 그날 패널에서 [대조 결과에서 처리] → ③ 대조 결과가 그 수급자·날짜로 걸러져 열린다 → 사유 저장 → 칸과 진행 줄이 바뀐다.
    await evidence.getByRole('button',{name:'대조 결과에서 처리',exact:true}).click();
    const compare=page.getByRole('region',{name:'대조 결과'});
    const valueOf=async(label,want)=>{for(let i=0;i<50&&await compare.getByLabel(label).inputValue()!==want;i++)await page.waitForTimeout(100);return compare.getByLabel(label).inputValue();};
    assert.equal(await valueOf('월별 대조 검색','가상가'),'가상가');
    assert.equal(await valueOf('제공일',`${M}-03`),`${M}-03`);
    assert.ok(await compare.locator('details.calendar-compare').evaluate(el=>el.open));
    const item=compare.locator('.comparison-list article').first();
    await item.getByText('예외 사유 기록').click();
    await item.getByLabel('예외 사유').selectOption('태그 미전송');
    const reads=claimReads;
    await item.getByRole('button',{name:'예외 처리 완료',exact:true}).click();
    await flow.getByText('미해결 없음').waitFor();
    assert.ok(claimReads>reads,'comparison is read again after saving');
    assert.equal(await rowA.locator(`.rfid-mark[data-date="${M}-03"]`).getAttribute('data-tone'),'warn');
    await compare.getByRole('button',{name:'전체 보기',exact:true}).click();
    assert.equal(await valueOf('월별 대조 검색',''),'');
    // 걸러 보기는 [전체 보기] 뒤 다시 살아나지 않는다(달을 바꿔 목록이 다시 그려져도).
    await page.getByRole('button',{name:'RFID 다음 달'}).click();
    await page.getByRole('button',{name:'RFID 이전 달'}).click();
    await page.locator('.rfid-compare input[aria-label="월별 대조 검색"]').waitFor({state:'attached'});
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.rfid-compare input[aria-label="월별 대조 검색"]').inputValue(),'','focus is not re-applied after a remount');
    stage='transfers';
    await page.getByRole('button',{name:'새로고침'}).first().click();
    await page.getByRole('button',{name:'서비스 관리에서 달력 올리기',exact:true}).click();
    await page.waitForURL(/view=recipientServices/);
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: rfid flow steps, material lines, painted recipient calendar, date → comparison (1440, 390)');
}finally{await browser?.close();await server.close();}
