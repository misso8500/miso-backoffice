import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCalendar} from '../shared/calendar-comparison.mjs';
import {reviewCases,reasons,legacyReasons,reasonFlags} from '../shared/calendar-exceptions.mjs';
import {visitResult,recipientSummary,dayCells} from '../shared/rfid-compare-view.mjs';

const number='L0000000001',name='가상';
const day='2026-12-01';
const plan={date:day,worker:'담당',start:'09:00',end:'12:30',kind:'방문'};
const row={name,number,kind:'자동전송',start:day+' 09:00:00',end:day+' 12:30:00',minutes:210,worker:'담당',active:true,service:'방문요양'};
const noon='2026-12-02T12:00';
const decide=(plans,rows,claimRules=true)=>compareCalendar([{name,careNumber:number,schedule:plans}],rows,noon,noon,{claimRules});
const ev=(seq,item,extra={})=>({id:1,seq,item,orphan:false,reason:'태그 미전송',note:'',done:true,at:'2026-12-02T10:00:00Z',actor:'복지사',version:1,...extra});
const opts={claimRules:true};

test('사유 목록은 정한 순서이고 예전 값도 받는다',()=>{
  assert.deepEqual(reasons,['병원 동행','외출 동행','장보기 동행','일정 변경','대체 근무','태그 미전송','수기 제공기록','전산 정정','입원·일시중지','서비스 취소','서비스하느라 깜빡함','일정 착오하여 전송함','기기 오류로 전송되지 않음','태그 오류','기타']);
  assert.ok(Array.isArray(legacyReasons));
  for(const old of ['서비스 취소','입원·일시중지','일정 변경','대체 근무','태그 미전송','수기 제공기록','전산 정정','기타'])
    assert.ok([...reasons,...legacyReasons].includes(old),old);
});

test('reasonFlags는 사유가 필요한 플래그만 돌려준다',()=>{
  assert.deepEqual(reasonFlags({flags:['수정 전송','종료미전송','중복 전송','정상','예정','210분 이상']}),['종료미전송','210분 이상']);
});

test('종료미전송에 사유를 남긴 뒤 종료를 채운 전송을 다시 올려도 완료가 유지된다',()=>{
  const plan3={...plan,end:'12:00'};
  const before=decide([plan3],[{...row,kind:'종료미전송',end:null,minutes:null}]);
  assert.ok(before[0].flags.includes('종료미전송'));
  const events=[ev(1,before[0],{reason:'태그 미전송',note:'종료 태그 못 함'})];
  assert.equal(reviewCases(before,events,opts)[0].status,'예외 처리 완료');
  const after=decide([plan3],[{...row,kind:'종료미전송',end:day+' 12:00:00',minutes:180,correctedAt:'2026-12-02'}]);
  assert.ok(after[0].flags.includes('종료미전송'));
  const [entry]=reviewCases(after,events,opts);
  assert.equal(entry.status,'예외 처리 완료');assert.equal(entry.open,false);
  assert.equal(entry.history.length,1);
  const r=visitResult(entry);
  assert.equal(r.kind,'miss');assert.equal(r.miss,'end');assert.equal(r.resolved,true);
  // 예전 규칙(11월분)에서는 증거가 바뀌어 다시 열린다.
  assert.equal(reviewCases(after,events)[0].status,'변경 후 재확인');
});

test('사유를 남긴 뒤 210분 이상이 새로 생기면 다시 확인한다',()=>{
  const before=decide([plan],[{...row,kind:'종료미전송',end:null,minutes:null}]);
  assert.ok(!before[0].flags.includes('210분 이상'));
  const events=[ev(1,before[0])];
  const after=decide([plan],[{...row,kind:'종료미전송',correctedAt:'2026-12-02'}]);
  assert.ok(after[0].flags.includes('210분 이상'));
  const [entry]=reviewCases(after,events,opts);
  assert.equal(entry.status,'변경 후 재확인');assert.equal(entry.open,true);
});

