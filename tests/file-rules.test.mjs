import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createFileRuleStore, seedRules } from '../server/file-rules.mjs';
import { DriveError } from '../server/drive.mjs';

const admin = { me: { id: 'admin', email: 'Boss@example.com' } }, staffUser = { me: { id: 'user', email: 'user@example.com' } };
const inbox = 'inbox_folder_12345';

function setup(t, files = [], options = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../server/file-rules-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../server/staff-directory-schema.sql', import.meta.url), 'utf8').replace(/REFERENCES employment_contracts\(id\)( ON DELETE CASCADE)?/g, ''));
  db.exec(`CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,birth_date TEXT,service_end_date TEXT,enabled BOOLEAN);
    CREATE TABLE recipient_deletions(recipient_id TEXT PRIMARY KEY,deleted_at TEXT);
    CREATE TABLE recipient_documents(recipient_id TEXT PRIMARY KEY,folder_id TEXT,payload TEXT,version TEXT);`);
  const add = db.prepare('INSERT INTO recipients VALUES(?,?,?,?,1)');
  add.run('r1', '김수급', '1940-03-05', '2099-12-31');
  add.run('r2', '이같음', '1941-01-01', '2099-12-31');
  add.run('r3', '이같음', '1942-02-02', '2020-01-01');
  add.run('r4', '삭제됨', '1943-01-01', '2099-12-31');
  db.exec("INSERT INTO recipient_deletions VALUES('r4','2026-01-01')");
  db.exec("INSERT INTO recipient_documents VALUES('r1','folder_r1_123456','{}','1')");
  const profile = db.prepare('INSERT INTO staff_directory_profiles(id,payload,version,updated_by,updated_at) VALUES(?,?,1,?,?)');
  profile.run('s1', JSON.stringify({ name: '홍길동', birth: '1970-05-06', job: '요양보호사', status: '재직' }), 'x', '2026-01-01');
  profile.run('s2', JSON.stringify({ name: '오하늘', birth: '1980-01-01', job: '요양보호사', status: '재직', driveFolderId: 'folder_s2_123456' }), 'x', '2026-01-01');
  let pending = Promise.resolve();
  const transaction = fn => {
    const result = pending.then(async () => {
      db.exec('BEGIN');
      try {
        const q = async (sql, params = []) => {
          const values = [], converted = sql.replace(/\$(\d+)/g, (_, n) => { values.push(params[Number(n) - 1]); return '?'; });
          const rows = db.prepare(converted).all(...values); return { rows, rowCount: rows.length };
        };
        const value = await fn(q); db.exec('COMMIT'); return value;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    });
    pending = result.catch(() => {});
    return result;
  };
  const calls = [];
  // Read-only fake: it has no write methods, so any write attempt would throw.
  const inboxReader = id => { calls.push(id); return { children: async () => { if (id !== inbox) throw new DriveError(403, 'x'); return { folderName: '미분류', files }; } }; };
  const findFolder = async (id) => options.folders?.[id] ?? null;
  const store = createFileRuleStore(transaction, { env: { FILE_RULE_ADMIN_EMAILS: 'boss@example.com', DRIVE_INBOX_FOLDER_ID: options.inbox ?? inbox }, inboxReader, findFolder, today: () => '2026-12-12' });
  return { db, store, calls };
}

test('seed rules are inserted once and cover recipient, training and staff documents', async t => {
  const { db, store } = setup(t);
  const first = await store.fileRules(staffUser);
  assert.equal(first.canEdit, false);
  assert.equal(first.rules.length, seedRules().length);
  assert.equal((await store.fileRules(admin)).canEdit, true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_file_naming_rules').get().n, seedRules().length);
  const harassment = first.rules.find(rule => rule.topic2 === '직장내성희롱예방교육');
  assert.deepEqual(harassment.formerNames, ['성희롱예방교육']);
  assert.equal(harassment.folder, '법정의무교육/{연도}');
  assert.equal(first.rules.find(rule => rule.topic2 === '장기요양인정서').dateFormat, 'period');
});

test('rule editing: admin only, validation, duplicates, versions, former names and events', async t => {
  const { store } = setup(t);
  const { rules } = await store.fileRules(admin);
  const rule = rules.find(item => item.topic2 === '근로계약서');
  const input = { ...rule, folder: '계약서류/{연도}' };
  await assert.rejects(store.saveFileRule(rule.id, input, staffUser), { status: 403 });
  await assert.rejects(store.saveFileRule(rule.id, { ...input, topic1: '직원_서류' }, admin), { status: 400 });
  let saved = await store.saveFileRule(rule.id, input, admin);
  assert.equal(saved.version, 2);
  assert.equal(saved.folder, '계약서류/{연도}');
  await assert.rejects(store.saveFileRule(rule.id, input, admin), { status: 409 });
  saved = await store.saveFileRule(rule.id, { ...saved, topic2: '근로계약서류' }, admin);
  assert.deepEqual(saved.formerNames, ['근로계약서']);
  await assert.rejects(store.saveFileRule(null, { ...input, topic2: '근로계약서', formerNames: [] }, admin), { status: 409 }, 'a former name still counts as taken');
  saved = await store.saveFileRule(rule.id, { ...saved, active: false }, admin);
  const created = await store.saveFileRule(null, { ...input, topic2: '근로계약서', formerNames: [] }, admin);
  assert.equal(created.version, 1);
  const { events } = await store.fileRuleEvents(rule.id);
  assert.deepEqual(events.map(event => event.action).sort(), ['deactivate', 'update', 'update']);
});

const file = (id, name, mimeType = 'application/pdf') => ({ id, name, mimeType });

test('inbox check sorts files into ready, needs person, invalid and unsupported', async t => {
  const files = [
    file('f1', '홍길동_법정의무교육_성희롱예방교육_20260302.pdf'),
    file('f2', '김수급_인정서류_장기요양인정서_20260909~20280908_01.jpg', 'image/jpeg'),
    file('f3', '이같음_공통서류_신분증_01.png', 'image/png'),
    file('f4', '없는사람_법정의무교육_개인정보보호교육_20260401.pdf'),
    file('f5', 'KakaoTalk_성희롱 수료증.jpg', 'image/jpeg'),
    file('f6', '근무표.hwp', 'application/x-hwp'),
    file('f7', '오하늘_직원서류_근로계약서_20260301_01.jpg', 'image/jpeg'),
    file('f8', '오하늘_직원서류_근로계약서_20260301_01.jpg', 'image/jpeg'),
    file('f9', '김수급_법정의무교육_개인정보보호교육_20260401.pdf')
  ];
  const { store, calls } = setup(t, files, { folders: { s1: 'folder_s1_123456' } });
  const result = await store.fileInbox();
  const by = Object.fromEntries(result.files.map(item => [item.id, item]));
  assert.equal(result.configured, true);
  assert.equal(by.f1.status, 'ready');
  assert.equal(by.f1.personSource, 'name');
  assert.equal(by.f1.canonicalName, '홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf');
  assert.equal(by.f1.destination, '홍길동/법정의무교육/2026/홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf');
  assert.equal(by.f1.renamed, true);
  assert.equal(by.f2.status, 'ready', 'saved recipient folder link is used');
  assert.equal(by.f2.destination, '김수급/인정서류/20260909~20280908/김수급_인정서류_장기요양인정서_20260909~20280908_01.jpg');
  assert.equal(by.f3.status, 'needsPerson');
  assert.match(by.f3.reason, /같은 이름이 2명/);
  assert.equal(by.f4.status, 'needsPerson');
  assert.match(by.f4.reason, /명부에 없는 이름/);
  assert.equal(by.f5.status, 'invalid');
  assert.equal(by.f5.candidates[0].topic2, '직장내성희롱예방교육');
  assert.equal(by.f6.status, 'unsupported');
  assert.equal(by.f7.status, 'ready', 'staff profile folder link is used');
  assert.equal(by.f7.duplicate, true);
  assert.equal(by.f8.duplicate, true);
  assert.equal(by.f9.status, 'needsPerson', 'a recipient name does not match a staff rule');
  assert.deepEqual(result.counts, { ready: 4, needsPerson: 3, invalid: 1, unsupported: 1 });
  assert.deepEqual(result.people.recipient.map(person => person.id), ['r1', 'r2', 'r3']);
  assert.deepEqual(result.people.recipient[0], { id: 'r1', type: 'recipient', name: '김수급', birth: '400305', info: '이용 중' });
  assert.equal(result.people.recipient[2].info, '계약 종료');
  assert.equal(result.people.staff.find(person => person.id === 's2').driveFolderId, undefined, 'folder ids are not sent to the browser');
  assert.deepEqual([...new Set(calls)], [inbox]);
});

test('mapping a person overrides the name and is versioned', async t => {
  const files = [file('f3', '이같음_공통서류_신분증_01.png', 'image/png'), file('f9', '김수급_법정의무교육_개인정보보호교육_20260401.pdf')];
  const { db, store } = setup(t, files, { folders: { r2: 'folder_r2_123456', s1: 'folder_s1_123456' } });
  await assert.rejects(store.saveInboxTarget('outside', { targetType: 'recipient', personId: 'r2', version: 0 }, staffUser), { status: 404 });
  await assert.rejects(store.saveInboxTarget('f3', { targetType: 'recipient', personId: 'r4', version: 0 }, staffUser), { status: 404 }, 'deleted recipients cannot be mapped');
  await assert.rejects(store.saveInboxTarget('f3', { targetType: 'admin', personId: 'r2', version: 0 }, staffUser), { status: 400 });
  const mapped = await store.saveInboxTarget('f3', { targetType: 'recipient', personId: 'r2', version: 0 }, staffUser);
  assert.equal(mapped.version, 1);
  await assert.rejects(store.saveInboxTarget('f3', { targetType: 'recipient', personId: 'r3', version: 0 }, staffUser), { status: 409 });
  let by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f3.status, 'needsPerson', 'same-name people need a linked folder, not a name lookup');
  assert.match(by.f3.reason, /폴더를 직접 연결/);
  db.exec("INSERT INTO recipient_documents VALUES('r2','folder_r2_123456','{}','1')");
  by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f3.status, 'ready');
  assert.equal(by.f3.personSource, 'mapped');
  assert.equal(by.f3.targetVersion, 1);
  // Mapping a staff member to a file named after a recipient fixes the name in the canonical file name.
  await store.saveInboxTarget('f9', { targetType: 'staff', personId: 's1', version: 0 }, staffUser);
  by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f9.status, 'ready');
  assert.equal(by.f9.canonicalName, '홍길동_법정의무교육_개인정보보호교육_20260401.pdf');
  // A recipient mapped to a staff rule is held for a person check.
  await store.saveInboxTarget('f9', { targetType: 'recipient', personId: 'r1', version: 1 }, staffUser);
  by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f9.status, 'needsPerson');
  assert.match(by.f9.reason, /대상 종류가 규칙과 다릅니다/);
  await assert.rejects(store.removeInboxTarget('f3', { version: 9 }), { status: 409 });
  await store.removeInboxTarget('f3', { version: 1 });
  by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f3.status, 'needsPerson');
});

test('without an inbox folder the check reports it is not configured', async t => {
  const { store, calls } = setup(t, [], { inbox: '' });
  const result = await store.fileInbox();
  assert.equal(result.configured, false);
  assert.deepEqual(calls, []);
  await assert.rejects(store.saveInboxTarget('f1', { targetType: 'staff', personId: 's1', version: 0 }, staffUser), { status: 503 });
});
