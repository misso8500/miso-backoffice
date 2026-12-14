import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

test('수급자 현황 API: year-table edits save through 서비스 매칭, atomically; month status', { timeout: 30000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'miso-recipient-status-'));
  const authServer = createServer((request, response) => {
    response.writeHead(request.headers.authorization === 'Bearer test-token' ? 200 : 401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id: 'test-user', email: 'test@example.com', email_confirmed_at: '2026-01-01',
      app_metadata: { provider: 'google' }, identities: [{ provider: 'google' }], user_metadata: { full_name: '테스트' } }));
  });
  let child;
  t.after(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    await new Promise(resolve => authServer.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => { authServer.once('error', reject); authServer.listen(0, '127.0.0.1', resolve); });
  const reservation = createServer();
  await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve); });
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  child = spawn(process.execPath, ['server/api.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), MISO_BACKOFFICE_DB_PATH: join(directory, 'test.sqlite'),
      SUPABASE_URL: `http://127.0.0.1:${authServer.address().port}`, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', AUTH_ALLOWED_EMAILS: 'test@example.com',
      ...Object.fromEntries(['DRIVE_RECIPIENT_FOLDER_IDS', 'DRIVE_RECIPIENT_ROOT_IDS', 'DRIVE_STAFF_ROOT_IDS', 'DRIVE_STAFF_FOLDER_IDS', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_SERVICE_ACCOUNT_JSON'].map(key => [key, ''])) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`API startup timed out: ${stderr}`)), 10000);
    child.stdout.on('data', chunk => { if (chunk.toString().includes('API running')) { clearTimeout(timer); resolve(); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`API exited ${code}: ${stderr}`)); });
  });
  const call = async (path, method = 'GET', body) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method,
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: await response.json() };
  };

  const recipients = (await call('recipients')).data;
  const [r1, r2] = recipients;
  const worker = (await call('work/service-workers')).data.workers[0];
  assert.ok(r1 && r2 && worker, 'the sample database has recipients and a caregiver');

  const empty = (await call('work/recipient-year-status/2026')).data;
  assert.deepEqual([empty.rows.length, empty.months[0].version, empty.months[0].saved], [0, 0, false]);
  assert.ok(empty.recipients.some(person => person.id === r1.id), 'everyone can be added from the table');

  // Two months in one save: January selected + caregiver, February selected without one.
  const saved = await call('work/recipient-year-status/2026', 'PUT', {
    versions: { '2026-01': 0, '2026-02': 0 },
    changes: [{ month: '2026-01', recipientId: r1.id, selected: true, workers: [{ workerId: worker.id, serviceType: '방문' }] },
      { month: '2026-02', recipientId: r2.id, selected: true }],
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const cellsOf = (data, id) => data.rows.find(row => row.id === id)?.cells.slice(0, 2);
  assert.deepEqual(cellsOf(saved.data, r1.id), ['matched', null]);
  assert.deepEqual(cellsOf(saved.data, r2.id), [null, 'unmatched']);
  assert.deepEqual(saved.data.months.slice(0, 2).map(m => m.version), [1, 1]);
  assert.ok(!JSON.stringify(saved.data).includes(worker.name), 'the year table names no caregiver');

  // The 서비스 매칭 screen sees the same records.
  const january = (await call('work/service-month?month=2026-01')).data;
  const row = january.rows.find(item => item.id === r1.id);
  assert.equal(row.checked, true);
  assert.deepEqual(row.workers.map(item => [item.workerId, item.serviceType]), [[worker.id, '방문']]);

  // One stale month rolls back the whole save.
  const stale = await call('work/recipient-year-status/2026', 'PUT', {
    versions: { '2026-01': 1, '2026-02': 0 },
    changes: [{ month: '2026-01', recipientId: r1.id, selected: false }, { month: '2026-02', recipientId: r1.id, selected: true }],
  });
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /2월/);
  const after = (await call('work/recipient-year-status/2026')).data;
  assert.deepEqual(cellsOf(after, r1.id), ['matched', null], 'January was not changed either');

  // Caregivers only for a selected month; other years are refused.
  assert.equal((await call('work/recipient-year-status/2026', 'PUT', { versions: { '2026-03': 0 }, changes: [{ month: '2026-03', recipientId: r1.id, selected: false, workers: [] }] })).status, 400);
  assert.equal((await call('work/recipient-year-status/2026', 'PUT', { versions: { '2025-03': 0 }, changes: [{ month: '2025-03', recipientId: r1.id, selected: true }] })).status, 400);

  // Deselecting keeps the stored link (as 서비스 매칭 does); reselecting shows the match again.
  const off = await call('work/recipient-year-status/2026', 'PUT', { versions: { '2026-01': 1 }, changes: [{ month: '2026-01', recipientId: r1.id, selected: false }] });
  assert.equal(off.status, 200);
  assert.equal(off.data.rows.some(item => item.id === r1.id), false);
  const on = await call('work/recipient-year-status/2026', 'PUT', { versions: { '2026-01': 2 }, changes: [{ month: '2026-01', recipientId: r1.id, selected: true }] });
  assert.deepEqual(cellsOf(on.data, r1.id), ['matched', null]);

  // 월별 현황.
  const month = await call('work/recipient-month-status/2026-01');
  assert.equal(month.status, 200);
  assert.equal(month.data.saved, true);
  const line = month.data.rows.find(item => item.id === r1.id);
  assert.equal(line.matched, true);
  assert.equal(line.careNumber, r1.longTermCareNumber);
  assert.equal(line.contractStart, r1.serviceStartDate);
  assert.deepEqual(line.rounding, { status: 'unplanned', label: '미계획', date: '', assignee: '' });
  assert.ok(!JSON.stringify(month.data).includes(worker.name), 'the month table names no caregiver');
  assert.equal((await call('work/recipient-month-status/2026-03')).data.saved, false);
  assert.equal((await call('work/recipient-month-status/2026-13')).status, 400);
});