test('210분 사유를 남긴 뒤 200분으로 고치면 미만전송을 다시 확인한다',()=>{
  const before=decide([plan],[row]);
  assert.deepEqual(before[0].flags,['210분 이상']);
  const events=[ev(1,before[0],{reason:'병원 동행'})];
  assert.equal(reviewCases(before,events,opts)[0].status,'예외 처리 완료');
  assert.equal(visitResult(reviewCases(before,events,opts)[0]).kind,'reason');
  const after=decide([plan],[{...row,end:day+' 12:20:00',minutes:200,correctedAt:'2026-12-02'}]);
  assert.deepEqual(after[0].flags,['수정 전송','시간 차이']);
  const [entry]=reviewCases(after,events,opts);
  assert.equal(entry.status,'변경 후 재확인');assert.equal(entry.open,true);
  assert.equal(visitResult(entry).kind,'edit');
});

test('사유를 남겼지만 처리 중이면 시각이 바뀌어도 처리 중으로 남는다',()=>{
  const before=decide([plan],[row]);
  const events=[ev(1,before[0],{done:false})];
  const after=decide([plan],[{...row,end:day+' 12:40:00',minutes:220,correctedAt:'2026-12-02'}]);
  assert.equal(reviewCases(after,events,opts)[0].status,'처리 중');
});

test('계획 없는 전송은 인정번호·날짜·시작 시각(분)으로 같은 방문을 찾는다',()=>{
  const outside={...row,start:day+' 15:00:10',end:day+' 16:00:00',minutes:60,worker:'다른',outside:true};
  const before=decide([plan],[row,outside]);
  const item=before.find(i=>!i.plan);
  assert.ok(item.flags.includes('계획 외 전송'));
  const events=[ev(1,item,{reason:'외출 동행'})];
  const after=decide([plan],[row,{...outside,start:day+' 15:00:40',end:day+' 16:10:00',minutes:70}]);
  const entry=reviewCases(after,events,opts).find(c=>!c.item.plan);
  assert.equal(entry.status,'예외 처리 완료');assert.equal(entry.orphan,false);
  assert.equal(visitResult(entry).kind,'reason');
});

test('직접 입력 기록은 완료로 보이고 취소하면 빠진다',()=>{
  const claim={kind:'태그미전송',start:'09:00',end:'12:00',worker:{id:'w1',name:'담당'}};
  const item={number,name,date:'2026-12-03',plan:null,actual:null,flags:['직접 입력']};
  const saved={id:7,seq:3,item,orphan:true,claim,reason:'병원 동행',note:'',done:true,direct:true,at:'',actor:'복지사',version:1};
  const report=decide([plan],[row]);
  const cases=reviewCases(report,[saved],opts);
  const direct=cases.find(c=>c.orphan);
  assert.equal(direct.status,'예외 처리 완료');assert.equal(direct.open,false);
  assert.deepEqual(visitResult(direct).claim,claim);
  const cancelled=reviewCases(report,[saved,{...saved,seq:4,cancelled:true}],opts);
  assert.equal(cancelled.length,report.length);
  assert.ok(!cancelled.some(c=>c.orphan));
});

test('예전 사유 전산 정정 기록도 읽힌다',()=>{
  const before=decide([plan],[row]);
  const [entry]=reviewCases(before,[ev(1,before[0],{reason:'전산 정정'})],opts);
  assert.equal(entry.status,'예외 처리 완료');
  assert.equal(entry.history.at(-1).reason,'전산 정정');
});

