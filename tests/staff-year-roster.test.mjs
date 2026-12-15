import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStaffYearRosterStore, monthsTouched, rosterOf, yearJob } from '../server/staff-year-roster.mjs';
import { paperMarkup, periodText } from '../src/lib/staff-year-roster.ts';

const profile = (id, payload, anchor = null) => ({ id, anchor_contract_id: anchor, payload: JSON.stringify({ name: id, birth: '1970-01-01', job: '요양보호사', status: '재직', ...payload }) });
const contract = (id, start, end = null, extra = {}) => ({ id, worker_name: id, worker_birth_date: '1965-05-05', job_title: '요양보호사', contract_start_date: start, contract_end_date: end, resident_registration_number: '', ...extra });
const names = result => result.rows.map(row => row.name);

test('anyone whose period overlaps the year by a day is listed; boundaries included', () => {
  const result = rosterOf(2025, { contracts: [], matches: [], profiles: [
    profile('입사12월31일', { start: '2025-12-31' }),
    profile('퇴사1월1일', { start: '2020-03-01', end: '2025-01-01', status: '퇴사' }),
    profile('전년말퇴사', { start: '2020-03-01', end: '2024-12-31', status: '퇴사' }),
    profile('다음해입사', { start: '2026-01-02', status: '입사 예정' }),
    profile('계속재직', { start: '2019-06-10' }),
    profile('휴직자', { start: '2022-02-01', status: '휴직' }),
  ] });
  assert.deepEqual(names(result).sort(), ['계속재직', '입사12월31일', '퇴사1월1일', '휴직자'].sort());
  const byName = Object.fromEntries(result.rows.map(row => [row.name, row]));
  assert.deepEqual([byName['계속재직'].periodStart, byName['계속재직'].periodEnd, byName['계속재직'].months], ['2025-01-01', '2025-12-31', 12]);
  assert.deepEqual([byName['퇴사1월1일'].periodEnd, byName['퇴사1월1일'].months], ['2025-01-01', 1]);
  assert.deepEqual(byName['입사12월31일'].notes, ['2025년 입사']);
  assert.deepEqual(byName['퇴사1월1일'].notes, ['2025년 퇴사']);
  assert.deepEqual(byName['휴직자'].notes, ['휴직']);
  assert.equal(result.needsReview.length, 0);
});

test('a profile without 입사일 falls back to its contracts; directory dates win when present', () => {
  const contracts = [contract('c-a', '2023-04-01', '2024-03-31'), contract('c-b', '2021-01-01', '2021-12-31')];
  const result = rosterOf(2025, { matches: [], contracts: [...contracts, contract('c-c', '2025-05-01', null)], profiles: [
    profile('명부날짜', { start: '2025-02-01' }, 'c-a'),
    profile('계약날짜', { start: '' }, 'c-c'),
  ] });
  const byName = Object.fromEntries(result.rows.map(row => [row.name, row]));
  assert.equal(byName['명부날짜'].start, '2025-02-01', 'profile date beats the older contract');
  assert.equal(byName['명부날짜'].dateSource, 'directory');
  assert.deepEqual([byName['계약날짜'].start, byName['계약날짜'].end, byName['계약날짜'].notes], ['2025-05-01', '', ['2025년 입사', '계약 기준']]);
  assert.ok(!names(result).includes('c-b'), 'a contract-only worker who left in 2021 is not listed');
});

test('contracts of one person (same resident number) are one row: earliest start, open end wins', () => {
  const rrn = { resident_registration_number: '700101-1234567' };
  const result = rosterOf(2025, { profiles: [], matches: [], contracts: [
    contract('c-1', '2023-01-01', '2024-12-31', rrn), contract('c-2', '2025-01-01', null, rrn),
  ] });
  assert.equal(result.rows.length, 1);
  assert.deepEqual([result.rows[0].start, result.rows[0].end, result.rows[0].key], ['2023-01-01', '', 'contract:c-2']);
});

