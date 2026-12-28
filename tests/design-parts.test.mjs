import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { statusMeta } from '../src/design/status.ts';

test('statusMeta maps tones', () => {
  assert.equal(statusMeta('late').symbol, '●');
  assert.equal(statusMeta('done').colorVar, '--state-success');
  for (const t of ['late', 'warn', 'done', 'todo', 'pending']) assert.ok(statusMeta(t).defaultLabel.length > 0);
});

test('design components never say 미등록', () => {
  const dir = new URL('../src/design/', import.meta.url);
  for (const n of readdirSync(dir).filter(n => n.endsWith('.tsx'))) {
    assert.ok(!readFileSync(new URL(n, dir), 'utf8').includes('미등록'), n);
  }
});

import { monthWeeks, dayLabel } from '../src/design/calendar.ts';

test('monthWeeks starts on Monday with null padding', () => {
  const w = monthWeeks('2026-12');
  assert.deepEqual(w[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.ok(w[w.length - 1].includes('2026-12-31'));
  assert.ok(w.every(r => r.length === 7));
});

test('monthWeeks counts days of a 28-day month', () => {
  assert.equal(monthWeeks('2027-02').flat().filter(Boolean).length, 28);
});

test('monthWeeks handles Sunday start and leap February', () => {
  assert.deepEqual(monthWeeks('2026-11')[0].slice(0, 7), [null, null, null, null, null, null, '2026-11-01']);
  assert.equal(monthWeeks('2028-02').flat().filter(Boolean).length, 29);
});

test('dimmed postit keeps the badge at full contrast', () => {
  const css = readFileSync(new URL('../src/design/design.css', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const own = rules.filter(([sel]) => /^\.ds-postit\[data-dimmed\]$/.test(sel));
  assert.ok(own.length > 0);
  for (const [, body] of own) assert.ok(!/opacity/.test(body), 'opacity on the card itself');
  assert.ok(rules.some(([sel, body]) => sel.includes('.ds-postit[data-dimmed]') && sel.includes(':not(.ds-postit-badge)') && /opacity:\s*0?\.45/.test(body)));
});

import { guideKey, isGuideDismissed, dismissGuide } from '../src/design/guide-dismiss.ts';

test('guide dismissal is per user and view', () => {
  const m = new Map();
  const s = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  dismissGuide(s, guideKey('u1', 'work'));
  assert.equal(isGuideDismissed(s, guideKey('u1', 'work')), true);
  assert.equal(isGuideDismissed(s, guideKey('u2', 'work')), false);
  assert.equal(guideKey('u1', 'work', 'postit'), 'miso:guide-dismissed:u1:work:postit');
});

test('guide dismissal survives throwing storage', () => {
  const s = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(isGuideDismissed(s, 'k'), false);
  assert.doesNotThrow(() => dismissGuide(s, 'k'));
});

import { isGuideHidden } from '../src/design/guide-dismiss.ts';

test('guide hidden state follows the key, not the first render', () => {
  const m = new Map();
  const s = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const a = guideKey('u1', 'work');
  dismissGuide(s, a);
  assert.equal(isGuideHidden(s, a, a), true);
  assert.equal(isGuideHidden(s, guideKey('u1', 'inbox'), a), false);
  assert.equal(isGuideHidden(s, guideKey('u2', 'work'), a), false);
  assert.equal(isGuideHidden(null, guideKey('u1', 'inbox'), null), false);
});

test('guide CSS honors reduced motion and is an in-flow block on mobile', () => {
  const css = readFileSync(new URL('../src/design/design.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.ds-guide\s*\{\s*animation:\s*none/);
  assert.match(css, /@media \(max-width: 767px\)\s*\{\s*(?:\/\*[^*]*\*\/\s*)?\.ds-guide\s*\{[^}]*position:\s*static/);
});

test('dayLabel names month, day and weekday, then the status', () => {
  assert.equal(dayLabel('2026-12-10', '임박'), '12월 10일 목요일 · 임박');
  assert.equal(dayLabel('2026-12-27'), '12월 27일 일요일');
  assert.equal(dayLabel('2027-01-04', ''), '1월 4일 월요일');
});
