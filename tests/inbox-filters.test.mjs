import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { filterMatch } from '../server/inbox-store.mjs';
import { filterDescription, ruleBadge, suggestRule } from '../shared/inbox-filters.mjs';

const userA = { id: 'google-a', email: 'a@example.com', name: '박준규' };

function database(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  return db;
}
async function setup(t) {
  const db = database(t);
  const store = createSqliteWorkStore(db, () => true);
  return { db, store, a: await store.members(userA, ['a@example.com']) };
}
const item = (over = {}) => ({ kind: 'mail', sourceKey: `mail:${Math.random()}`, label: '금천구청', sender: '"금천구청" <a@geumcheon.go.kr>', subject: '서류 제출 안내',
  bodyText: '본문', linkUrl: null, receivedAt: '2026-12-10T01:00:00.000Z', attachments: [], ...over });
const notice = (over = {}) => item({ kind: 'notice', label: '고시', sender: '국민건강보험공단', linkUrl: 'https://www.nhis.or.kr/x', ...over });
const memo = a => ({ title: '제출', dueDate: '2026-12-20', dueKind: 'deadline', assigneeId: a.assignees[0].id });
const refs = rows => rows.map(row => ({ id: row.id, version: row.version }));

test('subject rules ignore spacing and case; sender rules match the address or the domain and its subdomains, mail only', () => {
  const subject = { id: 'f1', field: 'subject', pattern: '(광고)  Weekly' };
  assert.equal(filterMatch({ kind: 'mail', sender: 'x@y.kr', subject: '  (광고)   weekly  소식' }, [subject])?.id, 'f1');
  assert.equal(filterMatch({ kind: 'notice', sender: '공단', subject: '(광고) WEEKLY' }, [subject])?.id, 'f1', 'subject rules apply to notices too');
  assert.equal(filterMatch({ kind: 'mail', sender: 'x@y.kr', subject: '(광고)weekly' }, [subject]), null);
  const domain = { id: 'f2', field: 'sender', pattern: '@ads.kr' }, address = { id: 'f3', field: 'sender', pattern: 'news@shop.kr' };
  assert.equal(filterMatch({ kind: 'mail', sender: '"광고" <promo@ADS.kr>', subject: '안내' }, [domain])?.id, 'f2');
  assert.equal(filterMatch({ kind: 'mail', sender: 'promo@mail.ads.kr', subject: '안내' }, [domain])?.id, 'f2', 'subdomain');
  assert.equal(filterMatch({ kind: 'mail', sender: 'promo@badads.kr', subject: '안내' }, [domain]), null);
  assert.equal(filterMatch({ kind: 'mail', sender: 'News@Shop.kr', subject: '안내' }, [address])?.id, 'f3');
  assert.equal(filterMatch({ kind: 'mail', sender: 'other@shop.kr', subject: '안내' }, [address]), null);
  assert.equal(filterMatch({ kind: 'notice', sender: 'promo@ads.kr', subject: '안내' }, [domain]), null, 'sender rules never apply to notices');
  assert.equal(filterMatch({ kind: 'mail', sender: 'promo@ads.kr', subject: '(광고) weekly' }, [domain, subject])?.id, 'f2', 'the first matching rule wins');
});

test('the default (광고) rule is seeded once; a deleted one stays deleted after the schema runs again', async t => {
  const db = database(t);
  const store = createSqliteWorkStore(db, () => true);
  assert.deepEqual((await store.inboxFilters()).map(f => [f.id, f.field, f.pattern]), [['filter-ad', 'subject', '(광고)']]);
  assert.deepEqual(await store.deleteInboxFilter('filter-ad'), { id: 'filter-ad' });
  assert.deepEqual(await store.deleteInboxFilter('filter-ad'), { id: 'filter-ad' }, 'deleting again is fine');
  const again = createSqliteWorkStore(db, () => true);
  assert.deepEqual(await again.inboxFilters(), []);
  await again.saveCollected([item({ subject: '(광고) 연말 특가' })]);
  assert.equal((await again.inboxList({ status: 'unreviewed' })).length, 1, 'a deleted rule no longer applies');
  await assert.rejects(again.deleteInboxFilter('nope'), { status: 404 });
});

