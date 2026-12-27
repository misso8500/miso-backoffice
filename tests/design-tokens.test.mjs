import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// docs/ui-style-conventions.md: screen CSS uses color and type tokens from styles.css :root.
// Older hard-coded values are being retired; this keeps their number from growing.
// When you replace some, lower the limits below to the new counts.
const LIMITS = { hexColors: 631, pixelFontSizes: 28, fontWeights: 235 };

const dir = new URL('../src/', import.meta.url);
const designDir = new URL('design/', dir);
// design/tokens.css is the definition file and is excluded from every scan.
const designCss = readdirSync(designDir).filter(n => n.endsWith('.css') && n !== 'tokens.css').map(n => `design/${n}`);
const TOKEN_ONLY = [...designCss, 'NavigationTabs.css', 'PageHeading.css', 'MobileTabBar.css', 'dev-sidebar.css'];
const rootCss = readdirSync(dir).filter(name => name.endsWith('.css') && !/paper|print/i.test(name));
const screenCss = [...rootCss, ...designCss];

function countFile(name) {
  let hexColors = 0, pixelFontSizes = 0, fontWeights = 0, nonTokenWeights = 0, hexInCustomProps = 0, hexInVarFallbacks = 0;
  let css = readFileSync(new URL(name, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  if (name === 'styles.css') css = css.replace(/:root\s*\{[^}]*\}/, '');
  css = css.replace(/@media print\s*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, '');
  for (const [, property, value] of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]*)/g)) {
    const hexCount = (value.replace(/var\([^)]*\)/g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
    const hexWithFallbacks = (value.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
    if (property.startsWith('--')) { hexInCustomProps += hexWithFallbacks; continue; }
    hexInVarFallbacks += hexWithFallbacks - hexCount;
    hexColors += (value.replace(/var\([^)]*\)/g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
    if (property === 'font-size' && /^\s*\d+(\.\d+)?px/.test(value)) pixelFontSizes++;
    if (property === 'font-weight') {
      fontWeights++;
      if (!/^\s*var\(--weight-(regular|strong)\)\s*(!important)?\s*$/.test(value)) nonTokenWeights++;
    }
  }
  return { hexColors, pixelFontSizes, fontWeights, nonTokenWeights, hexInCustomProps, hexInVarFallbacks };
}
function count() {
  const total = { hexColors: 0, pixelFontSizes: 0, fontWeights: 0 };
  for (const name of screenCss) {
    const c = countFile(name);
    total.hexColors += c.hexColors; total.pixelFontSizes += c.pixelFontSizes; total.fontWeights += c.nonTokenWeights;
  }
  return total;
}

test('screen CSS does not add hard-coded colors or font sizes', () => {
  const now = count();
  assert.ok(now.hexColors <= LIMITS.hexColors, `hex colors ${now.hexColors} > ${LIMITS.hexColors}: use tokens such as var(--text-secondary), var(--line), var(--surface-tint)`);
  assert.ok(now.pixelFontSizes <= LIMITS.pixelFontSizes, `px font sizes ${now.pixelFontSizes} > ${LIMITS.pixelFontSizes}: use var(--text-caption|small|body|emphasis)`);
  assert.ok(now.fontWeights <= LIMITS.fontWeights, `non-token font-weight declarations ${now.fontWeights} > ${LIMITS.fontWeights}: use var(--weight-regular|strong)`);
  console.log(JSON.stringify(now));
});

test('token-only CSS has no hex colors, px font sizes or non-token font weights', () => {
  for (const name of TOKEN_ONLY) {
    const c = countFile(name);
    assert.equal(c.hexColors + c.hexInCustomProps + c.hexInVarFallbacks, 0, `${name}: ${c.hexColors + c.hexInCustomProps + c.hexInVarFallbacks} hex colors`);
    assert.equal(c.pixelFontSizes, 0, `${name}: ${c.pixelFontSizes} px font sizes`);
    assert.equal(c.nonTokenWeights, 0, `${name}: ${c.nonTokenWeights} font-weight values not var(--weight-regular|strong)`);
  }
});

test('text size variables are at least 14px and body text is 16px', () => {
  const css = readFileSync(new URL('styles.css', dir), 'utf8');
  const root = css.match(/:root\s*\{([^}]*)\}/)[1];
  const size = name => Number(root.match(new RegExp(`--text-${name}:\\s*(\\d+(?:\\.\\d+)?)px`))?.[1]);
  const names = ['caption', 'small', 'body', 'emphasis', 'subtitle', 'title', 'section', 'heading', 'display'];
  for (const name of names) assert.ok(size(name) >= 14, `--text-${name} is ${size(name)}px, must be at least 14px`);
  assert.equal(size('body'), 16, '--text-body must be 16px');
});