test('visitResult는 claim을 싣고, 중복 전송만 있는 방문은 정상으로 세지 않는다',()=>{
  const OPEN=['미처리','처리 중','변경 후 재확인','기록 변경 확인'];
  const mk=(flags,status='정상',date='2026-12-05',history=[])=>({item:{name,number,date,plan:{date},actual:null,flags},history,orphan:false,status,open:OPEN.includes(status)});
  const claim={kind:'시작미전송',start:'09:00',end:'12:00',worker:{id:'w1',name:'담당'}};
  assert.deepEqual(visitResult(mk(['전송기록 없음'],'예외 처리 완료',day,[{claim}])),{kind:'miss',miss:'tag',resolved:true,progress:false,claim});
  assert.equal(visitResult(mk(['중복 전송'])).kind,'dup');
  for(const flag of ['210분 이상','1일 2회','계획 외 전송'])assert.equal(visitResult(mk([flag],'미처리')).kind,'reason',flag);
  assert.equal(visitResult(mk(['종료미전송','종료 입력 필요','210분 이상'],'미처리')).miss,'end');
  const summary=recipientSummary([mk(['정상'],'정상','2026-12-01'),mk(['중복 전송'],'정상','2026-12-01'),mk(['1일 2회'],'미처리','2026-12-02')]);
  assert.deepEqual(summary,{planDays:2,ok:1,fixed:0,edit:0,miss:0,open:1,cancel:0,dup:1,reason:1});
  const cells=dayCells([mk(['중복 전송'],'정상','2026-12-01'),mk(['1일 2회'],'미처리','2026-12-02'),mk(['수정 전송'],'정상','2026-12-02'),mk(['210분 이상'],'예외 처리 완료','2026-12-03')]);
  assert.equal(cells.get('2026-12-01').tone,'ok');
  assert.equal(cells.get('2026-12-02').tone,'reason');
  assert.equal(cells.get('2026-12-03').tone,'resolved');
});

