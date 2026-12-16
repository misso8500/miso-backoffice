import { randomUUID } from 'node:crypto';
import { workError } from './work-tasks.mjs';
import { loadServiceWorkers } from './recipient-service-months.mjs';
import { jobRank, yearRoster } from './staff-year-roster.mjs';
import { credentialsConfigured, decryptCredential, encryptCredential, issueUnlockToken, unlockPasswordMatches, verifyUnlockToken } from './training-credentials.mjs';

// Mandatory training. Who must complete it: caregivers matched to a recipient in December of the
// year, and office staff (시설장·센터장·사회복지사·사무원) employed in December by the year's roster. Items are set per year (defaults below, editable on screen) because the
// list and legal bases change; the defaults must be checked against current notices each year.
// Training sites whose logins are kept: one account per site per caregiver.
export const trainingCredentialSites = ['보건복지인재원', '경기도지식', '자살예방교육'];

// required: true (everyone), false (optional), 'birthYear' (refresher training: born in a year of the same parity).
export const defaultTrainingItems = [
  { id: 'elder-rights', name: '노인인권교육', basis: '노인복지법 제6조의3', cycle: '연 1회', required: true, centerAllowed: false, keywords: ['노인인권'] },
  { id: 'elder-abuse-report', name: '노인학대 신고의무자 교육', basis: '노인복지법 제39조의6', cycle: '연 1시간 이상', required: true, centerAllowed: false, keywords: ['노인학대'] },
  { id: 'disability-abuse-report', name: '장애인학대 신고의무자 교육', basis: '장애인복지법 제59조의4 (장기요양요원 신고의무자)', cycle: '연 1시간 이상', required: true, centerAllowed: false, keywords: ['장애인학대'] },
  { id: 'suicide-prevention', name: '자살예방교육', basis: '자살예방법 제17조 (노인복지시설 의무, 2024.7.12 시행)', cycle: '연 1회', required: true, centerAllowed: true, keywords: ['자살예방', '생명지킴이', '게이트키퍼'] },
  { id: 'sexual-harassment', name: '직장 내 성희롱 예방교육', basis: '남녀고용평등법 제13조', cycle: '연 1회', required: true, centerAllowed: true, keywords: ['성희롱'] },
  { id: 'privacy', name: '개인정보보호교육', basis: '개인정보 보호법 제28조', cycle: '연 1회', required: true, centerAllowed: true, keywords: ['개인정보'] },
  { id: 'disability-awareness', name: '장애인 인식개선교육', basis: '장애인고용촉진법 제5조의2', cycle: '연 1회', required: true, centerAllowed: true, keywords: ['장애인인식', '인식개선'] },
  { id: 'workplace-harassment', name: '직장 내 괴롭힘 예방교육', basis: '근로기준법 제76조의2 (권장)', cycle: '연 1회', required: false, centerAllowed: true, keywords: ['괴롭힘'] },
  { id: 'retirement-pension', name: '퇴직연금교육', basis: '근로자퇴직급여 보장법 제32조 (퇴직연금 가입 시)', cycle: '연 1회', required: false, centerAllowed: true, keywords: ['퇴직연금'] },
  { id: 'human-trafficking', name: '인신매매 신고의무자 교육', basis: '인신매매방지법 (대상 기관 여부 확인)', cycle: '연 1시간 이상', required: false, centerAllowed: false, keywords: ['인신매매'] },
  { id: 'child-abuse-report', name: '아동학대 신고의무자 교육', basis: '아동학대처벌법 제10조 (요양보호사는 신고의무자 아님)', cycle: '연 1시간 이상', required: false, centerAllowed: false, keywords: ['아동학대'] },
  { id: 'safety', name: '산업안전보건교육', basis: '산업안전보건법 제29조 (상시 5인 이상)', cycle: '정기교육', required: false, centerAllowed: true, keywords: ['산업안전', '안전보건'] },
  { id: 'refresher', name: '요양보호사 보수교육', basis: '노인장기요양보험법 시행령 제11조의2', cycle: '2년마다 8시간', required: 'birthYear', centerAllowed: false, keywords: ['보수교육'] }
];
const methods = ['online', 'center', 'other'];
const validYear = year => Number.isInteger(year) && year >= 2000 && year <= 2999;
const date = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const text = (value, max) => typeof value === 'string' && value.length <= max;
const squash = value => value.normalize('NFKC').replace(/[\s_\-·.()]/g, '');

