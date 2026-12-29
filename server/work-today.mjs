// 오늘 탭: 해야 할 것(포스트잇·서비스 변동·분장 업무·RFID 미점검)과 업무 체크, 사유 달고 닫기.
import { employmentEvents } from '../shared/employment-events.mjs';
import { dutiesFor, dueTone, sortTodo, addDays } from '../shared/duty-rules.mjs';
import { validBasicDate } from '../shared/recipient-basic-info.mjs';
import { syncServiceMemos } from './service-change-memos.mjs';
import { insertQuickMemo } from './work-quick-memos.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { loadProspectProgress, prospectFromRow } from './prospects.mjs';
import { newRecipientSteps } from '../shared/new-recipient-steps.mjs';
import { workError } from './work-tasks.mjs';
import { workRequestId } from './work-journal.mjs';
import { resolveHolidays } from '../shared/care-rates.mjs';
import { loadCareOverrides } from './care-settings.mjs';
import { limitStatus } from '../shared/limit-check.mjs';
import { resolveRates } from '../shared/care-rates.mjs';
import { currentCalendars } from './service-calendars.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';
import { unappliedPayrollRequests } from './payroll-requests.mjs';
import { counselingGrid, groupedWorkers } from '../shared/counseling-grid.mjs';

const dutyIds = ['payroll', 'visits', 'insurance', 'copayDocs', 'monitoring', 'hireReport', 'staffCounsel', 'insuranceAcq', 'insuranceLoss', 'severance'];
const dutyTargets = { payroll: 'payroll', visits: 'visits', insurance: 'employmentContracts', copayDocs: 'copay',
  monitoring: 'periodicChecks', hireReport: 'employmentContracts', staffCounsel: 'staffCounseling',
  insuranceAcq: 'employmentContracts', insuranceLoss: 'employmentContracts', severance: 'employmentContracts' };
const staffDutyIds = ['insuranceAcq', 'insuranceLoss', 'severance'];
const carryMonths = 3;
// 이 달 이전에 쌓인 지난 신고는 따라가지 않는다(출시 달부터만 점검).
export const RELEASE_MONTH = '2026-12';
// Open memos shown in 오늘: every due-dated one plus undated ones from the last 60 days, at most 200.
const memoWindowDays = 60, memoLimit = 200;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

