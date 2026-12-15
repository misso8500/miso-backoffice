import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest, sendDigest, createNaverSmtpTransport } from '../server/inbox-digest.mjs';

const today = '2026-12-14';
const app = 'https://miso.example.com';
const memo = (over = {}) => ({ id: 'm1', title: '서류 제출', dueDate: '2026-12-16', dueKind: 'deadline', assigneeId: 'staff-shin-suyeon', inboxItemId: null, ...over });
const data = (over = {}) => ({ failures: [], overdue: [], today: [], d3: [], d7: [], unreviewed: [], ...over });
const full = data({
  failures: [{ source: 'mail', lastFailureAt: '2026-12-13T19:00:00.000Z', lastSuccessAt: null, error: '접속 실패' }],
  overdue: [memo({ id: 'o', title: 'O제목', dueDate: '2026-12-10' })],
  today: [memo({ id: 't', title: 'T제목', dueDate: today, inboxItemId: 'item-9' })],
  d3: [memo({ id: 'a', title: 'A제목' })],
  d7: [memo({ id: 'b', title: 'B제목', dueDate: '2026-12-20', assigneeId: null })],
  unreviewed: [
    { id: 'u1', label: '금천구청', subject: 'U1제목', receivedAt: '2026-12-10T20:00:00.000Z' },
    { id: 'u2', label: '공단', subject: 'U2제목', receivedAt: '2026-12-13T01:00:00.000Z' }]
});

test('sections are ordered and subject is exact', () => {
  const { subject, text } = buildDigest(full, today, app);
  assert.equal(subject, '[미소] 미확인 2 · 마감 D-3 1 · 오늘 마감 1');
  const order = ['수집 실패 경고', '지난 마감', '오늘 마감', 'D-3 이내 마감', 'D-7 이내 마감', '미확인 받은 연락'].map(t => text.indexOf(t));
  assert.ok(order.every(i => i >= 0));
  assert.deepEqual([...order].sort((x, y) => x - y), order);
});

test('subject with zero today deadlines', () => {
  const d = data({ d3: [memo()], unreviewed: full.unreviewed });
  assert.equal(buildDigest(d, today, app).subject, '[미소] 미확인 2 · 마감 D-3 1 · 오늘 마감 0');
});

test('unreviewed lines show days in Seoul time, links and assignee names', () => {
  const { text } = buildDigest(full, today, app);
  assert.match(text, /U1제목 · 3일째 미확인/); // 12-10T20:00Z is 12-11 Seoul
  assert.match(text, /U2제목 · 1일째 미확인/);
  assert.ok(text.includes(`${app}/?view=inbox&item=u1`));
  assert.ok(text.includes(`${app}/?view=inbox&item=item-9`));
  assert.ok(text.includes(`${app}/?view=work`));
  assert.match(text, /A제목 · 마감 12\/16 \(D-2\) · 신수연/);
  assert.match(text, /B제목 .* · 담당자 미정/);
});

test('nothing to report returns null and sends nothing', async () => {
  assert.equal(buildDigest(data(), today, app), null);
  const sent = [], runs = [];
  const store = { digestData: async () => data(), recordInboxRun: async (...a) => runs.push(a) };
  assert.deepEqual(await sendDigest({ store, transport: { send: async m => sent.push(m) }, appUrl: app }), { sent: false });
  assert.equal(sent.length, 0);
  assert.deepEqual(runs, [['digest', { ok: true }]]);
});

