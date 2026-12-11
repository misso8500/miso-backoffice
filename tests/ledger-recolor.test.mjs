import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recolorCss } from '../scripts/ledger-recolor.mjs';

test('purple values become ledger variables by property and lightness', () => {
  const {css, replaced} = recolorCss('.a{color:#796a87;background:#f0ebf5;border:1px solid #ded5e8}.b{color:#9b4c58;background:#eaf5ee}');
  assert.equal(css, '.a{color:var(--text-secondary);background:var(--surface-tint);border:1px solid var(--line)}.b{color:#9b4c58;background:#eaf5ee}');
  assert.equal(replaced, 3);
});
test('dark saturated purple text becomes the accent, dark purple fill becomes the accent surface', () => {
  assert.equal(recolorCss('.x{color:#76549b;background:#6f5a9f}').css, '.x{color:var(--text-accent);background:var(--accent)}');
});
test(':root, custom properties, print blocks and comments are left alone', () => {
  const src = ':root{--a:#796a87}.y{--b:#796a87}/* #796a87 */@media print{.z{color:#796a87}}';
  assert.deepEqual(recolorCss(src), {css: src, replaced: 0});
});
test('nested print rules, 3-digit hex and multi-value declarations', () => {
  const src = '@media print{.a{color:#796a87}@supports (x:y){.b{color:#796a87}}}.c{box-shadow:0 0 0 3px #e9def5;color:#a8f}@media (max-width:600px){.d{border-color:#ded5e8}}';
  const out = recolorCss(src);
  assert.equal(out.css, '@media print{.a{color:#796a87}@supports (x:y){.b{color:#796a87}}}.c{box-shadow:0 0 0 3px var(--line-soft);color:var(--text-secondary)}@media (max-width:600px){.d{border-color:var(--line)}}');
  assert.equal(out.replaced, 3);
});
test('strings and url() contents are left alone', () => {
  for (const src of ['.a{content:"#796a87"}', '.a{background:url("x.svg#796a87")}', '.a{filter:url(#9b8aff)}']) {
    assert.deepEqual(recolorCss(src), {css: src, replaced: 0});
  }
  assert.equal(recolorCss('.a{background:url(#9b8aff) #f0ebf5}').css, '.a{background:url(#9b8aff) var(--surface-tint)}');
});
