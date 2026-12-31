import test from 'node:test';
import assert from 'node:assert/strict';
import {recipientPage,claimSections} from '../src/lib/claim-prep-print.ts';

const day=(date,o={})=>({date,plan:{start:'09:00',end:'10:00'},actual:{start:'09:01',end:'10:00',minutes:60,worker:'직원'},mark:null,flags:[],reason:'',...o});
const person=(days,o={})=>({key:'L1',name:'가',careNumber:'L0000000001',hasCalendar:true,days,open:0,reasoned:0,...o});

test('month grid has one cell per day: 28 in Feb 2027, 31 in Dec 2026', () => {
  // 2026-12~ 달은 RFID 확인과 같은 칸(cq-cell, 월요일 시작). 그 전 달은 예전 칸(cp-day).
  assert.equal(recipientPage(person([]),'2027-02').match(/class="cq-cell"/g).length,28);
  assert.equal(recipientPage(person([]),'2026-12').match(/class="cq-cell"/g).length,31);
  assert.equal(recipientPage(person([]),'2026-11').match(/class="cp-day[ "]/g).length,30);
  // 2026-12-01은 화요일: 월요일 칸 하나가 빈칸.
  assert.equal(recipientPage(person([]),'2026-12').match(/cq-cell cq-blank/g).length,1);
});
test('open cells get ● and the strong class; reasoned cells get ○', () => {
  const html=recipientPage(person([day('2026-11-02',{mark:'open',flags:['전송 없음'],actual:null}),day('2026-11-03',{mark:'reason',flags:['시각 차이'],reason:'수기 제공기록'})]),'2026-11');
  assert.match(html,/cp-day cp-open[^>]*>[\s\S]*?●/);
  assert.match(html,/cp-day cp-reason[^>]*>[\s\S]*?○/);
});
test('the anomaly table has one row per marked visit and escapes reasons', () => {
  const html=recipientPage(person([day('2026-11-01'),day('2026-11-02',{mark:'open',flags:['전송 없음']}),day('2026-11-03',{mark:'reason',reason:'<기타>'})]),'2026-11');
  assert.equal(html.match(/<tr class="cp-row/g).length,2);
  assert.ok(html.includes('&lt;기타&gt;')&&!html.includes('<기타>'));
});
test('missing plan or actual shows —', () => {
  const html=recipientPage(person([day('2026-11-04',{plan:null,mark:'open',flags:['계획 없음']})]),'2026-11');
  assert.match(html,/<td>—<\/td>/);
});
test('page header names the person, care number and month', () => {
  const html=recipientPage(person([]),'2026-12');
  assert.ok(html.includes('가')&&html.includes('L0000000001')&&html.includes('2026년 12월'));
});
test('claimSections keeps only recipients with marks when asked, and notes counts', () => {
  const list=[person([day('2026-12-02',{mark:'open'})],{key:'a',open:1}),person([day('2026-12-01')],{key:'b',name:'나'})];
  assert.equal(claimSections(list,'2026-12',true).length,1);
  const all=claimSections(list,'2026-12',false);
  assert.equal(all.length,2);assert.equal(all[0].note,'● 1 · ○ 0');
});

// 2026-11 이전 달은 위의 예전 인쇄(이상 건 표)를 그대로 쓴다.
// 2026-12부터: 머리 배지 → 급여청구 직접 입력 → 사유 기록 → 자동 포함 줄 → 달력. 지어낸 값만 쓴다.
const claimR=(o={})=>person([day('2026-12-04')],{
  claims:[{date:'2026-12-03',kind:'태그미전송',start:'09:00',end:'12:00',worker:'가상요원',reason:'태그 미전송',note:'<카드>',direct:false},
    {date:'2026-12-27',kind:'시작미전송',start:'10:00',end:'12:00',worker:'가상요원',reason:'병원 동행',note:'',direct:true}],
  reasonLog:[{date:'2026-12-09',flags:['210분 이상','수정 전송'],time:'08:55–12:40',reason:'병원 동행',note:'내과 검진',actor:'<담당자>',at:'2026-12-22T01:00:00.000Z'},
    {date:'2026-12-16',flags:['종료미전송'],time:'09:01–(롱텀 입력 필요)',reason:'',note:'',actor:'',at:''}],
  autoIncluded:[{date:'2026-12-04',time:'09:02–11:58',correctedAt:'2026-12-05 10:00:00',note:'롱텀에서 수정함'}],
  missingReasons:1,...o});
test('claim months print the badge, the calendar, then the direct-entry table, the reason table and the auto line', () => {
  const html=recipientPage(claimR(),'2026-12');
  assert.match(html,/사유 미기록 1건/);
  const at=s=>{const i=html.indexOf(s);assert.ok(i>=0,s);return i;};
  assert.ok(at('사유 미기록 1건')<at('class="cq-grid"')&&at('class="cq-grid"')<at('급여청구 직접 입력')&&at('급여청구 직접 입력')<at('사유 기록 <small>')&&at('사유 기록 <small>')<at('자동 포함(전송수정)'));
  for(const h of ['날짜','구분','시작~종료','요양보호사','사유','항목','시간','메모','기록한 사람'])assert.ok(html.includes(`<th>${h}</th>`),h);
  assert.ok(html.includes('12/03(목)')&&html.includes('태그미전송')&&html.includes('09:00–12:00')&&html.includes('태그 미전송 <small>· &lt;카드&gt;</small>'));
  assert.ok(html.includes('시작미전송</span> <small>(일정 없음)</small>'));
  assert.ok(html.includes('210분 이상 · 수정 전송')&&html.includes('내과 검진')&&html.includes('12/22 &lt;담당자&gt;'));
  assert.match(html,/<td class="cp-missing">미기록<\/td>/);
  assert.ok(html.includes('12/04 09:02–11:58 (12/05 수정 · 롱텀에서 수정함)'));
  assert.ok(!html.includes('<카드>')&&!html.includes('<담당자>'));
  // 직접 입력은 달력 칸에도 보인다.
  assert.match(html,/cq-chip" data-tone="miss">직접 입력 10:00–12:00/);
  // 사유 목록 강조: 사유가 있는 줄은 노란 바탕(cp-has), 미전송·전송수정 줄은 빨간 사유(cp-strong). 미기록 줄은 강조하지 않는다.
  assert.match(html,/<tr class="cp-has cp-strong"><td class="cp-t">12\/03\(목\)/);
  assert.match(html,/<tr class="cp-has cp-strong"><td class="cp-t">12\/09/);
  assert.match(html,/<tr><td class="cp-t">[^<]*<\/td><td><span class="cp-tag"[^>]*>종료미전송/);
});
test('empty claim tables and a zero badge are not drawn', () => {
  const html=recipientPage(claimR({claims:[],reasonLog:[],autoIncluded:[],missingReasons:0}),'2026-12');
  assert.ok(!html.includes('급여청구 직접 입력')&&!html.includes('사유 기록')&&!html.includes('사유 미기록')&&!html.includes('자동 포함'));
});
test('claimSections keeps a recipient whose only item is a direct entry', () => {
  const r=claimR({reasonLog:[],autoIncluded:[],missingReasons:0});
  assert.equal(claimSections([r],'2026-12',true).length,1);
});
