import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bundleItems,newRecipientSteps,newRecipientTasks,newRecipientProgress,legacyStageToState,holdReasons,reapplyMessage} from '../shared/new-recipient-steps.mjs';
import {prospectDocumentKinds} from '../shared/prospect-details.mjs';

const ev=(o={})=>({files:{},hasAgent:true,...o});
const D='2026-12-01T09:00:00.000Z';
const tasksOf=step=>newRecipientTasks.filter(t=>t.step===step);
// fill every task of a step as fully done
function fill(cl,step,at=D){for(const t of tasksOf(step)){const e=cl[t.id]={doneAt:at};if(t.filed)e.filedAt=at;if(t.date)e.date='2026-12-01';}return cl;}
const filesFor=steps=>Object.fromEntries(newRecipientTasks.filter(t=>steps.includes(t.step)&&t.file).map(t=>[t.file,true]));

test('정의: 단계 순서와 파일 종류가 맞다',()=>{
 assert.deepEqual(newRecipientSteps.map(s=>s.id),['call','application','survey','gradeWait','grade','contract','tagWait','bundle','firstVisit']);
 assert.deepEqual(newRecipientSteps.filter(s=>s.wait).map(s=>s.id),['gradeWait','tagWait']);
 for(const t of newRecipientTasks)if(t.file)assert.ok(Object.hasOwn(prospectDocumentKinds,t.file),t.file);
 assert.equal(new Set(newRecipientTasks.map(t=>t.id)).size,newRecipientTasks.length);
});
test('빈 체크리스트는 ① 첫 전화에서 시작한다',()=>{assert.equal(newRecipientProgress({},ev(),'2026-12-29').step,'call');});
test('단계 안 모든 칸이 끝나야 다음으로 간다',()=>{
 const cl=fill({},'call');cl.fax={doneAt:D};
 const p=newRecipientProgress(cl,ev(),'2026-12-29');
 assert.equal(p.step,'application');
 assert.ok(p.missing.some(m=>m.taskId==='fax'&&m.field==='filed'));
 assert.ok(p.missing.some(m=>m.taskId==='fax'&&m.field==='file'));
});
test('철함·파일은 했음이 켜진 뒤에만 빠짐으로 센다',()=>{
 const p=newRecipientProgress({},ev(),'2026-12-29');
 assert.ok(p.missing.every(m=>m.field==='done'));
});
test('해당 없음은 빠짐에서 빠지고 진행을 막지 않는다',()=>{
 let cl={};for(const s of ['call','application','survey','grade'])fill(cl,s);fill(cl,'contract');
 cl.privacyConsent={na:true};
 const files=filesFor(['application','grade','contract']);delete files.privacyConsent;
 const p=newRecipientProgress(cl,ev({files}),'2026-12-29');
 assert.equal(p.step,'tagWait');
 assert.ok(!p.missing.some(m=>m.taskId==='privacyConsent'));
});
test('대리인이 없으면 대리인 신분증은 자동 해당 없음',()=>{
 const p=newRecipientProgress({},ev({hasAgent:false}),'2026-12-29');
 assert.equal(p.cells.agentId.na,true);assert.equal(p.cells.customerId.na,false);
 assert.equal(newRecipientProgress({},ev(),'2026-12-29').cells.agentId.na,false);
 assert.ok(!p.missing.some(m=>m.taskId==='agentId'));
});
test('자동 근거는 했음을 auto로 채운다',()=>{
 const p=newRecipientProgress({},ev({faxedAt:D,files:{application:true},recipient:{grade:true,plan:true,calendar:true,assignee:true}}),'2026-12-29');
 assert.equal(p.cells.fax.done,'auto');assert.equal(p.cells.fax.file,true);
 for(const id of ['gradeReceived','servicePlan','calendar','matching'])assert.equal(p.cells[id].done,'auto',id);
 assert.equal(newRecipientProgress({fax:{doneAt:D}},ev(),'2026-12-29').cells.fax.done,'manual');
 assert.equal(newRecipientProgress({},ev(),'2026-12-29').cells.fax.done,null);
});
function throughSurvey(extra={}){const cl={};for(const s of ['call','application','survey'])fill(cl,s);return {cl,e:ev({files:filesFor(['application']),...extra})};}
test('판정 대기 일수는 실사일부터 센다',()=>{
 const {cl,e}=throughSurvey();cl.surveyDate={doneAt:'2026-12-05',date:'2026-12-01'};
 const p=newRecipientProgress(cl,e,'2026-12-13');
 assert.equal(p.step,'gradeWait');assert.equal(p.waitStart,'2026-12-01');assert.equal(p.waitDays,12);
});
test('실사일이 없으면 ③ 완료일, 그다음 legacyWaitingAt',()=>{
 const {cl,e}=throughSurvey();cl.surveyDate={na:true};cl.surveyNotice={doneAt:'2026-12-03T01:00:00Z'};
 assert.equal(newRecipientProgress(cl,e,'2026-12-13').waitStart,'2026-12-03');
 const c2={...cl,surveyNotice:{doneAt:'legacy'}};
 assert.equal(newRecipientProgress(c2,{...e,legacyWaitingAt:'2026-11-20T00:00:00Z'},'2026-12-13').waitStart,'2026-11-20');
 const p=newRecipientProgress(c2,e,'2026-12-13');assert.equal(p.waitStart,null);assert.equal(p.waitDays,null);
});
test('시작일이 없거나 미래면 일수는 null',()=>{
 const {cl,e}=throughSurvey();cl.surveyDate={doneAt:D,date:'2027-01-01'};
 assert.equal(newRecipientProgress(cl,e,'2026-12-13').waitDays,null);
 assert.equal(newRecipientProgress(cl,e,'2026-12-13').waitStart,'2027-01-01');
});
test('대기 단계는 다음 단계에 체크가 생기면 끝난 것으로 본다',()=>{
 const {cl,e}=throughSurvey();cl.surveyDate={doneAt:D,date:'2026-12-01'};
 assert.equal(newRecipientProgress(cl,e,'2026-12-13').step,'gradeWait');
 cl.gradeReceived={doneAt:D};
 const p=newRecipientProgress(cl,e,'2026-12-13');
 assert.equal(p.step,'grade');assert.equal(p.waitStart,null);assert.equal(p.waitDays,null);
 // 자동 근거만 있어도 대기는 끝
 const {cl:c2,e:e2}=throughSurvey({recipient:{grade:true,plan:false,calendar:false,assignee:false}});c2.surveyDate={doneAt:D,date:'2026-12-01'};
 assert.equal(newRecipientProgress(c2,e2,'2026-12-13').step,'grade');
});
test('태그 대기는 태그 신청 체크한 날부터',()=>{
 const cl={};for(const s of ['call','application','survey','grade','contract'])fill(cl,s);
 cl.tagApply={doneAt:'2026-12-10T05:00:00Z'};
 const e=ev({files:filesFor(['application','grade','contract']),recipient:{grade:true,plan:true,calendar:true,assignee:true}});
 const p=newRecipientProgress(cl,e,'2026-12-20');
 assert.equal(p.step,'tagWait');assert.equal(p.waitStart,'2026-12-10');assert.equal(p.waitDays,10);
});
test('태그 대기 그다음 단계에 체크가 생기면 ⑥으로 간다',()=>{
 const cl={};for(const s of ['call','application','survey','grade','contract'])fill(cl,s);
 cl['bundle.r.contract']={doneAt:D};
 const p=newRecipientProgress(cl,ev({files:filesFor(['application','grade','contract'])}),'2026-12-20');
 assert.equal(p.step,'bundle');
});
test('⑦까지 끝나면 complete',()=>{
 const cl={};for(const s of ['call','application','survey','grade','contract','bundle','firstVisit'])fill(cl,s);
 const p=newRecipientProgress(cl,ev({files:filesFor(newRecipientSteps.map(s=>s.id))}),'2026-12-29');
 assert.equal(p.complete,true);assert.equal(p.step,'firstVisit');assert.deepEqual(p.missing,[]);
 assert.equal(newRecipientProgress({},ev(),'2026-12-29').complete,false);
});
test('기존 7단계 변환표',()=>{
 const stages=['intake','consulting','visit_planned','waiting','deferred','lost','contracted'];
 const r=Object.fromEntries(stages.map(s=>[s,legacyStageToState(s,'사유')]));
 assert.deepEqual(r.intake.checklist,{});assert.equal(r.intake.hold,undefined);
 assert.deepEqual(r.consulting.checklist.contact,{legacy:true});
 assert.ok(r.visit_planned.checklist.fax.legacy&&!r.visit_planned.checklist.surveyNotice);
 for(const t of [...tasksOf('call'),...tasksOf('application'),...tasksOf('survey')])assert.deepEqual(r.waiting.checklist[t.id],{legacy:true},t.id);
 assert.equal(r.waiting.checklist.gradeReceived,undefined);
 assert.equal(r.deferred.hold.reason,'consultOnly');assert.equal(r.deferred.hold.note,'사유');
 assert.equal(r.lost.closed,'lost');assert.equal(r.contracted.closed,'converted');
});
test('기존 점검 완료·대기는 판정 대기로, 실사 방문 예정은 ③으로 보인다',()=>{
 const w=legacyStageToState('waiting','');
 const p=newRecipientProgress(w.checklist,ev({legacyWaitingAt:'2026-12-01'}),'2026-12-10');
 assert.equal(p.step,'gradeWait');assert.deepEqual(p.missing.filter(m=>['call','application','survey'].includes(newRecipientTasks.find(t=>t.id===m.taskId).step)),[]);assert.equal(p.waitDays,9);
 assert.equal(p.cells.fax.legacy,true);assert.equal(p.cells.fax.file,true);assert.equal(p.cells.surveyDate.done,'manual');
 assert.equal(newRecipientProgress(w.checklist,ev(),'2026-12-10').waitStart,null);
 const v=newRecipientProgress(legacyStageToState('visit_planned','').checklist,ev(),'2026-12-10');
 assert.equal(v.step,'survey');assert.ok(!v.missing.some(m=>['contact','fax','customerId','agentId'].includes(m.taskId)));
 assert.equal(newRecipientProgress({},ev(),'2026-12-10').cells.fax.legacy,false);
});
test('재신청 문구에 이름이 들어간다',()=>{
 for(const r of Object.keys(holdReasons)){assert.ok(holdReasons[r]);assert.ok(reapplyMessage(r,'홍길동').includes('홍길동'),r);}
});
test('m1: 자동 근거가 있으면 손 체크가 있어도 자동(잠김)이다',()=>{
 const p=newRecipientProgress({servicePlan:{doneAt:D}},ev({recipient:{grade:false,plan:true,calendar:false,assignee:false}}),'2026-12-29');
 assert.equal(p.cells.servicePlan.done,'auto');
});
test('m2: 시각은 서울 날짜로 바꿔 센다',()=>{
 const cl={...fill(fill({},'call'),'application'),surveyNotice:{doneAt:'2026-12-01T16:00:00.000Z'},surveyDate:{date:''}};
 const p=newRecipientProgress(cl,ev({files:filesFor(['application']),created:true}),'2026-12-29');
 assert.equal(p.step,'survey');
 cl.surveyDate={na:true};
 const q=newRecipientProgress(cl,ev({files:filesFor(['application'])}),'2026-12-29');
 assert.equal(q.step,'gradeWait');assert.equal(q.waitStart,'2026-12-02');
});
test('m3: 카드가 있으면 ① 연락처 받기는 자동이다',()=>{
 const p=newRecipientProgress({},ev({created:true}),'2026-12-29');
 assert.equal(p.cells.contact.done,'auto');assert.notEqual(p.step,'call');
});
test('m4: 태그 대기는 태그 신청일이 없으면 ⑤ 완료일부터 센다',()=>{
 let cl={};for(const s of ['call','application','survey','grade','contract'])fill(cl,s);
 cl.tagApply={na:true};cl.privacyConsent={doneAt:'2026-12-10T01:00:00.000Z',filedAt:'2026-12-11T01:00:00.000Z'};
 const p=newRecipientProgress(cl,ev({files:filesFor(['application','grade','contract'])}),'2026-12-29');
 assert.equal(p.step,'tagWait');assert.equal(p.waitStart,'2026-12-11');assert.equal(p.waitDays,18);
});
test('m4: 대리인이 없으면 대리인 신분증 없이 ②가 끝난다',()=>{
 const cl=fill(fill({},'call'),'application');delete cl.agentId;
 const p=newRecipientProgress(cl,ev({hasAgent:false,files:filesFor(['application'])}),'2026-12-29');
 assert.notEqual(p.step,'application');assert.ok(!p.missing.some(m=>m.taskId==='agentId'));assert.equal(p.cells.agentId.na,true);
});

