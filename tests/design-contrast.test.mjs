import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { contrastRatio, parseTokens } from '../src/design/contrast.ts';
const t = parseTokens(readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8'));
test('contrastRatio matches WCAG', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
  assert.ok(Math.abs(contrastRatio('#6f5a9f', '#ffffff') - 5.8) < 0.2);
  assert.ok(contrastRatio('#9585bd', '#ffffff') < 4.5);
});
test('text tokens reach 4.5:1 on their surfaces', () => {
  const pairs = [['--ink','--surface'],['--ink','--canvas'],['--ink-muted','--surface'],['--ink-muted','--canvas'],
    ['--brand','--surface'],['--brand','--brand-soft'],['--on-brand','--brand'],
    ['--state-danger','--state-danger-surface'],['--state-warning','--state-warning-surface'],['--state-success','--state-success-surface'],
    ['--ink','--brand-bar'],['--ink','--postit'],['--ink','--surface-sunken-strong'],['--ink-muted','--surface-sunken-strong']];
  for (const [fg,bg] of pairs) assert.ok(contrastRatio(t[fg], t[bg]) >= 4.5, `${fg} on ${bg}`);
});
test('tokens carry a design version and two weights', () => {
  assert.equal(t['--design-version'], '"1"');
  assert.deepEqual([t['--weight-regular'], t['--weight-strong']], ['400','600']);
});
