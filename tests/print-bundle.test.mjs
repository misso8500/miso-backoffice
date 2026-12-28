import test from 'node:test';
import assert from 'node:assert/strict';
import {bundleMarkup} from '../src/lib/print-bundle.ts';

const base={title:'본인부담금 서류',month:'2026-12',createdAt:'2026-12-28',sections:[
  {id:'a',title:'가 명세서',html:'<p>A</p>'},{id:'b',title:'가 영수증',html:'<p>B</p>',note:'수납완료'},{id:'c',title:'수납대장',html:'<p>C</p>'}]};

test('cover lists sections in order and every section starts a new page', () => {
  const html=bundleMarkup(base);
  const toc=html.slice(0,html.indexOf('<p>A</p>'));
  assert.ok(toc.indexOf('가 명세서')<toc.indexOf('가 영수증')&&toc.indexOf('가 영수증')<toc.indexOf('수납대장'));
  assert.equal(html.match(/class="pb-section"/g).length,3);
  assert.ok(html.indexOf('<p>A</p>')<html.indexOf('<p>B</p>')&&html.indexOf('<p>B</p>')<html.indexOf('<p>C</p>'));
  assert.ok(toc.includes('수납완료'));
});
test('month is written in Korean and the cover shows the date', () => {
  const html=bundleMarkup(base);
  assert.ok(html.includes('2026년 12월'));
  assert.ok(html.includes('2026-12-28'));
});
test('titles, notes, exclusions and warnings are escaped; section html is kept', () => {
  const html=bundleMarkup({...base,title:'<가>',sections:[{id:'x',title:'<b>',html:'<i>ok</i>',note:'a&b'}],excluded:['가나다(명부 미연결)'],warnings:['<w>']});
  assert.ok(html.includes('&lt;가&gt;')&&html.includes('&lt;b&gt;')&&html.includes('a&amp;b')&&html.includes('&lt;w&gt;'));
  assert.ok(html.includes('<i>ok</i>'));
  assert.ok(html.includes('제외: 가나다(명부 미연결)'));
});
test('no exclusion line when nothing is excluded', () => {
  assert.ok(!bundleMarkup(base).includes('제외:'));
});