// office: 시설장·사회복지사·사무원 — the birth-year refresher is 요양보호사 보수교육, not theirs.
export function requiredFor(item, birthDate, year, office = false) {
  if (item.required === 'birthYear') {
    if (office) return false;
    const born = Number(String(birthDate || '').slice(0, 4));
    return Number.isInteger(born) && born > 0 ? born % 2 === year % 2 : null; // null: birth date unknown
  }
  return Boolean(item.required);
}

function normalizeItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 40) throw workError(400, '교육 항목을 1~40개로 지정해 주세요.');
  const seen = new Set();
  return items.map(item => {
    const id = typeof item?.id === 'string' && /^[a-z0-9-]{1,40}$/.test(item.id) ? item.id : '';
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (!id || seen.has(id) || !name || name.length > 60 || !text(item.basis ?? '', 120) || !text(item.cycle ?? '', 40) || ![true, false, 'birthYear'].includes(item.required) || typeof item.centerAllowed !== 'boolean') throw workError(400, '교육 항목의 이름·필수 여부를 확인해 주세요.');
    seen.add(id);
    const keywords = Array.isArray(item.keywords) ? item.keywords.filter(k => typeof k === 'string' && k.trim()).map(k => k.trim().slice(0, 30)).slice(0, 5) : [];
    return { id, name, basis: (item.basis ?? '').trim(), cycle: (item.cycle ?? '').trim(), required: item.required, centerAllowed: item.centerAllowed, keywords: keywords.length ? keywords : [name] };
  });
}

// Certificates kept in each staff Drive folder: the file name or folder path holds the year,
// "수료"·"이수"·"교육", and a keyword of the item (e.g. "2026 성희롱예방교육 수료증.pdf").
// A combined certificate naming several items belongs to each of them.
export function classifyCertificate(file, items, year) {
  const value = squash(`${file.path ?? ''}${file.name ?? ''}`);
  if (!value.includes(String(year)) || !/수료|이수|교육/.test(value)) return [];
  if (/회신서|조회/.test(value)) return []; // abuse-record checks share keywords with the training items
  return items.filter(item => item.keywords.some(keyword => value.includes(squash(keyword)))).map(item => item.id);
}

const siteList = text => { try { const list = JSON.parse(text); if (Array.isArray(list)) return list.map(String); } catch { /* plain text from the single-account format */ } return text ? [text] : []; };

