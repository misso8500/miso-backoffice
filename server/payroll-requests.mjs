import { randomUUID } from 'node:crypto';
import { workError } from './work-tasks.mjs';

// 급여 적용 요청: 포스트잇·직접 입력으로 생기고, 급여 담당이 [반영함]→[점검함]으로 앞으로만 넘긴다.
// 직원은 그 달 급여대장 인원(worker_key = 이름+생년월일 키)에서만 고른다. 주민번호는 다루지 않는다.

const MAX_AMOUNT = 100000000;
const NEXT = { requested: 'applied', applied: 'checked' };
const invalid = message => { throw workError(400, message); };
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const checkRequestMonth = month => {
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) invalid('귀속월을 확인해 주세요.');
  return month;
};

export const publicPayrollRequest = row => ({
  id: row.id, month: row.month, workerKey: row.worker_key, workerName: row.worker_name, item: row.item,
  amount: row.amount === null || row.amount === undefined ? null : Number(row.amount), note: row.note,
  sourceMemoId: row.source_memo_id ?? null, status: row.status,
  requestedBy: row.requested_by, requestedAt: row.requested_at, appliedBy: row.applied_by ?? null, appliedAt: row.applied_at ?? null,
  checkedBy: row.checked_by ?? null, checkedAt: row.checked_at ?? null, version: Number(row.version)
});

// 그 달 급여대장 인원: 근무시간 행, 없으면 확정·가져온 스냅샷의 줄.
export async function payrollWorkers(q, month) {
  const row = (await q('SELECT payload FROM payroll_months WHERE month=$1', [month])).rows[0];
  if (!row) return [];
  let payload;
  try { payload = JSON.parse(row.payload); } catch { return []; }
  const source = Array.isArray(payload?.rows) && payload.rows.length ? payload.rows : payload?.snapshot?.lines ?? [];
  const workers = new Map();
  for (const item of Array.isArray(source) ? source : []) {
    if (typeof item?.workerKey === 'string' && item.workerKey && !workers.has(item.workerKey)) workers.set(item.workerKey, String(item.workerName ?? ''));
  }
  return [...workers].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/** 입력 검사(형식만). 직원이 그 달 급여대장에 있는지는 insertPayrollRequest가 본다. */
export function payrollRequestInput(body) {
  if (!isObject(body)) invalid('급여 적용 요청을 확인해 주세요.');
  const month = checkRequestMonth(body.month);
  if (typeof body.workerKey !== 'string' || !body.workerKey || body.workerKey.length > 500) invalid('직원을 골라 주세요.');
  const item = typeof body.item === 'string' ? body.item.trim() : '';
  if (!item || item.length > 50) invalid('항목을 1~50자로 입력해 주세요.');
  const amount = body.amount === undefined || body.amount === null || body.amount === '' ? null : body.amount;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT)) invalid('금액은 0 이상 1억 이하 정수로 입력해 주세요.');
  const note = body.note === undefined ? '' : typeof body.note === 'string' ? body.note.trim() : invalid('메모를 확인해 주세요.');
  if (note.length > 500) invalid('메모는 500자까지 입력해 주세요.');
  return { month, workerKey: body.workerKey, item, amount, note };
}

export async function insertPayrollRequest(q, input, current, now, sourceMemoId = null, id = randomUUID()) {
  const worker = (await payrollWorkers(q, input.month)).find(person => person.key === input.workerKey);
  if (!worker) invalid('그 달 급여대장에 있는 직원을 골라 주세요.');
  return (await q(`INSERT INTO payroll_requests(id,month,worker_key,worker_name,item,amount,note,source_memo_id,status,requested_by,requested_at,version)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'requested',$9,$10,1) RETURNING *`,
  [id, input.month, worker.key, worker.name, input.item, input.amount, input.note, sourceMemoId, current.me.id, now])).rows[0];
}

/** 되돌리기: 아직 반영 전(requested)일 때만 지운다. 반영했거나 없으면 409. */
export async function deleteRequestedPayrollRequest(q, id) {
  const removed = await q("DELETE FROM payroll_requests WHERE id=$1 AND status='requested' RETURNING id", [id]);
  if (!removed.rowCount) throw workError(409, '이미 급여에 반영한 요청이라 되돌릴 수 없습니다.');
}

export async function unappliedPayrollRequests(q, month) {
  const sql = month ? "SELECT COUNT(*) AS n FROM payroll_requests WHERE status='requested' AND month=$1" : "SELECT COUNT(*) AS n FROM payroll_requests WHERE status='requested'";
  return Number((await q(sql, month ? [month] : [])).rows[0]?.n ?? 0);
}

export function createPayrollRequestStore(transaction) {
  return {
    async payrollRequests(month) {
      checkRequestMonth(month);
      return transaction(async q => ({
        requests: (await q('SELECT * FROM payroll_requests WHERE month=$1 ORDER BY requested_at,id', [month])).rows.map(publicPayrollRequest),
        workers: await payrollWorkers(q, month)
      }));
    },
    async createPayrollRequest(body, current) {
      const input = payrollRequestInput(body);
      return transaction(async q => publicPayrollRequest(await insertPayrollRequest(q, input, current, new Date().toISOString())));
    },
    async updatePayrollRequest(id, body, current) {
      if (typeof id !== 'string' || !id || id.length > 80) invalid('요청을 확인해 주세요.');
      if (!isObject(body) || !Number.isSafeInteger(body.version) || body.version < 1) invalid('조회 버전을 확인해 주세요.');
      if (!['applied', 'checked'].includes(body.status)) invalid('상태를 확인해 주세요.');
      return transaction(async q => {
        const row = (await q(`SELECT * FROM payroll_requests WHERE id=$1${q.forUpdate ?? ''}`, [id])).rows[0];
        if (!row) throw workError(404, '급여 적용 요청을 찾을 수 없습니다.');
        if (Number(row.version) !== body.version) throw workError(409, '다른 사용자가 먼저 바꿨습니다. 최신 자료를 확인해 주세요.');
        if (NEXT[row.status] !== body.status) throw workError(409, '상태는 요청 → 반영함 → 점검함 순서로만 바꿀 수 있습니다.');
        const now = new Date().toISOString(), column = body.status === 'applied' ? 'applied' : 'checked';
        const saved = await q(`UPDATE payroll_requests SET status=$1,${column}_by=$2,${column}_at=$3,version=version+1 WHERE id=$4 AND version=$5 RETURNING *`,
          [body.status, current.me.id, now, id, body.version]);
        if (!saved.rowCount) throw workError(409, '다른 사용자가 먼저 바꿨습니다. 최신 자료를 확인해 주세요.');
        return publicPayrollRequest(saved.rows[0]);
      });
    }
  };
}
