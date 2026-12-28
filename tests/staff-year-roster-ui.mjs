// 연도별 근무자 명단 UI: temp SQLite + auth mock + Vite + Playwright. Drive is a fake reader
// (tests/fixtures/staff-year-roster-api.mjs); no real Drive is reached. All names are pseudonyms.
// Scenarios run in order on one page; add new ones to `scenarios` below.
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'vite';
import {openScreen} from './ui-navigation.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');

// ── Fixture data ────────────────────────────────────────────────────────────
const png=(id,name,path)=>({id,name,path,mimeType:'image/png'});
const folderUrl=id=>`https://drive.google.com/drive/folders/${id}`;
const people=[
  // 가명일: every 2026 document; 2025 has one contract page only.
  {id:'p-1',name:'가명일',job:'요양보호사',start:'2020-03-01',folder:{folderId:'f-1',folderName:'가명일',
    folders:[{id:'c-1',name:'공통',path:''},{id:'y2025-1',name:'2025',path:''},{id:'y2026-1',name:'2026',path:''}],
    files:[png('cert-1','요양보호사자격증.png','공통/'),png('h-1','건강검진_1.png','2026/'),png('cr-1','범죄경력회보서.png','2026/'),png('da-1','장애인학대회신서.png','2026/'),png('ea-1','노인학대회신서.png','2026/'),
      png('k-1','근로계약서_1.png','2026/'),png('k-2','근로계약서_2.png','2026/'),png('k-3','근로계약서_3.png','2026/'),png('k-old','근로계약서_1.png','2025/')]}},
  // 가명이: joined 2026, one contract page so far.
  {id:'p-2',name:'가명이',job:'사회복지사',start:'2026-02-01',folder:{folderId:'f-2',folderName:'가명이',
    folders:[{id:'y2026-2',name:'2026',path:''}],files:[png('k2-1','근로계약서_1.png','2026/')]}},
];
// 가명삼 has only an employment contract (no 직원 기초정보), so no folder.
const contractOnly={id:'ct-3',name:'가명삼',job:'요양보호사',start:'2019-01-01'};