// 11월분(claimRules 없음): 이 변경 전 코드로 뽑은 결과를 그대로 고정한다.
function legacyScenario(){
  const number='L0000000001',name='가상',d1='2026-11-03',d2='2026-11-04',d3='2026-11-05',d4='2026-11-06';
  const p=(date,start,end)=>({date,worker:'담당',start,end,kind:'방문'});
  const r=(date,start,end,extra={})=>({name,number,kind:'자동전송',start:`${date} ${start}:00`,end:end&&`${date} ${end}:00`,minutes:end?60:null,worker:'담당',active:true,service:'방문요양',...extra});
  const plans=[p(d1,'09:00','10:00'),p(d2,'09:00','10:00'),p(d3,'09:00','10:00'),p(d4,'09:00','10:00'),p(d4,'14:00','15:00')];
  const now='2026-11-30T12:00';
  const first=compareCalendar([{name,careNumber:number,schedule:plans}],[r(d1,'09:00',null,{kind:'종료미전송'}),r(d2,'09:40','10:00'),r(d3,'09:00','10:00',{worker:'대체'}),r(d4,'14:00','15:00'),r(d4,'18:00','19:00')],now,now);
  const at='2026-11-20T10:00:00Z';
  const e=(id,seq,item,extra)=>({id,seq,item,orphan:false,reason:'태그 미전송',note:'',done:true,at,actor:'복지사',version:1,...extra});
  const events=[
    e(1,1,first[0],{done:false}),e(1,2,first[0],{}),
    e(2,3,first[1],{reason:'일정 변경',done:false}),
    e(3,4,first[2],{reason:'대체 근무'}),
    e(4,5,first.find(i=>i.actual?.start.includes('18:00')),{reason:'전산 정정'}),
  ];
  const second=compareCalendar([{name,careNumber:number,schedule:plans}],[r(d1,'09:00','10:00',{kind:'종료미전송',correctedAt:'2026-11-21'}),r(d2,'09:00','10:00'),r(d3,'09:00','10:05',{worker:'대체'}),r(d4,'14:00','15:00'),r(d4,'18:05','19:00')],now,now);
  return {first,second,events};
}
const summarize=cases=>cases.map(c=>({date:c.item.date,flags:c.item.flags,status:c.status,open:c.open,orphan:c.orphan,seqs:c.history.map(h=>h.seq),visit:visitResult(c)}));
const LEGACY={
  first:[
    {"date":"2026-11-03","flags":["종료미전송","총시간 확인"],"status":"예외 처리 완료","open":false,"orphan":false,"seqs":[1,2],"visit":{"kind":"miss","miss":"end","resolved":true,"progress":false}},
    {"date":"2026-11-04","flags":["시간 차이"],"status":"처리 중","open":true,"orphan":false,"seqs":[3],"visit":{"kind":"edit","resolved":false,"progress":true}},
    {"date":"2026-11-05","flags":["제공자 변경"],"status":"예외 처리 완료","open":false,"orphan":false,"seqs":[4],"visit":{"kind":"edit","resolved":true,"progress":false}},
    {"date":"2026-11-06","flags":["연결 확인"],"status":"미처리","open":true,"orphan":false,"seqs":[],"visit":{"kind":"edit","resolved":false,"progress":false,"check":true}},
    {"date":"2026-11-06","flags":["정상"],"status":"정상","open":false,"orphan":false,"seqs":[],"visit":{"kind":"ok","resolved":false,"progress":false}},
    {"date":"2026-11-06","flags":["연결 확인"],"status":"예외 처리 완료","open":false,"orphan":false,"seqs":[5],"visit":{"kind":"edit","resolved":true,"progress":false,"check":true}}
  ],
  second:[
    {"date":"2026-11-03","flags":["수정 전송"],"status":"재점검 정상","open":false,"orphan":false,"seqs":[1,2],"visit":{"kind":"fixed","resolved":true,"progress":false,"correctedAt":"2026-11-21"}},
    {"date":"2026-11-04","flags":["정상"],"status":"재점검 정상","open":false,"orphan":false,"seqs":[3],"visit":{"kind":"ok","resolved":true,"progress":false}},
    {"date":"2026-11-05","flags":["제공자 변경"],"status":"변경 후 재확인","open":true,"orphan":false,"seqs":[4],"visit":{"kind":"edit","resolved":false,"progress":true}},
    {"date":"2026-11-06","flags":["연결 확인"],"status":"미처리","open":true,"orphan":false,"seqs":[],"visit":{"kind":"edit","resolved":false,"progress":false,"check":true}},
    {"date":"2026-11-06","flags":["정상"],"status":"정상","open":false,"orphan":false,"seqs":[],"visit":{"kind":"ok","resolved":false,"progress":false}},
    {"date":"2026-11-06","flags":["연결 확인"],"status":"미처리","open":true,"orphan":false,"seqs":[],"visit":{"kind":"edit","resolved":false,"progress":false,"check":true}},
    {"date":"2026-11-06","flags":["연결 확인"],"status":"기록 변경 확인","open":true,"orphan":true,"seqs":[5],"visit":{"kind":"edit","resolved":false,"progress":false,"check":true}}
  ],
};
test("claimRules가 없으면 예전 상태·결과와 같다",()=>{
  const {first,second,events}=legacyScenario();
  assert.deepEqual(summarize(reviewCases(first,events)),LEGACY.first);
  assert.deepEqual(summarize(reviewCases(second,events)),LEGACY.second);
  assert.deepEqual(reviewCases(second,events,{claimRules:false}),reviewCases(second,events));
  assert.deepEqual(reviewCases(second,events,{}),reviewCases(second,events));
});

