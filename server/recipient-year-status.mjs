// 수급자 현황.
// - 연도별: for each month of a year, which recipients were "이 달의 수급자" (recipient_service_months)
//   and whether each had a caregiver matched (recipient_service_workers). Only the fact of a match is
//   reported, never who. Cells can be edited from the table: the changes go through the same
//   service-month save as the 서비스 매칭 screen, all months in one transaction.
// - 월별: the recipients of one month with 인정번호·감경구분·서비스 구분·계약 기간·매칭 여부·라운딩.
import { workError } from './work-tasks.mjs';
import { institutionInfo } from './institution-info.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { createRecipientServiceMonthStore } from './recipient-service-months.mjs';

const validYear = year => Number.isInteger(year) && year >= 2000 && year <= 2999;
const validMonth = month => typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && validYear(Number(month.slice(0, 4)));
export const monthsOf = year => Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
const hasWorker = payload => JSON.parse(payload).some(item => item?.workerId);
const byName = (a, b) => a.name.localeCompare(b.name, 'ko') || (a.birthDate ?? '').localeCompare(b.birthDate ?? '') || a.id.localeCompare(b.id);

// selections: [{ month, recipient_ids, version }]; workerRows: [{ month, recipient_id, payload }];
// recipients: [{ id, name, birth_date, care_grade, service_type }] (deleted ones already left out).
export function yearStatusOf(year, { selections, workerRows, recipients }) {
  const months = monthsOf(year);
  const chosen = new Map(selections.map(row => [row.month, new Set(JSON.parse(row.recipient_ids))]));
  const versions = new Map(selections.map(row => [row.month, Number(row.version ?? 0)]));
  const matched = new Set(workerRows.filter(row => hasWorker(row.payload)).map(row => `${row.month}|${row.recipient_id}`));
  const rows = [];
  for (const person of recipients) {
    const cells = months.map(month => chosen.get(month)?.has(person.id)
      ? (matched.has(`${month}|${person.id}`) ? 'matched' : 'unmatched') : null);
    if (!cells.some(Boolean)) continue;
    rows.push({
      id: person.id, name: person.name, birthDate: person.birth_date || '', careGrade: person.care_grade || '', serviceType: person.service_type || '',
      cells, servedMonths: cells.filter(Boolean).length, unmatchedMonths: cells.filter(cell => cell === 'unmatched').length,
    });
  }
  rows.sort(byName);
  const monthSummary = months.map((month, index) => ({
    month, saved: chosen.has(month), version: versions.get(month) ?? 0,
    served: rows.filter(row => row.cells[index]).length,
    unmatched: rows.filter(row => row.cells[index] === 'unmatched').length,
  }));
  const unmatched = months.flatMap((month, index) => rows.filter(row => row.cells[index] === 'unmatched')
    .map(row => ({ month, recipientId: row.id, name: row.name, birthDate: row.birthDate })));
  // Everyone who could be added to the table (for 수급자 추가).
  const people = recipients.map(person => ({ id: person.id, name: person.name, birthDate: person.birth_date || '', careGrade: person.care_grade || '' })).sort(byName);
  return { months: monthSummary, rows, unmatched, recipients: people };
}

export const roundingLabels = { unplanned: '미계획', coordinating: '일정조율', paperwork: '서류작업', visited: '방문완료' };

// One month: serviceMonth is the service-month store result (rows with checked, workers, rounding;
// assignees); details are the extra recipient columns by id.
export function monthStatusOf(serviceMonth, details) {
  const assignees = new Map(serviceMonth.assignees.map(person => [person.id, person.name]));
  const rows = serviceMonth.rows.filter(row => row.checked).map(row => {
    const extra = details.get(row.id) ?? {};
    const rounding = row.rounding ?? {};
    return {
      id: row.id, name: row.name, birthDate: extra.birth_date || '', careGrade: row.careGrade || '',
      careNumber: extra.long_term_care_number || '', reductionType: extra.reduction_type || '', serviceType: extra.service_type || '',
      contractStart: row.serviceStartDate || '', contractEnd: row.serviceEndDate || '',
      matched: row.workers.some(item => item?.workerId),
      rounding: { status: rounding.status || 'unplanned', label: roundingLabels[rounding.status] ?? '미계획', date: rounding.date || '', assignee: assignees.get(rounding.assigneeId) || '' },
    };
  }).sort(byName);
  return { saved: serviceMonth.version > 0 || serviceMonth.updatedAt !== null, rows };
}