// ── Harness ─────────────────────────────────────────────────────────────────
const dir=await mkdtemp(join(tmpdir(),'miso-roster-ui-'));
const foldersPath=join(dir,'folders.json');
await writeFile(foldersPath,JSON.stringify(Object.fromEntries(people.map(person=>[person.name,person.folder]))));
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(r=>auth.listen(0,'127.0.0.1',r));
const reservation=httpServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const dbPath=join(dir,'test.sqlite');
const api=spawn(process.execPath,['tests/fixtures/staff-year-roster-api.mjs',foldersPath],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com',DRIVE_STAFF_ROOT_IDS:''},stdio:['ignore','pipe','pipe']});
const driveReads=[];let stdout='';
api.stdout.on('data',chunk=>{stdout+=chunk.toString();const lines=stdout.split('\n');stdout=lines.pop();for(const line of lines)if(line.startsWith('DRIVE_TREE '))driveReads.push(line.slice(11));});
let apiErrors='';api.stderr.on('data',chunk=>{apiErrors+=chunk.toString();});

// Profiles go through the API (full 직원 기초정보 shape); the contract-only person straight into SQLite.
async function seed(){
  for(const person of people){
    const response=await fetch(`http://127.0.0.1:${port}/api/work/staff-directory`,{method:'PUT',headers:{Authorization:'Bearer a','Content-Type':'application/json'},
      body:JSON.stringify({id:person.id,version:0,anchorContractId:'',name:person.name,birth:'1970-01-01',phone:'',job:person.job,start:person.start,end:'',status:'재직',personnel:'',reporting:'',reportingDate:'',documents:[],memo:''})});
    assert(response.ok,await response.text());
  }
  const recipientId=crypto.randomUUID();
  const created=await fetch(`http://127.0.0.1:${port}/api/recipients/bulk-drafts`,{method:'POST',headers:{Authorization:'Bearer a','Content-Type':'application/json'},
    body:JSON.stringify({rows:[{id:recipientId,name:'대장검증'}]})});
  assert(created.ok,await created.text());
  const db=new DatabaseSync(dbPath),now='2026-01-01T00:00:00.000Z';
  db.prepare(`INSERT INTO employment_contracts(id,worker_name,worker_birth_date,worker_address,job_title,employment_type,workplace,contract_start_date,work_days,work_start_time,work_end_time,wage_type,wage_amount,payment_date,insurance_status,created_at,updated_at)
    VALUES(?,?,'1970-01-01','',?,'part-time','',?,'[]','09:00','18:00','hourly',0,'10','',?,?)`).run(contractOnly.id,contractOnly.name,contractOnly.job,contractOnly.start,now,now);
  const payload={folderId:'folder-test-docs',version:'test',pages:[],periods:[{id:'a',startDate:'2025-01-01',endDate:'2026-12-31'}]};
  db.prepare('UPDATE recipients SET is_draft=0,enabled=1 WHERE id=?').run(recipientId);
  db.prepare('INSERT INTO recipient_documents(recipient_id,folder_id,version,payload) VALUES(?,?,?,?)').run(recipientId,payload.folderId,payload.version,JSON.stringify(payload));
  db.close();
}

const rowOf=(page,name)=>page.locator('.year-roster-table tbody tr',{has:page.getByRole('rowheader',{name,exact:true})});
async function gotoYear(page,year){
  const label=page.locator('.year-roster-year strong');
  for(let i=0;i<5;i++){
    const shown=Number((await label.textContent()).replace('년',''));
    if(shown===year)return;
    await page.getByRole('button',{name:shown<year?'다음 연도':'이전 연도',exact:true}).click();
    await page.locator('.year-roster-year strong',{hasText:`${shown<year?shown+1:shown-1}년`}).waitFor();
    await page.locator('.year-roster-year button[aria-label="이전 연도"]:enabled').waitFor();
  }
  throw Error(`could not reach ${year}`);
}

// ── Scenarios ───────────────────────────────────────────────────────────────
const scenarios=[
  ['blank forms: documents form at top, 공문 form in 공문 tab',async({page})=>{
    const top=page.getByRole('link',{name:/^빈 서식\(한글\)\s*(가로|세로)$/});
    assert.equal(await top.getAttribute('href'),'/templates/staff-year-documents-form.hwpx');
    assert.equal(await top.getAttribute('download'),'근무자_서류확인_빈서식.hwpx');
    const asset=await page.request.get(new URL('/templates/staff-year-documents-form.hwpx',page.url()).href);
    assert.ok(asset.ok(),'documents form is served');
    await page.getByRole('navigation',{name:'근무자 명단 보기'}).getByRole('button',{name:/공문 미리보기/}).click();
    const paper=page.getByRole('link',{name:'공문 빈 서식(한글)',exact:true});
    assert.equal(await paper.getAttribute('href'),'/templates/staff-year-roster-form.hwpx');
    await page.getByRole('navigation',{name:'근무자 명단 보기'}).getByRole('button',{name:/^명단/}).click();
  }],
  ['document table columns and cells',async({page})=>{
    await gotoYear(page,2026);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: ✓',exact:true}).waitFor();
    const heads=await page.locator('.year-roster-table thead th').allTextContents();
    assert.deepEqual(heads.map(text=>text.trim()),['연번','성명','직종','재직여부','자격증','건강검진','범죄조회','근로계약서']);
    const full=await rowOf(page,'가명일').locator('td').allTextContents();
    assert.deepEqual(full.slice(1),['요양보호사 1급','재직중','✓','✓','✓','✓']);
    assert.equal((await rowOf(page,'가명이').locator('td').nth(6).textContent()).trim(),'1/3');
    assert.equal((await rowOf(page,'가명삼').locator('td').nth(3).textContent()).trim(),'폴더 없음');
    const summary=await page.locator('.year-roster-doc-summary').textContent();
    // The API seeds one demo contract (also contract-only, so no folder): 4 people, 2 without a folder.
    assert.match(summary,/재직중 4 · 입사 0/);
    assert.match(summary,/서류 완비 1 \/ 4/);
    assert.match(summary,/폴더 없음 2/);
    assert.match(summary,/서류 확인 \d{2}:\d{2}/);
    // The Drive rules guide is folded by default.
    const guide=page.locator('details.year-roster-drive-guide');
    assert.equal(await guide.getAttribute('open'),null);
    await guide.locator('summary').click();
    await guide.getByText('근로계약서_1.jpg',{exact:true}).waitFor();
  }],
  ['cell dialog: folder link, thumbnail, viewer',async({page})=>{
    await rowOf(page,'가명이').getByRole('button',{name:'가명이 근로계약서: 1/3',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'가명이 2026년 근로계약서',exact:true});
    await dialog.waitFor();
    const link=dialog.getByRole('link',{name:'드라이브 폴더 열기'});
    assert.equal(await link.getAttribute('href'),folderUrl('y2026-2'));
    assert.equal(await link.getAttribute('target'),'_blank');
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
    await dialog.getByText('기준 3장',{exact:false}).waitFor();
    await dialog.getByText('현재 1장',{exact:false}).waitFor();
    await dialog.getByRole('img',{name:'근로계약서_1.png'}).waitFor();
    assert.equal(await dialog.getByRole('img').count(),1);
    await dialog.getByRole('button',{name:/크게 보기/}).click();
    const viewer=page.getByRole('dialog',{name:'직원 서류 크게 보기'});
    await viewer.getByText('1 / 1',{exact:true}).waitFor();
    await viewer.getByRole('button',{name:'닫기',exact:true}).click();
    await viewer.waitFor({state:'hidden'});
    await dialog.getByRole('button',{name:'닫기',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    // An empty cell says where to put the files.
    await rowOf(page,'가명이').getByRole('button',{name:'가명이 건강검진: 없음',exact:true}).click();
    const empty=page.getByRole('dialog',{name:'가명이 2026년 건강검진',exact:true});
    await empty.getByText('직원 폴더/2026/에 넣어 주세요',{exact:false}).waitFor();
    await empty.getByRole('button',{name:'닫기',exact:true}).click();
    await empty.waitFor({state:'hidden'});
  }],
  ['refresh reads Drive again',async({page})=>{
    const before=driveReads.length;
    await Promise.all([page.waitForResponse(r=>r.url().includes('/staff-year-roster/2026/documents?refresh=1')&&r.ok()),page.getByRole('button',{name:'새로 확인',exact:true}).click()]);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: ✓',exact:true}).waitFor();
    assert(driveReads.length>=before+2,`reads ${before} -> ${driveReads.length}`);
    // Refresh applies to that one request: later year changes use the server cache again.
    const afterRefresh=driveReads.length;
    await gotoYear(page,2025);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: 1/3',exact:true}).waitFor();
    await gotoYear(page,2026);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: ✓',exact:true}).waitFor();
    await page.waitForTimeout(200);
    assert.equal(driveReads.length,afterRefresh,'year change after 새로 확인 reads Drive again');
  }],
  ['late answer for an old year is ignored',async({page})=>{
    await gotoYear(page,2025);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: 1/3',exact:true}).waitFor();
    let release,late=new Promise(r=>{release=r;});let lateDone;const lateFinished=new Promise(r=>{lateDone=r;});
    await page.route('**/api/work/staff-year-roster/2026/documents*',async route=>{await late;try{await route.continue();}catch{}lateDone();});
    await page.getByRole('button',{name:'다음 연도',exact:true}).click();
    await rowOf(page,'가명일').getByText('확인 중…',{exact:true}).first().waitFor();
    await page.getByRole('button',{name:'이전 연도',exact:true}).click();
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: 1/3',exact:true}).waitFor();
    release();await lateFinished;await page.waitForTimeout(300);
    assert.equal(await page.locator('.year-roster-year strong').textContent(),'2025년');
    assert.equal(await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: 1/3',exact:true}).count(),1);
    await page.unroute('**/api/work/staff-year-roster/2026/documents*');
  }],
  // The staff detail screen uses the same viewer (StaffDocumentViewer); its behavior stays the same.
  ['staff detail Drive documents still open',async({page})=>{
    await openScreen(page,'직원 기초정보');
    await page.getByRole('button',{name:'가명일',exact:true}).click();
    const detail=page.getByRole('dialog',{name:'가명일 직원 상세'});
    await detail.getByRole('navigation',{name:'직원 상세 탭'}).getByRole('button',{name:'서류',exact:true}).click();
    const contracts=detail.locator('section.document-images',{has:page.getByRole('heading',{name:'근로계약서',exact:true})});
    await contracts.getByText('1~3부 · 4개 확인',{exact:true}).waitFor();
    // R7b 카드는 요약판·영역 머리가 위에 있어 서류 칸이 첫 화면 밖일 수 있다. 썸네일은 보일 때 불러온다.
    await contracts.scrollIntoViewIfNeeded();
    await contracts.getByRole('button',{name:/크게 보기/}).first().click();
    const viewer=page.getByRole('dialog',{name:'직원 서류 크게 보기'});
    await viewer.getByText('1 / 4',{exact:true}).waitFor();
    await viewer.getByRole('button',{name:'다음 파일',exact:true}).click();
    await viewer.getByText('2 / 4',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await viewer.waitFor({state:'hidden'});
    assert(await detail.isVisible(),'Escape closes only the viewer');
    await detail.getByRole('button',{name:'닫기',exact:true}).first().click();
    await openScreen(page,'연도별 근무자 명단');
  }],
  ['print before documents arrive waits and prints the document table',async({page,browser})=>{
    await page.evaluate(()=>{window.__printed=[];new MutationObserver(list=>list.forEach(r=>r.addedNodes.forEach(n=>{if(n.tagName==='IFRAME'){window.__printed.push({title:n.title,srcdoc:n.srcdoc});n.onload=null;}}))).observe(document.body,{childList:true});});
    await gotoYear(page,2025);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: 1/3',exact:true}).waitFor();
    let release,late=new Promise(r=>{release=r;});const requests=[];
    await page.route('**/api/work/staff-year-roster/2026/documents*',async route=>{requests.push(route.request().url());await late;try{await route.continue();}catch{}});
    await page.getByRole('button',{name:'다음 연도',exact:true}).click();
    await rowOf(page,'가명일').getByText('확인 중…',{exact:true}).first().waitFor();
    const heading=page.locator('.workspace-page-heading-actions');
    await heading.getByRole('button',{name:/^명단 인쇄\s*(가로|세로)$/}).click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(()=>window.__printed.length),0,'nothing is printed before the documents arrive');
    release();
    await page.waitForFunction(()=>window.__printed.length===1);
    const printed=(await page.evaluate(()=>window.__printed))[0];
    assert.equal(printed.title,'2026년 근무자 서류 확인');
    assert.doesNotMatch(printed.srcdoc,/확인 중/);
    assert.match(printed.srcdoc,/✓/);
    assert.match(printed.srcdoc,/2026년 근무자 서류 확인/);
    assert.match(printed.srcdoc,/size:A4 landscape/);
    assert.match(printed.srcdoc,/폴더 없음/);
    assert.match(printed.srcdoc,/서류 완비 1\/4/);
    assert.doesNotMatch(printed.srcdoc,/생년월일/);
    assert.equal(requests.filter(url=>!url.includes('refresh')).length,requests.length,'no forced refresh');
    assert.equal(requests.length,1,'the screen request is reused');
    await page.unroute('**/api/work/staff-year-roster/2026/documents*');
    // A picture of the printed sheet (A4 landscape at 96dpi) for a visual check.
    const sheet=await browser.newPage({viewport:{width:1123,height:794}});
    await sheet.setContent(printed.srcdoc);await sheet.emulateMedia({media:'print'});
    await sheet.screenshot({path:process.env.ROSTER_PRINT_SCREENSHOT||join(dir,'roster-print.png'),fullPage:true});
    const pdf=await sheet.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1,'four people fit one landscape page');
    await sheet.close();
  }],
  ['top excel download is the document table',async({page})=>{
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: ✓',exact:true}).waitFor();
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.workspace-page-heading-actions').getByRole('button',{name:/^엑셀 내려받기\s*(가로|세로)$/}).click()]);
    assert.equal(download.suggestedFilename(),'근무자서류확인_2026.xlsx');
    const {default:{Workbook}}=await import('exceljs');const book=new Workbook();
    await book.xlsx.load(await readFile(await download.path()));
    const sheet=book.getWorksheet('서류 확인');
    assert.deepEqual(sheet.getRow(1).values.slice(1),['연번','성명','직종','재직여부','자격증','건강검진','범죄조회','근로계약서']);
    assert.equal(sheet.rowCount,1+4+1);
    assert.match(String(sheet.getRow(6).values.slice(1).join(' ')),/폴더 없음 \d+ · .*서류 확인 시각 .* · 출력일 \d{4}-\d{2}-\d{2}/);
    // With a 직종 filter the file and title name the 직종.
    await page.getByLabel('직종').selectOption('사회복지사');
    const [filtered]=await Promise.all([page.waitForEvent('download'),page.locator('.workspace-page-heading-actions').getByRole('button',{name:/^엑셀 내려받기\s*(가로|세로)$/}).click()]);
    assert.equal(filtered.suggestedFilename(),'근무자서류확인_2026_사회복지사.xlsx');
    const part=new Workbook();await part.xlsx.load(await readFile(await filtered.path()));
    assert.match(part.getWorksheet('서류 확인').headerFooter.oddHeader,/2026년 근무자 서류 확인 \(사회복지사\)/);
    await page.getByLabel('직종').selectOption('');
  }],
  ['공문 tab still prints the official letter',async({page})=>{
    await page.evaluate(()=>{window.__printed.length=0;});
    await page.getByRole('navigation',{name:'근무자 명단 보기'}).getByRole('button',{name:/공문 미리보기/}).click();
    await page.getByRole('button',{name:'이대로 인쇄',exact:true}).click();
    await page.waitForFunction(()=>window.__printed.length===1);
    const printed=(await page.evaluate(()=>window.__printed))[0];
    assert.match(printed.srcdoc,/2026년도 근무자 명단/);
    assert.match(printed.srcdoc,/<th class="birth">생년월일<\/th>/);
    await page.getByRole('navigation',{name:'근무자 명단 보기'}).getByRole('button',{name:/^명단/}).click();
  }],
  ['용지 방향 세로: print, excel and blank form all follow',async({page,browser})=>{
    await gotoYear(page,2026);
    await rowOf(page,'가명일').getByRole('button',{name:'가명일 근로계약서: ✓',exact:true}).waitFor();
    const heading=page.locator('.workspace-page-heading-actions');
    const group=heading.getByRole('group',{name:'용지 방향'});
    assert.equal(await group.getByRole('button',{name:'가로',exact:true}).getAttribute('aria-pressed'),'true');
    await group.getByRole('button',{name:'세로',exact:true}).click();
    assert.equal(await group.getByRole('button',{name:'세로',exact:true}).getAttribute('aria-pressed'),'true');
    for(const label of ['명단 인쇄','엑셀 내려받기'])await heading.getByRole('button',{name:new RegExp(`^${label}\\s*세로$`)}).waitFor();
    await heading.getByRole('link',{name:/^빈 서식\(한글\)\s*세로$/}).waitFor();
    assert.equal(await group.locator('[aria-pressed="true"] svg').count(),1,'the chosen orientation shows a check');
    const blank=heading.getByRole('link',{name:/^빈 서식\(한글\)\s*(가로|세로)$/});
    assert.equal(await blank.getAttribute('href'),'/templates/staff-year-documents-form-portrait.hwpx');
    assert.equal(await blank.getAttribute('download'),'근무자_서류확인_빈서식_세로.hwpx');
    assert.ok((await page.request.get(new URL('/templates/staff-year-documents-form-portrait.hwpx',page.url()).href)).ok(),'portrait form is served');
    await page.evaluate(()=>{window.__printed=[];if(!window.__printWatch){window.__printWatch=true;new MutationObserver(list=>list.forEach(r=>r.addedNodes.forEach(n=>{if(n.tagName==='IFRAME'){window.__printed.push({title:n.title,srcdoc:n.srcdoc});n.onload=null;}}))).observe(document.body,{childList:true});}});
    await heading.getByRole('button',{name:/^명단 인쇄\s*(가로|세로)$/}).click();
    await page.waitForFunction(()=>window.__printed.length>=1);
    const printed=(await page.evaluate(()=>window.__printed)).at(-1);
    assert.match(printed.srcdoc,/size:A4 portrait/);
    assert.doesNotMatch(printed.srcdoc,/size:A4 landscape/);
    const sheet=await browser.newPage({viewport:{width:794,height:1123}});
    await sheet.setContent(printed.srcdoc);await sheet.emulateMedia({media:'print'});
    await sheet.screenshot({path:process.env.ROSTER_PRINT_PORTRAIT_SCREENSHOT||join(dir,'roster-print-portrait.png'),fullPage:true});
    const pdf=await sheet.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1,'four people fit one portrait page');
    await sheet.close();
    const [download]=await Promise.all([page.waitForEvent('download'),heading.getByRole('button',{name:/^엑셀 내려받기\s*(가로|세로)$/}).click()]);
    const {default:{Workbook}}=await import('exceljs');const book=new Workbook();await book.xlsx.load(await readFile(await download.path()));
    assert.equal(book.getWorksheet('서류 확인').pageSetup.orientation,'portrait');
    await group.getByRole('button',{name:'가로',exact:true}).click();
    assert.equal(await blank.getAttribute('href'),'/templates/staff-year-documents-form.hwpx');
  }],
];

let server,browser;
try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);const onData=b=>{if(b.toString().includes('API running')){clearTimeout(timer);api.stdout.off('data',onData);resolve();}};api.stdout.on('data',onData);api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}\n${apiErrors}`));});});
  await seed();
  server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
  browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/auth.ts',r=>r.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  await openScreen(page,'연도별 근무자 명단');
  await page.locator('.year-roster-year strong').waitFor();
  for(const [name,run] of scenarios){await run({page,browser});console.log(`ok - ${name}`);}
  if(process.env.ROSTER_HEADING_SCREENSHOT){
    await gotoYear(page,2026);
    await page.locator('.workspace-page-heading-actions').getByRole('group',{name:'용지 방향'}).getByRole('button',{name:'세로',exact:true}).click();
    await page.locator('.workspace-page-heading-actions').screenshot({path:process.env.ROSTER_HEADING_SCREENSHOT});
    await page.locator('.workspace-page-heading-actions').getByRole('group',{name:'용지 방향'}).getByRole('button',{name:'가로',exact:true}).click();
  }
  if(process.env.ROSTER_UI_SCREENSHOT){
    await gotoYear(page,2026);
    if(await page.locator('details.year-roster-drive-guide[open]').count())await page.locator('details.year-roster-drive-guide summary').click();
    await page.locator('.year-roster-doc-summary').scrollIntoViewIfNeeded();
    await rowOf(page,'가명이').getByRole('button',{name:'가명이 근로계약서: 1/3',exact:true}).click();
    await page.getByRole('dialog',{name:'가명이 2026년 근로계약서',exact:true}).getByRole('img').waitFor();
    await page.screenshot({path:process.env.ROSTER_UI_SCREENSHOT});
  }
  if(process.env.ROSTER_UI_SCREENSHOT)await page.keyboard.press('Escape');
  await openScreen(page,'통합 문서대장');
  page.setDefaultTimeout(7000);
  const register=page.locator('.document-register');
  await register.getByLabel('기준일',{exact:true}).fill('2026-12-01');
  await register.getByText(/직원 폴더 확인/).waitFor();
  await page.route('**/api/work/drive-backup-status',route=>route.fulfill({json:{
    last:{state:'partial',at:'2026-12-01T03:00:00Z',files:3,folders:2,issues:1,removed:0},
    success:{state:'complete',at:'2026-11-30T03:00:00Z',files:4}
  }}));
  await register.getByText('Drive 독립 백업과 복원 검증').click();
  await register.getByText(/일부 미보관/).waitFor();
  await register.getByText(/미보관 1건/).waitFor();
  await register.getByText(/^최근 성공 /).waitFor();
  await register.getByText('Drive 독립 백업과 복원 검증').click();
  const search=register.getByLabel('문서대장 검색');
  const combo=page.getByRole('dialog',{name:'업무별 묶음 출력'});
  const sample=await PDFDocument.create();
  sample.addPage([400,500]);sample.addPage([410,510]);
  const bytes=Buffer.from(await sample.save());
  await page.route('**/api/work/staff-directory/p-1/documents/k-2',r=>r.fulfill({contentType:'application/pdf',body:bytes}));
  for(const width of [1400,390]){
    await page.setViewportSize({width,height:900});
    await search.fill('대장검증');
    await register.getByText('만료 임박 · 2026-12-31').waitFor();
    await register.getByRole('button',{name:'누락 1명'}).click();
    assert.equal(await register.locator('article').count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await register.getByRole('button',{name:/장기요양인정서.*누락/}).click();
    const recipient=page.getByRole('dialog',{name:'수급자 서류 확인'});
    await recipient.getByText('수급자 서류',{exact:true}).waitFor();
    await recipient.locator('details[open] summary').filter({hasText:'20261231'}).waitFor();
    await recipient.getByRole('button',{name:'닫기',exact:true}).click();
    assert.equal(await search.inputValue(),'대장검증');
    assert.equal(await register.getByLabel('기준일',{exact:true}).inputValue(),'2026-12-01');
    assert.equal(await register.getByRole('button',{name:'누락 1명'}).getAttribute('aria-pressed'),'true');
    await register.getByRole('button',{name:'업무별 묶음 출력',exact:true}).click();
    await combo.getByText('이용계약 준비',{exact:true}).waitFor({state:'attached'});
    assert.equal(await combo.getByLabel('인정기간').inputValue(),'a');
    assert(await combo.getByText('PDF 만들기').isDisabled());
    await combo.getByText('닫기').click();
    await search.fill('가명이');
    await register.getByRole('button',{name:/근로계약서.*1\/3/}).click();
    await page.getByRole('dialog',{name:'가명이 2026년 근로계약서'}).getByRole('button',{name:'닫기',exact:true}).click();
    await register.getByRole('button',{name:'업무별 묶음 출력',exact:true}).click();
    await combo.getByText('PDF 만들기').waitFor();
    assert(await combo.getByText('PDF 만들기').isDisabled());
    await combo.getByLabel(/점검 항목을 확인/).check();
    assert(await combo.getByText('PDF 만들기').isEnabled());
    await combo.getByText('닫기').click();
    await register.getByRole('button',{name:/^전체/}).click();
    await search.fill('가명일');
    await register.getByRole('button',{name:'업무별 묶음 출력',exact:true}).click();
    await combo.getByText('출력 순서 · 8개 파일').waitFor();
    await combo.getByRole('button',{name:'근로계약서_2.png 위로'}).click();
    await combo.getByText('PDF 만들기').click();
    await combo.getByText('총 9쪽').waitFor({timeout:12000});
    assert(await combo.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const [bundle]=await Promise.all([page.waitForEvent('download'),combo.getByText('PDF 내려받기').click()]);
    const pdf=await PDFDocument.load(await readFile(await bundle.path()));
    assert.equal(pdf.getPageCount(),9);
    assert.deepEqual(pdf.getPages().slice(5,7).map(p=>p.getWidth()),[400,410]);
    await combo.getByRole('combobox',{name:'업무',exact:true}).selectOption('2');
    assert.equal(await combo.getByText('PDF 내려받기').count(),0);
    await combo.getByText('출력 순서 · 3개 파일').waitFor();
    await combo.getByText('닫기').click();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  console.log('PASS document register desktop/mobile');
  assert.deepEqual(errors,[]);
  console.log(`PASS staff-year-roster-ui: ${scenarios.length} scenarios`);
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(r=>auth.close(r));await rm(dir,{recursive:true,force:true});}