// ---- R8b-3 묶음 줄
const upTo5=()=>{const cl={};for(const s of ['call','application','survey','grade','contract'])fill(cl,s);cl['bundle.r.contract']={doneAt:D};return {cl,e:ev({files:filesFor(['application','grade','contract']),recipient:{grade:true,plan:true,calendar:true,assignee:true}})};};
const bt=copy=>newRecipientTasks.filter(t=>t.id.startsWith('bundle.'+copy+'.'));
test('묶음 줄은 수급자용 17·센터용 11개다',()=>{
 assert.equal(bundleItems.filter(b=>b.copy==='r').length,17);assert.equal(bundleItems.filter(b=>b.copy==='c').length,11);
 assert.equal(bt('r').length,17);assert.equal(bt('c').length,11);
 for(const [c,n] of [['r',8],['c',6]])assert.deepEqual(bundleItems.filter(b=>b.copy===c).map(b=>b.group),bundleItems.filter(b=>b.copy===c).map((_,i)=>i<n?'plan':'provided'));
 for(const t of bt('r'))assert.deepEqual([t.step,t.filed,t.file],['bundle',false,null]);
 assert.equal(bundleItems.filter(b=>b.copy==='r'&&b.monthly).length,6);assert.equal(bundleItems.filter(b=>b.copy==='c'&&b.monthly).length,4);
 assert.equal(newRecipientTasks.some(t=>t.id==='bundlePrint'),false);
 for(const b of bundleItems)if(b.kind)assert.ok(Object.hasOwn(prospectDocumentKinds,b.kind),b.kind);
});
test('welfareEquipment는 ④ 할 일이고 na 가능',()=>{
 const t=newRecipientTasks.find(x=>x.id==='welfareEquipment');assert.deepEqual([t.step,t.filed,t.file],['grade',true,'welfareEquipment']);
 assert.equal(prospectDocumentKinds.delegation,'위임장');
 const cl=fill({},'call');fill(cl,'application');fill(cl,'survey');fill(cl,'grade');delete cl.welfareEquipment;cl.welfareEquipment={na:true};
 const files=filesFor(['application','grade']);delete files.welfareEquipment;
 const p=newRecipientProgress(cl,ev({files}),'2026-12-29');
 assert.equal(p.cells.welfareEquipment.na,true);assert.equal(p.step,'contract');
 assert.ok(!p.missing.some(m=>m.taskId==='welfareEquipment'));
 cl.welfareEquipment={doneAt:D,filedAt:D};
 assert.ok(newRecipientProgress(cl,ev({files}),'2026-12-29').missing.some(m=>m.taskId==='welfareEquipment'&&m.field==='file'));
});
test('monthly 줄은 missing과 complete에 영향이 없다',()=>{
 const {cl,e}=upTo5();
 for(const t of newRecipientTasks.filter(t=>t.step==='bundle'&&!t.monthly))cl[t.id]={doneAt:D};
 cl.signTag={doneAt:D,filedAt:D};
 const p=newRecipientProgress(cl,e,'2026-12-29');
 assert.equal(p.complete,true);assert.deepEqual(p.bundle,{r:{missing:0},c:{missing:0}});
 assert.ok(!p.missing.some(m=>newRecipientTasks.find(t=>t.id===m.taskId).monthly));
});
test('bundle.r.missing은 monthly를 세지 않는다',()=>{
 const {cl,e}=upTo5();const p=newRecipientProgress(cl,e,'2026-12-29');
 assert.equal(p.step,'bundle');assert.equal(p.bundle.r.missing,10);assert.equal(p.bundle.c.missing,7);
 assert.equal(p.missing.filter(m=>m.taskId.startsWith('bundle.')).length,17);
});
test('묶음 줄 na는 빠짐에서 빠진다',()=>{
 const {cl,e}=upTo5();cl['bundle.r.welfareEquipment']={na:true};
 const p=newRecipientProgress(cl,e,'2026-12-29');
 assert.equal(p.bundle.r.missing,9);assert.equal(p.bundle.c.missing,7);
});
test('⑥이 현재 단계가 아니면 묶음 줄은 오늘 탭 missing에 안 잡힌다',()=>{
 const p=newRecipientProgress({},ev(),'2026-12-29');
 assert.equal(p.step,'call');
 // 오늘 탭은 현재 단계의 missing만 센다(server/work-today.mjs)
 const cur=p.missing.filter(m=>newRecipientTasks.find(t=>t.id===m.taskId).step===p.step);
 assert.ok(cur.length>0&&!cur.some(m=>m.taskId.startsWith('bundle.')));
});
test('bundlePrint가 끝난 예전 기록은 묶음 줄이 legacy',()=>{
 const {cl,e}=upTo5();cl.bundlePrint={doneAt:D};
 const p=newRecipientProgress(cl,e,'2026-12-29');
 for(const t of bt('r').concat(bt('c')))assert.equal(p.cells[t.id].legacy,true,t.id);
 assert.deepEqual(p.bundle,{r:{missing:0},c:{missing:0}});assert.equal(p.step,'firstVisit');
});
test('firstVisit까지 간 예전 기록은 묶음 줄이 legacy',()=>{
 const {cl,e}=upTo5();cl.signTag={doneAt:D,filedAt:D};
 const p=newRecipientProgress(cl,e,'2026-12-29');
 assert.equal(p.cells['bundle.c.contract'].legacy,true);assert.equal(p.complete,true);
 const q=newRecipientProgress({},ev({stage:'contracted'}),'2026-12-29');
 assert.equal(q.cells['bundle.r.contract'].legacy,true);
});

