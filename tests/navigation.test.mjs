import test from 'node:test';
import assert from 'node:assert/strict';
import { navGroups, viewTitles, locationLabel, isViewId } from '../src/lib/navigation.ts';

test('every view belongs to exactly one group, in menu order', () => {
  assert.deepEqual(navGroups.map(g=>g.tabLabel), ['센터업무','이번 달','수급자','직원','기관운영','개발자']);
  assert.deepEqual(navGroups[4].views, ['institution','evaluation', 'operationsDashboard', 'documentRegister', 'userManual']);
  assert.deepEqual(navGroups[5].views, ['developmentTickets','userChecklist','designGallery']);
  assert.deepEqual(navGroups[0].views, ['work','memoSort','inbox']);
  assert.deepEqual(navGroups[1].views, ['recipientServices','staffServiceConnections','visits','rfid','copay']);
  assert.deepEqual(navGroups.flatMap(g=>g.views).sort(), Object.keys(viewTitles).sort());
});
test('location label is group › screen with menu names', () => {
  assert.deepEqual(locationLabel('training'), {group:'직원', screen:'법정의무교육'});
  assert.deepEqual(locationLabel('visits'), {group:'이번 달 방문요양', screen:'라운딩'});
});
test('isViewId rejects unknown values', () => { assert.equal(isViewId('training'), true); assert.equal(isViewId('admin'), false); assert.equal(isViewId(undefined), false); });
test('고시 확인 (받은 연락) sits under 센터 업무', () => {
  assert.equal(viewTitles.inbox, '고시 확인');
  assert.deepEqual(locationLabel('inbox'), {group:'센터 업무', screen:'고시 확인'});
});
test('a group named like its screen shows the screen only', () => {
  assert.deepEqual(locationLabel('work'), {group:'', screen:'센터 업무'});
  assert.deepEqual(locationLabel('training'), {group:'직원', screen:'법정의무교육'});
});
test('개발자 묶음은 맨 아래에 개발 티켓과 사용자 점검표를 둔다', () => {
  assert.deepEqual(locationLabel('developmentTickets'), {group:'개발자', screen:'개발 티켓'});
  assert.deepEqual(locationLabel('userChecklist'), {group:'개발자', screen:'사용자 점검표'});
});