test('달력 계획 시각을 고쳐 다시 올려도 같은 전송이면 남긴 기록이 새 방문으로 이어진다',()=>{
  const opts={claimRules:true},number='L0000000009';
  const actual={number,name:'가',worker:'요원',service:'방문요양',kind:'자동전송',minutes:60,start:'2026-12-12 07:05:14',end:'2026-12-12 08:05:55',active:true};
  const oldItem={number,name:'가',date:'2026-12-12',plan:{date:'2026-12-12',start:'06:30',end:'07:30',worker:'요원',kind:'가족'},actual,flags:['시간 차이']};
  const newItem={...oldItem,plan:{...oldItem.plan,start:'07:00',end:'08:00'},flags:['정상']};
  const events=[{id:1,seq:1,item:oldItem,orphan:false,reason:'전산 정정',note:'',done:true,at:'2026-12-28T13:25:26Z',actor:'복지사'}];
  const cases=reviewCases([newItem],events,opts);
  assert.equal(cases.length,1);
  assert.deepEqual([cases[0].orphan,cases[0].status,cases[0].open,cases[0].item.plan.start],[false,'재점검 정상',false,'07:00']);
  // 계획이 그대로 있으면 계획으로 찾는다(전송이 다른 방문과 겹쳐도 옮겨 가지 않는다).
  const other={...newItem,plan:{...newItem.plan,start:'10:00',end:'11:00'},actual:null,flags:['전송기록 없음']};
  const kept=reviewCases([{...oldItem},other],events,opts);
  assert.equal(kept.find(c=>c.item.plan.start==='06:30').history.length,1);
});

test('전송수정만 있는 방문도 사유를 남겨야 닫힌다',()=>{
  const fixed=decide([{...plan,end:'12:00'}],[{...row,end:day+' 12:00:00',minutes:180,correctedAt:'2026-12-02'}]);
  assert.deepEqual(fixed[0].flags,['수정 전송']);
  assert.deepEqual([reviewCases(fixed,[],opts)[0].status,reviewCases(fixed,[],opts)[0].open],['미처리',true]);
  // 예전 달은 지금처럼 정상.
  assert.equal(reviewCases(fixed,[],{})[0].status,'정상');
  const [entry]=reviewCases(fixed,[ev(1,fixed[0],{reason:'전산 정정'})],opts);
  assert.deepEqual([entry.status,entry.open],['예외 처리 완료',false]);
});

test('5등급: 전송 엑셀 이름 칸의 "(5등급)" 꼬리표가 있어도 수급자와 짝짓고, 요양보호사·프로그램관리자 두 이름 계획도 정상',()=>{
  const tagged={...row,name:name+'\n\n(5등급)',worker:'요원A',minutes:180,end:day+' 12:00:00'};
  const [item]=decide([{...plan,end:'12:00',worker:'요원A,관리자B'}],[tagged]);
  assert.deepEqual(item.flags,['정상']);
  assert.ok(item.plan&&item.actual);
});

test('프로그램관리자만 적힌 계획(",관리자")은 대조에서 뺀다',()=>{
  const t={...row,worker:'요원A',minutes:180,end:day+' 12:00:00'};
  const items=decide([{...plan,end:'12:00',worker:',관리자B'},{...plan,end:'12:00',worker:'요원A'}],[t]);
  assert.equal(items.length,1);
  assert.deepEqual(items[0].flags,['정상']);
  assert.equal(items[0].plan.worker,'요원A');
});

test('일정에 없던 전송은 빨강, 미전송처럼 청구 입력 칸(계획 외 전송 이름은 쓰지 않음)',async()=>{
  const {claimColor,claimLabel,claimBox}=await import('../shared/claim-colors.mjs');
  const outside={...row,start:day+' 15:00:10',end:day+' 16:00:00',minutes:60,worker:'다른',outside:true};
  const item=decide([plan],[row,outside]).find(i=>!i.plan);
  const [entry]=reviewCases([item],[],opts);
  assert.equal(claimColor(entry),'red');
  assert.equal(claimLabel(entry,'red',true),'미전송');
  assert.equal(claimBox(entry),'claim');
});

