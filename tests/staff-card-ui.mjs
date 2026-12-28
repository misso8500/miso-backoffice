// R7b 직원 카드: 요약판, 영역 네 개, 계약·서류 안의 기존 편집, 준비 중 칩, 관련 항목. 모든 API는 가상 응답(가상 이름).
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import {openScreen} from './ui-navigation.mjs';

if(!process.env.WORK_UI_CHROME_PATH){console.log('SKIP staff-card ui: WORK_UI_CHROME_PATH not set');process.exit(0);}
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const profile={id:'p1',version:1,anchorContractId:'',name:'가상직원',birth:'1970-01-01',phone:'010-0000-1111',job:'요양보호사',start:'2026-01-01',end:'',status:'재직',personnel:'완료',reporting:'완료',reportingDate:'2026-01-03',documents:[],memo:''};
const card={summary:{phone:'010-0000-1111',status:'재직',trainingMissing:2,trainingDue:'2026-12-31',healthCheck:'missing',insurance:'done'},
  qualifications:{healthCheckYear:'2025',reporting:'완료',reportingDate:'2026-01-03',longevity:null},
  training:{year:'2026',missing:['노인학대 예방','개인정보'],done:[{item:'성희롱 예방',date:'2026-03-02'}]},
  counseling:{latest:'2026-05-10',thisYear:[{date:'2026-05-10',quarter:2,counselorName:'담당'}]},
  recipients:['가수급','나수급'],payroll:[{month:'2026-11',net:1500000,corrections:1}],insurance:{acq:'2026-01-02',loss:null}};
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH,headless:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    let related={memos:[],tasks:[],requests:[]};
    await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:'export const getAuthHeaders=async()=>({});export const authFailureEvent="test";'}));
    await page.route('**/api/**',async route=>{
      const url=new URL(route.request().url()),p=url.pathname;
      if(p==='/api/work/staff-directory')return route.fulfill({json:{profiles:[profile],discardedContractIds:[]}});
      if(p==='/api/work/staff-card'){assert.equal(url.searchParams.get('id'),'p1');return route.fulfill({json:card});}
      if(p==='/api/work/person-related')return route.fulfill({json:related});
      if(p.endsWith('/inbox/summary'))return route.fulfill({json:{unreviewed:0,failures:[],lastSuccessAt:{mail:null,notices:null,digest:null}}});
      if(p.endsWith('/context'))return route.fulfill({json:{me:{id:'u',name:'담당자'},assignees:[],members:[],references:[]}});
      if(p.endsWith('/today'))return route.fulfill({json:{todo:[],duties:[],rfidUnchecked:0}});
      if(p.endsWith('/backoffice-users'))return route.fulfill({json:{users:[]}});
      if(p.includes('/drive'))return route.fulfill({json:{folderName:'',files:[]}});
      return route.fulfill({json:/\/(recipients|tasks|employment-contracts|scheduled-recipients|recipient-document-register)$/.test(p)?[]:{rows:[],items:[]}});
    });
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
    await openScreen(page,'직원 기초정보');
    await page.getByRole('button',{name:'가상직원',exact:true}).first().click();
    const dlg=page.getByRole('dialog',{name:'가상직원 직원 상세',exact:true});
    const sum=dlg.getByRole('region',{name:'직원 요약'});
    await sum.getByText('교육 미이수 2').waitFor();
    await sum.getByText('건강검진 미제출').waitFor();
    await sum.getByRole('link',{name:'010-0000-1111'}).waitFor();
    assert.equal(await sum.getByText(/1970/).count(),0);
    for(const name of ['자격·기한','근무·교육·상담','급여·보험','계약·서류'])await dlg.getByRole('button',{name,exact:true}).waitFor();
    // 기본은 계약·서류: 기존 탭과 편집이 그대로.
    assert.equal(await dlg.getByRole('button',{name:'계약·서류',exact:true}).getAttribute('aria-expanded'),'true');
    await dlg.getByRole('navigation',{name:'직원 상세 탭'}).getByRole('button',{name:'서류',exact:true}).waitFor();
    await dlg.getByRole('button',{name:'근무·교육·상담',exact:true}).click();
    const work=dlg.getByRole('region',{name:'근무·교육·상담'});
    await work.getByText('노인학대 예방').waitFor();await work.getByText('가수급').waitFor();await work.getByText(/2분기/).waitFor();
    await dlg.getByRole('button',{name:'급여·보험',exact:true}).click();
    const pay=dlg.getByRole('region',{name:'급여·보험'});
    await pay.getByText('1,500,000').waitFor();await pay.getByText('정정 1').waitFor();await pay.getByText(/원천징수.*준비 중/).waitFor();
    await dlg.getByRole('button',{name:'자격·기한',exact:true}).click();
    const qual=dlg.getByRole('region',{name:'자격·기한'});
    await qual.getByText(/보수교육.*준비 중/).waitFor();await qual.getByText('2025').waitFor();
    // 관련 항목: 다시 열면 아래에 붙는다.
    assert.equal(await dlg.getByRole('region',{name:'관련 포스트잇·할 일'}).count(),0);
    related={memos:[{id:'q',title:'통장 사본 받기',createdAt:'2026-12-01'}],tasks:[],requests:[{id:'r',month:'2026-12',item:'차량동행',amount:10000}]};
    await dlg.getByRole('button',{name:'닫기',exact:true}).first().click();
    await page.getByRole('button',{name:'가상직원',exact:true}).first().click();
    const rel=dlg.getByRole('region',{name:'관련 포스트잇·할 일'});
    await rel.getByText('통장 사본 받기').waitFor();await rel.getByText(/차량동행/).waitFor();
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: staff card summary, four areas, docs area keeps editing, pending chips, related items (1440, 390)');
}finally{await browser?.close();await server.close();}
