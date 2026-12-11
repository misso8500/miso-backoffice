import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// docs/ui-style-conventions.md: screen CSS uses color and type tokens from styles.css :root.
// Older hard-coded values are being retired; this keeps their number from growing.
// When you replace some, lower the limits below to the new counts.
const LIMITS = { hexColors: 331, pixelFontSizes: 30 };

const dir = new URL('../src/', import.meta.url);
const screenCss = readdirSync(dir).filter(name => name.endsWith('.css') && !/paper|print/i.test(name));
function count() {
  let hexColors = 0, pixelFontSizes = 0;
  for (const name of screenCss) {
    let css = readFileSync(new URL(name, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (name === 'styles.css') css = css.replace(/:root\s*\{[^}]*\}/, '');
    css = css.replace(/@media print\s*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, '');
    for (const [, property, value] of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]*)/g)) {
      if (property.startsWith('--')) continue;
      hexColors += (value.replace(/var\([^)]*\)/g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
      if (property === 'font-size' && /^\s*\d+(\.\d+)?px/.test(value)) pixelFontSizes++;
    }
  }
  return { hexColors, pixelFontSizes };
}

test('screen CSS does not add hard-coded colors or font sizes', () => {
  const now = count();
  assert.ok(now.hexColors <= LIMITS.hexColors, `hex colors ${now.hexColors} > ${LIMITS.hexColors}: use tokens such as var(--text-secondary), var(--line), var(--surface-tint)`);
  assert.ok(now.pixelFontSizes <= LIMITS.pixelFontSizes, `px font sizes ${now.pixelFontSizes} > ${LIMITS.pixelFontSizes}: use var(--text-caption|small|body|emphasis)`);
  console.log(JSON.stringify(now));
});

function readRoot() {
  const css = readFileSync(new URL('styles.css', dir), 'utf8');
  const block = css.match(/:root\s*\{([^}]*)\}/)[1];
  const root = {};
  for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) root[name] = value.trim();
  return root;
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('ledger text colors stay readable on paper and white', () => {
  const root = readRoot();
  for (const name of ['--text-strong','--text-accent','--text-secondary','--text-quiet','--text-tertiary','--text-neutral','--muted','--accent','--success-text','--danger-text'])
    for (const bg of ['#ffffff','#fbfcfd','#e9eef4']) assert.ok(contrast(root[name], bg) >= 4.5, `${name} on ${bg}`);
  assert.ok(contrast(root['--warning-text'], root['--surface-warning']) >= 4.5);
  assert.ok(contrast(root['--success-text'], root['--surface-success']) >= 4.5);
  assert.ok(contrast(root['--danger-text'], root['--surface-danger']) >= 4.5);
});
test('screen type scale never goes below 14px', () => {
  const root = readRoot();
  for (const name of ['--text-caption','--text-small','--text-body','--text-emphasis']) assert.ok(parseFloat(root[name]) >= 14, name);
  assert.equal(root['--text-body'], '16px');
});