test('한 번만 찍힌 태그: 전송 없는 계획 근처면 그 계획의 시작미전송 단서, 짝지은 전송 끝 근처면 흡수',()=>{
  const lone={...row,kind:'시작전송',start:'2026-12-01 12:12:11',end:null,minutes:0,active:false,outside:true};
  const items=decide([{...plan,start:'09:42',end:'12:12'}],[lone]);
  assert.equal(items.length,1);
  assert.deepEqual([items[0].flags,items[0].tagOnly],[['전송기록 없음'],'12:12']);
  const done={...row,start:'2026-12-01 09:37:28',end:'2026-12-01 11:37:59',minutes:120};
  const endTry={...lone,start:'2026-12-01 11:40:00'};
  const both=decide([{...plan,start:'09:30',end:'11:30'}],[done,endTry]);
  assert.equal(both.length,1);
  assert.equal(both[0].endTag,'11:40');
  // 기준 시각이 없어도 마지막 전송 시각까지는 미전송으로 판정한다.
  const ppl=[{name,careNumber:number,schedule:[{...plan,start:'09:00',end:'10:00'},{...plan,start:'15:00',end:'16:00'},{...plan,date:'2026-12-02',start:'09:00',end:'10:00'}]}];
  const tx=[{...row,start:'2026-12-01 15:01:00',end:'2026-12-01 16:00:00',minutes:59}];
  const out=compareCalendar(ppl,tx,'2026-12-03T12:00','',{claimRules:true});
  assert.deepEqual(out.find(i=>i.date==='2026-12-01'&&i.plan?.start==='09:00').flags,['전송기록 없음']);
  // 마지막 전송 뒤의 계획은 아직 자료 범위 밖.
  assert.deepEqual(out.find(i=>i.date==='2026-12-02').flags,['자료 범위 미확인']);
  // 예전 달은 지금처럼 기준 시각이 없으면 자료 범위 미확인.
  assert.deepEqual(compareCalendar(ppl,tx,'2026-12-03T12:00','',{claimRules:false}).find(i=>i.date==='2026-12-01'&&i.plan?.start==='09:00').flags,['자료 범위 미확인']);
});

test('시작·종료가 어긋나도 서비스 시간이 계획 이상이면 정상, 짧으면 시간 차이(미만전송)',()=>{
  // 계획 14:10–16:10(120분), 33분 일찍 시작해 129분 → 정상.
  const early=decide([{...plan,start:'14:10',end:'16:10'}],[{...row,start:day+' 13:37:38',end:day+' 15:47:06',minutes:129}]);
  assert.deepEqual(early[0].flags,['정상']);
  // 40분 늦게 시작해 100분 → 시간 차이.
  const late=decide([{...plan,start:'14:10',end:'16:10'}],[{...row,start:day+' 14:50:00',end:day+' 16:30:00',minutes:100}]);
  assert.deepEqual(late[0].flags,['시간 차이']);
  // 시작이 1시간 넘게 어긋나면(다른 시간대) 시간 차이.
  assert.deepEqual(decide([{...plan,start:'09:00',end:'12:00'}],[{...row,start:day+' 14:00:00',end:day+' 17:00:00',minutes:180}])[0].flags,['시간 차이']);
  // 30분 이상 길면 서비스 시간 초과만.
  const long=decide([{...plan,start:'14:10',end:'16:10'}],[{...row,start:day+' 14:10:00',end:day+' 16:45:00',minutes:155}]);
  assert.deepEqual(long[0].flags,['서비스 시간 초과']);
  // 예전 달은 그대로(시작이 30분 넘게 어긋나면 시간 차이).
  assert.deepEqual(decide([{...plan,start:'14:10',end:'16:10'}],[{...row,start:day+' 13:37:38',end:day+' 15:47:06',minutes:129}],false)[0].flags,['시간 차이']);
});

