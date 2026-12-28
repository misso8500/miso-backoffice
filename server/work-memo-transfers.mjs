import { randomUUID } from 'node:crypto';
import { workError } from './work-tasks.mjs';
import { cancelTaskPlans, journalEvent, workDate, workRequestId } from './work-journal.mjs';
import { memoTask, publicMemo, recordExecution } from './work-quick-memos.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { emptyRfidSettings } from '../shared/work-rfid.mjs';
import { deleteRequestedPayrollRequest, insertPayrollRequest, payrollRequestInput } from './payroll-requests.mjs';

const handled = () => workError(409, '이미 처리되어 되돌릴 수 없습니다.');
const conflict = () => workError(409, '동료가 이미 옮긴 포스트잇입니다.');
const destinations = ['task', 'journal', 'rfid', 'payroll'];

export const publicTransfer = (row, memoTitle) => ({
  id: row.id, memoId: row.memo_id, memoTitle, destination: row.destination, target: JSON.parse(row.target),
  createdAt: row.created_at, createdBy: row.created_by, undoneAt: row.undone_at ?? null
});

function transferInput(body, current) {
  if (!body || !destinations.includes(body.destination)) throw workError(400, '옮길 곳을 다시 선택해 주세요.');
  if (body.destination === 'task') return { destination: 'task', assigneeId: body.assigneeId, dueDate: body.dueDate };
  const assignee = current.assignees.find(person => person.id === body.assigneeId);
  if (!assignee) throw workError(400, '수행한 담당자의 이름 도장을 선택해 주세요.');
  if (body.destination === 'journal') return { destination: 'journal', assignee };
  if (body.destination === 'payroll') return { destination: 'payroll', assignee, request: payrollRequestInput(body) };
  if (typeof body.recipientId !== 'string' || !body.recipientId) throw workError(400, '수급자를 선택해 주세요.');
  return { destination: 'rfid', assignee, recipientId: body.recipientId, date: workDate(body.date) };
}

// 같은 곳으로 다시 옮기는 요청(재시도)인지 본다.
function sameRequest(row, input) {
  if (row.destination !== input.destination) return false;
  if (input.destination !== 'rfid') return true;
  const target = JSON.parse(row.target);
  return target.recipientId === input.recipientId && target.date === input.date;
}

async function appendRfidLine(q, input, line, current, now) {
  const month = input.date.slice(0, 7);
  if (!(await q(`SELECT id FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`, [input.recipientId])).rows.length) throw workError(404, '수급자를 찾을 수 없습니다.');
  await q('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES($1,$2,$3,0,$4,$5) ON CONFLICT(month,recipient_id) DO NOTHING RETURNING month',
    [month, input.recipientId, JSON.stringify({ settings: emptyRfidSettings(), records: {} }), current.me.id, now]);
  const old = (await q(`SELECT * FROM work_rfid_months WHERE month=$1 AND recipient_id=$2${q.forUpdate ?? ''}`, [month, input.recipientId])).rows[0];
  const value = JSON.parse(old.payload);
  const records = value.records ?? {};
  const day = records[input.date] ?? { checked: false, note: '' };
  const note = typeof day.note === 'string' && day.note.trim() ? `${day.note.trimEnd()}\n${line}` : line;
  records[input.date] = { ...day, checked: day.checked ?? false, note, updatedBy: current.me.id, updatedAt: now };
  await q('UPDATE work_rfid_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND recipient_id=$5 RETURNING month',
    [JSON.stringify({ settings: value.settings ?? emptyRfidSettings(), records, reviews: value.reviews ?? [] }), current.me.id, now, month, input.recipientId]);
  return { month, recipientId: input.recipientId, date: input.date, line };
}

// 이관 때 덧붙인 줄(target.line)만 RFID 비고에서 지운다. 그 줄이 없으면 이미 처리된 것으로 본다.
async function removeRfidLine(q, target, current, now) {
  const old = (await q(`SELECT * FROM work_rfid_months WHERE month=$1 AND recipient_id=$2${q.forUpdate ?? ''}`, [target.month, target.recipientId])).rows[0];
  if (!old) throw handled();
  const value = JSON.parse(old.payload);
  const records = value.records ?? {};
  const day = records[target.date];
  const lines = typeof day?.note === 'string' ? day.note.split('\n') : [];
  const index = lines.lastIndexOf(target.line);
  if (index < 0) throw handled();
  lines.splice(index, 1);
  records[target.date] = { ...day, note: lines.join('\n').trimEnd(), updatedBy: current.me.id, updatedAt: now };
  await q('UPDATE work_rfid_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND recipient_id=$5 RETURNING month',
    [JSON.stringify({ ...value, records }), current.me.id, now, target.month, target.recipientId]);
}