test('filters are validated and a live duplicate is refused', async t => {
  const { store } = await setup(t);
  const added = await store.saveInboxFilter({ field: 'sender', pattern: ' @ADS.kr ' });
  assert.deepEqual([added.field, added.pattern], ['sender', '@ads.kr']);
  await assert.rejects(store.saveInboxFilter({ field: 'sender', pattern: '@ads.kr' }), { status: 409 });
  await assert.rejects(store.saveInboxFilter({ field: 'subject', pattern: '(광고)' }), { status: 409 });
  await assert.rejects(store.saveInboxFilter({ field: 'sender', pattern: 'ads' }), { status: 400 });
  await assert.rejects(store.saveInboxFilter({ field: 'subject', pattern: '   ' }), { status: 400 });
  await assert.rejects(store.saveInboxFilter({ field: 'subject', pattern: 'x'.repeat(101) }), { status: 400 });
  await assert.rejects(store.saveInboxFilter({ field: 'body', pattern: 'x' }), { status: 400 });
  assert.equal((await store.saveInboxFilter({ field: 'subject', pattern: '  연말   특가 ' })).pattern, '연말 특가');
  await store.deleteInboxFilter(added.id);
  assert.equal((await store.saveInboxFilter({ field: 'sender', pattern: '@ads.kr' })).pattern, '@ads.kr', 'a deleted rule can be added again');
});

