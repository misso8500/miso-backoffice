import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkStore } from '../server/work-task-stores.mjs';
import { handleWorkTasks } from '../server/work-tasks.mjs';
import { portalLabel, portalNoticeItems } from '../server/inbox-portal.mjs';
import { portalBookmarklet, readPortalHash } from '../shared/portal-bookmarklet.mjs';

const NOW = new Date('2026-12-17T03:00:00.000Z');
const rows = [
  { category: '일반', title: '2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내', postedAt: '2026-12-17' },
  { category: 'RFID', title: '(12/7) 스마트장기요양 앱 오류 지정일 안내', postedAt: '2026-12-07' },
  { category: '청구심사', title: '2027년도 장기요양 수가인상률 및 급여비용 등 안내', postedAt: '2026-12-09' },
  { category: '일반', title: '2027년도 장기요양 수가인상률 및 급여비용 등 안내', postedAt: '2026-12-09' },
  { category: '청구심사', title: '태그 전송 내역을 수정할 수 있나요?', postedAt: '2024-11-12' },
  { category: '일반', title: '', postedAt: '2026-12-10' },
  { category: '일반', title: '날짜가 이상한 글', postedAt: '2026-02-31' },
];

test('portal rows become inbox notices: recent only, one per title and date, error-day label', () => {
  const items = portalNoticeItems(rows, NOW);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(item => item.label), ['기관 안내', '오류지정일', '기관 안내']);
  assert.equal(items[1].sourceKey, 'portal:2026-12-07:(12/7) 스마트장기요양 앱 오류 지정일 안내');
  assert.equal(items[1].sender, '장기요양정보시스템');
  assert.equal(items[1].kind, 'notice');
  assert.equal(items[1].linkUrl, null);
  assert.equal(items[1].receivedAt, '2026-12-06T15:00:00.000Z');
  assert.match(items[1].bodyText, /^구분: RFID\n/);
  assert.equal(portalLabel('★[긴급]노인장기요양포털시스템 일시 중단 안내'), '오류지정일');
  assert.throws(() => portalNoticeItems('x'), /공지 목록/);
  assert.throws(() => portalNoticeItems(Array.from({ length: 201 }, () => rows[0])), /200건/);
});

test('POST /api/work/inbox/portal saves once and needs login', async t => {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const prev = process.env.AUTH_ALLOWED_EMAILS;
  process.env.AUTH_ALLOWED_EMAILS = 'a@example.com';
  t.after(() => { if (prev === undefined) delete process.env.AUTH_ALLOWED_EMAILS; else process.env.AUTH_ALLOWED_EMAILS = prev; });
  const store = createSqliteWorkStore(db, () => true);
  const user = { id: 'google-a', email: 'a@example.com', name: '센터장' };
  const send = async (who, body) => {
    const r = { status: 0, body: null };
    const request = { method: 'POST', url: '/api/work/inbox/portal', headers: {}, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); } };
    await handleWorkTasks(request, r, (res, status, payload) => { res.status = status; res.body = payload; }, store, who);
    return r;
  };
  const recent = rows.slice(0, 2);
  assert.equal((await send(null, { items: recent })).status, 401);
  const first = await send(user, { items: recent });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { received: 2, kept: 2, saved: 2, needDetail: [], unnumbered: 2 });
  assert.deepEqual((await send(user, { items: recent })).body, { received: 2, kept: 2, saved: 0, needDetail: [], unnumbered: 2 });
  const list = await store.inboxList({ status: 'unreviewed' });
  assert.deepEqual(list.map(item => item.label).sort(), ['기관 안내', '오류지정일']);
});

// A stand-in for the Nexacro screen: one visible notice grid, one hidden tab, one menu tree without dates.
function fakePortal({ withNexacro }) {
  const cell = text => ({ innerText: text });
  const row = texts => ({ querySelectorAll: () => texts.map(cell) });
  const band = (id, visible, rowTexts) => ({ id, getClientRects: () => visible ? [{}] : [], querySelectorAll: () => rowTexts.map(row) });
  const notices = [['일반', '2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내', '2026-12-17 목'], ['RFID', '(12/7) 스마트장기요양 앱 오류 지정일 안내', '2026-12-07 월']];
  const bodies = [
    band('mainframe.Left.grd_leftMenu.body', true, [['요양자원'], ['공지사항']]),
    band('mainframe.Main.tabpage2.grd_Main.body', true, withNexacro ? [notices[0]] : notices),
    band('mainframe.Main.tabpage3.grd_Main.body', false, [['RFID', '자료실 글 제목입니다', '2026-09-17 목']]),
  ];
  const opened = [], alerts = [];
  const grid = { _binddataset: { getRowCount: () => notices.length }, getCellCount: () => 3, getCellText: (r, c) => notices[r][c] };
  const window = { open: url => { opened.push(url); return {}; }, addEventListener: () => {}, removeEventListener: () => {},
    nexacro: withNexacro ? { getApplication: () => ({ mainframe: { Main: { tabpage2: { grd_Main: grid } } } }) } : undefined };
  const context = vm.createContext({ window, document: { querySelectorAll: () => bodies }, alert: message => alerts.push(message) });
  return { context, opened, alerts };
}

