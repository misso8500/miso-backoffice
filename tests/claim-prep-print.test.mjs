import test from 'node:test';
import assert from 'node:assert/strict';
import {recipientPage,claimSections} from '../src/lib/claim-prep-print.ts';

const day=(date,o={})=>({date,plan:{start:'09:00',end:'10:00'},actual:{start:'09:01',end:'10:00',minutes:60,worker:'직원'},mark:null,flags:[],reason:'',...o});
const person=(days,o={})=>({key:'L1',name:'가',careNumber:'L0000000001',hasCalendar:true,days,open:0,reasoned:0,...o});

test('month grid has one cell per day: 28 in Feb 2027, 31 in Dec 2026', () => {
  assert.equal(recipientPage(person([]),'2027-02').match(/class="cp-day[ "]/g).length,28);
  assert.equal(recipientPage(person([]),'2026-12').match(/class="cp-day[ "]/g).length,31);
});
test('open cells get ● and the strong class; reasoned cells get ○', () => {
  const html=recipientPage(person([day('2026-12-02',{mark:'open',flags:['전송 없음'],actual:null}),day('2026-12-03',{mark:'reason',flags:['시각 차이'],reason:'수기 제공기록'})]),'2026-12');
  assert.match(html,/cp-day cp-open[^>]*>[\s\S]*?●/);
  assert.match(html,/cp-day cp-reason[^>]*>[\s\S]*?○/);
});
test('the anomaly table has one row per marked visit and escapes reasons', () => {
  const html=recipientPage(person([day('2026-12-01'),day('2026-12-02',{mark:'open',flags:['전송 없음']}),day('2026-12-03',{mark:'reason',reason:'<기타>'})]),'2026-12');
  assert.equal(html.match(/<tr class="cp-row/g).length,2);
  assert.ok(html.includes('&lt;기타&gt;')&&!html.includes('<기타>'));
});
test('missing plan or actual shows —', () => {
  const html=recipientPage(person([day('2026-12-04',{plan:null,mark:'open',flags:['계획 없음']})]),'2026-12');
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
