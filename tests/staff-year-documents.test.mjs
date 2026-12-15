import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStaffYearDocumentsStore } from '../server/staff-year-documents.mjs';
import { DriveError } from '../server/drive.mjs';

const RRN = '700101-1234567';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,contract_start_date TEXT,contract_end_date TEXT,resident_registration_number TEXT);
    CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);
    CREATE TABLE recipient_service_workers(month TEXT,recipient_id TEXT,payload TEXT);
    CREATE TABLE copay_months(month TEXT PRIMARY KEY,payload TEXT);
    CREATE TABLE staff_record_profiles(owner_id TEXT PRIMARY KEY,staff_id TEXT,payload TEXT,version INTEGER);
    INSERT INTO employment_contracts VALUES('c-1','가명가','1966-03-01','요양보호사','2024-02-01',NULL,'${RRN}');
    INSERT INTO employment_contracts VALUES('c-only','계약만','1970-01-01','요양보호사','2025-01-01',NULL,'800101-2345678');`);
  const insert = db.prepare('INSERT INTO staff_directory_profiles VALUES(?,?,?)');
  insert.run('p-1', 'c-1', JSON.stringify({ name: '가명가', job: '요양보호사', start: '2024-02-01', status: '재직' }));
  for (let i = 2; i <= 9; i++) insert.run(`p-${i}`, null, JSON.stringify({ name: `가명${i}`, job: '사회복지사', start: '2023-01-01', status: '재직' }));
  const transaction = fn => fn(async (sql, values = []) => {
    const params = [];
    return { rows: db.prepare(sql.replace(/\$(\d+)/g, (_, n) => { params.push(values[Number(n) - 1]); return '?'; })).all(...params) };
  });
  return transaction;
}

const file = (id, name, path, kind) => ({ id, name, path, mimeType: 'application/pdf', kind, size: '10' });
const complete = profileId => ({
  folderId: `folder-${profileId}`, folderName: profileId,
  folders: [{ id: `y2025-${profileId}`, name: '2025', path: '' }, { id: `y2026-${profileId}`, name: '2026년', path: '' }, { id: `deep-${profileId}`, name: '2026', path: '2026년/' }],
  files: [
    file('cert', '자격증.pdf', '', 'certificate'),
    file('h1', '건강.pdf', '2026년/', 'health'),
    file('cr1', '범죄.pdf', '2026년/', 'criminal'), file('cr2', '장애.pdf', '2026년/', 'disabilityAbuse'), file('cr3', '노인.pdf', '2026년/', 'elderAbuse'),
    file('k1', '계약1.pdf', '2026년/', 'contract'), file('k2', '계약2.pdf', '2026년/', 'contract'), file('k3', '계약3.pdf', '2026년/', 'contract'),
    file('old', '계약old.pdf', '2025/', 'contract'), file('x', '사진.pdf', '', ''),
  ],
});

test('people get cells from their year folder', async () => {
  const store = createStaffYearDocumentsStore(setup(), async id => complete(id));
  const result = await store.staffYearDocuments('2026', {});
  assert.equal(result.year, 2026);
  assert.match(result.checkedAt, /^\d{4}-\d{2}-\d{2}T/);
  const person = result.people['profile:p-1'];
  assert.equal(person.status, 'ok');
  assert.equal(person.folderUrl, 'https://drive.google.com/drive/folders/folder-p-1');
  assert.equal(person.yearFolderUrl, 'https://drive.google.com/drive/folders/y2026-p-1');
  for (const key of ['certificate', 'health', 'criminal', 'contract']) assert.equal(person[key].ok, true, key);
  assert.equal(person.unclassified, 1);
  assert.deepEqual(Object.keys(person.contract.files[0]).sort(), ['id', 'kind', 'mimeType', 'name', 'path']);
  const earlier = await store.staffYearDocuments('2025', {});
  assert.equal(earlier.people['profile:p-1'].yearFolderUrl, 'https://drive.google.com/drive/folders/y2025-p-1');
  assert.equal(earlier.people['profile:p-1'].contract.ok, false);
});

test('contract-only people are no-folder', async () => {
  const calls = [];
  const store = createStaffYearDocumentsStore(setup(), async id => {
    calls.push(id);
    if (id === 'p-2') return { folderName: '', files: [] };
    if (id === 'p-3') throw Object.assign(new Error('직원 기초정보를 찾을 수 없습니다.'), { status: 404 });
    return complete(id);
  });
  const result = await store.staffYearDocuments('2026', {});
  assert.deepEqual(result.people['contract:c-only'], { status: 'no-folder' });
  assert.deepEqual(result.people['profile:p-2'], { status: 'no-folder' });
  assert.deepEqual(result.people['profile:p-3'], { status: 'no-folder' });
  assert.ok(!calls.includes(null) && !calls.includes(undefined));
  assert.equal(calls.length, 9);
});

test('one failing folder does not break others', async () => {
  const store = createStaffYearDocumentsStore(setup(), async id => {
    if (id === 'p-4') throw new DriveError(422, '폴더가 너무 큽니다. 사람별 폴더를 연결해 주세요.');
    if (id === 'p-5') throw new Error('socket hang up');
    return complete(id);
  });
  const result = await store.staffYearDocuments('2026', {});
  assert.deepEqual(result.people['profile:p-4'], { status: 'error', message: '폴더가 너무 큽니다. 사람별 폴더를 연결해 주세요.' });
  assert.deepEqual(result.people['profile:p-5'], { status: 'error', message: '드라이브를 읽지 못했습니다.' });
  assert.equal(result.people['profile:p-1'].status, 'ok');
});

test('results are cached for 10 minutes and refresh rereads', async () => {
  let calls = 0, clock = Date.parse('2026-12-16T00:00:00Z');
  const store = createStaffYearDocumentsStore(setup(), async id => { calls++; return complete(id); }, { now: () => clock });
  const first = await store.staffYearDocuments('2026', {});
  assert.equal(calls, 9);
  await store.staffYearDocuments('2026', {});
  await store.staffYearDocuments('2025', {});
  assert.equal(calls, 9);
  clock += 601000;
  const later = await store.staffYearDocuments('2026', {});
  assert.equal(calls, 18);
  assert.notEqual(later.checkedAt, first.checkedAt);
  await store.staffYearDocuments('2026', { refresh: true });
  assert.equal(calls, 27);
  await assert.rejects(() => store.staffYearDocuments('99', {}), /연도/);
});

test('no more than 4 reads at once', async () => {
  let running = 0, max = 0;
  const store = createStaffYearDocumentsStore(setup(), async id => {
    running++; max = Math.max(max, running);
    await new Promise(resolve => setTimeout(resolve, 5));
    running--;
    return complete(id);
  });
  await store.staffYearDocuments('2026', {});
  assert.equal(max, 4);
});

test('concurrent requests share one Drive read per 직원', async () => {
  let calls = 0;
  const store = createStaffYearDocumentsStore(setup(), async id => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 5));
    return complete(id);
  });
  const [a, b, c] = await Promise.all([store.staffYearDocuments('2026', {}), store.staffYearDocuments('2025', {}), store.staffYearDocuments('2026', { refresh: true })]);
  assert.equal(calls, 9, 'one read per 직원 while a read is in flight');
  assert.equal(a.people['profile:p-1'].status, 'ok');
  assert.equal(b.year, 2025);
  assert.deepEqual(c.people, a.people);
  await store.staffYearDocuments('2026', { refresh: true });
  assert.equal(calls, 18, 'a later refresh reads again');
});

test('no sensitive fields', async () => {
  const store = createStaffYearDocumentsStore(setup(), async id => complete(id));
  const json = JSON.stringify(await store.staffYearDocuments('2026', {}));
  assert.ok(!json.includes(RRN) && !json.includes('1234567') && !json.includes('800101'));
});
