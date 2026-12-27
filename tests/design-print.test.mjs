import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
// Values copied from the first :root block of styles.css at bb91351 (before tokens v1).
const PRINT = {
  '--border': '#e2e2e7',
  '--surface-blue': '#f1f1f3',
  '--surface-blue-strong': '#e8e8ec',
  '--surface-yellow': '#f1f1f3',
  '--muted': '#71717a',
  '--accent': '#9585bd',
  '--accent-strong': '#6f5a9f',
  '--accent-soft': '#eee9f8',
  '--sub-accent': '#9585bd',
  '--sub-accent-strong': '#554b68',
  '--text-strong': '#45394e',
  '--text-accent': '#624477',
  '--text-secondary': '#79658b',
  '--text-quiet': '#807587',
  '--text-tertiary': '#93849e',
  '--text-neutral': '#64606c',
  '--on-accent': '#ffffff',
  '--accent-deep': '#76549b',
  '--line-soft': '#eee7f5',
  '--line': '#e4dced',
  '--line-strong': '#d8c8e8',
  '--line-accent': '#b7a0d5',
  '--line-rule': '#9a8aae',
  '--surface-tint': '#faf7fd',
  '--surface-tint-strong': '#f3edf9',
  '--surface-selected': '#eee5f5',
  '--success-surface': '#def5e9',
  '--danger-surface': '#fff0eb',
  '--warning-surface': '#fff6da',
  '--warning-strong': '#714b06',
  '--success-text': '#39734d',
  '--danger-text': '#8a2d2d',
  '--warning-text': '#9a6700',
};
const css = readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8');
const block = /@media print\s*\{\s*:root:root\s*\{([^}]*)\}/.exec(css);
test('print :root restores pre-token values verbatim', () => {
  assert.ok(block, '@media print :root block missing');
  const got = Object.fromEntries([...block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  assert.deepEqual(got, PRINT);
});