test('saving applies the first matching rule and records why; nothing already saved is touched', async t => {
  const { store } = await setup(t);
  await store.saveCollected([item({ sourceKey: 'old', sender: 'x@ads.kr', subject: '예전 안내' })]);
  const rule = await store.saveInboxFilter({ field: 'sender', pattern: '@ads.kr' });
  const result = await store.saveCollected([item({ sourceKey: 'ad', subject: '(광고) 신제품', attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', size: 1, content: Buffer.from('a') }] }),
    item({ sourceKey: 'shop', sender: '"쇼핑" <promo@mail.ads.kr>', subject: '할인' }), notice({ sourceKey: 'n1', subject: '(광고) 공단 홍보' }),
    item({ sourceKey: 'ok', subject: '현황 보고' })]);
  assert.deepEqual(result, { saved: 4 });
  const unreviewed = await store.inboxList({ status: 'unreviewed' });
  assert.deepEqual(unreviewed.map(i => i.sourceKey).sort(), ['ok', 'old'], 'rules are not applied to items saved before');
  const dismissed = await store.inboxList({ status: 'dismissed' });
  const by = Object.fromEntries(dismissed.map(i => [i.sourceKey, i]));
  assert.deepEqual(Object.keys(by).sort(), ['ad', 'n1', 'shop']);
  assert.deepEqual([by.ad.dismissedReason, by.ad.dismissedRule, by.ad.dismissedRuleId, by.ad.reviewedBy], ['rule', '제목에 "(광고)"', 'filter-ad', null]);
  assert.ok(by.ad.reviewedAt);
  assert.equal(by.ad.attachmentCount, 1, 'attachments are kept');
  assert.deepEqual([by.shop.dismissedRule, by.shop.dismissedRuleId], ['보낸 주소 "@ads.kr"', rule.id]);
  assert.equal(by.n1.dismissedRule, '제목에 "(광고)"');
  assert.equal((await store.inboxList({ status: 'all' })).length, 2, '전체 leaves out dismissed items');
  assert.deepEqual(await store.inboxSummary(), { unreviewed: 2, dismissed: 3, failures: [] });
  // the same item collected again is not saved twice, even though it was dismissed
  assert.deepEqual(await store.saveCollected([item({ sourceKey: 'ad', subject: '(광고) 신제품' })]), { saved: 0 });
  const detail = await store.inboxItem(by.shop.id);
  assert.deepEqual([detail.status, detail.dismissedReason, detail.dismissedRuleActive], ['dismissed', 'rule', true]);
  await store.deleteInboxFilter(rule.id);
  const after = await store.inboxItem(by.shop.id);
  assert.deepEqual([after.status, after.dismissedRule, after.dismissedRuleActive], ['dismissed', '보낸 주소 "@ads.kr"', false], 'the reason stays after the rule is deleted');
});

test('dismiss checks every version and status and cancels all on any problem; a rule can be added with it', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item({ sourceKey: 'a', receivedAt: '2026-12-10T03:00:00.000Z' }), item({ sourceKey: 'b', receivedAt: '2026-12-10T02:00:00.000Z' }),
    item({ sourceKey: 'c', receivedAt: '2026-12-10T01:00:00.000Z' })]);
  const [first, second, third] = await store.inboxList({ status: 'unreviewed' });
  await store.reviewInboxItem(second.id, { version: 1, decision: 'none' }, a);
  await store.reviewInboxItem(third.id, { version: 1, decision: 'schedule', memos: [memo(a)] }, a);
  // scheduled is refused and nothing changes
  await assert.rejects(store.dismissInboxItems({ items: [{ id: first.id, version: 1 }, { id: third.id, version: 2 }] }, a), { status: 409, message: /포스트잇이 이어진/ });
  assert.equal((await store.inboxItem(first.id)).status, 'unreviewed');
  // a stale version cancels all
  await assert.rejects(store.dismissInboxItems({ items: [{ id: first.id, version: 1 }, { id: second.id, version: 1 }] }, a), { status: 409 });
  assert.equal((await store.inboxItem(first.id)).status, 'unreviewed');
  await assert.rejects(store.dismissInboxItems({ items: [] }, a), { status: 400 });
  await assert.rejects(store.dismissInboxItems({ items: Array.from({ length: 201 }, (_, i) => ({ id: `x${i}`, version: 1 })) }, a), { status: 400 });
  await assert.rejects(store.dismissInboxItems({ items: [{ id: first.id, version: 1 }, { id: first.id, version: 1 }] }, a), { status: 400 });
  await assert.rejects(store.dismissInboxItems({ items: [{ id: 'nope', version: 1 }] }, a), { status: 404 });
  await assert.rejects(store.dismissInboxItems({ items: [{ id: first.id, version: 1 }], rule: { field: 'sender', pattern: 'bad' } }, a), { status: 400 });
  assert.equal((await store.inboxItem(first.id)).status, 'unreviewed');

  const done = await store.dismissInboxItems({ items: [{ id: first.id, version: 1 }, { id: second.id, version: 2 }], rule: { field: 'sender', pattern: '@geumcheon.go.kr' } }, a);
  assert.equal(done.dismissed, 2);
  assert.deepEqual([done.rule.field, done.rule.pattern], ['sender', '@geumcheon.go.kr']);
  const row = await store.inboxItem(first.id);
  assert.deepEqual([row.status, row.version, row.dismissedReason, row.dismissedRule, row.reviewedBy, row.reviewedByName], ['dismissed', 2, 'manual', null, a.me.id, '박준규']);
  assert.equal((await store.inboxItem(second.id)).version, 3);
  // dismissing again is refused; the same live rule is kept, not doubled
  await assert.rejects(store.dismissInboxItems({ items: [{ id: first.id, version: 2 }] }, a), { status: 409 });
  await store.restoreInboxItems({ items: [{ id: first.id, version: 2 }] }, a);
  const again = await store.dismissInboxItems({ items: [{ id: first.id, version: 3 }], rule: { field: 'sender', pattern: '@GEUMCHEON.go.kr' } }, a);
  assert.equal(again.rule.id, done.rule.id);
  assert.equal((await store.inboxFilters()).filter(f => f.field === 'sender').length, 1);
  // the scheduled item keeps its post-it
  assert.equal((await store.inboxItem(third.id)).memos.length, 1);
});