export function createStaffTrainingStore(transaction, driveDocuments, env = process.env) {
  const loadItems = async (q, year) => {
    const row = (await q('SELECT * FROM staff_training_years WHERE year=$1', [year])).rows[0];
    return { version: Number(row?.version ?? 0), items: row ? JSON.parse(row.payload).items : defaultTrainingItems, customized: Boolean(row) };
  };
  // Caregivers matched to recipients in the year, merged per person (staff profile when known).
  async function yearWorkers(q, year) {
    const matches = (await q('SELECT month,payload FROM recipient_service_workers WHERE month BETWEEN $1 AND $2', [`${year}-01`, `${year}-12`])).rows;
    const workers = await loadServiceWorkers(q);
    const byId = new Map(workers.map(worker => [worker.id, worker]));
    const profileByContract = new Map(workers.filter(worker => worker.profileOnly && worker.anchorContractId).map(worker => [worker.anchorContractId, worker]));
    const people = new Map();
    for (const row of matches) {
      for (const item of JSON.parse(row.payload)) {
        if (!item?.workerId) continue;
        const profile = item.workerId.startsWith('staff:') ? byId.get(item.workerId) : profileByContract.get(item.workerId);
        const source = profile ?? byId.get(item.workerId);
        const key = profile ? `profile:${profile.id.slice(6)}` : `contract:${item.workerId}`;
        const person = people.get(key) ?? { key, profileId: profile ? profile.id.slice(6) : null, name: source?.name || item.workerName || '이름 확인 필요', birthDate: source?.birthDate || item.birthDate || '', jobTitle: source?.jobTitle || '', months: new Set() };
        person.months.add(row.month);
        people.set(key, person);
      }
    }
    // Office staff are not matched to recipients: they come from the year's roster (directory dates).
    for (const row of (await yearRoster(q, year)).rows) {
      if (jobRank(row.job) > 2 || people.has(row.key)) continue;
      const months = new Set();
      for (let m = Number(row.periodStart.slice(5, 7)); m <= Number(row.periodEnd.slice(5, 7)); m++) months.add(`${year}-${String(m).padStart(2, '0')}`);
      people.set(row.key, { key: row.key, profileId: row.profileId, name: row.name || '이름 확인 필요', birthDate: row.birthDate || '', jobTitle: row.job, office: true, months });
    }
    return [...people.values()].map(person => ({ ...person, office: Boolean(person.office), months: [...person.months].sort(), december: person.months.has(`${year}-12`) }))
      .sort((a, b) => Number(b.december) - Number(a.december) || a.name.localeCompare(b.name, 'ko') || a.key.localeCompare(b.key));
  }
  function checkYear(value) {
    const year = Number(value);
    if (!validYear(year)) throw workError(400, '연도를 확인해 주세요.');
    return year;
  }
  // Rows saved before multiple accounts held { loginId, password } with the site as plain text.
  function accountsOf(row) {
    if (!row) return [];
    const data = decryptCredential(row.payload, env);
    return Array.isArray(data.accounts) ? data.accounts : [{ id: 'legacy', site: row.site || '', loginId: data.loginId, password: data.password }];
  }
  function accountInput(value, needPassword) {
    const site = typeof value?.site === 'string' ? value.site.trim() : '', loginId = typeof value?.loginId === 'string' ? value.loginId.trim() : '';
    const password = typeof value?.password === 'string' ? value.password : '';
    if (!site || site.length > 100 || !loginId || loginId.length > 100 || password.length > 200 || (needPassword && !password)) throw workError(400, '교육 사이트, 아이디, 비밀번호를 확인해 주세요.');
    return { site, loginId, password };
  }
  // Only the listed sites, one account each. An account saved under an older site name may keep it.
  function checkSite(site, accounts, index) {
    if (!trainingCredentialSites.includes(site) && site !== accounts[index]?.site) throw workError(400, `교육 사이트는 ${trainingCredentialSites.join(', ')} 중에서 골라 주세요.`);
    if (accounts.some((account, i) => i !== index && account.site === site)) throw workError(409, `${site} 계정이 이미 있습니다. 목록에서 수정해 주세요.`);
  }
  async function event(q, userId, workerKey, kind) {
    await q('INSERT INTO staff_training_credential_events(id,user_id,worker_key,kind,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id', [randomUUID(), userId, workerKey, kind, new Date().toISOString()]);
  }
  // Applies completion changes (entry null = remove) with a version check per caregiver.
  async function applyRecords(q, year, changes, current) {
    const ids = new Set((await loadItems(q, year)).items.map(item => item.id)), saved = [], now = new Date().toISOString();
    for (const change of changes) {
      if (typeof change.workerKey !== 'string' || !/^(profile|contract):[\w:-]{1,100}$/.test(change.workerKey) || !Number.isInteger(change.version) || change.version < 0) throw workError(400, '근로자 정보를 확인해 주세요.');
      if (Object.keys(change.items).some(id => !ids.has(id))) throw workError(400, '교육 항목이 변경되었습니다. 새로고침해 주세요.');
      const old = (await q(`SELECT * FROM staff_training_records WHERE year=$1 AND worker_key=$2${q.forUpdate ?? ''}`, [year, change.workerKey])).rows[0];
      if (Number(old?.version ?? 0) !== change.version) throw workError(409, '다른 화면에서 수료 내역이 변경되었습니다. 입력은 유지됩니다. 새로고침 후 다시 확인해 주세요.');
      const next = old ? JSON.parse(old.payload).items : {};
      for (const [id, entry] of Object.entries(change.items)) {
        if (entry === null) delete next[id];
        else next[id] = { ...entry, updatedBy: current.me.id, updatedAt: now };
      }
      const payload = JSON.stringify({ items: next });
      if (old) await q('UPDATE staff_training_records SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE year=$4 AND worker_key=$5 RETURNING worker_key', [payload, current.me.id, now, year, change.workerKey]);
      else await q('INSERT INTO staff_training_records(year,worker_key,payload,version,updated_by,updated_at) VALUES($1,$2,$3,1,$4,$5) RETURNING worker_key', [year, change.workerKey, payload, current.me.id, now]);
      saved.push({ workerKey: change.workerKey, record: { version: change.version + 1, items: next } });
    }
    return saved;
  }
  return {
    staffTrainingYear(value) {
      const year = checkYear(value);
      return transaction(async q => {
        const items = await loadItems(q, year);
        const workers = await yearWorkers(q, year);
        const records = new Map((await q('SELECT * FROM staff_training_records WHERE year=$1', [year])).rows.map(row => [row.worker_key, row]));
        const credentials = new Map((await q('SELECT worker_key,site,updated_at FROM staff_training_credentials', [])).rows.map(row => [row.worker_key, row]));
        const sessions = (await q('SELECT * FROM staff_training_sessions WHERE year=$1 ORDER BY created_at', [year])).rows.map(row => ({ id: row.id, ...JSON.parse(row.payload), createdAt: row.created_at }));
        return {
          year, ...items, sessions, credentialsEnabled: credentialsConfigured(env), credentialSites: trainingCredentialSites,
          workers: workers.map(worker => {
            const record = records.get(worker.key), credential = credentials.get(worker.key);
            return {
              ...worker,
              required: Object.fromEntries(items.items.map(item => [item.id, requiredFor(item, worker.birthDate, year, worker.office)])),
              record: { version: Number(record?.version ?? 0), items: record ? JSON.parse(record.payload).items : {} },
              credential: credential ? { saved: true, sites: siteList(credential.site), updatedAt: credential.updated_at } : { saved: false, sites: [] }
            };
          })
        };
      });
    },
    saveStaffTrainingItems(value, body, current) {
      const year = checkYear(value), items = normalizeItems(body?.items);
      if (!Number.isInteger(body?.version) || body.version < 0) throw workError(400, '조회 버전을 확인해 주세요.');
      return transaction(async q => {
        const old = (await q(`SELECT * FROM staff_training_years WHERE year=$1${q.forUpdate ?? ''}`, [year])).rows[0];
        if (Number(old?.version ?? 0) !== body.version) throw workError(409, '다른 화면에서 교육 항목이 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
        const now = new Date().toISOString(), payload = JSON.stringify({ items });
        if (old) await q('UPDATE staff_training_years SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE year=$4 RETURNING year', [payload, current.me.id, now, year]);
        else await q('INSERT INTO staff_training_years(year,payload,version,updated_by,updated_at) VALUES($1,$2,1,$3,$4) RETURNING year', [year, payload, current.me.id, now]);
        return { year, items, version: body.version + 1, customized: true };
      });
    },
    // Completion edits for several caregivers are saved together: one request, one transaction.
    saveStaffTrainingRecords(value, body, current) {
      const year = checkYear(value), changes = body?.changes;
      if (!Array.isArray(changes) || !changes.length || changes.length > 500 || new Set(changes.map(c => c?.workerKey)).size !== changes.length) throw workError(400, '저장할 수료 내역을 확인해 주세요.');
      for (const change of changes) {
        if (typeof change.workerKey !== 'string' || !/^(profile|contract):[\w:-]{1,100}$/.test(change.workerKey) || !Number.isInteger(change.version) || change.version < 0 || !change.items || typeof change.items !== 'object') throw workError(400, '저장할 수료 내역을 확인해 주세요.');
        for (const entry of Object.values(change.items)) {
          if (entry === null) continue;
          if (!date(entry?.date) || !String(entry.date).startsWith(String(year)) || !methods.includes(entry.method) || !text(entry.note ?? '', 500)) throw workError(400, `수료일은 ${year}년 날짜로, 이수 방법과 함께 입력해 주세요.`);
        }
      }
      return transaction(async q => ({ year, saved: await applyRecords(q, year, changes.map(change => ({ ...change, items: Object.fromEntries(Object.entries(change.items).map(([id, entry]) => [id, entry && { date: entry.date, method: entry.method, note: (entry.note ?? '').trim() }])) })), current) }));
    },
    // A face-to-face session run by the center marks the chosen items complete for every attendee.
    createStaffTrainingSession(value, body, current) {
      const year = checkYear(value);
      const attendees = body?.attendees, itemIds = body?.itemIds;
      if (!date(body?.date) || !body.date.startsWith(String(year)) || !text(body.title ?? '', 100) || !text(body.instructor ?? '', 60) || !Array.isArray(itemIds) || !itemIds.length || !Array.isArray(attendees) || !attendees.length || attendees.length > 500 || new Set(attendees.map(a => a?.workerKey)).size !== attendees.length) throw workError(400, '교육일, 교육 항목, 참석자를 확인해 주세요.');
      return transaction(async q => {
        const { items } = await loadItems(q, year);
        if (itemIds.some(id => !items.find(item => item.id === id)?.centerAllowed)) throw workError(400, '센터 대면 교육으로 인정하는 항목만 선택해 주세요.');
        const id = randomUUID(), now = new Date().toISOString();
        const session = { date: body.date, title: (body.title ?? '').trim(), instructor: (body.instructor ?? '').trim(), itemIds, workerKeys: attendees.map(a => a.workerKey) };
        await q('INSERT INTO staff_training_sessions(id,year,payload,created_by,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id', [id, year, JSON.stringify(session), current.me.id, now]);
        const entry = { date: body.date, method: 'center', note: session.title, sessionId: id };
        const result = await applyRecords(q, year, attendees.map(a => ({ workerKey: a.workerKey, version: a.version, items: Object.fromEntries(itemIds.map(itemId => [itemId, entry])) })), current);
        return { year, session: { id, ...session, createdAt: now }, saved: result };
      });
    },
    // Removing a session also removes the completions it created (later manual edits are kept).
    deleteStaffTrainingSession(value, sessionId, current) {
      const year = checkYear(value);
      return transaction(async q => {
        const row = (await q(`SELECT * FROM staff_training_sessions WHERE id=$1 AND year=$2${q.forUpdate ?? ''}`, [sessionId, year])).rows[0];
        if (!row) throw workError(404, '센터 교육 기록을 찾을 수 없습니다.');
        const session = JSON.parse(row.payload), now = new Date().toISOString();
        for (const workerKey of session.workerKeys) {
          const record = (await q(`SELECT * FROM staff_training_records WHERE year=$1 AND worker_key=$2${q.forUpdate ?? ''}`, [year, workerKey])).rows[0];
          if (!record) continue;
          const items = JSON.parse(record.payload).items;
          let changed = false;
          for (const [id, entry] of Object.entries(items)) if (entry.sessionId === sessionId) { delete items[id]; changed = true; }
          if (changed) await q('UPDATE staff_training_records SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE year=$4 AND worker_key=$5 RETURNING worker_key', [JSON.stringify({ items }), current.me.id, now, year, workerKey]);
        }
        await q('DELETE FROM staff_training_sessions WHERE id=$1 RETURNING id', [sessionId]);
        return { year, deleted: sessionId };
      });
    },
    // Certificates found in each caregiver's staff Drive folder. Folders are read a few at a time.
    async staffTrainingCertificates(value) {
      const year = checkYear(value);
      const { items, workers } = await transaction(async q => ({ items: (await loadItems(q, year)).items, workers: await yearWorkers(q, year) }));
      const result = {}, errors = [];
      const queue = workers.filter(worker => worker.profileId);
      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
        for (let worker = queue.shift(); worker; worker = queue.shift()) {
          try {
            const listing = await driveDocuments(worker.profileId);
            const found = {};
            for (const file of listing.files ?? []) {
              for (const itemId of classifyCertificate(file, items, year)) (found[itemId] ??= []).push({ id: file.id, name: file.name, path: file.path ?? '', mimeType: file.mimeType });
            }
            result[worker.key] = { profileId: worker.profileId, folderName: listing.folderName ?? '', items: found };
          } catch (error) {
            errors.push({ workerKey: worker.key, name: worker.name, message: error instanceof Error ? error.message : 'Drive를 확인하지 못했습니다.' });
          }
        }
      }));
      return { year, workers: result, errors };
    },
    // Accounts per caregiver: { add } | { update: {id, ...} } (blank password keeps it) | { remove: id } | { clear: true }.
    // The account list is encrypted as one payload; only site names stay readable for the table.
    saveStaffTrainingCredential(workerKey, body, current) {
      if (typeof workerKey !== 'string' || !/^(profile|contract):[\w:-]{1,100}$/.test(workerKey)) throw workError(400, '근로자를 확인해 주세요.');
      const clear = body?.clear === true;
      const add = !clear && body?.add === undefined && body?.update === undefined && body?.remove === undefined ? body : body?.add;
      const op = clear ? 'clear' : add ? 'add' : body?.update ? 'update' : typeof body?.remove === 'string' ? 'remove' : null;
      if (!op) throw workError(400, '교육 계정 변경 내용을 확인해 주세요.');
      const input = op === 'add' ? accountInput(add, true) : op === 'update' ? { id: String(body.update.id ?? ''), ...accountInput(body.update, false) } : null;
      return transaction(async q => {
        const now = new Date().toISOString();
        const row = (await q(`SELECT * FROM staff_training_credentials WHERE worker_key=$1${q.forUpdate ?? ''}`, [workerKey])).rows[0];
        let accounts = op === 'clear' ? [] : accountsOf(row);
        if (op === 'add') {
          checkSite(input.site, accounts, -1);
          accounts.push({ id: randomUUID(), ...input });
        } else if (op === 'update' || op === 'remove') {
          const id = op === 'update' ? input.id : body.remove, index = accounts.findIndex(account => account.id === id);
          if (index < 0) throw workError(409, '교육 계정이 이미 바뀌었습니다. 다시 열어 주세요.');
          if (op === 'update') checkSite(input.site, accounts, index);
          if (op === 'remove') accounts.splice(index, 1);
          else accounts[index] = { ...accounts[index], site: input.site, loginId: input.loginId, ...(input.password ? { password: input.password } : {}) };
        }
        if (!accounts.length) await q('DELETE FROM staff_training_credentials WHERE worker_key=$1 RETURNING worker_key', [workerKey]);
        else await q('INSERT INTO staff_training_credentials(worker_key,site,payload,updated_by,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(worker_key) DO UPDATE SET site=excluded.site,payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at RETURNING worker_key',
          [workerKey, JSON.stringify(accounts.map(account => account.site)), encryptCredential({ accounts }, env), current.me.id, now]);
        await event(q, current.me.id, workerKey, op);
        return { workerKey, credential: accounts.length ? { saved: true, sites: accounts.map(account => account.site), updatedAt: now } : { saved: false, sites: [] } };
      });
    },
    // The viewing password is asked once; the token then allows viewing for UNLOCK_TTL_MS.
    unlockStaffTrainingCredentials(body, current) {
      return transaction(async q => {
        const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const failures = Number((await q("SELECT count(*) AS n FROM staff_training_credential_events WHERE user_id=$1 AND kind='unlock_failed' AND created_at>$2", [current.me.id, since])).rows[0].n);
        if (failures >= 5) throw workError(429, '비밀번호를 여러 번 잘못 입력했습니다. 10분 뒤 다시 시도해 주세요.');
        if (!unlockPasswordMatches(body?.password, env)) {
          await event(q, current.me.id, '', 'unlock_failed');
          return { ok: false };
        }
        await event(q, current.me.id, '', 'unlock');
        return { ok: true, ...issueUnlockToken(current.me.id, env) };
      }).then(result => { if (!result.ok) throw workError(403, '비밀번호가 맞지 않습니다.'); return { token: result.token, expiresAt: result.expiresAt }; });
    },
    staffTrainingCredential(workerKey, token, current) {
      if (!verifyUnlockToken(token, current.me.id, env)) throw workError(401, '교육 계정 열람 비밀번호를 다시 입력해 주세요.');
      return transaction(async q => {
        const row = (await q('SELECT * FROM staff_training_credentials WHERE worker_key=$1', [workerKey])).rows[0];
        if (!row) throw workError(404, '보관된 교육 계정이 없습니다.');
        await event(q, current.me.id, workerKey, 'reveal');
        return { workerKey, accounts: accountsOf(row) };
      });
    },
    // Bulk print: every saved account of the given caregivers, each one logged as 'print'.
    staffTrainingCredentialsForPrint(body, token, current) {
      if (!verifyUnlockToken(token, current.me.id, env)) throw workError(401, '교육 계정 열람 비밀번호를 다시 입력해 주세요.');
      const keys = Array.isArray(body?.workerKeys) ? [...new Set(body.workerKeys)] : null;
      if (!keys || keys.length > 1000 || keys.some(key => typeof key !== 'string' || !/^(profile|contract):[\w:-]{1,100}$/.test(key))) throw workError(400, '인쇄할 근로자를 확인해 주세요.');
      return transaction(async q => {
        const workers = [];
        for (const workerKey of keys) {
          const row = (await q('SELECT * FROM staff_training_credentials WHERE worker_key=$1', [workerKey])).rows[0];
          if (!row) continue;
          await event(q, current.me.id, workerKey, 'print');
          workers.push({ workerKey, accounts: accountsOf(row) });
        }
        return { workers };
      });
    }
  };
}
