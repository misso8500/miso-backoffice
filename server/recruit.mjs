import { randomUUID } from 'node:crypto';
import { workError } from './work-tasks.mjs';
import { hiredAfter, recruitRunStart } from '../shared/recruit-copy.mjs';
import { normalizeNumber } from '../shared/service-calendar.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';

// 구인 조건(수급자별)과 복사 이력(§7.7). 응답에는 주민번호·생년월일을 넣지 않는다.
const SITES = ['goyong24', 'daangn'];
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const text = (v, max) => { if (typeof v !== 'string' || v.length > max) throw workError(400, '구인 조건의 길이와 형식을 확인해 주세요.'); return v.trim(); };

function checkProfile(p) {
  if (!p || typeof p !== 'object') throw workError(400, '구인 조건을 확인해 주세요.');
  const wage = p.wage === null || p.wage === undefined || p.wage === '' ? null : p.wage;
  if (wage !== null && (!Number.isSafeInteger(wage) || wage < 0 || wage > 1000000)) throw workError(400, '시급을 확인해 주세요.');
  return { days: text(p.days ?? '', 100), hours: text(p.hours ?? '', 100), wage, transport: text(p.transport ?? '', 100),
    requirements: text(p.requirements ?? '', 500), contact: text(p.contact ?? '', 100), note: text(p.note ?? '', 500) };
}

// 이번 달 급여제공 달력에서 요일 묶음과 가장 흔한 시작–종료를 뽑는다.
export function calendarDefaults(entries) {
  if (!entries.length) return { days: '', hours: '' };
  const days = [...new Set(entries.map(e => new Date(e.date + 'T00:00:00Z').getUTCDay()))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => WEEK[d]).join('·');
  const count = new Map();
  for (const e of entries) { const k = `${e.start}–${e.end}`; count.set(k, (count.get(k) ?? 0) + 1); }
  const hours = [...count].sort((a, b) => b[1] - a[1])[0][0];
  return { days, hours };
}

export function createRecruitStore(transaction) {
  async function person(q, id) {
    const r = (await q('SELECT id,name,long_term_care_number,caregiver_requirements FROM recipients WHERE id=$1', [id])).rows[0];
    if (!r) throw workError(404, '수급자를 찾을 수 없습니다.');
    return r;
  }
  return {
    recruit(recipientId, today = seoulToday()) {
      return transaction(async q => {
        const r = await person(q, recipientId);
        const month = today.slice(0, 7);
        const calRow = (await q('SELECT payload FROM recipient_service_calendars WHERE month=$1 AND recipient_id=$2 ORDER BY version DESC LIMIT 1', [month, recipientId])).rows[0];
        const defaults = { ...calendarDefaults(calRow ? JSON.parse(calRow.payload) : []), requirements: r.caregiver_requirements ?? '' };
        const saved = (await q('SELECT version,payload FROM recruit_profiles WHERE recipient_id=$1', [recipientId])).rows[0];
        const history = (await q('SELECT site,day,copied_at,copied_by FROM recruit_copies WHERE recipient_id=$1 ORDER BY day DESC,site', [recipientId])).rows
          .map(h => ({ site: h.site, day: h.day, copiedAt: h.copied_at, copiedBy: h.copied_by }));
        let hired = null;
        if (history.length) {
          const from = recruitRunStart(history.map(h => h.day)).slice(0, 7);
          const prev = (() => { const [y, m] = from.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
          const imports = (await q('SELECT month,version,payload FROM work_rfid_imports WHERE month>=$1 AND month<=$2 ORDER BY month,version', [prev, month])).rows;
          const latest = new Map(); for (const row of imports) latest.set(row.month, row);
          const number = normalizeNumber(r.long_term_care_number ?? '');
          const transfers = [...latest.values()].flatMap(row => { const v = JSON.parse(row.payload); return Array.isArray(v) ? v : v.rows ?? []; })
            .filter(t => t.active !== false && (number ? normalizeNumber(t.number) === number : t.name === r.name))
            .map(t => ({ start: t.start, worker: t.worker }));
          hired = hiredAfter(history.map(h => h.day), transfers);
        }
        return { profile: saved ? JSON.parse(saved.payload) : null, version: saved ? Number(saved.version) : 0, defaults, history, hired };
      });
    },
    async saveRecruit(recipientId, body, current) {
      const profile = checkProfile(body?.profile);
      if (!Number.isInteger(body?.version) || body.version < 0) throw workError(400, '조회 버전이 필요합니다.');
      return transaction(async q => {
        await person(q, recipientId);
        const now = new Date().toISOString(), payload = JSON.stringify(profile);
        const done = body.version === 0
          ? (await q('INSERT INTO recruit_profiles(recipient_id,version,payload,updated_by,updated_at) VALUES($1,1,$2,$3,$4) ON CONFLICT(recipient_id) DO NOTHING RETURNING version', [recipientId, payload, current.me.id, now])).rows[0]
          : (await q('UPDATE recruit_profiles SET version=version+1,payload=$1,updated_by=$2,updated_at=$3 WHERE recipient_id=$4 AND version=$5 RETURNING version', [payload, current.me.id, now, recipientId, body.version])).rows[0];
        if (!done) throw workError(409, '다른 화면에서 구인 조건이 바뀌었습니다. 새로고침해 주세요.');
        return { profile, version: Number(done.version) };
      });
    },
    async recruitCopy(recipientId, body, current, at = new Date().toISOString()) {
      if (!SITES.includes(body?.site)) throw workError(400, '구인 사이트를 확인해 주세요.');
      const day = seoulToday(new Date(at));
      return transaction(async q => {
        await person(q, recipientId);
        await q('INSERT INTO recruit_copies(id,recipient_id,site,day,copied_at,copied_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(recipient_id,site,day) DO UPDATE SET copied_at=excluded.copied_at,copied_by=excluded.copied_by RETURNING id',
          [randomUUID(), recipientId, body.site, day, at, current.me.name ?? current.me.id]);
        return { site: body.site, day };
      });
    },
    async personRelated(name) {
      if (typeof name !== 'string' || !name.trim() || name.length > 100) throw workError(400, '이름을 확인해 주세요.');
      const n = name.trim();
      return transaction(async q => ({
        memos: (await q('SELECT id,title,created_at FROM work_quick_memos WHERE related_name=$1 AND closed_at IS NULL AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20', [n])).rows.map(m => ({ id: m.id, title: m.title, createdAt: m.created_at })),
        tasks: (await q("SELECT id,title,due_date FROM work_tasks WHERE related=$1 AND status='open' AND completed_at IS NULL ORDER BY created_at DESC LIMIT 20", [n])).rows.map(t => ({ id: t.id, title: t.title, due: t.due_date ?? null })),
        requests: (await q("SELECT id,month,item,amount FROM payroll_requests WHERE worker_name=$1 AND status='requested' ORDER BY requested_at DESC LIMIT 20", [n])).rows.map(r => ({ id: r.id, month: r.month, item: r.item, amount: r.amount === null || r.amount === undefined ? null : Number(r.amount) })),
      }));
    },
  };
}
