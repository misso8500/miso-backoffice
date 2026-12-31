import { workError } from './work-tasks.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { roundingValue } from './recipient-service-rounding.mjs';
import { rfidMonthDates, rfidScheduled } from '../shared/work-rfid.mjs';

const monthPattern = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
export const historyMonths = (to, count) => {
  const [year, month] = to.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - index, 1));
    return date.toISOString().slice(0, 7);
  });
};
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

// One recipient's service history across several months: whether they were a service target,
// matched caregivers, rounding, RFID checks and copay. A fixed number of queries covers every
// month, so the cost does not grow with the number of months shown.
export function createRecipientMonthHistoryStore(transaction) {
  return {
    async recipientMonthHistory(recipientId, to, count = 6) {
      if (typeof recipientId !== 'string' || !recipientId) throw workError(400, '수급자를 선택해 주세요.');
      if (!monthPattern.test(to ?? '')) throw workError(400, '조회 월을 확인해 주세요.');
      if (!Number.isInteger(count) || count < 1 || count > 12) throw workError(400, '조회 개월 수를 확인해 주세요.');
      const months = historyMonths(to, count), from = months.at(-1);
      return transaction(async q => {
        const person = (await q(`SELECT * FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`, [recipientId])).rows[0];
        if (!person) throw workError(404, '수급자를 찾을 수 없습니다.');
        const range = [from, to];
        const selections = (await q('SELECT month,recipient_ids FROM recipient_service_months WHERE month BETWEEN $1 AND $2', range)).rows;
        const workers = (await q('SELECT month,payload FROM recipient_service_workers WHERE recipient_id=$1 AND month BETWEEN $2 AND $3', [recipientId, ...range])).rows;
        const rounding = (await q('SELECT * FROM recipient_service_rounding WHERE recipient_id=$1 AND month BETWEEN $2 AND $3', [recipientId, ...range])).rows;
        const tasks = (await q('SELECT v.month AS visit_month,t.* FROM work_visit_tasks v JOIN work_tasks t ON t.id=v.task_id WHERE v.recipient_id=$1 AND v.month BETWEEN $2 AND $3', [recipientId, ...range])).rows;
        const rfid = (await q('SELECT month,payload FROM work_rfid_months WHERE recipient_id=$1 AND month BETWEEN $2 AND $3', [recipientId, ...range])).rows;
        const copay = (await q('SELECT month,payload FROM copay_months WHERE month BETWEEN $1 AND $2', range)).rows;
        const matches = new Map(workers.map(row => [row.month, parse(row.payload, [])]));
        const workerIds = [...new Set([...matches.values()].flat().map(item => item?.workerId).filter(Boolean))];
        const names = new Map();
        const contractIds = workerIds.filter(id => !id.startsWith('staff:'));
        if (contractIds.length) {
          const placeholders = contractIds.map((_, index) => `$${index + 1}`).join(',');
          for (const row of (await q(`SELECT id,worker_name FROM employment_contracts WHERE id IN (${placeholders})`, contractIds)).rows) names.set(row.id, row.worker_name);
        }
        const profileIds = workerIds.filter(id => id.startsWith('staff:')).map(id => id.slice(6));
        if (profileIds.length) {
          const placeholders = profileIds.map((_, index) => `$${index + 1}`).join(',');
          for (const row of (await q(`SELECT id,payload FROM staff_directory_profiles WHERE id IN (${placeholders})`, profileIds)).rows) names.set(`staff:${row.id}`, parse(row.payload, {}).name || '');
        }
        const span = { serviceStartDate: person.service_start_date || '', serviceEndDate: person.service_end_date || '' };
        return {
          recipientId, name: person.name, months: months.map(month => {
            const selection = selections.find(row => row.month === month);
            const task = tasks.find(row => row.visit_month === month);
            const roundingRow = rounding.find(row => row.month === month);
            const rfidRow = rfid.find(row => row.month === month);
            const rfidPayload = rfidRow ? parse(rfidRow.payload, null) : null;
            const copayRows = parse(copay.find(row => row.month === month)?.payload ?? 'null', null)?.rows?.filter(row => row.recipientId === recipientId) ?? [];
            const due = copayRows.reduce((sum,r)=>sum+Number(r.sourceTotal ?? (Number(r.copay || 0)+Number(r.extra || 0))),0);
            const payments = copayRows.flatMap(r=>r.payment?[r.payment]:[]);
            const value = roundingRow || task ? roundingValue(roundingRow, task) : null;
            return {
              month,
              selected: selection ? parse(selection.recipient_ids, []).includes(recipientId) : false,
              workers: (matches.get(month) ?? []).filter(item => item?.workerId).map(item => ({ name: names.get(item.workerId) || '확인 필요', serviceType: item.serviceType || '' })),
              rounding: value ? { status: value.status, date: value.date, plannedDate: value.plannedDate } : null,
              rfid: rfidPayload ? {
                scheduled: rfidMonthDates(month).filter(date => rfidScheduled(date, rfidPayload.settings, span)).length,
                checked: Object.values(rfidPayload.records ?? {}).filter(record => record?.checked).length
              } : null,
              copay: copayRows.length ? { due, paid: payments.length ? payments.reduce((sum,p)=>sum+p.amount,0) : null, paidDate: payments.map(p=>p.date).sort().at(-1) ?? '' } : null
            };
          })
        };
      });
    }
  };
}
