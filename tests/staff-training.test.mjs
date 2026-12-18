import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { classifyCertificate, createStaffTrainingStore, defaultTrainingItems, requiredFor } from '../server/staff-training.mjs';
import { decryptCredential, encryptCredential, issueUnlockToken, verifyUnlockToken, UNLOCK_TTL_MS } from '../server/training-credentials.mjs';

const env = { TRAINING_CREDENTIAL_KEY: randomBytes(32).toString('base64'), TRAINING_UNLOCK_PASSWORD: 'open-sesame' };
const current = { me: { id: 'u1' } };

function setup(drive = async () => ({ folderName: '', files: [] })) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,resident_registration_number TEXT);
    CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT,version INTEGER,updated_by TEXT,updated_at TEXT);
    CREATE TABLE recipient_service_workers(month TEXT,recipient_id TEXT,payload TEXT,updated_by TEXT,updated_at TEXT,PRIMARY KEY(month,recipient_id));
    CREATE TABLE staff_record_profiles(id TEXT PRIMARY KEY,payload TEXT);`);
  const schema = readFileSync(new URL('../server/work-task-schema.sql', import.meta.url), 'utf8');
  db.exec(schema.slice(schema.indexOf('-- 요양보호사 법정의무교육')));
  db.exec(`INSERT INTO employment_contracts(id,worker_name,worker_birth_date,job_title,enabled,is_draft,contract_start_date,contract_end_date) VALUES('c-kim','김요양','1966-03-01','요양보호사',1,0,'2026-01-01',NULL),('c-lee','이돌봄','1971-05-05','요양보호사',1,0,'2026-01-01',NULL),('c-park','박하루','','요양보호사',1,0,'2026-01-01',NULL);
    INSERT INTO staff_directory_profiles VALUES('p-kim','c-kim','{"name":"김요양","birth":"1966-03-01","job":"요양보호사"}',1,'u1','2026-01-01');
    INSERT INTO recipient_service_workers VALUES('2026-12','r1','[{"workerId":"c-kim","serviceType":"방문"}]','u1','x'),('2026-11','r2','[{"workerId":"c-lee","serviceType":"방문"}]','u1','x'),('2026-12','r3','[{"workerId":"staff:p-kim","serviceType":"가족"},{"workerId":"c-park","serviceType":"방문"}]','u1','x'),('2025-12','r1','[{"workerId":"c-lee","serviceType":"방문"}]','u1','x');`);
  let pending = Promise.resolve();
  const transaction = fn => {
    const result = pending.then(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = await fn(async (sql, values = []) => {
          const params = [];
          const rows = db.prepare(sql.replace(/\$(\d+)/g, (_, n) => { params.push(values[Number(n) - 1]); return '?'; })).all(...params);
          return { rows };
        });
        db.exec('COMMIT'); return value;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    });
    pending = result.catch(() => {});
    return result;
  };
  return { db, store: createStaffTrainingStore(transaction, drive, env) };
}

test('December caregivers are the training targets, merged per person', async () => {
  const { store } = setup();
  const year = await store.staffTrainingYear('2026');
  assert.deepEqual(year.items.map(item => item.id), defaultTrainingItems.map(item => item.id));
  assert.deepEqual(year.workers.map(w => [w.name, w.december, w.key]), [['김요양', true, 'profile:p-kim'], ['박하루', true, 'contract:c-park'], ['이돌봄', false, 'contract:c-lee']]);
  assert.deepEqual(year.workers[0].months, ['2026-12'], 'contract and profile matches of one person are merged');
  assert.equal(year.workers[0].required.refresher, true, 'born 1966: even year, refresher due in 2026');
  assert.equal(year.workers.find(w => w.name === '이돌봄').required.refresher, false);
  assert.equal(year.workers.find(w => w.name === '박하루').required.refresher, null, 'unknown birth year');
  assert.equal(year.credentialsEnabled, true);
  await assert.rejects(async () => store.staffTrainingYear('20x6'), { status: 400 });
  assert.equal(requiredFor({ required: 'birthYear' }, '1971-01-01', 2027), true);
});

test('office staff employed in the year are training targets without the caregiver refresher', async () => {
  const { db, store } = setup();
  db.exec(`INSERT INTO staff_directory_profiles VALUES
    ('p-head',NULL,'{"name":"신센터","birth":"1980-02-02","job":"센터장","start":"2020-01-01","status":"재직"}',1,'u1','x'),
    ('p-sw',NULL,'{"name":"박복지","birth":"1990-03-03","job":"사회복지사","start":"2026-03-01","end":"2026-08-31","status":"퇴사"}',1,'u1','x'),
    ('p-old',NULL,'{"name":"옛직원","job":"사회복지사","start":"2020-01-01","end":"2025-06-30","status":"퇴사"}',1,'u1','x'),
    ('p-care',NULL,'{"name":"미매칭요양","job":"요양보호사","start":"2026-01-01","status":"재직"}',1,'u1','x');`);
  const year = await store.staffTrainingYear('2026');
  const head = year.workers.find(w => w.name === '신센터'), sw = year.workers.find(w => w.name === '박복지');
  assert.equal(head.key, 'profile:p-head');
  assert.equal(head.december, true);
  assert.equal(head.jobTitle, '센터장');
  assert.equal(head.months.length, 12);
  assert.equal(head.required.refresher, false, 'caregiver refresher training is not due for office staff');
  assert.equal(head.required.privacy, true);
  assert.equal(sw.december, false);
  assert.deepEqual(sw.months, ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
  assert.ok(!year.workers.some(w => w.name === '옛직원'), 'left before the year');
  assert.ok(!year.workers.some(w => w.name === '미매칭요양'), 'caregivers still come from recipient matches');
  assert.equal(year.workers.filter(w => w.name === '김요양').length, 1);
});

test('completion edits for several caregivers save in one transaction', async () => {
  const { store } = setup();
  const saved = await store.saveStaffTrainingRecords('2026', { changes: [
    { workerKey: 'profile:p-kim', version: 0, items: { privacy: { date: '2026-03-02', method: 'online', note: ' 사이트 수료 ' } } },
    { workerKey: 'contract:c-park', version: 0, items: { 'sexual-harassment': { date: '2026-04-01', method: 'other' } } }
  ] }, current);
  assert.equal(saved.saved.length, 2);
  assert.equal(saved.saved[0].record.items.privacy.note, '사이트 수료');
  // A stale version on one caregiver rolls back the other as well.
  await assert.rejects(async () => store.saveStaffTrainingRecords('2026', { changes: [
    { workerKey: 'profile:p-kim', version: 1, items: { privacy: null } },
    { workerKey: 'contract:c-park', version: 0, items: { privacy: { date: '2026-04-01', method: 'online' } } }
  ] }, current), { status: 409 });
  const after = await store.staffTrainingYear('2026');
  assert.ok(after.workers.find(w => w.key === 'profile:p-kim').record.items.privacy, 'rolled back');
  for (const changes of [[], [{ workerKey: 'profile:p-kim', version: 1, items: { privacy: { date: '2025-12-31', method: 'online' } } }], [{ workerKey: 'profile:p-kim', version: 1, items: { privacy: { date: '2026-02-30', method: 'online' } } }], [{ workerKey: 'profile:p-kim', version: 1, items: { privacy: { date: '2026-02-03', method: 'mail' } } }], [{ workerKey: 'x', version: 0, items: {} }]]) {
    await assert.rejects(async () => store.saveStaffTrainingRecords('2026', { changes }, current), { status: 400 });
  }
  await assert.rejects(async () => store.saveStaffTrainingRecords('2026', { changes: [{ workerKey: 'profile:p-kim', version: 1, items: { unknown: { date: '2026-02-03', method: 'online' } } }] }, current), { status: 400 });
  const removed = await store.saveStaffTrainingRecords('2026', { changes: [{ workerKey: 'profile:p-kim', version: 1, items: { privacy: null } }] }, current);
  assert.deepEqual(removed.saved[0].record.items, {});
});

test('a center session completes chosen items for attendees and can be undone', async () => {
  const { store } = setup();
  await store.saveStaffTrainingRecords('2026', { changes: [{ workerKey: 'contract:c-park', version: 0, items: { privacy: { date: '2026-02-01', method: 'online' } } }] }, current);
  await assert.rejects(async () => store.createStaffTrainingSession('2026', { date: '2026-06-10', title: '상반기 교육', itemIds: ['elder-rights'], attendees: [{ workerKey: 'profile:p-kim', version: 0 }] }, current), { status: 400 }, 'only items the center may teach');
  const created = await store.createStaffTrainingSession('2026', { date: '2026-06-10', title: '상반기 교육', instructor: '센터장', itemIds: ['sexual-harassment', 'disability-awareness'], attendees: [{ workerKey: 'profile:p-kim', version: 0 }, { workerKey: 'contract:c-park', version: 1 }] }, current);
  assert.equal(created.saved.length, 2);
  let year = await store.staffTrainingYear('2026');
  const park = year.workers.find(w => w.key === 'contract:c-park');
  assert.deepEqual([park.record.items['sexual-harassment'].method, park.record.items['sexual-harassment'].sessionId, park.record.items.privacy.method], ['center', created.session.id, 'online']);
  assert.equal(year.sessions.length, 1);
  await assert.rejects(async () => store.createStaffTrainingSession('2026', { date: '2026-06-11', itemIds: ['privacy'], attendees: [{ workerKey: 'profile:p-kim', version: 0 }] }, current), { status: 409 }, 'stale attendee version saves nothing');
  assert.equal((await store.staffTrainingYear('2026')).sessions.length, 1);
  await store.deleteStaffTrainingSession('2026', created.session.id, current);
  year = await store.staffTrainingYear('2026');
  const parkAfter = year.workers.find(w => w.key === 'contract:c-park');
  assert.deepEqual(Object.keys(parkAfter.record.items), ['privacy'], 'session completions removed, manual ones kept');
  assert.equal(year.sessions.length, 0);
});

test('item list per year can be edited with a version check', async () => {
  const { store } = setup();
  const items = defaultTrainingItems.map(item => item.id === 'workplace-harassment' ? { ...item, required: true } : item);
  const saved = await store.saveStaffTrainingItems('2027', { version: 0, items: [...items, { id: 'cpr', name: '응급처치·심폐소생술', basis: '', cycle: '연 1회', required: false, centerAllowed: true }] }, current);
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.items.at(-1).keywords, ['응급처치·심폐소생술']);
  assert.equal((await store.staffTrainingYear('2027')).items.find(i => i.id === 'workplace-harassment').required, true);
  assert.equal((await store.staffTrainingYear('2026')).customized, false, 'other years keep the defaults');
  await assert.rejects(async () => store.saveStaffTrainingItems('2027', { version: 0, items }, current), { status: 409 });
  await assert.rejects(async () => store.saveStaffTrainingItems('2027', { version: 1, items: [items[0], items[0]] }, current), { status: 400 });
});

test('certificates are found in staff Drive folders by year and item keyword', async () => {
  const items = defaultTrainingItems;
  assert.deepEqual(classifyCertificate({ name: '2026 성희롱예방교육 수료증.pdf' }, items, 2026), ['sexual-harassment']);
  assert.deepEqual(classifyCertificate({ path: '2026 법정의무교육/', name: '노인학대 신고의무자 교육.png' }, items, 2026), ['elder-abuse-report']);
  assert.deepEqual(classifyCertificate({ name: '2026 통합 수료증(성희롱·개인정보·장애인인식개선).pdf' }, items, 2026), ['sexual-harassment', 'privacy', 'disability-awareness'], 'a combined certificate covers each item it names');
  assert.deepEqual(classifyCertificate({ name: '2026 노인학대·장애인학대 신고의무자 교육 수료증.pdf' }, items, 2026), ['elder-abuse-report', 'disability-abuse-report']);
  assert.deepEqual(classifyCertificate({ name: '노인학대 회신서 2026.pdf' }, items, 2026), [], 'background checks are not training');
  assert.deepEqual(classifyCertificate({ name: '2025 개인정보보호교육 수료증.pdf' }, items, 2026), [], 'other years');
  const { store } = setup(async id => { if (id === 'broken') throw new Error('x'); return { folderName: '김요양', files: [{ id: 'f1', name: '2026_개인정보보호교육_수료증.pdf', mimeType: 'application/pdf' }, { id: 'f2', name: '자격증.pdf', mimeType: 'application/pdf' }, { id: 'f3', name: '2026 법정의무교육 통합 수료증(개인정보, 성희롱).pdf', mimeType: 'application/pdf' }] }; });
  const found = await store.staffTrainingCertificates('2026');
  assert.deepEqual(Object.keys(found.workers), ['profile:p-kim'], 'only caregivers linked to a staff profile have a Drive folder');
  assert.deepEqual(found.workers['profile:p-kim'].items.privacy.map(f => f.id), ['f1', 'f3']);
  assert.deepEqual(found.workers['profile:p-kim'].items['sexual-harassment'].map(f => f.id), ['f3'], 'the combined file is listed under each item');
});

test('training site logins are encrypted, several per caregiver, and need the viewing password once', async () => {
  const { db, store } = setup();
  const saved = await store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '보건복지인재원', loginId: 'kim01', password: 'pw!234' } }, current);
  assert.deepEqual([saved.credential.saved, saved.credential.sites], [true, ['보건복지인재원']]);
  await store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '자살예방교육', loginId: 'kim-elder', password: 'el#1' } }, current);
  const stored = db.prepare('SELECT payload FROM staff_training_credentials').get().payload;
  assert.doesNotMatch(stored, /kim01|pw!234|kim-elder/);
  assert.deepEqual(decryptCredential(stored, env).accounts.map(a => a.loginId), ['kim01', 'kim-elder']);
  const year = await store.staffTrainingYear('2026');
  assert.deepEqual(year.workers[0].credential.sites, ['보건복지인재원', '자살예방교육']);
  assert.deepEqual(year.credentialSites, ['보건복지인재원', '경기도지식', '자살예방교육']);
  assert.ok(!JSON.stringify(year).includes('kim01'), 'the list never carries the login');
  await assert.rejects(async () => store.staffTrainingCredential('profile:p-kim', 'bad', current), { status: 401 });
  await assert.rejects(async () => store.unlockStaffTrainingCredentials({ password: 'wrong' }, current), { status: 403 });
  const { token } = await store.unlockStaffTrainingCredentials({ password: 'open-sesame' }, current);
  let shown = await store.staffTrainingCredential('profile:p-kim', token, current);
  assert.deepEqual(shown.accounts.map(({ site, loginId, password }) => [site, loginId, password]), [['보건복지인재원', 'kim01', 'pw!234'], ['자살예방교육', 'kim-elder', 'el#1']]);
  await assert.rejects(async () => store.staffTrainingCredential('profile:p-kim', token, { me: { id: 'u2' } }), { status: 401 }, 'token is bound to the user');
  // Editing with a blank password keeps the stored one; removing one keeps the rest.
  await store.saveStaffTrainingCredential('profile:p-kim', { update: { id: shown.accounts[0].id, site: '보건복지인재원', loginId: 'kim02', password: '' } }, current);
  // Only the three sites, one account each.
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '다른 사이트', loginId: 'x', password: 'x' } }, current), { status: 400 });
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '자살예방교육', loginId: 'x', password: 'x' } }, current), { status: 409 });
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { update: { id: shown.accounts[0].id, site: '자살예방교육', loginId: 'kim02' } }, current), { status: 409 });
  await store.saveStaffTrainingCredential('profile:p-kim', { remove: shown.accounts[1].id }, current);
  shown = await store.staffTrainingCredential('profile:p-kim', token, current);
  assert.deepEqual(shown.accounts.map(({ loginId, password }) => [loginId, password]), [['kim02', 'pw!234']]);
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { remove: 'gone' }, current), { status: 409 });
  assert.deepEqual(db.prepare('SELECT kind FROM staff_training_credential_events ORDER BY created_at,rowid').all().map(r => r.kind), ['add', 'add', 'unlock_failed', 'unlock', 'reveal', 'update', 'remove', 'reveal']);
  for (let i = 0; i < 4; i++) await assert.rejects(async () => store.unlockStaffTrainingCredentials({ password: 'wrong' }, current), { status: 403 });
  await assert.rejects(async () => store.unlockStaffTrainingCredentials({ password: 'open-sesame' }, current), { status: 429 }, 'locked after 5 failures');
  await store.saveStaffTrainingCredential('profile:p-kim', { remove: shown.accounts[0].id }, current);
  assert.equal(db.prepare('SELECT count(*) AS n FROM staff_training_credentials').get().n, 0, 'removing the last account removes the row');
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '', loginId: '', password: 'x' } }, current), { status: 400 });
  await assert.rejects(async () => store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '경기도지식', loginId: 'a', password: '' } }, current), { status: 400 }, 'a new account needs a password');
});

test('bulk print returns the saved logins of the given caregivers and logs each one', async () => {
  const { db, store } = setup();
  await store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '보건복지인재원', loginId: 'kim01', password: 'pw1' } }, current);
  await store.saveStaffTrainingCredential('contract:c-lee', { add: { site: '경기도지식', loginId: 'lee01', password: 'pw2' } }, current);
  await assert.rejects(async () => store.staffTrainingCredentialsForPrint({ workerKeys: ['profile:p-kim'] }, 'bad', current), { status: 401 });
  const { token } = await store.unlockStaffTrainingCredentials({ password: 'open-sesame' }, current);
  await assert.rejects(async () => store.staffTrainingCredentialsForPrint({ workerKeys: ['nope'] }, token, current), { status: 400 });
  const { workers } = await store.staffTrainingCredentialsForPrint({ workerKeys: ['contract:c-lee', 'profile:p-kim', 'contract:c-park'] }, token, current);
  assert.deepEqual(workers.map(w => [w.workerKey, w.accounts.map(a => [a.site, a.loginId, a.password])]), [['contract:c-lee', [['경기도지식', 'lee01', 'pw2']]], ['profile:p-kim', [['보건복지인재원', 'kim01', 'pw1']]]], 'in the asked order, skipping caregivers without a login');
  assert.deepEqual(db.prepare("SELECT worker_key FROM staff_training_credential_events WHERE kind='print' ORDER BY rowid").all().map(r => r.worker_key), ['contract:c-lee', 'profile:p-kim']);
});

test('a login saved in the single-account format is read as one account', async () => {
  const { db, store } = setup();
  db.prepare('INSERT INTO staff_training_credentials(worker_key,site,payload,updated_by,updated_at) VALUES(?,?,?,?,?)').run('profile:p-kim', '옛 사이트', encryptCredential({ loginId: 'old', password: 'old-pw' }, env), 'u1', '2026-01-01T00:00:00.000Z');
  assert.deepEqual((await store.staffTrainingYear('2026')).workers[0].credential.sites, ['옛 사이트']);
  const { token } = await store.unlockStaffTrainingCredentials({ password: 'open-sesame' }, current);
  assert.deepEqual((await store.staffTrainingCredential('profile:p-kim', token, current)).accounts, [{ id: 'legacy', site: '옛 사이트', loginId: 'old', password: 'old-pw' }]);
  await store.saveStaffTrainingCredential('profile:p-kim', { add: { site: '경기도지식', loginId: 'new', password: 'n' } }, current);
  assert.deepEqual((await store.staffTrainingCredential('profile:p-kim', token, current)).accounts.map(a => a.loginId), ['old', 'new']);
  // The old site name may stay while editing, or move to one of the three sites.
  await store.saveStaffTrainingCredential('profile:p-kim', { update: { id: 'legacy', site: '옛 사이트', loginId: 'old2' } }, current);
  const [old] = (await store.staffTrainingCredential('profile:p-kim', token, current)).accounts;
  await store.saveStaffTrainingCredential('profile:p-kim', { update: { id: old.id, site: '보건복지인재원', loginId: 'old2' } }, current);
  assert.deepEqual((await store.staffTrainingYear('2026')).workers[0].credential.sites, ['보건복지인재원', '경기도지식']);
});

test('unlock tokens expire and credentials need the configured key', () => {
  const now = Date.now(), { token } = issueUnlockToken('u1', env, now);
  assert.equal(verifyUnlockToken(token, 'u1', env, now + UNLOCK_TTL_MS - 1), true);
  assert.equal(verifyUnlockToken(token, 'u1', env, now + UNLOCK_TTL_MS + 1), false);
  assert.equal(verifyUnlockToken(token.replace(/.$/, c => c === 'A' ? 'B' : 'A'), 'u1', env, now), false);
  assert.throws(() => encryptCredential({ a: 1 }, {}), { status: 503 });
  assert.throws(() => decryptCredential(encryptCredential({ a: 1 }, env), { TRAINING_CREDENTIAL_KEY: randomBytes(32).toString('base64') }), { status: 500 });
});
