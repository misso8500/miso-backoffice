// R7a 구인 영역: 기본값 → 저장 → 고용24 칸 순서와 복사 → 이력 한 줄 → 당근 미리보기 고쳐 전체 복사 → 채용됨 접힘.
// 모든 API는 가상 응답(가상 이름)이다.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import {openScreen} from './ui-navigation.mjs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP recruit ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const person={id:'a',name:'가상가',operationalName:'',birthDate:'1941-03-02',longTermCareNumber:'L0000000001',careGrade:'3등급',phone:'010-1111-2222',address:'전남 함평군 함평읍 기각리 123-4',representativeName:'보호자',representativeRelation:'자녀',representativePhone:'010-3333-4444',serviceType:'방문',caregiverRequirements:'여성 선호',reductionType:'일반',relatedPeople:'',serviceStartDate:'2026-01-01',serviceEndDate:'2027-12-31',contractRegisteredDate:'',contractExpiredDate:'',enabled:true,recontractCount:0,createdAt:'2026-01-01',updatedAt:'2026-01-01'};
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const context=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    let profile=null,version=0,history=[],hired=null,copies=0,saves=0,related={memos:[],tasks:[]};
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,m=route.request().method();
      if(p==='/api/recipients')return route.fulfill({json:[person]});
      if(p==='/api/recipients/a')return route.fulfill({json:person});
      if(p==='/api/work/recruit/a/copies'){copies++;const site=route.request().postDataJSON().site;if(!history.some(h=>h.site===site&&h.day==='2026-12-28'))history.unshift({site,day:'2026-12-28',copiedAt:'2026-12-28T01:00:00Z',copiedBy:'담당자'});return route.fulfill({json:{site,day:'2026-12-28'}});}
      if(p==='/api/work/recruit/a'){
        if(m==='PUT'){saves++;const b=route.request().postDataJSON();assert.equal(b.version,version);profile=b.profile;version++;return route.fulfill({json:{profile,version}});}
        return route.fulfill({json:{profile,version,defaults:{days:'월·수·금',hours:'09:00–12:00',requirements:'여성 선호'},history,hired}});
      }
      if(p==='/api/work/claim-prep')return route.fulfill({json:{month:url.searchParams.get('month'),through:'',rfidVersion:0,recipients:[]}});
      if(p==='/api/work/person-related'){assert.equal(url.searchParams.get('name'),'가상가');return route.fulfill({json:related});}
      if(p.endsWith('/inbox/summary'))return route.fulfill({json:{unreviewed:0,failures:[],lastSuccessAt:{mail:null,notices:null,digest:null}}});
      if(p.endsWith('/context'))return route.fulfill({json:{me:{id:'u',name:'담당자'},assignees:[],members:[],references:[]}});
      if(p.endsWith('/today'))return route.fulfill({json:{todo:[],duties:[],rfidUnchecked:0}});
      if(p.endsWith('/backoffice-users'))return route.fulfill({json:{users:[]}});
      if(p.endsWith('/months'))return route.fulfill({json:{months:[]}});
      return route.fulfill({json:/\/(tasks|employment-contracts|scheduled-recipients|recipient-document-register|recipient-owners)$/.test(p)?[]:{rows:[],items:[]}});
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'수급자 기초정보');
    const full=page.getByRole('button',{name:'명단 전체 보기',exact:true});if(await full.isVisible())await full.click();
    await page.getByRole('button',{name:'가상가 수급자 상세',exact:true}).first().click();
    const card=page.getByRole('dialog',{name:'가상가 상세 정보',exact:true});
    // 관련 항목이 없으면 영역을 그리지 않는다.
    await card.getByRole('region',{name:'수급자 요약'}).waitFor();
    assert.equal(await card.getByRole('region',{name:'관련 포스트잇·할 일'}).count(),0);
    await card.getByRole('button',{name:'구인 조건',exact:true}).click();
    const area=card.getByRole('region',{name:'구인 조건'});
    // 기본값: 달력의 요일·시간, 구인조건 메모.
    assert.equal(await area.getByLabel('근무요일',{exact:true}).inputValue(),'월·수·금');
    assert.equal(await area.getByLabel('근무시간',{exact:true}).inputValue(),'09:00–12:00');
    assert.equal(await area.getByLabel('자격·우대',{exact:true}).inputValue(),'여성 선호');
    await area.getByLabel('시급',{exact:true}).fill('12500');
    await area.getByRole('button',{name:'구인 조건 저장',exact:true}).click();
    await area.getByText('저장했습니다.').waitFor();assert.equal(saves,1);
    // 고용24: 정의 순서의 칸과 [복사].
    const g=area.getByRole('list',{name:'고용24 입력 칸'});
    assert.deepEqual((await g.locator('.recruit-field-label').allTextContents()).slice(0,4),['모집직종','근무지역','근무요일','근무시간']);
    await g.getByRole('button',{name:'임금 복사',exact:true}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'시급 12,500원');
    await g.getByRole('button',{name:'근무지역 복사',exact:true}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'전남 함평군 함평읍');
    await area.getByRole('list',{name:'구인 이력'}).getByText(/고용24/).waitFor();
    assert.equal(await area.getByRole('list',{name:'구인 이력'}).locator('li').count(),1,'same day, same site is one line');
    // 저장하지 않은 조건으로 복사해도 입력은 그대로 남는다.
    await area.getByLabel('시급',{exact:true}).fill('13000');
    await g.getByRole('button',{name:'임금 복사',exact:true}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'시급 13,000원');
    await page.waitForTimeout(300);
    assert.equal(await area.getByLabel('시급',{exact:true}).inputValue(),'13000','unsaved edit survives a copy');
    await area.getByLabel('시급',{exact:true}).fill('12500');
    // 당근: 미리보기를 고친 뒤 전체 복사.
    const preview=area.getByLabel('당근 공고문 미리보기',{exact:true});
    const text=await preview.inputValue();
    for(const secret of ['가상가','L0000000001','1941','010-1111-2222','010-3333-4444','기각리'])assert.ok(!text.includes(secret),secret);
    await preview.fill(text+'\n주말 협의 가능');
    await area.getByRole('button',{name:'공고문 전체 복사',exact:true}).click();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/주말 협의 가능$/);
    await area.getByRole('list',{name:'구인 이력'}).getByText(/당근/).waitFor();
    // 채용됨이면 이력이 한 줄로 접힌다.
    hired={worker:'새요양',firstDate:'2026-12-30'};
    await card.getByRole('button',{name:'구인 조건',exact:true}).click();
    await card.getByRole('button',{name:'구인 조건',exact:true}).click();
    await area.getByText('채용됨 · 새요양 · 2026-12-30').waitFor();
    assert.equal(await area.getByRole('list',{name:'구인 이력'}).isVisible(),false);
    // 관련 포스트잇·할 일은 카드를 다시 열면 아래에 붙는다.
    related={memos:[{id:'q1',title:'약 바뀜',createdAt:'2026-12-01'}],tasks:[{id:'t1',title:'보호자 통화',due:'2026-12-30'}]};
    await card.getByRole('button',{name:'수급자 상세 닫기',exact:true}).click();
    await page.getByRole('button',{name:'가상가 수급자 상세',exact:true}).first().click();
    const rel=card.getByRole('region',{name:'관련 포스트잇·할 일'});
    await rel.getByText('약 바뀜').waitFor();await rel.getByText(/보호자 통화/).waitFor();
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('PASS: recruit area defaults, save, goyong24 field copy, daangn copy, history, hired fold (1440, 390)');
}finally{await browser?.close();await server.close();}