export function createMemoTransferStore(transaction, createTask, taskEvent) {
  async function cancelTask(q, taskId, actor, now, refuseCompleted) {
    const task = (await q(`SELECT * FROM work_tasks WHERE id=$1${q.forUpdate ?? ''}`, [taskId])).rows[0];
    if (!task || task.status === 'cancelled') return;
    if (refuseCompleted && task.completed_at) throw handled();
    const saved = (await q("UPDATE work_tasks SET status='cancelled',version=version+1,updated_by=$1,updated_at=$2 WHERE id=$3 RETURNING *", [actor, now, taskId])).rows[0];
    await taskEvent?.(q, saved, 'cancelled', actor);
    await cancelTaskPlans(q, taskId, actor);
  }
  async function voidJournal(q, id, actor, now) {
    const execution = (await q("UPDATE work_executions SET status='voided',version=version+1,updated_by=$1,updated_at=$2 WHERE id=$3 AND status='recorded' RETURNING *", [actor, now, id])).rows[0];
    if (execution) await journalEvent(q, 'execution', execution, 'voided', actor);
    const plan = (await q("UPDATE work_plans SET status='cancelled',version=version+1,updated_by=$1,updated_at=$2 WHERE id=$3 AND status='planned' RETURNING *", [actor, now, id])).rows[0];
    if (plan) await journalEvent(q, 'plan', plan, 'cancelled', actor);
  }

  return {
    async recentMemoTransfers(current, limit = 20) {
      const size = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
      return transaction(async q => (await q(`SELECT t.*,m.title AS memo_title FROM work_memo_transfers t JOIN work_quick_memos m ON m.id=t.memo_id
        ORDER BY t.created_at DESC,t.id DESC LIMIT $1`, [size])).rows.map(row => publicTransfer(row, row.memo_title)));
    },
    async undoMemoTransfer(transferId, current) {
      const id = workRequestId(transferId);
      return transaction(async q => {
        const found = (await q('SELECT memo_id FROM work_memo_transfers WHERE id=$1', [id])).rows[0];
        if (!found) throw workError(404, '이관 기록을 찾을 수 없습니다.');
        const memo = (await q(`SELECT * FROM work_quick_memos WHERE id=$1${q.forUpdate ?? ''}`, [found.memo_id])).rows[0];
        const row = (await q(`SELECT * FROM work_memo_transfers WHERE id=$1${q.forUpdate ?? ''}`, [id])).rows[0];
        if (row.undone_at) return { memo: publicMemo(memo, current.me.id), transfer: publicTransfer(row, memo.title) };
        const target = JSON.parse(row.target), now = new Date().toISOString(), actor = current.me.id;
        if (row.destination === 'task') await cancelTask(q, target.taskId, actor, now, true);
        else {
          if (row.destination === 'rfid') await removeRfidLine(q, target, current, now);
          if (row.destination === 'payroll') await deleteRequestedPayrollRequest(q, target.requestId);
          await voidJournal(q, row.id, actor, now);
          await cancelTask(q, row.id, actor, now, false);
        }
        const saved = (await q('UPDATE work_quick_memos SET closed_at=NULL,closed_by_name=NULL,task_id=NULL WHERE id=$1 RETURNING *', [memo.id])).rows[0];
        const undone = (await q('UPDATE work_memo_transfers SET undone_at=$1,undone_by=$2 WHERE id=$3 RETURNING *', [now, actor, id])).rows[0];
        return { memo: publicMemo(saved, actor), transfer: publicTransfer(undone, memo.title) };
      });
    },
    async transferQuickMemo(memoId, body, current) {
      const id = workRequestId(memoId);
      const input = transferInput(body, current);
      return transaction(async q => {
        const row = (await q(`SELECT * FROM work_quick_memos WHERE id=$1${q.forUpdate ?? ''}`, [id])).rows[0];
        if (!row || row.deleted_at) throw workError(404, '포스트잇을 찾을 수 없습니다.');
        const live = (await q('SELECT * FROM work_memo_transfers WHERE memo_id=$1 AND undone_at IS NULL', [id])).rows[0];
        if (live) {
          if (!sameRequest(live, input)) throw conflict();
          return { memo: publicMemo(row, current.me.id), transfer: publicTransfer(live, row.title) };
        }
        if (row.closed_at) throw conflict();
        const now = new Date(), iso = now.toISOString(), transferId = randomUUID();
        let target, taskId = null;
        if (input.destination === 'task') {
          const task = await memoTask(q, row, input, current, createTask, transferId);
          taskId = task.id;
          target = { taskId };
        } else {
          if (input.destination === 'rfid') target = await appendRfidLine(q, input, `[포스트잇] ${row.title}`, current, iso);
          if (input.destination === 'payroll') target = { requestId: (await insertPayrollRequest(q, { ...input.request, note: input.request.note || row.title }, current, iso, row.id)).id };
          const { plan, execution } = await recordExecution(q, row, input.assignee, current, now, createTask, transferId);
          if (input.destination === 'journal') target = { planId: plan.id, executionId: execution.id };
        }
        const saved = (await q('UPDATE work_quick_memos SET closed_at=$1,closed_by_name=$2,task_id=$3 WHERE id=$4 RETURNING *',
          [iso, input.assignee?.name ?? current.me.name, taskId, id])).rows[0];
        const transfer = (await q(`INSERT INTO work_memo_transfers(id,memo_id,destination,target,created_by,created_at)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING *`, [transferId, id, input.destination, JSON.stringify(target), current.me.id, iso])).rows[0];
        return { memo: publicMemo({ ...saved, stamp_assignee_id: input.assignee?.id ?? null }, current.me.id), transfer: publicTransfer(transfer, row.title) };
      });
    }
  };
}
