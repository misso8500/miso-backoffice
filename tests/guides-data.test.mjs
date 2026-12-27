import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { embed } from '../scripts/build-guides-page.mjs';

const json = await readFile('docs/guides/guides.json', 'utf8'), guides = JSON.parse(json);
test('게시 페이지에 넣은 점검표 데이터가 guides.json과 같다', async () => {
  const html = await readFile('docs/guides/index.html', 'utf8');
  assert.equal(embed(html, json), html, 'node scripts/build-guides-page.mjs 를 실행하세요');
});
test('업무 id는 겹치지 않고 모든 미리보기 이미지가 있다', async () => {
  assert.equal(new Set(guides.map(g => g.id)).size, guides.length);
  for (const g of guides) for (const s of g.steps) for (const sh of s.shots) await access('docs/guides/' + sh.image);
});
test('판정 주체 표기에 대표가 없다', () => assert.doesNotMatch(json, /대표/));
