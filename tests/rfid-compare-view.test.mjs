import test from 'node:test';
import assert from 'node:assert/strict';
import { visitResult, recipientSummary, dayCells, casesByRecipient } from '../shared/rfid-compare-view.mjs';

const OPEN = ['미처리', '처리 중', '변경 후 재확인', '기록 변경 확인'];
const mk = (flags, status = '정상', date = '2026-12-05', extra = {}) => ({
  item: { name: '가', number: 1, date, plan: { date }, actual: null, flags, ...extra },
  history: [], orphan: false, status, open: OPEN.includes(status),
});

test('visitResult classifies flags', () => {
  assert.equal(visitResult(mk(['정상'])).kind, 'ok');
  const tag = visitResult(mk(['전송기록 없음']));
  assert.equal(tag.kind, 'miss'); assert.equal(tag.miss, 'tag');
  assert.equal(visitResult(mk(['종료미전송'])).miss, 'end');
  assert.equal(visitResult(mk(['시간 차이'])).kind, 'edit');
  const c = visitResult(mk(['연결 확인']));
  assert.equal(c.kind, 'edit'); assert.equal(c.check, true);
  assert.equal(visitResult(mk(['예정'])).kind, 'wait');
  const both = visitResult(mk(['종료미전송', '시간 차이']));
  assert.equal(both.kind, 'miss'); assert.equal(both.miss, 'end');
});

test('visitResult resolved/progress', () => {
  assert.equal(visitResult(mk(['시간 차이'], '예외 처리 완료')).resolved, true);
  assert.equal(visitResult(mk(['시간 차이'], '재점검 정상')).resolved, true);
  const p = visitResult(mk(['시간 차이'], '처리 중'));
  assert.equal(p.progress, true); assert.equal(p.resolved, false);
});

const cases = () => [
  mk(['정상'], '정상', '2026-12-01'),
  mk(['전송기록 없음'], '미처리', '2026-12-01'),
  mk(['시간 차이'], '예외 처리 완료', '2026-12-03'),
  mk(['예정'], '대기', '2026-12-04'),
];

test('recipientSummary', () => {
  assert.deepEqual(recipientSummary(cases()), { planDays: 3, ok: 1, fixed: 0, edit: 1, miss: 1, open: 1, cancel: 0, dup: 0, reason: 0 });
});

test('dayCells', () => {
  const m = dayCells(cases());
  assert.equal(m.get('2026-12-01').tone, 'miss');
  assert.equal(m.get('2026-12-01').extra, 1);
  assert.equal(m.get('2026-12-03').tone, 'resolved');
  assert.equal(m.get('2026-12-04').tone, 'wait');
});

test('casesByRecipient groups by number', () => {
  const a = mk(['정상']), b = mk(['정상'], '정상', '2026-12-06', { number: 2 });
  const m = casesByRecipient([a, b, a]);
  assert.equal(m.get(1).length, 2); assert.equal(m.get(2).length, 1);
});

test('recipientSummary counts recorded cancels apart from ok', () => {
  const entry = { status: '', open: false, item: { date: '2026-12-03', plan: { date: '2026-12-03', start: '09:00', end: '12:00', cancelled: true }, actual: null, flags: ['취소됨'] } };
  assert.deepEqual(recipientSummary([entry]), { planDays: 1, ok: 0, fixed: 0, edit: 0, miss: 0, open: 0, cancel: 1, dup: 0, reason: 0 });
});
