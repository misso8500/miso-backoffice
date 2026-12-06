import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// docs/ui-style-conventions.md: screen CSS uses color and type tokens from styles.css :root.
// Older hard-coded values are being retired; this keeps their number from growing.
// When you replace some, lower the limits below to the new counts.
const LIMITS = { hexColors: 781, pixelFontSizes: 30 };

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
