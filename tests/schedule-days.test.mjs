import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleDays} from '../src/lib/schedule-days.ts';

const e=(date,start,end)=>({date,start,end,worker:'w',kind:'방문'});
test('one visit shows its time range', () => {
  assert.equal(scheduleDays([e('2026-11-01','08:00','09:00')]).get('2026-11-01'),'08:00–09:00');
});
test('several visits on a day show a count', () => {
  assert.equal(scheduleDays([e('2026-11-02','08:00','09:00'),e('2026-11-02','16:00','17:00')]).get('2026-11-02'),'2건');
});
test('days without visits are absent', () => {
  assert.equal(scheduleDays([e('2026-11-01','08:00','09:00')]).has('2026-11-03'),false);
});