test('monthly 줄만 체크하면 태그 대기가 안 끝난다',()=>{
 const {cl,e}=upTo5();delete cl['bundle.r.contract'];cl['bundle.r.recordCopy']={doneAt:D};
 assert.equal(newRecipientProgress(cl,e,'2026-12-20').step,'tagWait');
});
test('예전 기록(bundlePrint·signTag)은 태그 대기를 지난다',()=>{
 for(const mark of [{bundlePrint:{doneAt:D}},{signTag:{doneAt:D}}]){
  const {cl,e}=upTo5();delete cl['bundle.r.contract'];Object.assign(cl,mark);
  assert.equal(newRecipientProgress(cl,e,'2026-12-20').step,'firstVisit');
 }
});
// 복지용구 급여확인서는 나중에 생긴 ④ 칸이다. ⑤ 이후 카드는 이 칸 때문에 ④로 돌아가면 안 된다.
const noWelfare=(cl,e)=>{delete cl.welfareEquipment;return newRecipientProgress(cl,e,'2026-12-20');};
const assertNoWelfare=p=>assert.ok(!p.missing.some(m=>m.taskId==='welfareEquipment'),'welfareEquipment missing');
test('⑤ 계약 준비 카드는 복지용구 칸 때문에 ④로 돌아가지 않는다',()=>{
 const {cl,e}=upTo5();delete cl['bundle.r.contract'];delete cl.assessment;
 const p=noWelfare(cl,e);assertNoWelfare(p);assert.equal(p.step,'contract');
});
test('태그 대기 카드는 복지용구 칸 때문에 ④로 돌아가지 않는다',()=>{
 const {cl,e}=upTo5();delete cl['bundle.r.contract'];
 const p=noWelfare(cl,e);assertNoWelfare(p);assert.equal(p.step,'tagWait');
});
test('⑥ 카드는 복지용구 칸 때문에 ④로 돌아가지 않는다',()=>{
 const {cl,e}=upTo5();
 const p=noWelfare(cl,e);assertNoWelfare(p);assert.equal(p.step,'bundle');
});
test('⑦ 카드는 복지용구 칸 때문에 ④로 돌아가지 않는다',()=>{
 const {cl,e}=upTo5();cl.bundlePrint={doneAt:D};
 const p=noWelfare(cl,e);assertNoWelfare(p);assert.equal(p.step,'firstVisit');
});
test('④에 있는 카드는 출시 뒤에 미리 체크한 ⑤ 줄 때문에 복지용구 칸을 건너뛰지 않는다',()=>{
 const base=()=>{const cl={};for(const x of ['call','application','survey','grade'])fill(cl,x);delete cl.welfareEquipment;return cl;};
 const e=ev({files:filesFor(['application','grade']),recipient:{grade:true}});
 const cl=base();cl.contract={doneAt:'2026-12-31T01:00:00Z'};
 const p=newRecipientProgress(cl,e,'2027-01-02');assert.equal(p.step,'grade');assert.ok(p.missing.some(m=>m.taskId==='welfareEquipment'));
 const m=base();m['bundle.r.recordCopy']={doneAt:'2026-12-20T01:00:00Z'};
 const q=newRecipientProgress(m,e,'2026-12-29');assert.equal(q.step,'grade');assert.ok(q.missing.some(x=>x.taskId==='welfareEquipment'));
 const c5=base();c5.signTag={doneAt:'2026-12-31T01:00:00Z',filedAt:'2026-12-31T01:00:00Z'};
 assert.equal(newRecipientProgress(c5,e,'2027-01-02').cells.welfareEquipment.legacy,false);
});
test('출시 뒤에 미리 체크한 ⑦ signTag는 ⑥ 묶음 줄을 이전 기록으로 만들지 않는다',()=>{
 const {cl,e}=upTo5();delete cl['bundle.r.contract'];cl.signTag={doneAt:'2026-12-31T01:00:00Z',filedAt:'2026-12-31T01:00:00Z'};
 const p=newRecipientProgress(cl,e,'2027-01-02');
 for(const t of bt('r').concat(bt('c')))assert.equal(p.cells[t.id].legacy,false,t.id);
 assert.equal(p.step,'tagWait');
 cl['bundle.c.contract']={doneAt:'2026-12-31T02:00:00Z'};
 const q=newRecipientProgress(cl,e,'2027-01-02');assert.equal(q.step,'bundle');assert.equal(q.cells['bundle.r.emergencyContact'].legacy,false);
});
test('④ 이전 새 카드는 복지용구 칸을 그대로 요구하고, 직접 적은 값은 이전 기록 표시보다 우선한다',()=>{
 const cl={};for(const s of ['call','application','survey'])fill(cl,s);
 const e=ev({files:filesFor(['application']),recipient:{grade:true}});
 const p=newRecipientProgress(cl,e,'2026-12-29');
 assert.equal(p.step,'grade');assert.ok(p.missing.some(m=>m.taskId==='welfareEquipment'&&m.field==='done'));
 const {cl:c5,e:e5}=upTo5();c5.welfareEquipment={na:true};
 const q=newRecipientProgress(c5,e5,'2026-12-29');assert.equal(q.cells.welfareEquipment.na,true);assert.equal(q.cells.welfareEquipment.legacy,false);
});