for (const withNexacro of [true, false]) {
  test(`bookmark sends the visible notice list (${withNexacro ? 'Nexacro dataset' : 'drawn rows'})`, () => {
    const { context, opened, alerts } = fakePortal({ withNexacro });
    const code = decodeURIComponent(portalBookmarklet('https://miso.example/').slice('javascript:'.length));
    vm.runInContext(code, context);
    assert.deepEqual(alerts, []);
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/miso\.example\/\?view=inbox#portal=/);
    const sent = readPortalHash(opened[0].slice(opened[0].indexOf('#')));
    assert.deepEqual(sent, [
      { category: '일반', title: '2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내', postedAt: '2026-12-17' },
      { category: 'RFID', title: '(12/7) 스마트장기요양 앱 오류 지정일 안내', postedAt: '2026-12-07' }].map(row => ({ ...row, blbdId: '', artiNo: '' })));
  });
}

test('bookmark says so when no notice list is on screen', () => {
  const { context, opened, alerts } = fakePortal({ withNexacro: false });
  context.document = { querySelectorAll: () => [] };
  vm.runInContext(decodeURIComponent(portalBookmarklet('https://miso.example').slice(11)), context);
  assert.equal(opened.length, 0);
  assert.match(alerts[0], /공지 목록을 찾지 못했습니다/);
  assert.equal(readPortalHash('#other'), null);
  assert.equal(readPortalHash('#portal=%7Bbroken'), null);
});

test('posts with board numbers ask for their body once; body and files fill the item', async t => {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);
    CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
  t.after(() => db.close());
  const prev = process.env.AUTH_ALLOWED_EMAILS;
  process.env.AUTH_ALLOWED_EMAILS = 'a@example.com';
  t.after(() => { if (prev === undefined) delete process.env.AUTH_ALLOWED_EMAILS; else process.env.AUTH_ALLOWED_EMAILS = prev; });
  const store = createSqliteWorkStore(db, () => true);
  const user = { id: 'google-a', email: 'a@example.com', name: '센터장' };
  const call = async (url, payload, raw) => {
    const r = { status: 0, body: null };
    const request = { method: 'POST', url, headers: {}, async *[Symbol.asyncIterator]() { yield raw ?? Buffer.from(JSON.stringify(payload)); } };
    await handleWorkTasks(request, r, (res, status, body) => { res.status = status; res.body = body; }, store, user);
    return r;
  };
  const numbered = [{ ...rows[0], blbdId: '1000', artiNo: '975' }, { ...rows[1], blbdId: '1000', artiNo: '' }];
  const key = 'portal:2026-12-17:2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내';
  const first = await call('/api/work/inbox/portal', { items: numbered });
  assert.deepEqual(first.body.needDetail, [{ sourceKey: key, blbdId: '1000', artiNo: '975' }]);

  const pdf = Buffer.from('%PDF-1.6 test');
  const url = `/api/work/inbox/portal/attachment?${new URLSearchParams({ item: key, name: '../추진 계획.pdf' })}`;
  assert.equal((await call(url, null, pdf)).body.added, true);
  assert.equal((await call(url, null, pdf)).body.added, false);
  const filled = await call('/api/work/inbox/portal/detail', { sourceKey: key, body: '○ (평가기간) 2027.2.1.~12.31.\r\n○ 대상기관', skipped: [{ filename: '큰 파일.hwp', size: 9000000 }] });
  assert.equal(filled.status, 200);

  const saved = await store.inboxItem(filled.body.id);
  assert.equal(saved.bodyText, '구분: 일반\n○ (평가기간) 2027.2.1.~12.31.\n○ 대상기관');
  assert.deepEqual(saved.attachments.map(file => [file.filename, file.mimeType, file.hasContent, Boolean(file.skippedReason)]),
    [['추진 계획.pdf', 'application/pdf', true, false], ['큰 파일.hwp', 'application/x-hwp', false, true]]);
  assert.deepEqual((await call('/api/work/inbox/portal', { items: numbered })).body.needDetail, []);
  assert.equal((await call('/api/work/inbox/portal/detail', { sourceKey: 'mail:1', body: 'x' })).status, 400);
});