test('실시간전송내용에만 있는 사용 전송도 전송 없는 계획과 같은 요양보호사·시작 1시간 안이면 짝짓는다(달력을 나중에 고친 경우)',()=>{
  const realtime={...row,start:day+' 13:46:00',end:day+' 15:04:00',minutes:78,outside:true,active:true};
  const items=decide([{...plan,start:'14:00',end:'15:00'}],[realtime]);
  assert.equal(items.length,1);
  assert.ok(items[0].plan&&items[0].actual);
  assert.ok(!items[0].flags.includes('계획 외 전송')&&!items[0].flags.includes('전송기록 없음'));
  // 1시간 넘게 떨어지면 그대로 따로.
  const far=decide([{...plan,start:'09:00',end:'10:00'}],[realtime]);
  assert.equal(far.length,2);
  // 다른 요양보호사·미사용 전송은 짝짓지 않는다.
  assert.equal(decide([{...plan,start:'14:00',end:'15:00'}],[{...realtime,worker:'다른'}]).length,2);
  assert.equal(decide([{...plan,start:'14:00',end:'15:00'}],[{...realtime,active:false}]).length,2);
});

test('종료 보정 뒤 남은 시작 태그는 하나로 확정할 수 있고 미전송으로 세지 않는다',()=>{
  const fixed={...row,kind:'종료미전송',start:day+' 09:00:15',end:day+' 11:01:00',minutes:120,correctedAt:'2026-12-29 17:48'};
  const tag={...row,kind:'시작전송',start:day+' 11:02:09',end:null,minutes:0,active:false,outside:true};
  const items=decide([{...plan,end:'11:00'}],[fixed,tag]);
  assert.deepEqual(items.map(i=>i.flags),[['수정 전송'],['중복 전송']]);
  const cases=reviewCases(items,[ev(1,items[1],{excluded:true,reason:'다른 전송으로 확정'})],opts);
  assert.equal(cases.find(c=>c.item.actual.start===tag.start).open,false);
  assert.equal(visitResult(cases.find(c=>c.item.plan)).kind,'fixed');
});

test('수정 전송의 시간 차이·미만·초과를 함께 표시하고 사유와 미해결 수는 방문 단위로 처리한다',async()=>{
  const {claimLabel,claimColor,additionalLabels}=await import('../shared/claim-colors.mjs');
  for(const [start,end,minutes,expected] of [
    ['09:00','11:50',170,'미만전송'],
    ['10:30','13:30',180,'시간 차이'],
    ['09:00','12:40',220,'서비스 시간 초과'],
  ]){
    const report=decide([{...plan,end:'12:00'}],[{...row,correctedAt:'2026-12-02',start:day+' '+start+':00',end:day+' '+end+':00',minutes}]);
    const cases=reviewCases(report,[],opts);
    assert.equal(recipientSummary(cases).open,1);
    const [entry]=cases;
    const primary=claimLabel(entry,claimColor(entry),true);
    const labels=[primary,...additionalLabels(entry,primary)];
    assert.ok(labels.includes(expected));
    assert.ok(labels.includes('전송수정'));
    assert.equal(new Set(labels).size,labels.length);
    assert.equal(recipientSummary(reviewCases(report,[ev(1,report[0],{reason:'일정 변경'})],opts)).open,0);
  }
});

test('종료미전송은 시작 차이만 표시하고 종료 보완 후 새 미만전송을 재확인한다',async()=>{
  const {additionalLabels,claimBox,isShort}=await import('../shared/claim-colors.mjs');
  const plans=[{...plan,end:'12:00'}];
  const tx={...row,kind:'종료미전송',start:day+' 09:45:00',end:null,minutes:0};
  const before=decide(plans,[tx]);
  const [entry]=reviewCases(before,[],opts);
  assert.equal(claimBox(entry),'end');
  assert.equal(isShort(entry.item),false);
  assert.deepEqual(additionalLabels(entry,'종료미전송'),['시작 시각 차이']);
  const after=decide(plans,[{...tx,end:day+' 12:00:00',minutes:135}]);
  const [updated]=reviewCases(after,[ev(1,before[0])],opts);
  assert.equal(updated.status,'변경 후 재확인');
  assert.equal(claimBox(updated),'edit');
  assert.deepEqual(additionalLabels(updated,'미만전송'),['종료미전송']);
});