test('people whose dates cannot decide membership go to needsReview, not the roster', () => {
  const result = rosterOf(2025, {
    contracts: [contract('c-draft', '', null), contract('c-quiet', '', null), contract('c-gone', '2020-01-01', '2023-06-30'), contract('c-future', '2026-03-01', null)],
    profiles: [profile('입사일없음', { start: '' }), profile('퇴사일없음', { start: '2021-01-01', status: '퇴사' }), profile('퇴사자입사일없음', { start: '', status: '퇴사' })],
    matches: [{ payload: JSON.stringify([{ workerId: 'c-draft' }, { workerId: 'c-gone' }, { workerId: 'c-future' }]) }],
  });
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.needsReview.map(item => [item.name, item.reason.split(' ')[0]]).sort(), [
    ['c-draft', '입사일이'], ['c-future', '2025년'], ['c-gone', '2025년'], ['입사일없음', '입사일이'], ['퇴사일없음', '재직'],
  ].sort());
  assert.ok(!result.needsReview.some(item => item.name === 'c-quiet' || item.name === '퇴사자입사일없음'), 'blank dates of someone with no sign of working this year are not flagged');
});

test('fixed order: 시설장, 사회복지사, 사무원, 요양보호사, other jobs; 입사일 order within a job', () => {
  const p = (id, job, start) => profile(id, { job, start });
  const result = rosterOf(2025, { contracts: [], matches: [], profiles: [
    p('사무원A', '사무원', '2010-01-01'), p('요양늦게', '요양보호사', '2024-01-01'), p('요양먼저', '요양보호사', '2015-01-01'),
    p('복지사', '사회복지사', '2023-01-01'), p('시설장', '시설장', '2025-03-01'), p('센터장', ' 센터장 ', '2024-01-01'),
    p('조리원', '조리원', '2009-01-01'), p('직종없음', '', '2001-01-01'), p('관리책임자', '사회복지사(관리책임자)', '2022-01-01'),
  ] });
  assert.deepEqual(names(result), ['센터장', '시설장', '관리책임자', '복지사', '사무원A', '요양먼저', '요양늦게', '조리원', '직종없음']);
});

test('황영상: 2024-10 사무원 입사, 2026-01 사회복지사 발령 — each year shows the job held that year', () => {
  const profiles = [profile('황영상', { job: '사회복지사', start: '2024-10-28' }), profile('복지사', { job: '사회복지사', start: '2020-01-01' })];
  const roleHistories = [{ name: '황 영상', roles: [{ from: '2024-10-28', title: '사무원' }, { from: '2026-01-01', title: '사회복지사' }] }];
  const row = year => rosterOf(year, { contracts: [], matches: [], profiles, roleHistories }).rows.find(item => item.name === '황영상');
  assert.deepEqual([row(2024).job, row(2024).notes], ['사무원', ['2024년 입사']]);
  assert.deepEqual([row(2025).job, row(2025).notes], ['사무원', []]);
  assert.deepEqual([row(2026).job, row(2026).notes], ['사회복지사', []], 'promoted on 1 January: the whole year is 사회복지사');
  assert.deepEqual(rosterOf(2025, { contracts: [], matches: [], profiles, roleHistories }).rows.map(item => item.name), ['복지사', '황영상'], '2025: sorted as 사무원, after 사회복지사');
});

test('a change inside the year: year-end job on one row, the change in 비고', () => {
  assert.deepEqual(yearJob([{ from: '2023-02-01', title: '사무원' }, { from: '2025-07-01', title: '사회복지사' }], '2025-01-01', '2025-12-31', '사회복지사'),
    { job: '사회복지사', changes: ['07.01 사무원→사회복지사'] });
  assert.deepEqual(yearJob([{ from: '2023-02-01', title: '사무원' }, { from: '2025-07-01', title: '사회복지사' }], '2025-01-01', '2025-05-31', '사회복지사'),
    { job: '사무원', changes: [] }, 'left before the promotion');
  assert.deepEqual(yearJob([{ from: '2027-01-01', title: '사무원' }], '2025-01-01', '2025-12-31', '요양보호사'), { job: '요양보호사', changes: [] }, 'no 발령 yet: directory job');
});