function todayDate(value) {
  if (typeof value !== 'string' || !validBasicDate(value)) throw workError(400, '날짜를 YYYY-MM-DD로 입력해 주세요.');
  return value;
}
function lastDay(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function previousMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

// 자동 완료 신호. 확실한 신호만 쓰고, 나머지(사회보험·입사보고)는 수동 체크다.
async function autoSignals(q, month) {
  const done = new Map();
  const payroll = (await q('SELECT payload,updated_at FROM payroll_months WHERE month=$1', [previousMonth(month)])).rows[0];
  if (payroll && ['confirmed', 'imported'].includes(json(payroll.payload, {}).status)) done.set('payroll', payroll.updated_at);
  const selection = (await q('SELECT recipient_ids FROM recipient_service_months WHERE month=$1', [month])).rows[0];
  const targets = selection ? json(selection.recipient_ids, []) : [];
  if (targets.length) {
    const rounding = new Map((await q('SELECT recipient_id,payload FROM recipient_service_rounding WHERE month=$1', [month])).rows
      .map(row => [row.recipient_id, json(row.payload, {})]));
    const payloads = targets.map(id => rounding.get(id));
    if (payloads.every(p => p?.status === 'visited')) done.set('visits', payloads.map(p => p.updatedAt || '').sort().at(-1) || month + '-01');
  }
  const copay = (await q('SELECT payload,updated_at FROM copay_months WHERE month=$1', [month])).rows[0];
  const rows = copay ? json(copay.payload, {}).rows ?? [] : [];
  if (rows.length && rows.every(r => r.statementReviewed && r.receiptReviewed)) done.set('copayDocs', copay.updated_at);
  const [year, m] = month.split('-').map(Number);
  const meeting = (await q('SELECT payload,updated_at FROM recipient_periodic_meetings WHERE year=$1 AND half=$2', [year, m <= 6 ? 1 : 2])).rows[0];
  if (meeting && json(meeting.payload, {}).meetingDate) done.set('monitoring', meeting.updated_at);
  const start = `${year}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  // 그 분기에 계약이 걸친 직원 전원에게 일지가 있어야 완료다. 대상이 없으면 수동 체크로 둔다.
  const end = lastDay(month), counselRows = (await q('SELECT id,employee_contract_id,consultation_date,payload,updated_at FROM work_staff_counseling WHERE consultation_date BETWEEN $1 AND $2', [start, end])).rows;
  const records = counselRows.map(row => ({ id: row.id, employeeContractId: row.employee_contract_id, date: row.consultation_date, archived: Boolean(json(row.payload, {}).archived) }));
  const grid = counselingGrid({ workers: groupedWorkers((await q('SELECT * FROM employment_contracts', [])).rows), records, year, today: end });
  const quarter = Math.ceil(m / 3), counselTargets = grid.rows.filter(r => grid.cells[r.workerId][String(quarter)]);
  done.counselRemaining = grid.remaining(quarter).map(r => r.name);
  if (counselTargets.length && !done.counselRemaining.length) done.set('staffCounsel', counselRows.filter(r => !json(r.payload, {}).archived).map(r => r.updated_at).sort().at(-1));
  return done;
}

export const staffContractsSql = 'SELECT worker_name,worker_birth_date,contract_start_date,contract_end_date FROM employment_contracts WHERE is_draft IS NOT TRUE AND enabled IS NOT FALSE ORDER BY contract_start_date,id';
async function staffEvents(q) {
  return employmentEvents((await q(staffContractsSql, [])).rows.map(row => ({ name: row.worker_name, birth: row.worker_birth_date ?? '',
    start: row.contract_start_date, end: row.contract_end_date })));
}
function monthsBefore(month, count) {
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 2 - i, 1)).toISOString().slice(0, 7)).filter(past => past >= RELEASE_MONTH);
}

async function rfidUnchecked(q, date) {
  const month = date.slice(0, 7);
  // A weekday is checked only if every recipient with a record for it has checked it; no records at all counts as unchecked.
  const state = new Map();
  for (const row of (await q(`SELECT w.payload FROM work_rfid_months w JOIN recipients r ON r.id=w.recipient_id WHERE w.month=$1 AND ${recipientNotDeleted('r')}`, [month])).rows) {
    for (const [day, record] of Object.entries(json(row.payload, {}).records ?? {})) if (record) state.set(day, (state.get(day) ?? true) && record.checked === true);
  }
  // 기록 없는 날은 날짜 묶음 점검이 남긴 월 단위 표시가 있으면 점검한 날로 본다. 공휴일은 주말처럼 뺀다.
  const marked = new Set((await q('SELECT date FROM work_rfid_checked_days WHERE month=$1', [month])).rows.map(r => r.date));
  const holidays = new Set(resolveHolidays(month.slice(0, 4), (await loadCareOverrides(q, month.slice(0, 4))).stored));
  const missing = [];
  for (let day = month + '-01'; day < date; day = addDays(day, 1)) {
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    const done = state.has(day) ? state.get(day) === true : marked.has(day);
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day) && !done) missing.push(day);
  }
  return missing;
}

// 이달 급여제공 달력 기준 방문요양 예상액이 등급 한도액을 넘는 수급자 수(가산 제외).
async function limitOver(q, month) {
  const calendars = (await q(currentCalendars, [month])).rows;
  if (!calendars.length) return 0;
  const grades = new Map((await q(`SELECT id,care_grade FROM recipients WHERE enabled IS NOT FALSE AND ${recipientNotDeleted()}`, [])).rows.map(r => [r.id, r.care_grade]));
  const rates = resolveRates(month.slice(0, 4), (await loadCareOverrides(q, month.slice(0, 4))).stored);
  return calendars.filter(c => grades.has(c.recipient_id) &&
    limitStatus({ grade: grades.get(c.recipient_id), entries: json(c.payload, []), year: month.slice(0, 4), rates }).over === true).length;
}

// 계약기간·담당 사회복지사·연락처 중 하나라도 빈 활성 수급자 수(shared/recipient-basics.mjs와 같은 기준). 매칭은 막지 않고 여기서 보완을 알린다.
const blank = column => `TRIM(COALESCE(${column},''))=''`;
export const basicsMissingSql = `SELECT COUNT(*) AS n FROM recipients WHERE enabled IS NOT FALSE AND ${recipientNotDeleted()}
  AND (${blank('service_start_date')} OR ${blank('service_end_date')} OR ${blank('assigned_backoffice_user_id')}
    OR (${blank('phone')} AND ${blank('representative_phone')}))`;
async function basicsMissing(q) {
  return Number((await q(basicsMissingSql, [])).rows[0]?.n ?? 0);
}

// 열린 신규 고객은 한 줄(단계·남은 칸 수), 보류 고객은 다시 연락할 날부터 재신청 안내로 오른다. 대기 단계·보관·종결·전환은 오르지 않는다.
export async function prospectTodos(q, date) {
  const rows = (await q('SELECT * FROM work_prospects', [])).rows.map(prospectFromRow).filter(p => !p.archived && ['intake', 'deferred'].includes(p.stage));
  const open = rows.filter(p => p.stage === 'intake'), progress = await loadProspectProgress(q, open, date), todo = [];
  for (const p of open) {
    const pr = progress.get(p.id);
    if (!pr) continue;
    const base = { kind: 'prospect', id: 'prospect:' + p.id, due: null, tone: 'warn', mine: false, target: 'prospects', ref: p.id };
    if (pr.complete) { todo.push({ ...base, title: p.linkedRecipientId ? `${p.name} 수급자 카드 발급` : `${p.name} 수급자 연결 후 카드 발급` }); continue; }
    const step = newRecipientSteps.find(x => x.id === pr.step);
    if (!step || step.wait) continue;
    todo.push({ ...base, title: `${p.name} ${step.label} · 남은 ${pr.missing.length}` });
  }
  for (const p of rows) {
    const day = p.stage === 'deferred' ? p.hold?.recontactDate : '';
    if (day && day <= date) todo.push({ kind: 'prospect', id: 'prospect:' + p.id, title: `${p.name} 재신청 안내`, due: day, tone: date > day ? 'late' : 'warn', mine: false, target: 'prospects', ref: p.id });
  }
  return todo;
}

export function createTodayStore(transaction) {
  return {
    async today(dateValue, current) {
      const date = todayDate(dateValue);
      const month = date.slice(0, 7);
      return transaction(async q => {
        // Sync only with the server's own date; the requested date is for display and aggregation.
        const serverToday = seoulToday();
        if (month === serverToday.slice(0, 7)) await syncServiceMemos(q, current, serverToday, insertQuickMemo);
        const mineIds = new Set([current.me.id, ...current.assignees.filter(a => a.name === current.me.name).map(a => a.id)]);
        const memos = (await q(`SELECT m.id,m.title,m.related_name,m.due_date,m.assignee_id,s.kind AS service FROM work_quick_memos m
          LEFT JOIN service_change_memos s ON s.memo_id=m.id WHERE m.closed_at IS NULL AND m.deleted_at IS NULL
          AND (m.due_date IS NOT NULL OR m.created_at >= $1) ORDER BY m.due_date IS NULL,m.due_date,m.created_at DESC,m.id LIMIT $2`,
          [new Date(Date.parse(date + 'T00:00:00+09:00') - memoWindowDays * 86400000).toISOString(), memoLimit])).rows;
        const todo = memos.map(row => ({ kind: row.service ? 'service' : 'memo', id: row.id, title: row.title, due: row.due_date ?? null,
          tone: row.due_date ? dueTone(row.due_date, null, date) : 'todo', mine: mineIds.has(row.assignee_id),
          ...(row.related_name ? { related: row.related_name } : {}), target: row.service ? 'recipients' : 'memoSort' }));
        const auto = await autoSignals(q, month);
        const manual = new Map((await q('SELECT duty,ref,done_at FROM work_duty_checks WHERE month=$1', [month])).rows.map(r => [`${r.duty}:${r.ref}`, r.done_at]));
        const events = await staffEvents(q);
        const holidays = resolveHolidays(month.slice(0, 4), (await loadCareOverrides(q, month.slice(0, 4))).stored);
        const duties = dutiesFor(month, { holidays, hires: events.filter(e => e.kind === 'hire' && e.date.startsWith(month + '-')).map(e => ({ name: e.name, birth: e.birth, contractDate: e.date })), staffEvents: events }).map(duty => {
          const key = `${duty.id}:${duty.ref ?? ''}`;
          const autoAt = duty.kind === 'event' ? undefined : auto.get(duty.id);
          const doneAt = autoAt ?? manual.get(key) ?? null;
          const source = autoAt ? 'auto' : manual.has(key) ? 'manual' : null;
          const extra = duty.id === 'staffCounsel' ? { remaining: auto.counselRemaining ?? [] } : {};
          return { ...duty, ...extra, doneAt, source, tone: dueTone(duty.due, doneAt, date) };
        });
        // 이전 달에 기한이 든 신고 점검은 체크할 때까지 남긴다. 체크는 기한이 든 달에 저장되므로 month를 함께 보낸다.
        for (const past of monthsBefore(month, carryMonths)) {
          const checked = new Map((await q('SELECT duty,ref,done_at FROM work_duty_checks WHERE month=$1', [past])).rows.map(r => [`${r.duty}:${r.ref}`, r.done_at]));
          for (const duty of dutiesFor(past, { staffEvents: events })) {
            if (!staffDutyIds.includes(duty.id)) continue;
            const key = `${duty.id}:${duty.ref}`, doneAt = checked.get(key) ?? null;
            duties.push({ ...duty, month: past, doneAt, source: doneAt ? 'manual' : null, tone: dueTone(duty.due, doneAt, date) });
          }
        }
        for (const duty of duties) if (!duty.doneAt) todo.push({ kind: 'duty', id: `duty:${duty.id}:${duty.ref ?? ''}${duty.month ? ':' + duty.month : ''}`, title: duty.remaining?.length ? `${duty.title} · 남은 ${duty.remaining.length}명` : duty.title, due: duty.due,
          tone: duty.tone, mine: false, ...(duty.ref ? { related: duty.ref } : {}), target: dutyTargets[duty.id] });
        const missing = await rfidUnchecked(q, date);
        if (missing.length) todo.push({ kind: 'rfid', id: 'rfid', title: `RFID 점검 안 한 날 ${missing.length}일`, due: missing[0], tone: 'warn', mine: false, target: 'rfid' });
        const over = await limitOver(q, month);
        if (over) todo.push({ kind: 'limit', id: 'limit', title: `한도 초과 예상 ${over}명`, due: null, tone: 'late', mine: false, target: 'recipientServices' });
        const basics = await basicsMissing(q);
        if (basics) todo.push({ kind: 'basics', id: 'basics', title: `기초정보 보완 ${basics}명`, due: null, tone: 'warn', mine: false, target: 'recipients' });
        todo.push(...await prospectTodos(q, date));
        const requests = await unappliedPayrollRequests(q);
        if (requests) todo.push({ kind: 'payroll', id: 'payroll-requests', title: `급여 적용 요청 ${requests}건`, due: null, tone: 'warn', mine: false, target: 'payroll' });
        return { todo: sortTodo(todo, date), duties, rfidUnchecked: missing.length };
      });
    },
    async checkDuty(month, duty, body, current) {
      if (typeof month !== 'string' || !monthPattern.test(month)) throw workError(400, '월을 YYYY-MM으로 입력해 주세요.');
      if (!dutyIds.includes(duty)) throw workError(400, '업무를 확인해 주세요.');
      const ref = body?.ref ?? '';
      if (typeof ref !== 'string' || ref.length > 80 || /[\r\n]/.test(ref)) throw workError(400, '대상 이름을 확인해 주세요.');
      if (typeof body?.done !== 'boolean') throw workError(400, '완료 여부를 확인해 주세요.');
      return transaction(async q => {
        if (body.done) await q('INSERT INTO work_duty_checks(month,duty,ref,done_at,done_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(month,duty,ref) DO NOTHING RETURNING month',
          [month, duty, ref, new Date().toISOString(), current.me.id]);
        else await q('DELETE FROM work_duty_checks WHERE month=$1 AND duty=$2 AND ref=$3 RETURNING month', [month, duty, ref]);
        const row = (await q('SELECT done_at FROM work_duty_checks WHERE month=$1 AND duty=$2 AND ref=$3', [month, duty, ref])).rows[0];
        return { month, duty, ref, doneAt: row?.done_at ?? null };
      });
    },
    async dismissQuickMemo(idValue, body, current) {
      const id = workRequestId(idValue);
      const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
      if (!reason || reason.length > 200) throw workError(400, '닫는 사유를 200자까지 입력해 주세요.');
      return transaction(async q => {
        const row = (await q(`SELECT * FROM work_quick_memos WHERE id=$1${q.forUpdate ?? ''}`, [id])).rows[0];
        if (!row || row.deleted_at) throw workError(404, '메모를 찾을 수 없습니다.');
        if (row.closed_at) throw workError(409, '이미 닫힌 포스트잇입니다.');
        const at = new Date().toISOString();
        await q('UPDATE service_change_memos SET manual=1 WHERE memo_id=$1 RETURNING memo_id', [id]);
        await q('INSERT INTO work_quick_memo_dismissals(memo_id,reason,actor_id,actor_name,created_at) VALUES($1,$2,$3,$4,$5) RETURNING memo_id',
          [id, reason, current.me.id, current.me.name, at]);
        const saved = (await q('UPDATE work_quick_memos SET closed_at=$1,closed_by_name=$2 WHERE id=$3 RETURNING *', [at, current.me.name, id])).rows[0];
        return { id: saved.id, closedAt: saved.closed_at, closedByName: saved.closed_by_name, reason };
      });
    }
  };
}
