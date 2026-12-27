import test from 'node:test';
import assert from 'node:assert/strict';
import { navGroups, viewTitles, locationLabel, isViewId } from '../src/lib/navigation.ts';

test('every view belongs to exactly one group, in menu order', () => {
  assert.deepEqual(navGroups.map(g=>g.tabLabel), ['센터업무','이번 달','수급자','직원','기관운영']);
  assert.deepEqual(navGroups[4].views, ['institution','evaluation', 'operationsDashboard', 'documentRegister', 'userManual', 'developmentTickets']);
  assert.deepEqual(navGroups[0].views, ['work','inbox']);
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
