import test from 'node:test';
import assert from 'node:assert/strict';
import { seoulToday, daysUntil, deadlineBucket, deadlineLabel } from '../shared/inbox-deadlines.mjs';

test('seoulToday uses Korean date at the 04:50 cron time', () => {
  assert.equal(seoulToday(new Date('2026-12-14T19:50:00Z')), '2026-12-15');
  assert.equal(seoulToday(new Date('2026-12-14T14:59:59Z')), '2026-12-14');
});

test('buckets and labels', () => {
  const t = '2026-12-15';
  assert.deepEqual(['2026-12-14','2026-12-15','2026-12-16','2026-12-18','2026-12-19','2026-12-22','2026-12-23'].map(d => deadlineBucket(d, t)),
    ['overdue','today','d3','d3','d7','d7','later']);
  assert.equal(deadlineLabel('2026-12-14', t), '마감 지남');
  assert.equal(deadlineLabel('2026-12-15', t), '오늘 마감');
  assert.equal(deadlineLabel('2026-12-18', t), '마감 12/18 (D-3)');
  assert.equal(deadlineLabel('2026-12-18', t, 'effective'), '시행 12/18');
  assert.equal(daysUntil('2027-01-01', '2026-12-31'), 1);
});

test('d7 and later labels keep the D-n form; past effective dates never say 지남', () => {
  const t = '2026-12-15';
  assert.equal(deadlineLabel('2026-12-22', t), '마감 12/22 (D-7)');
  assert.equal(deadlineLabel('2026-12-23', t), '마감 12/23 (D-8)');
  assert.equal(deadlineLabel('2026-12-14', t, 'effective'), '시행 12/14');
  assert.equal(daysUntil('2026-12-14', t), -1);
  assert.equal(daysUntil(t, t), 0);
});

test('effective dates are never overdue: past ones fall back to the neutral bucket', () => {
  const t = '2026-12-15';
  assert.equal(deadlineBucket('2026-12-14', t, 'effective'), 'later');
  assert.equal(deadlineBucket('2026-12-15', t, 'effective'), 'today');
  assert.equal(deadlineBucket('2026-12-18', t, 'effective'), 'd3');
  assert.equal(deadlineBucket('2026-12-22', t, 'effective'), 'd7');
  assert.equal(deadlineBucket('2026-12-14', t, 'deadline'), 'overdue');
});
