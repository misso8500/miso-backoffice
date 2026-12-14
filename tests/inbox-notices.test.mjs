import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { collectNotices, noticeSources } from '../server/inbox-notices.mjs';

const ltcHtml = readFileSync(new URL('./fixtures/ltc-notices.html', import.meta.url), 'utf8');
const nhisHtml = readFileSync(new URL('./fixtures/nhis-notices.html', import.meta.url), 'utf8');
const [ltc, nhis] = noticeSources;
const NOW = new Date('2026-12-14T00:00:00.000Z');

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  return createSqliteWorkStore(db, () => true);
}
const fetchBy = pages => async url => {
  const page = pages[url];
  if (page instanceof Error) throw page;
  return page ?? '';
};
const both = { [ltc.listUrl]: ltcHtml, [nhis.listUrl]: nhisHtml };

test('long-term-care parser reads title, date and absolute link, pinned rows included', () => {
  const rows = ltc.parse(ltcHtml, ltc.listUrl);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], { title: '국민건강보험공단 점심시간 휴무제 시범운영 확대 안내', postedAt: '2026-11-11',
    url: 'https://www.longtermcare.or.kr/npbs/d/m/000/moveBoardView?menuId=npe0000002786&bKey=B0163&search_boardId=6549' });
  assert.equal(rows[2].title, '[공고문] 낙상예방 재가환경지원 시범사업 참여 시공업체 모집 안내');
  assert.equal(rows[2].postedAt, '2026-12-14');
  assert.ok(rows.every(row => /^https:\/\//.test(row.url) && /^\d{4}-\d\d-\d\d$/.test(row.postedAt)));
});

test('nhis law parser reads name, revision date and absolute link per revision', () => {
  const rows = nhis.parse(nhisHtml, nhis.listUrl);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { title: '가족요양비 지급 및 의사소견서 제출 제외대상 섬·벽지지역 고시', postedAt: '2026-10-01',
    url: 'https://www.nhis.or.kr/lm/lmxsrv/law/lawDetail.do?SEQ=92&LAWGROUP=2#rev-20261001' });
  assert.ok(rows.every(row => /^\d{4}-\d\d-\d\d$/.test(row.postedAt)));
});

test('first run keeps only the last 14 days; same posts twice are saved once', async t => {
  const store = await setup(t);
  const ltcOnly = both;
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy(ltcOnly), now: NOW }), { saved: 4 });
  // later nhis runs read the whole page but keep the 14-day floor from the first run, so older revisions never flood in
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy(ltcOnly), now: NOW }), { saved: 0 });
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy(ltcOnly), now: new Date('2026-12-20T00:00:00.000Z') }), { saved: 0 });
  const items = await store.inboxList({ status: 'all' });
  assert.equal(items.length, 4);
  const first = items.find(item => item.subject.includes('낙상예방'));
  assert.equal(first.kind, 'notice');
  assert.equal(first.sender, '국민건강보험공단');
  assert.equal(first.label, '고시');
  assert.equal(first.bodyText, '');
  assert.match(first.linkUrl, /search_boardId=6564$/);
  const run = await store.inboxRun('notices');
  assert.deepEqual(JSON.parse(run.cursor), { 'ltc-notice': '2026-12-14', 'nhis-law': '2026-10-01', firstRun: { 'nhis-law': '2026-12-14' } });
  assert.equal(run.lastError, null);
});

test('later runs take ltc posts from its cursor day on', async t => {
  const store = await setup(t);
  await store.recordInboxRun('notices', { ok: true, cursor: JSON.stringify({ 'ltc-notice': '2026-12-09' }) });
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ ...both, [nhis.listUrl]: '' }), now: NOW }), { saved: 4 });
});

test('a legacy plain-date or garbage cursor counts as no cursor (14-day first run)', async t => {
  for (const cursor of ['2026-12-09', 'not json', '[1]']) {
    const store = await setup(t);
    await store.recordInboxRun('notices', { ok: true, cursor });
    assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ ...both, [nhis.listUrl]: '' }), now: NOW }), { saved: 4 });
  }
});

test('cursor is per source: an nhis revision older than the newest ltc post is still collected after its first run', async t => {
  const store = await setup(t);
  const stale = new Date('2026-10-05T00:00:00.000Z');
  // first run in October: nhis rows (2026-10-01 and earlier) are inside 14 days only if dated >= 2026-09-21
  await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: ltcHtml, [nhis.listUrl]: nhisHtml }), now: stale });
  const firstRun = { 'nhis-law': '2026-10-05' };
  await store.recordInboxRun('notices', { ok: true, cursor: JSON.stringify({ 'ltc-notice': '2026-12-14', 'nhis-law': '2026-10-01', firstRun }) });
  // a revision dated after the first-run floor (2026-09-21) but before the nhis cursor and the newest ltc post is still collected
  const newer = nhisHtml.replace(/20260729/g, '20260925');
  const result = await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: ltcHtml, [nhis.listUrl]: newer }), now: NOW });
  const subjects = (await store.inboxList({ status: 'all' })).map(item => item.linkUrl);
  assert.ok(subjects.some(url => url.endsWith('#rev-20260925')), 'older-dated nhis revision collected');
  assert.ok(!subjects.some(url => url.endsWith('#rev-20260901') || url.endsWith('#rev-20260828')), 'revisions before the first-run floor skipped');
  assert.equal(result.saved, 1);
  assert.deepEqual(JSON.parse((await store.inboxRun('notices')).cursor), { 'ltc-notice': '2026-12-14', 'nhis-law': '2026-10-01', firstRun });
});

