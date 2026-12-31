import test from 'node:test';
import assert from 'node:assert/strict';
import { navGroups, viewTitles, locationLabel, isViewId } from '../src/lib/navigation.ts';

test('every view belongs to exactly one group, in menu order (5탭 + 개발자)', () => {
  assert.deepEqual(navGroups.map(g=>g.title), ['오늘','이번 달 마감','방문·상담','사람','내 기록·서류철','개발자']);
  assert.deepEqual(navGroups.map(g=>g.tabLabel), ['오늘','마감','방문·상담','사람','서류철','개발자']);
  assert.deepEqual(navGroups[0].views, ['work','memoSort','inbox','signLedger']);
  assert.deepEqual(navGroups[1].views, ['recipientServices','staffServiceConnections','rfid','copay','payroll','claimPrep']);
  assert.deepEqual(navGroups[2].views, ['visits','prospects','periodicChecks','staffCounseling']);
  assert.deepEqual(navGroups[3].views, ['recipients','quickRegister','recipientStatus','staffDirectory','employmentContracts','staffYearRoster']);
  assert.deepEqual(navGroups[4].views, ['records','training','evaluation','institution','operationsDashboard','documentRegister','userManual','careSettings']);
  assert.deepEqual(navGroups[5].views, ['developmentTickets','userChecklist','designGallery','payrollReconcile','rfidLegacy']);
  assert.deepEqual(navGroups.flatMap(g=>g.views).sort(), Object.keys(viewTitles).sort());
});
test('location label is group › screen with menu names', () => {
  assert.deepEqual(locationLabel('training'), {group:'내 기록·서류철', screen:'법정의무교육'});
  assert.deepEqual(locationLabel('visits'), {group:'방문·상담', screen:'라운딩'});
});
test('isViewId rejects unknown values', () => { assert.equal(isViewId('training'), true); assert.equal(isViewId('admin'), false); assert.equal(isViewId(undefined), false); });
test('고시 확인 (받은 연락) sits under 오늘', () => {
  assert.equal(viewTitles.inbox, '고시 확인');
  assert.deepEqual(locationLabel('inbox'), {group:'오늘', screen:'고시 확인'});
});
test('location label shows 개발자 and 내 기록·서류철 group names', () => {
  assert.deepEqual(locationLabel('developmentTickets').group, '개발자');
  assert.deepEqual(locationLabel('training'), {group:'내 기록·서류철', screen:'법정의무교육'});
});
test('개발자 묶음은 맨 아래에 개발 티켓과 사용자 점검표를 둔다', () => {
  assert.deepEqual(locationLabel('developmentTickets'), {group:'개발자', screen:'개발 티켓'});
  assert.deepEqual(locationLabel('userChecklist'), {group:'개발자', screen:'사용자 점검표'});
});
