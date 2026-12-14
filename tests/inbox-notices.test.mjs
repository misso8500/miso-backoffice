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
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy(both), now: NOW }), { saved: 4 });
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy(both), now: NOW }), { saved: 0 });
  const items = await store.inboxList({ status: 'all' });
  assert.equal(items.length, 4);
  const first = items.find(item => item.subject.includes('낙상예방'));
  assert.equal(first.kind, 'notice');
  assert.equal(first.sender, '국민건강보험공단');
  assert.equal(first.label, '고시');
  assert.equal(first.bodyText, '');
  assert.match(first.linkUrl, /search_boardId=6564$/);
  const run = await store.inboxRun('notices');
  assert.equal(run.cursor, '2026-12-14');
  assert.equal(run.lastError, null);
});

test('later runs take only posts from the cursor day on', async t => {
  const store = await setup(t);
  await store.recordInboxRun('notices', { ok: true, cursor: '2026-12-09' });
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ ...both, [nhis.listUrl]: '' }), now: NOW }), { saved: 4 });
});

test('empty or unrecognised list is a failure, not "no new posts"', async t => {
  const store = await setup(t);
  assert.deepEqual(await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: '<html></html>', [nhis.listUrl]: '' }), now: NOW }), { saved: 0 });
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /공단 목록을 읽지 못했습니다\(구조 변경 가능\)/);
  assert.ok(run.lastFailureAt);
  assert.equal(run.lastSuccessAt, null);
});

test('one failing source does not block the other; failed source is named', async t => {
  const store = await setup(t);
  const pages = { [ltc.listUrl]: new Error('network down'), [nhis.listUrl]: nhisHtml };
  const result = await collectNotices({ store, fetchText: fetchBy(pages), now: NOW });
  assert.equal(result.saved, 0);
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /노인장기요양보험 공지사항/);
  assert.doesNotMatch(run.lastError, /공단 법령/);
  assert.equal(run.cursor, null);
  const other = await collectNotices({ store, fetchText: fetchBy({ [ltc.listUrl]: ltcHtml, [nhis.listUrl]: new Error('boom') }), now: NOW });
  assert.equal(other.saved, 4);
});

test('fetch exception never escapes and is recorded', async t => {
  const store = await setup(t);
  const boom = async () => { throw new Error('timeout'); };
  assert.deepEqual(await collectNotices({ store, fetchText: boom, now: NOW }), { saved: 0 });
  const run = await store.inboxRun('notices');
  assert.match(run.lastError, /timeout/);
});
