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

// Shared-skeleton rules whose values moved to tokens on screen: print must keep the pre-token literals.
const printBlock = file => (readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').match(/@media print\s*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g) ?? []).join('\n');
const norm = s => s.replace(/\s+/g, ' ');
test('print overrides pin pre-token values for page heading, buttons and sidebar', () => {
  const heading = norm(printBlock('PageHeading.css'));
  for (const v of ['--page-title-color: #39333f', '--page-description-color: #78717f', '--page-heading-border: #e5dfed', 'border: 1px solid #6f5a9f; background: #6f5a9f; color: #ffffff', 'border: 1px solid #e4dced; background: #ffffff; color: #6f5a9f']) assert.ok(heading.includes(v), `PageHeading.css print: ${v}`);
  const buttons = norm(printBlock('styles.css'));
  for (const v of ['.primary-button { background: #6f5a9f; color: #ffffff; }', 'border-color: #e2e2e7; background: #ffffff', 'border-color: #d7d7dc; background: #f1f1f3; color: #4b4b52', 'border-color: #d8cee8; background: #f3edf9; color: #554b68', 'border-color: #e5bbbb; background: #fff3f3; color: #8a2d2d']) assert.ok(buttons.includes(v), `styles.css print: ${v}`);
  const side = norm(printBlock('dev-sidebar.css'));
  for (const v of ['background: #ffffff', 'color: #796e85', 'color: #877794', 'border-color: #d1c2e3']) assert.ok(side.includes(v), `dev-sidebar.css print: ${v}`);
});

// Navigation is not hidden in print (no display:none rule), so its print look keeps the pre-token weights and badge color.
test('print overrides pin pre-token weights for navigation, tab bar and sidebar', () => {
  const nav = norm(printBlock('NavigationTabs.css'));
  for (const v of ['nav.app-navigation-tabs > button[aria-pressed="true"] { font-weight: 700; }', '.location-label strong { font-weight: 800; }']) assert.ok(nav.includes(v), `NavigationTabs.css print: ${v}`);
  const tab = norm(printBlock('MobileTabBar.css'));
  for (const v of ['.mobile-sheet-views > button.is-current { font-weight: 700; }', 'background: #eee9f8; font-weight: 650;']) assert.ok(tab.includes(v), `MobileTabBar.css print: ${v}`);
  const side = norm(printBlock('dev-sidebar.css'));
  for (const v of ['.sidebar-identity strong { font-weight: 850; }', '.sidebar-preview .view-tabs button { font-weight: 650; }', 'button.is-active:hover { font-weight: 700; }']) assert.ok(side.includes(v), `dev-sidebar.css print: ${v}`);
});
