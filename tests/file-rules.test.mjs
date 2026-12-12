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
  const harassment = first.rules.find(rule => rule.topic2 === '성희롱예방교육');
  assert.deepEqual(harassment.formerNames, ['직장내성희롱예방교육']);
  assert.ok(harassment.keywords.includes('성희롱'));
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

test('inbox check runs name, topic and sub-topic steps and sorts files into four states', async t => {
  const files = [
    file('f1', '홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf'),
    file('f2', '김수급(400305)_인정서류_장기요양인정서_20260909~20280908_01.jpg', 'image/jpeg'),
    file('f3', '홍길동_법정의무교육_성희롱예방교육_20260302.pdf'),
    file('f4', '홍길동(700507)_법정의무교육_개인정보보호교육_20260401.pdf'),
    file('f5', '홍길동(700506)_교육_성희롱예방교육_20260302.pdf'),
    file('f6', '홍길동(700506)_법정의무교육_성희롱_20260302.pdf'),
    file('f7', '근무표.hwp', 'application/x-hwp'),
    file('f8', '오하늘(800101)_직원서류_근로계약서_20260301_01.jpg', 'image/jpeg'),
    file('f9', '오하늘(800101)_직원서류_근로계약서_20260301_01.jpg', 'image/jpeg'),
    file('f10', '이같음(410101)_공통서류_신분증_01.png', 'image/png'),
    file('f11', '없는사람(500101)_법정의무교육_개인정보보호교육_20260401.pdf'),
    file('f12', 'KakaoTalk_성희롱 수료증.jpg', 'image/jpeg')
  ];
  const { store, calls } = setup(t, files, { folders: { s1: 'folder_s1_123456' } });
  const result = await store.fileInbox();
  const by = Object.fromEntries(result.files.map(item => [item.id, item]));
  const allOk = { name: 'ok', topic1: 'ok', topic2: 'ok', detail: 'ok' };
  assert.equal(result.configured, true);
  assert.equal(by.f1.status, 'ready');
  assert.deepEqual(by.f1.steps, allOk);
  assert.deepEqual(by.f1.person, { id: 's1', type: 'staff', name: '홍길동', birth: '700506' });
  assert.equal(by.f1.destination, '홍길동/법정의무교육/2026/홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf');
  assert.equal(by.f1.renamed, undefined);
  assert.equal(by.f2.status, 'ready', 'saved recipient folder link is used');
  assert.deepEqual(by.f3.steps, { name: 'error', topic1: 'skip', topic2: 'skip', detail: 'skip' });
  assert.match(by.f3.reason, /생년월일 6자리/);
  assert.equal(by.f4.status, 'invalid');
  assert.deepEqual(by.f4.steps, { ...allOk, name: 'error' });
  assert.equal(by.f4.reason, '생년월일이 명부와 다릅니다 (명부: 700506)');
  assert.deepEqual(by.f5.steps, { name: 'ok', topic1: 'error', topic2: 'skip', detail: 'skip' });
  assert.deepEqual(by.f6.steps, { name: 'ok', topic1: 'ok', topic2: 'error', detail: 'skip' });
  assert.equal(by.f6.reason, '소주제 표기가 다릅니다: 성희롱 → 성희롱예방교육');
  assert.equal(by.f6.suggestion.topic2, '성희롱예방교육');
  assert.equal(by.f6.candidates[0].topic2, '성희롱예방교육');
  assert.equal(by.f7.status, 'unsupported');
  assert.equal(by.f8.status, 'ready', 'staff profile folder link is used');
  assert.equal(by.f8.duplicate, true);
  assert.equal(by.f9.duplicate, true);
  assert.equal(by.f10.status, 'needsPerson', 'same name: no folder by name lookup');
  assert.match(by.f10.reason, /폴더를 직접 연결/);
  assert.equal(by.f11.reason, '근로자 명부에 없는 이름입니다');
  assert.equal(by.f12.status, 'invalid');
  assert.equal(by.f12.candidates[0].topic2, '성희롱예방교육');
  assert.deepEqual(result.counts, { ready: 4, needsPerson: 1, invalid: 6, unsupported: 1 });
  assert.deepEqual(result.people.recipient.map(person => person.id), ['r1', 'r2', 'r3']);
  assert.deepEqual(result.people.recipient[0], { id: 'r1', type: 'recipient', name: '김수급', birth: '400305', info: '이용 중' });
  assert.equal(result.people.recipient[2].info, '계약 종료');
  assert.equal(result.people.staff.find(person => person.id === 's2').driveFolderId, undefined, 'folder ids are not sent to the browser');
  assert.deepEqual([...new Set(calls)], [inbox]);
});

test('same name and birth date twice, and a missing birth date in the directory', async t => {
  const { db, store } = setup(t, [file('f1', '이같음(410101)_공통서류_신분증_01.png', 'image/png'), file('f2', '박무생(600101)_법정의무교육_개인정보보호교육_20260401.pdf')]);
  db.exec("UPDATE recipients SET birth_date='1941-01-01' WHERE id='r3'");
  db.prepare('INSERT INTO staff_directory_profiles(id,payload,version,updated_by,updated_at) VALUES(?,?,1,?,?)').run('s3', JSON.stringify({ name: '박무생', birth: '' }), 'x', '2026-01-01');
  const by = Object.fromEntries((await store.fileInbox()).files.map(item => [item.id, item]));
  assert.equal(by.f1.status, 'needsPerson');
  assert.match(by.f1.reason, /이름과 생년월일이 같은 수급자가 2명/);
  assert.equal(by.f2.status, 'invalid');
  assert.match(by.f2.reason, /명부에 박무생의 생년월일이 없습니다/);
});

test('without an inbox folder the check reports it is not configured', async t => {
  const { store, calls } = setup(t, [], { inbox: '' });
  const result = await store.fileInbox();
  assert.equal(result.configured, false);
  assert.deepEqual(calls, []);
});