function readChanges(year, body) {
  const changes = body?.changes, versions = body?.versions;
  if (!Array.isArray(changes) || !changes.length || changes.length > 2000 || !versions || typeof versions !== 'object') invalid();
  const seen = new Set();
  return changes.map(change => {
    const month = change?.month, recipientId = change?.recipientId;
    if (!validMonth(month) || Number(month.slice(0, 4)) !== year || typeof recipientId !== 'string' || !recipientId || recipientId.length > 100 ||
        typeof change.selected !== 'boolean' || seen.has(`${month}|${recipientId}`) || !Number.isInteger(versions[month]) || versions[month] < 0) invalid();
    if (change.workers !== undefined && (!Array.isArray(change.workers) || change.workers.length > 30)) invalid();
    if (change.workers !== undefined && !change.selected) throw workError(400, '이 달의 수급자로 선정한 달에만 요양보호사를 연결할 수 있습니다.');
    seen.add(`${month}|${recipientId}`);
    return { month, recipientId, selected: change.selected, workers: change.workers };
  });
}
function invalid() { throw workError(400, '저장할 수급자 현황 변경 내용을 확인해 주세요.'); }

export function createRecipientYearStatusStore(transaction) {
  async function load(q, year) {
    const range = [`${year}-01`, `${year}-12`];
    const selections = (await q('SELECT month,recipient_ids,version FROM recipient_service_months WHERE month BETWEEN $1 AND $2', range)).rows;
    const workerRows = (await q('SELECT month,recipient_id,payload FROM recipient_service_workers WHERE month BETWEEN $1 AND $2', range)).rows;
    const recipients = (await q(`SELECT id,name,birth_date,care_grade,service_type FROM recipients WHERE ${recipientNotDeleted()}`, [])).rows;
    return { year, institution: await institutionInfo(q), ...yearStatusOf(year, { selections, workerRows, recipients }) };
  }
  return {
    async recipientYearStatus(value) {
      const year = Number(value);
      if (!validYear(year)) throw workError(400, '연도를 확인해 주세요.');
      return transaction(q => load(q, year));
    },
    // Edits from the year table: per month, the full 이 달의 수급자 list and the changed caregiver links
    // go through saveRecipientServiceMonth (same checks as 서비스 매칭). Any failure rolls back every month.
    async saveRecipientYearStatus(value, body, current) {
      const year = Number(value);
      if (!validYear(year)) throw workError(400, '연도를 확인해 주세요.');
      const changes = readChanges(year, body);
      return transaction(async q => {
        const months = createRecipientServiceMonthStore(fn => fn(q));
        for (const month of [...new Set(changes.map(change => change.month))].sort()) {
          const now = await months.recipientServiceMonth(month);
          if (now.version !== body.versions[month]) throw workError(409, `${Number(month.slice(5))}월 목록을 다른 화면에서 바꾸었습니다. 변경 내용은 유지됩니다. 새로고침 후 다시 확인해 주세요.`);
          const ids = new Set(now.rows.filter(row => row.checked).map(row => row.id));
          const own = changes.filter(change => change.month === month);
          for (const change of own) change.selected ? ids.add(change.recipientId) : ids.delete(change.recipientId);
          const workerAssignments = own.filter(change => change.workers !== undefined).map(change => ({ recipientId: change.recipientId, workers: change.workers }));
          await months.saveRecipientServiceMonth(month, { version: now.version, recipientIds: [...ids], workerAssignments }, current);
        }
        return load(q, year);
      });
    },
    async recipientMonthStatus(month) {
      if (!validMonth(month)) throw workError(400, '연도와 월을 확인해 주세요.');
      return transaction(async q => {
        const serviceMonth = await createRecipientServiceMonthStore(fn => fn(q)).recipientServiceMonth(month);
        const details = new Map((await q(`SELECT id,birth_date,long_term_care_number,reduction_type,service_type FROM recipients WHERE ${recipientNotDeleted()}`, [])).rows.map(row => [row.id, row]));
        return { month, institution: await institutionInfo(q), ...monthStatusOf(serviceMonth, details) };
      });
    },
  };
}