test('restore takes only dismissed items, clears the reason and bumps the version; review refuses dismissed items', async t => {
  const { store, a } = await setup(t);
  await store.saveCollected([item({ sourceKey: 'ad', subject: '(광고) 특가' }), item({ sourceKey: 'ok', subject: '안내' })]);
  const [ad] = await store.inboxList({ status: 'dismissed' }), [ok] = await store.inboxList({ status: 'unreviewed' });
  await assert.rejects(store.reviewInboxItem(ad.id, { version: 1, decision: 'none' }, a), { status: 409, message: '먼저 미확인으로 되돌려 주세요.' });
  await assert.rejects(store.reviewInboxItem(ad.id, { version: 1, decision: 'schedule', memos: [memo(a)] }, a), { status: 409, message: '먼저 미확인으로 되돌려 주세요.' });
  await assert.rejects(store.restoreInboxItems({ items: [{ id: ad.id, version: 1 }, { id: ok.id, version: 1 }] }, a), { status: 409 });
  assert.equal((await store.inboxItem(ad.id)).status, 'dismissed', 'nothing restored when one is not dismissed');
  await assert.rejects(store.restoreInboxItems({ items: [{ id: ad.id, version: 9 }] }, a), { status: 409 });
  await assert.rejects(store.restoreInboxItems({ items: [] }, a), { status: 400 });
  assert.deepEqual(await store.restoreInboxItems({ items: [{ id: ad.id, version: 1 }] }, a), { restored: 1 });
  const back = await store.inboxItem(ad.id);
  assert.deepEqual([back.status, back.version, back.dismissedReason, back.dismissedRule, back.dismissedRuleId], ['unreviewed', 2, null, null, null]);
  assert.deepEqual(await store.inboxSummary(), { unreviewed: 2, dismissed: 0, failures: [] });
  assert.equal((await store.reviewInboxItem(ad.id, { version: 2, decision: 'none' }, a)).status, 'no_deadline');
});

test('digestData counts rule dismissals saved in the last 24 hours', async t => {
  const { db, store, a } = await setup(t);
  const now = new Date('2026-12-15T00:00:00.000Z');
  await store.saveCollected([item({ sourceKey: 'r1', subject: '(광고) 1' }), item({ sourceKey: 'r2', subject: '(광고) 2' }), item({ sourceKey: 'r3', subject: '(광고) 3' }),
    item({ sourceKey: 'm1', subject: '손으로' })]);
  const rows = Object.fromEntries((await store.inboxList({ status: 'dismissed' })).map(i => [i.sourceKey, i]));
  db.prepare('UPDATE inbox_items SET reviewed_at=? WHERE source_key=?').run('2026-12-14T01:00:00.000Z', 'r1');
  db.prepare('UPDATE inbox_items SET reviewed_at=? WHERE source_key=?').run('2026-12-13T23:00:00.000Z', 'r2');
  db.prepare('UPDATE inbox_items SET reviewed_at=? WHERE source_key=?').run('2026-12-14T02:00:00.000Z', 'r3');
  const [manual] = await store.inboxList({ status: 'unreviewed' });
  await store.dismissInboxItems({ items: [{ id: manual.id, version: 1 }] }, a);
  db.prepare('UPDATE inbox_items SET reviewed_at=? WHERE source_key=?').run('2026-12-14T03:00:00.000Z', 'm1');
  await store.restoreInboxItems({ items: [{ id: rows.r3.id, version: 1 }] }, a);
  assert.equal((await store.digestData('2026-12-15', now)).autoDismissed, 1, 'only r1: r2 is older, r3 was restored, m1 was manual');
});

const oldInboxItems = `CREATE TABLE inbox_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('mail','notice')),
  source_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  link_url TEXT,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK(status IN ('unreviewed','no_deadline','scheduled')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL
)`;