test('a name two people share is not linked; the person stays on the roster and is flagged', () => {
  const result = rosterOf(2025, { contracts: [], matches: [], roleHistories: [{ name: '김하나', roles: [{ from: '2020-01-01', title: '사무원' }] }], profiles: [
    profile('a', { name: '김하나', job: '사회복지사', start: '2020-01-01' }), profile('b', { name: '김하나', job: '요양보호사', start: '2021-01-01' }),
  ] });
  assert.deepEqual(result.rows.map(row => row.job), ['사회복지사', '요양보호사']);
  assert.equal(result.needsReview.length, 2);
  assert.ok(result.needsReview.every(item => item.inRoster && /같은 이름/.test(item.reason)));
});

test('months touched and the period text', () => {
  assert.equal(monthsTouched('2025-03-31', '2025-04-01'), 2);
  assert.equal(periodText({ periodStart: '2025-01-01', periodEnd: '2025-12-31' }), '01.01~12.31');
});

test('the store reads all three sources and the institution details from 본인부담금', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,contract_start_date TEXT,contract_end_date TEXT,resident_registration_number TEXT);
    CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);
    CREATE TABLE recipient_service_workers(month TEXT,recipient_id TEXT,payload TEXT);
    CREATE TABLE copay_months(month TEXT PRIMARY KEY,payload TEXT);
    CREATE TABLE staff_record_profiles(owner_id TEXT PRIMARY KEY,staff_id TEXT,payload TEXT,version INTEGER);
    INSERT INTO employment_contracts VALUES('c-1','김요양','1966-03-01','요양보호사','2024-02-01',NULL,'');
    INSERT INTO staff_directory_profiles VALUES('p-1','c-1','{"name":"김요양","birth":"1966-03-01","job":"요양보호사","start":"2024-02-01","end":"","status":"재직"}');
    INSERT INTO staff_record_profiles VALUES('records:s1','s1','{"name":"김요양","employment":{"roles":[{"from":"2024-02-01","title":"사무원"}]}}',1),('records:s2','s2','{"name":"기록만"}',1);
    INSERT INTO copay_months VALUES('2025-11','{"meta":{"provider":"미소 노인재가복지센터","address":"서울","representative":"홍길동"}}'),('2025-12','{"meta":{"provider":""}}');`);
  const transaction = fn => fn(async (sql, values = []) => {
    const params = [];
    return { rows: db.prepare(sql.replace(/\$(\d+)/g, (_, n) => { params.push(values[Number(n) - 1]); return '?'; })).all(...params) };
  });
  const store = createStaffYearRosterStore(transaction);
  const result = await store.staffYearRoster('2025');
  assert.deepEqual(result.institution, { name: '미소 노인재가복지센터', address: '서울', representative: '홍길동' });
  assert.deepEqual(names(result), ['김요양']);
  assert.equal(result.rows[0].job, '사무원', '상근 근로자 직함 이력 is read');
  assert.ok(!('resident_registration_number' in result.rows[0]));
  await assert.rejects(() => store.staffYearRoster('99'), /연도/);

  const markup = paperMarkup(result, result.rows, '2026-01-05', '');
  assert.match(markup, /2025년도 근무자 명단/);
  assert.match(markup, /위와 같이 2025년도 근무자 명단을 제출합니다/);
  assert.match(markup, /미소 노인재가복지센터장 홍길동/);
  assert.match(markup, /2026년 1월 5일/);
  assert.match(markup, /재직 중/);
});

test('rows carry status and jobLabel', () => {
  const result = rosterOf(2026, { contracts: [], matches: [], profiles: [
    profile('중간입퇴사', { job: '사무원', start: '2026-03-02', end: '2026-08-31', status: '퇴사' }),
    profile('계속요양', { job: '요양보호사', start: '2020-01-01' }),
  ] });
  const byName = Object.fromEntries(result.rows.map(row => [row.name, row]));
  assert.equal(byName['중간입퇴사'].status, '입사');
  assert.equal(byName['중간입퇴사'].jobLabel, '사무원');
  assert.equal(byName['계속요양'].status, '재직중');
  assert.equal(byName['계속요양'].jobLabel, '요양보호사 1급');
  assert.equal(byName['계속요양'].job, '요양보호사', 'job itself is kept');
});

// ── 서류 확인 표 인쇄·엑셀 (pseudonymous) ──
const docCell = (ok, label) => ({ ok, label, files: [], unassigned: 0 });
const docRow = (key, name, job, status) => ({ key, profileId: key, name, birthDate: '1970-01-01', job, jobLabel: job === '요양보호사' ? '요양보호사 1급' : job,
  start: '2020-01-01', end: '', periodStart: '2026-01-01', periodEnd: '2026-12-31', months: 12, notes: [], dateSource: 'directory', status });
const docData = { year: 2026, institution: { name: '가명 재가센터', address: '가명시', representative: '가대표' }, needsReview: [],
  rows: [docRow('p-1', '가명일', '요양보호사', '재직중'), docRow('p-2', '가명이', '사회복지사', '입사'), docRow('p-3', '가명삼', '요양보호사', '재직중')] };
const docDocs = { year: 2026, checkedAt: '2026-12-15T01:05:00.000Z', people: {
  'p-1': { status: 'ok', folderUrl: 'https://drive.google.com/drive/folders/f-1', yearFolderUrl: null, unclassified: 0,
    certificate: docCell(true, '✓'), health: docCell(true, '✓'), criminal: docCell(true, '✓'), contract: docCell(true, '✓') },
  'p-2': { status: 'ok', folderUrl: 'https://drive.google.com/drive/folders/f-2', yearFolderUrl: null, unclassified: 0,
    certificate: docCell(false, '없음'), health: docCell(false, '없음 · 연도 미지정 2개'), criminal: docCell(false, '노인학대 없음'), contract: docCell(false, '1/3') },
  'p-3': { status: 'no-folder' },
} };

test('documents paper lists columns, marks and summary', async () => {
  const { documentsPaperMarkup } = await import('../src/lib/staff-year-roster.ts');
  const markup = documentsPaperMarkup(docData, docDocs, docData.rows, '2026-12-15');
  assert.match(markup, /2026년 근무자 서류 확인/);
  for (const column of ['연번', '성명', '직종', '재직여부', '자격증', '건강검진', '범죄조회', '근로계약서']) assert.match(markup, new RegExp(`<th[^>]*>${column}</th>`));
  assert.match(markup, /✓/);
  assert.match(markup, />1\/3</);
  assert.match(markup, /노인학대 없음/);
  assert.match(markup, /<td colspan="4"[^>]*>폴더 없음<\/td>/);
  assert.match(markup, /가명 재가센터/);
  assert.match(markup, /출력일 2026-12-15 · 서류 확인 시각 2026-12-15 10:05/);
  assert.match(markup, /재직중 2 · 입사 1 · 서류 완비 1\/3 · 폴더 없음 1</);
  assert.doesNotMatch(markup, /읽기 실패 \d/, '읽기 실패 count only when some failed');
  assert.match(markup, /요양보호사 1급/);
  assert.doesNotMatch(markup, /확인 중/);
  assert.doesNotMatch(markup, /1970|\d{6}-\d{7}/, 'no 생년월일 or 주민번호');
});

test('documents workbook name and rows', async () => {
  const { documentsWorkbook } = await import('../src/lib/staff-year-roster.ts');
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  await book.xlsx.load(await documentsWorkbook(docData, docDocs, docData.rows, '2026-12-15'));
  const sheet = book.getWorksheet('서류 확인');
  assert.ok(sheet);
  assert.deepEqual(sheet.getRow(1).values.slice(1), ['연번', '성명', '직종', '재직여부', '자격증', '건강검진', '범죄조회', '근로계약서']);
  assert.equal(sheet.rowCount, 1 + docData.rows.length + 1, 'header, one row per person, summary');
  assert.deepEqual(sheet.getRow(2).values.slice(1), [1, '가명일', '요양보호사 1급', '재직중', '✓', '✓', '✓', '✓']);
  assert.deepEqual(sheet.getRow(3).values.slice(5), ['없음', '없음 · 연도 미지정 2개', '노인학대 없음', '1/3']);
  assert.equal(sheet.getCell('E4').value, '폴더 없음');
  assert.match(String(sheet.getRow(5).values.slice(1).join(' ')), /재직중 2 · 입사 1 · 서류 완비 1\/3 · 폴더 없음 1 · 서류 확인 시각 2026-12-15 10:05 · 출력일 2026-12-15/);
});

test('documents output with a 직종 filter names the 직종; 읽기 실패 is counted', async () => {
  const { documentsPaperMarkup, documentsWorkbook, documentsTitle, documentsFileName } = await import('../src/lib/staff-year-roster.ts');
  assert.equal(documentsTitle(2026, ''), '2026년 근무자 서류 확인');
  assert.equal(documentsTitle(2026, '요양보호사'), '2026년 근무자 서류 확인 (요양보호사)');
  assert.equal(documentsFileName(2026, ''), '근무자서류확인_2026.xlsx');
  assert.equal(documentsFileName(2026, '요양보호사'), '근무자서류확인_2026_요양보호사.xlsx');
  const rows = docData.rows.filter(row => row.job === '요양보호사');
  const failed = { ...docDocs, people: { ...docDocs.people, 'p-1': { status: 'error' } } };
  const markup = documentsPaperMarkup(docData, failed, rows, '2026-12-15', '요양보호사');
  assert.match(markup, /<h1>2026년 근무자 서류 확인 \(요양보호사\)<\/h1>/);
  assert.match(markup, /서류 완비 0\/2 · 폴더 없음 1 · 읽기 실패 1</);
  const { default: { Workbook } } = await import('exceljs');
  const book = new Workbook();
  await book.xlsx.load(await documentsWorkbook(docData, failed, rows, '2026-12-15', '요양보호사'));
  const sheet = book.getWorksheet('서류 확인');
  assert.match(sheet.headerFooter.oddHeader, /2026년 근무자 서류 확인 \(요양보호사\)/);
  assert.match(sheet.headerFooter.oddFooter, /출력일 2026-12-15/);
  assert.match(String(sheet.getRow(4).values.slice(1).join(' ')), /폴더 없음 1 · 읽기 실패 1 · 서류 확인 시각 2026-12-15 10:05 · 출력일 2026-12-15/);
});

test('용지 방향: print css, excel page setup and blank form follow the chosen orientation', async () => {
  const { documentsPaperCss, documentsWorkbook, documentsBlankForm } = await import('../src/lib/staff-year-roster.ts');
  assert.match(documentsPaperCss(), /@page\{size:A4 landscape;/);
  assert.match(documentsPaperCss(undefined, 'portrait'), /@page\{size:A4 portrait;/);
  assert.doesNotMatch(documentsPaperCss(), /\.docs th,\.docs td\{padding:5px 3px/);
  assert.match(documentsPaperCss(undefined, 'portrait'), /\.docs th,\.docs td\{padding:5px 3px;font-size:10px\}/);
  const data = { year: 2026, institution: { name: '가명 센터', address: '', representative: '' }, rows: [], needsReview: [] };
  const docs = { year: 2026, checkedAt: '2026-12-15T07:00:00.000Z', people: {} };
  const { default: { Workbook } } = await import('exceljs');
  for (const orientation of ['landscape', 'portrait']) {
    const book = new Workbook();
    await book.xlsx.load(await documentsWorkbook(data, docs, [], '2026-12-15', '', orientation));
    assert.equal(book.getWorksheet('서류 확인').pageSetup.orientation, orientation);
  }
  assert.deepEqual(documentsBlankForm('landscape'), { href: '/templates/staff-year-documents-form.hwpx', download: '근무자_서류확인_빈서식.hwpx' });
  assert.deepEqual(documentsBlankForm('portrait'), { href: '/templates/staff-year-documents-form-portrait.hwpx', download: '근무자_서류확인_빈서식_세로.hwpx' });
});
