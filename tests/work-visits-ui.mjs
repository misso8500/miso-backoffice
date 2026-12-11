import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'vite';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
const {chromium}=await import(process.env.WORK_UI_PLAYWRIGHT_MODULE?pathToFileURL(process.env.WORK_UI_PLAYWRIGHT_MODULE).href:'playwright-core');
const dir=await mkdtemp(join(tmpdir(),'miso-visits-ui-')),dbPath=join(dir,'visits.sqlite');
const auth=httpServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'google-a',email:'a@example.com',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google'}],user_metadata:{full_name:'테스트 직원'}}));});
await new Promise(resolve=>auth.listen(0,'127.0.0.1',resolve));
const reservation=httpServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const api=spawn(process.execPath,['server/api.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),MISO_BACKOFFICE_DB_PATH:dbPath,SUPABASE_URL:`http://127.0.0.1:${auth.address().port}`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',AUTH_ALLOWED_EMAILS:'a@example.com'},stdio:['ignore','pipe','pipe']});
let server,browser;
async function call(path,method='GET',body){const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{Authorization:'Bearer a','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json();assert(response.ok,JSON.stringify(data));return data;}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('API start timeout')),10000);api.stdout.on('data',chunk=>{if(chunk.toString().includes('API running')){clearTimeout(timer);resolve();}});api.once('exit',code=>{clearTimeout(timer);reject(Error(`API exit ${code}`));});api.once('error',reject);});
 const ids=[];for(const name of ['라운딩검증 데스크톱','라운딩검증 모바일','황영상 방문완료','담당미정 대상','선택하지 않은 대상']){const id=randomUUID();ids.push(id);await call('recipients/bulk-drafts','POST',{rows:[{id,name}]});}
 const db=new DatabaseSync(dbPath);try{for(const id of ids)db.prepare("UPDATE recipients SET is_draft=0,contract_registered_date='2026-09-01',contract_expired_date='2026-09-30',service_start_date='2026-09-01',service_end_date='2026-09-30' WHERE id=?").run(id);}finally{db.close();}
 await call('work/service-month?month=2026-09','PUT',{version:0,recipientIds:ids.slice(0,4)});
 for(const id of ids.slice(0,3))await call('work/service-rounding?month=2026-09','PUT',{recipientId:id,version:0,taskVersion:null,status:'coordinating',date:'2026-09-10',assigneeId:id===ids[2]?'staff-hwang-youngsang':'staff-park-jungyu'});
 let source=await call('work/service-month?month=2026-09');
 await call('work/service-rounding?month=2026-09','PUT',{recipientId:ids[2],...source.rows.find(row=>row.id===ids[2]).rounding,status:'visited',date:'2026-09-12',confirmComplete:true});
 server=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':`http://127.0.0.1:${port}`}},logLevel:'error'});await server.listen();
 browser=await chromium.launch({executablePath:process.env.WORK_UI_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 for(const [index,viewport]of[{width:1400,height:900},{width:390,height:844}].entries()){
  if(index){const previous=(await call('work/visits/2026-09')).rows.find(row=>row.recipientId===ids[0]);await call('work/service-rounding?month=2026-09','PUT',{recipientId:ids[0],...previous.rounding,status:'coordinating',date:'2026-09-10'});}
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.route('**/src/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:"export const getAuthHeaders=async()=>({Authorization:'Bearer a'});export const authFailureEvent='test';"}));
  await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/center-practice-ui.html`);
  {const group=page.getByRole('button',{name:'이번 달 방문요양',exact:true});if(await group.count())await group.click();}
  await page.getByRole('button',{name:'라운딩',exact:true}).click();await page.getByLabel('라운딩 조회 월',{exact:true}).fill('2026-09');
  // The month picked in one 이번 달 방문요양 screen carries over to the next one and back.
  await page.getByRole('button',{name:'RFID 확인',exact:true}).click();
  assert.equal(await page.locator('.work-rfid input[type="month"]').first().inputValue(),'2026-09');
  await page.getByRole('button',{name:'라운딩',exact:true}).click();
  assert.equal(await page.getByLabel('라운딩 조회 월',{exact:true}).inputValue(),'2026-09');
  const name=index?'라운딩검증 모바일':'라운딩검증 데스크톱';
  const roster=page.getByRole('region',{name:'월간 라운딩 명단'});
  await roster.getByRole('button',{name:/담당미정 대상/}).waitFor();
  assert.equal(await page.getByText('선택하지 않은 대상',{exact:true}).count(),0);
  const calendar=page.getByRole('region',{name:'2026-09 전체 수급자 라운딩 달력'});
  assert.equal(await calendar.locator('.rfid-calendar-grid').count(),1);
  const tabs=page.getByRole('navigation',{name:'라운딩 담당자'});
  await tabs.getByRole('button',{name:/황영상/}).click();
  await roster.getByRole('button',{name:/황영상 방문완료/}).waitFor();
  assert.equal(await roster.getByRole('button',{name:/라운딩검증/}).count(),0);
  await tabs.getByRole('button',{name:/박준규/}).click();
  assert.equal(await roster.getByRole('button',{name:/황영상 방문완료/}).count(),0);
  assert.equal(await roster.getByRole('button',{name:/담당미정 대상/}).count(),0);
  await calendar.getByRole('button',{name:'2026-09-10 계획 2명 방문 0명',exact:true}).click();
  const editor=page.getByRole('complementary',{name:'라운딩 상세'});
  await editor.getByRole('button',{name:new RegExp(name)}).click();
  assert.equal(await page.getByLabel(name+' 방문일',{exact:true}).inputValue(),'2026-09-10');
  await page.getByLabel(name+' 방문일',{exact:true}).fill('2026-09-11');
  await page.getByLabel(name+' 계획 시작 시각',{exact:true}).fill('09:15');
  await page.getByLabel(name+' 계획 종료 시각',{exact:true}).fill('10:00');
  await editor.getByRole('button',{name:'방문 계획 저장',exact:true}).click();
  await page.getByText('방문 계획을 저장했습니다.',{exact:false}).waitFor();
  let record=(await call('work/visits/2026-09')).rows.find(row=>row.recipientId===ids[index]);
  assert.deepEqual(record.plannedDates,['2026-09-11']);assert.equal(record.rounding.plannedStartTime,'09:15');assert.equal(record.rounding.plannedEndTime,'10:00');
  await page.getByLabel(name+' 방문일',{exact:true}).fill('2026-09-12');
  await editor.getByRole('button',{name:'실제 방문 완료',exact:true}).click();
  await page.getByText('실제 방문과 연결된 할일 완료를 저장했습니다.',{exact:true}).waitFor();
  record=(await call('work/visits/2026-09')).rows.find(row=>row.recipientId===ids[index]);
  assert.deepEqual(record.plannedDates,['2026-09-11']);assert.equal(record.rounding.plannedStartTime,'09:15');assert.equal(record.rounding.plannedEndTime,'10:00');assert.deepEqual(record.visitedDates,['2026-09-12']);assert.equal(record.task.status,'done');
  source=await call('work/service-month?month=2026-09');assert.equal(source.rows.find(row=>row.id===ids[index]).rounding.status,'visited');
  await editor.getByRole('button',{name:'라운딩 상세 닫기',exact:true}).click();
  await tabs.getByRole('button',{name:/모두/}).click();
  await calendar.getByRole('button',{name:'2026-09-20 계획 0명 방문 0명',exact:true}).click();
  const beforeScroll=await page.evaluate(()=>window.scrollY);
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,350)));
  const bounds=await editor.boundingBox();assert(bounds.y>=0&&bounds.y+bounds.height<=viewport.height+1,'editor must remain in viewport');
  assert.equal(await page.evaluate(()=>window.scrollY),beforeScroll,'opening a date must not scroll to the month roster');
  await editor.getByRole('button',{name:'방문계획 수급자 추가',exact:true}).click();
  const candidates=editor.getByRole('region',{name:'방문계획에 추가할 남은 대상'});
  assert.equal(await candidates.getByRole('button',{name:new RegExp(name)}).count(),0,'completed recipients must not be offered');
  const add=candidates.getByRole('button',{name:/담당미정 대상/});assert.equal(await add.isDisabled(),true);
  await candidates.getByLabel('추가할 방문 담당자',{exact:true}).selectOption('staff-hwang-youngsang');
  await candidates.getByLabel('추가할 계획 시작 시각',{exact:true}).fill('11:00');
  await candidates.getByLabel('추가할 계획 종료 시각',{exact:true}).fill('11:45');
  await add.click();
  await editor.getByText('2026-09-20 방문 계획에 담당미정 대상님을 추가했습니다.',{exact:true}).waitFor();
  const added=(await call('work/visits/2026-09')).rows.find(row=>row.recipientId===ids[3]);
  assert.deepEqual(added.plannedDates,['2026-09-20']);assert.equal(added.rounding.assigneeId,'staff-hwang-youngsang');assert.equal(added.rounding.plannedStartTime,'11:00');assert.equal(added.rounding.plannedEndTime,'11:45');
  assert.equal(await candidates.getByRole('button',{name:/담당미정 대상/}).count(),0,'already planned recipients must leave the picker');
  await editor.getByRole('button',{name:'라운딩 상세 닫기',exact:true}).click();
  await calendar.getByRole('button',{name:'2026-09-20 계획 1명 방문 0명',exact:true}).waitFor();
  await calendar.getByRole('button',{name:'2026-09-20 계획 1명 방문 0명',exact:true}).click();
  await editor.getByRole('button',{name:/담당미정 대상/}).click();
  assert.equal(await page.getByLabel('담당미정 대상 계획 시작 시각',{exact:true}).inputValue(),'11:00');
  assert.equal(await page.getByLabel('담당미정 대상 계획 종료 시각',{exact:true}).inputValue(),'11:45');
  await editor.getByRole('button',{name:'라운딩 상세 닫기',exact:true}).click();
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,350)));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
  // Planning must be visible in the actual map and design-generated daily checklist.
  {const item=page.locator('.sidebar-group-items').getByRole('button',{name:'센터 업무',exact:true});if(!(await item.isVisible()))await page.getByRole('button',{name:'센터 업무',exact:true}).click();await item.click();}
  await page.getByRole('button',{name:'업무 지도·설계',exact:true}).click();
  await page.getByRole('region',{name:'업무전체지도',exact:true}).getByLabel('조회 월',{exact:true}).fill('2026-09');
  await page.getByText('사회복지사 방문 업무',{exact:true}).waitFor();
  const linkedDay = await call('work/day?date=2026-09-20&assignee=all');
  const planned = linkedDay.plans.find(plan => plan.snapshot.title === '담당미정 대상 라운딩');
  assert(planned);
  assert.equal(planned.snapshot.plannedStartTime, '11:00');
  assert.equal(planned.snapshot.plannedEndTime, '11:45');
  const dashboard = await call('work/task-maps?month=2026-09');
  const run = dashboard.runs.find(item => item.sourceRecipientId === ids[3] && item.date === '2026-09-20');
  assert(run);
  await call(`work/task-maps/runs/${run.id}/check`, 'POST', { step: 0, version: run.version });
  const checked = (await call('work/visits/2026-09')).rows.find(row => row.recipientId === ids[3]);
  assert.equal(checked.rounding.status, 'visited');
  const linked = await call('work/day?date=2026-09-20&assignee=all');
  const executions = linked.executions.filter(row => row.taskId === checked.task.id);
  assert.equal(executions.length, 1);
  assert.equal(executions[0].planId, planned.id);
  await page.getByRole('button', {name: '이 달의 할 일', exact: true}).click();
  await page.getByRole('region', {name: '이 달의 할 일 코르크 보드'}).waitFor();
  assert.equal(await page.locator('.work-day-panel, .work-task-section, .work-detail-sidebar').count(), 0);

  // Leave a genuinely unassigned recipient for the next viewport.
  const other=(await call('work/visits/2026-09')).rows.find(row=>row.recipientId===ids[3]);
  await call('work/service-rounding?month=2026-09','PUT',{recipientId:ids[3],...other.rounding,status:'unplanned',date:'',assigneeId:''});
  assert.deepEqual(errors,[]);console.log(`PASS ${viewport.width}px: selected monthly recipients only, one shared RFID calendar, owner filters, planned/actual dates, completion and service-tab sync, fixed date panel and one-click recipient addition, time-range save/reload, map/design checklist/plan/execution linkage, no overflow`);await page.close();
 }
}finally{await browser?.close();await server?.close();if(api.exitCode===null){api.kill();await once(api,'exit');}await new Promise(resolve=>auth.close(resolve));await rm(dir,{recursive:true,force:true});}