test('an existing SQLite inbox table without dismissed is rebuilt at start with its rows, attachments and linked post-its', async t => {
  const db = database(t);
  const first = createSqliteWorkStore(db, () => true), a = await first.members(userA, ['a@example.com']);
  await first.saveCollected([item({ sourceKey: 'kept', subject: '현황 보고', attachments: [{ filename: '공문.pdf', mimeType: 'application/pdf', size: 3, content: Buffer.from('pdf') }] }),
    item({ sourceKey: 'other', subject: '안내' })]);
  const kept = (await first.inboxList({ status: 'all' })).find(i => i.sourceKey === 'kept');
  await first.reviewInboxItem(kept.id, { version: 1, decision: 'schedule', memos: [memo(a)] }, a);
  // turn the table back into the shape it had before this change
  db.exec(`PRAGMA foreign_keys=OFF; BEGIN;
    ${oldInboxItems.replace('CREATE TABLE inbox_items', 'CREATE TABLE inbox_items_old')};
    INSERT INTO inbox_items_old SELECT id,kind,source_key,label,sender,subject,body_text,link_url,received_at,status,reviewed_by,reviewed_at,version,created_at FROM inbox_items;
    DROP TABLE inbox_items; ALTER TABLE inbox_items_old RENAME TO inbox_items;
    CREATE INDEX idx_inbox_items_status ON inbox_items(status,received_at DESC);
    DROP TABLE inbox_filters; COMMIT; PRAGMA foreign_keys=ON;`);
  assert.doesNotMatch(db.prepare("SELECT sql FROM sqlite_master WHERE name='inbox_items'").get().sql, /dismissed/);

  const store = createSqliteWorkStore(db, () => true);
  assert.match(db.prepare("SELECT sql FROM sqlite_master WHERE name='inbox_items'").get().sql, /'dismissed'/);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1, 'foreign keys are back on');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_inbox_items_status'").get(), 'the index is recreated');
  const detail = await store.inboxItem(kept.id);
  assert.deepEqual([detail.status, detail.version, detail.memos.length], ['scheduled', 2, 1]);
  assert.equal((await store.inboxAttachment(detail.attachments[0].id)).content.toString(), 'pdf');
  const other = (await store.inboxList({ status: 'unreviewed' }))[0];
  assert.equal((await store.dismissInboxItems({ items: [{ id: other.id, version: 1 }] }, a)).dismissed, 1);
  assert.deepEqual((await store.inboxFilters()).map(f => f.id), ['filter-ad']);
  // running again leaves the rebuilt table alone
  createSqliteWorkStore(db, () => true);
  assert.equal((await store.inboxList({ status: 'dismissed' })).length, 1);
});

test('Postgres schema has the dismissed status, its columns and the protected filters table', () => {
  const pg = readFileSync(new URL('../server/postgres/schema.sql', import.meta.url), 'utf8');
  assert.match(pg, /status IN \('unreviewed','no_deadline','scheduled','dismissed'\)/);
  for (const column of ['dismissed_reason', 'dismissed_rule', 'dismissed_rule_id']) assert.ok(pg.includes(`ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS ${column} TEXT;`), column);
  assert.ok(pg.includes('ALTER TABLE inbox_items DROP CONSTRAINT IF EXISTS inbox_items_status_check;'));
  assert.ok(pg.includes('ALTER TABLE inbox_filters ENABLE ROW LEVEL SECURITY;'));
  assert.ok(pg.includes('REVOKE ALL ON TABLE inbox_filters FROM anon, authenticated;'));
  assert.match(pg, /INSERT INTO inbox_filters\(id,field,pattern,created_at\) VALUES\('filter-ad','subject','\(광고\)',[^)]*\) ON CONFLICT\(id\) DO NOTHING;/);
});

test('screen words for rules: description, reason badge and what the dialog fills in for one item', () => {
  assert.equal(filterDescription({ field: 'subject', pattern: '(광고)' }), '제목에 "(광고)"');
  assert.equal(filterDescription({ field: 'sender', pattern: '@x.kr' }), '보낸 주소 "@x.kr"');
  assert.equal(ruleBadge('제목에 "(광고)"'), '자동 · 제목 "(광고)"');
  assert.equal(ruleBadge('보낸 주소 "@x.kr"'), '자동 · 보낸 주소 "@x.kr"');
  assert.deepEqual(suggestRule([{ kind: 'mail', sender: '"쇼핑몰" <Promo@Shop.KR>', subject: '할인 안내' }]), { field: 'sender', pattern: '@shop.kr' });
  assert.deepEqual(suggestRule([{ kind: 'mail', sender: 'promo@shop.kr', subject: ' (광고) 할인' }]), { field: 'subject', pattern: '(광고)' });
  assert.deepEqual(suggestRule([{ kind: 'notice', sender: '국민건강보험공단', subject: '(광고) 홍보' }]), { field: 'subject', pattern: '(광고)' });
  assert.deepEqual(suggestRule([{ kind: 'notice', sender: '국민건강보험공단', subject: '개정 고시' }]), { field: 'subject', pattern: '' });
  assert.deepEqual(suggestRule([{ kind: 'mail', sender: 'a@b.kr', subject: 'x' }, { kind: 'mail', sender: 'c@b.kr', subject: 'y' }]), { field: 'subject', pattern: '' }, 'nothing is guessed for several items');
});