test('user text is escaped in html', () => {
  const d = data({ unreviewed: [{ id: 'x', label: '<b>', subject: '<script>alert(1)</script>', receivedAt: '2026-12-14T00:00:00.000Z' }] });
  const { html } = buildDigest(d, today, app);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('sendDigest uses Seoul today and sends once', async () => {
  const sent = [], seen = [];
  const store = { digestData: async t => { seen.push(t); return full; }, recordInboxRun: async () => {} };
  const r = await sendDigest({ store, transport: { send: async m => sent.push(m) }, now: new Date('2026-12-13T19:50:00Z'), appUrl: app });
  assert.deepEqual(r, { sent: true });
  assert.deepEqual(seen, ['2026-12-14']);
  assert.equal(sent.length, 1);
});

test('send failure is recorded, not thrown', async () => {
  const runs = [];
  const store = { digestData: async () => full, recordInboxRun: async (...a) => runs.push(a) };
  const r = await sendDigest({ store, transport: { send: async () => { throw new Error('smtp down'); } }, appUrl: app });
  assert.deepEqual(r, { sent: false });
  assert.deepEqual(runs, [['digest', { ok: false, error: 'smtp down' }]]);
});

test('missing env is a recorded failure', async () => {
  const runs = [];
  const store = { digestData: async () => full, recordInboxRun: async (...a) => runs.push(a) };
  await sendDigest({ store, transport: createNaverSmtpTransport({}), appUrl: app });
  assert.equal(runs[0][1].ok, false);
  assert.match(runs[0][1].error, /설정되지 않았습니다/);
});

test('without appUrl the digest has no links and the run is recorded as a failure', async () => {
  const d = buildDigest(full, today, '');
  assert.ok(!d.text.includes('/?view='));
  assert.ok(!d.html.includes('href'));
  assert.match(d.text, /U1제목/);
  const sent = [], runs = [];
  const store = { digestData: async () => full, recordInboxRun: async (...a) => runs.push(a) };
  assert.deepEqual(await sendDigest({ store, transport: { send: async m => sent.push(m) }, appUrl: '' }), { sent: true });
  assert.equal(sent.length, 1);
  assert.deepEqual(runs, [['digest', { ok: false, error: '앱 주소(MISO_APP_URL)가 설정되지 않았습니다.' }]]);
});

test('with appUrl links are present and the run is ok; send error wins over missing url', async () => {
  const d = buildDigest(full, today, app);
  assert.ok(d.html.includes(`href="${app}/?view=inbox&amp;item=u1"`));
  const runs = [];
  const store = { digestData: async () => full, recordInboxRun: async (...a) => runs.push(a) };
  await sendDigest({ store, transport: { send: async () => {} }, appUrl: app });
  assert.deepEqual(runs, [['digest', { ok: true }]]);
  runs.length = 0;
  await sendDigest({ store, transport: { send: async () => { throw new Error('smtp down'); } }, appUrl: '' });
  assert.deepEqual(runs, [['digest', { ok: false, error: 'smtp down' }]]);
});

test('html sections carry a status color together with the label text', () => {
  const { html } = buildDigest(full, today, app);
  const colors = { '수집 실패 경고': '#c62828', '지난 마감': '#c62828', '오늘 마감': '#c62828', 'D-3 이내 마감': '#e65100', 'D-7 이내 마감': '#f9a825', '미확인 받은 연락': '#616161' };
  for (const [label, color] of Object.entries(colors)) {
    const heading = html.match(new RegExp(`<h3[^>]*>[^]*?${label}[^]*?</h3>`))?.[0];
    assert.ok(heading, `${label} heading`);
    assert.ok(heading.includes(color), `${label} color`);
  }
});

test('auto-dismissed count is one last line, only when the digest is sent anyway; the subject keeps its form', async () => {
  const line = '어제 자동 정리 3건 — 고시 확인 화면의 정리됨 탭에서 볼 수 있습니다.';
  const withCount = buildDigest({ ...full, autoDismissed: 3 }, today, app);
  assert.ok(withCount.text.trimEnd().endsWith(line), withCount.text);
  assert.ok(withCount.html.includes(line));
  assert.ok(withCount.html.lastIndexOf(line) > withCount.html.lastIndexOf('U2제목'), 'at the bottom of the html too');
  assert.equal(withCount.subject, buildDigest(full, today, app).subject);
  assert.ok(!buildDigest({ ...full, autoDismissed: 0 }, today, app).text.includes('자동 정리'));
  assert.ok(!buildDigest(full, today, app).text.includes('자동 정리'));
  // the line alone is not a reason to send
  assert.equal(buildDigest(data({ autoDismissed: 5 }), today, app), null);
  const sent = [];
  const store = { digestData: async () => data({ autoDismissed: 5 }), recordInboxRun: async () => {} };
  assert.deepEqual(await sendDigest({ store, transport: { send: async m => sent.push(m) }, appUrl: app }), { sent: false });
  assert.equal(sent.length, 0);
});