test('bookmark fetches each asked post through the portal and hands body and files to the inbox window', () => {
  const listeners = [], posted = [], calls = [];
  function Dataset(name) { this.name = name; this.cols = []; this.rows = []; }
  Dataset.prototype = { getColCount() { return this.cols.length; }, addColumn(c) { this.cols.push(c); }, clearData() { this.rows = []; }, clear() { this.cols = []; this.rows = []; },
    addRow() { this.rows.push({}); return this.rows.length - 1; }, setColumn(r, c, v) { this.rows[r][c] = v; }, getColumn(r, c) { return this.rows[r]?.[c]; }, getRowCount() { return this.rows.length; } };
  const form = { addChild(name, obj) { this[name] = obj; },
    transaction(id, url, inDs, outDs, args, callback) {
      calls.push({ url, inDs, outDs, cond: { ...this.miso_cond.rows[0] } });
      this.miso_desc.rows = [{ REG_CONTN: '○ (평가기간) 2027.2.1.~12.31.' }];
      this.miso_files.rows = [{ ATMT_FILE_NM: '추진 계획.pdf', ATMT_FILE_SIZE: '9', ATMT_FILE: 'JVBERi0xLjY=' }];
      this[callback](id, 0, '');
    } };
  // ds_mainNoti as the portal has it; getColumnInfo is missing there, so the bookmark must not need it
  const noti = { BLBD_PTTN_CD: '00', ARTI_NO: '975', BLBD_PTTN_CD_NM: '일반', ARTI_TITL: '2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내', BLBD_ID: '1000', WRT_DT: '20261217' };
  const listDs = { name: 'ds_mainNoti', getRowCount: () => 1, getColCount: () => Object.keys(noti).length, getColID: i => Object.keys(noti)[i], getColumn: (r, name) => noti[name] };
  const grid = { _binddataset: listDs, parent: form, getCellCount: () => 3, getCellText: () => { throw new Error('cells are not read when the dataset has the columns'); } };
  const inbox = { postMessage: (message, origin) => posted.push({ message, origin }) };
  let sentList;
  const window = { open: url => { sentList = readPortalHash(url.slice(url.indexOf('#'))); return inbox; }, addEventListener: (type, fn) => listeners.push(fn), removeEventListener: () => {},
    nexacro: { NormalDataset: Dataset, getApplication: () => ({ gds_userInfo: null, mainframe: { Main: { grd_Main: grid } } }) } };
  const band = { id: 'mainframe.Main.grd_Main.body', getClientRects: () => [{}], querySelectorAll: () => [] };
  const context = vm.createContext({ window, document: { querySelectorAll: () => [band] }, alert: message => { throw new Error(message); }, setTimeout: () => 0, clearTimeout: () => {} });
  vm.runInContext(decodeURIComponent(portalBookmarklet('https://miso.example').slice(11)), context);

  assert.deepEqual(sentList, [{ category: '일반', title: '2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내', postedAt: '2026-12-17', blbdId: '1000', artiNo: '975' }]);
  const key = 'portal:2026-12-17:2027년 재가급여 정기평가 계획 및 평가매뉴얼 안내';
  // a message from another site is ignored
  listeners[0]({ origin: 'https://evil.example', source: inbox, data: { type: 'miso-portal-need', items: [{ sourceKey: key, blbdId: '1000', artiNo: '975' }] } });
  assert.equal(calls.length, 0);
  listeners[0]({ origin: 'https://miso.example', source: inbox, data: { type: 'miso-portal-need', items: [{ sourceKey: key, blbdId: '1000', artiNo: '975' }] } });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^svcUrl::\/t\/z\/701\/selectBillboardDtl\.do\?_SCRN_ID=nptz701p02$/);
  assert.equal(calls[0].inDs, 'gds_userInfo=gds_userInfo ds_cond=miso_cond');
  assert.equal(calls[0].outDs, 'miso_desc=ds_BillboardDesc miso_files=ds_fileInfoList');
  assert.deepEqual(calls[0].cond, { BLBD_ID: '1000', ARTI_NO: '975' });
  assert.deepEqual(JSON.parse(JSON.stringify(posted.map(p => p.message))), [
    { sourceKey: key, body: '○ (평가기간) 2027.2.1.~12.31.', files: [{ name: '추진 계획.pdf', size: 9, data: 'JVBERi0xLjY=' }], type: 'miso-portal-detail' },
    { type: 'miso-portal-done' }]);
  assert.ok(posted.every(p => p.origin === 'https://miso.example'));
});