test('empty or unrecognised list is a failure, not "no new posts"', async t => {
  const store = await setup(t);
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: '<html></html>', [nhis.listUrl]: '' }), now: NOW }), { saved: 0 });
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /공단 목록을 읽지 못했습니다\(구조 변경 가능\)/);
  assert.ok(run.lastFailureAt);
});

test('ltc failing does not block nhis (item saved) and the failed source keeps its old cursor', async t => {
  const store = await setup(t);
  await store.recordInboxRun('notices', { ok: true, cursor: JSON.stringify({ 'ltc-notice': '2026-12-01' }) });
  const inRange = new Date('2026-10-05T00:00:00.000Z');
  const result = await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: new Error('network down'), [nhis.listUrl]: nhisHtml }), now: inRange });
  assert.equal(result.saved, 2);
  const items = await store.inboxList({ status: 'all' });
  assert.equal(items.length, 2);
  assert.ok(items.every(item => item.label === '고시' && /#rev-\d{8}$/.test(item.linkUrl)));
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /노인장기요양보험 공지사항/);
  assert.doesNotMatch(run.lastError, /공단 법령/);
  assert.deepEqual(JSON.parse(run.cursor), { 'ltc-notice': '2026-12-01', 'nhis-law': '2026-10-01', firstRun: { 'nhis-law': '2026-10-05' } });
});

test('nhis failing does not block ltc (items saved) and names nhis only', async t => {
  const store = await setup(t);
  const result = await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: ltcHtml, [nhis.listUrl]: new Error('boom') }), now: NOW });
  assert.equal(result.saved, 4);
  const items = await store.inboxList({ status: 'all' });
  assert.ok(items.every(item => item.label === '고시' && item.linkUrl.includes('search_boardId=')));
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /공단 법령/);
  assert.doesNotMatch(run.lastError, /노인장기요양보험 공지사항/);
  assert.deepEqual(JSON.parse(run.cursor), { 'ltc-notice': '2026-12-14' });
});

test('fetch exception never escapes and is recorded', async t => {
  const store = await setup(t);
  const boom = async () => { throw new Error('timeout'); };
  assert.deepEqual(await collectNotices({ store, fetchText: boom, now: NOW }), { saved: 0 });
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /timeout/);
});

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('all sources failing is reported in the summary with the earlier success date kept', async t => {
  const store = await setup(t);
  await collectNotices({ store, fetchText: fetchBy(both), now: NOW });
  const earlier = (await store.inboxRun('notices')).lastSuccessAt;
  assert.ok(earlier);
  await pause(5);
  const down = { [ltc.listUrl]: new Error('network down'), [nhis.listUrl]: new Error('network down') };
  await collectNotices({ store, fetchText: fetchBy(down), now: NOW });
  const run = await store.inboxRun('notices');
  assert.equal(run.lastSuccessAt, earlier);
  const failure = (await store.inboxSummary()).failures.find(f => f.source === 'notices');
  assert.ok(failure, 'notices failure reported');
  assert.equal(failure.lastSuccessAt, earlier);
  assert.ok((await store.digestData('2026-12-14')).failures.some(f => f.source === 'notices'));
});

test('a partial failure is still reported and the working source cursor still moves', async t => {
  const store = await setup(t);
  await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: ltcHtml, [nhis.listUrl]: new Error('boom') }), now: NOW });
  const failure = (await store.inboxSummary()).failures.find(f => f.source === 'notices');
  assert.ok(failure, 'partial failure reported');
  assert.match(failure.error, /공단 법령/);
  assert.equal((await store.inboxRun('notices')).lastSuccessAt, null);
  assert.deepEqual(JSON.parse((await store.inboxRun('notices')).cursor), { 'ltc-notice': '2026-12-14' });
});

test('an nhis cursor without a first-run date falls back to the 14-day floor from now', async t => {
  const store = await setup(t);
  await store.recordInboxRun('notices', { ok: true, cursor: JSON.stringify({ 'nhis-law': '2026-07-01' }) });
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ ...both, [ltc.listUrl]: new Error('down') }), now: NOW }), { saved: 0 });
  assert.deepEqual(JSON.parse((await store.inboxRun('notices')).cursor), { 'nhis-law': '2026-10-01', firstRun: { 'nhis-law': '2026-12-14' } });
});
