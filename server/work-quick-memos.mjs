import {syncServiceMemos} from './service-change-memos.mjs';
import { normalizeWorkTask, workCategories, workError } from './work-tasks.mjs';
import { executionFromRow, journalEvent, planFromRow, workDate, workRequestId } from './work-journal.mjs';
import { monthDates } from '../shared/work-traffic.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';

const pageSize = 30;
const selection = `SELECT m.id,m.author_id,m.title,m.related_name,m.category,m.author_name,m.created_at,m.closed_at,m.closed_by_name,m.task_id,m.due_date,m.due_kind,m.assignee_id,m.inbox_item_id,
  COALESCE(e.assignee_id,te.assignee_id) AS stamp_assignee_id,i.label AS source_label,s.kind AS service_change FROM work_quick_memos m LEFT JOIN service_change_memos s ON s.memo_id=m.id LEFT JOIN work_executions e ON e.id=m.id
  LEFT JOIN work_memo_transfers tr ON tr.memo_id=m.id AND tr.undone_at IS NULL AND tr.destination<>'task' LEFT JOIN work_executions te ON te.id=tr.id LEFT JOIN inbox_items i ON i.id=m.inbox_item_id`;
export const publicMemo = (row, viewerId) => ({
  id: row.id, title: row.title, relatedName: row.related_name, category: row.category || 'unclassified', authorName: row.author_name, createdAt: row.created_at,
  closedAt: row.closed_at, closedByName: row.closed_by_name, taskId: row.task_id, dueDate: row.due_date ?? null, dueKind: row.due_kind ?? null,
  assigneeId: row.assignee_id ?? null, inboxItemId: row.inbox_item_id ?? null, sourceLabel: row.source_label ?? null, stampAssigneeId: row.stamp_assignee_id ?? null,
  ...(row.service_change ? { serviceChange: row.service_change } : {}),
  ...(viewerId ? { canDelete: !row.closed_at && row.author_id === viewerId } : {})
});
const seoulHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hourCycle: 'h23' });
const seoulDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });

const dueKinds = ['deadline', 'effective'];
export function dueAssignee(value, current) {
  if (value === undefined || value === null || value === '') return null;
  if (!current.assignees.some(person => person.id === value)) throw workError(400, '지정된 세 명의 담당자 중에서 선택해 주세요.');
  return value;
}
export function dueFields(dueDate, dueKind) {
  if (dueDate === undefined || dueDate === null || dueDate === '') return { dueDate: null, dueKind: null };
  const kind = dueKind ?? 'deadline';
  if (!dueKinds.includes(kind)) throw workError(400, '마감 종류를 확인해 주세요.');
  return { dueDate: workDate(dueDate), dueKind: kind };
}
export function memoTitle(value) {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title || title.length > 200 || /[\r\n]/.test(title)) throw workError(400, '메모를 한 줄로 200자까지 입력해 주세요.');
  return title;
}

export async function insertQuickMemo(q, fields, current) {
  const row = (await q(`INSERT INTO work_quick_memos(id,title,related_name,category,author_id,author_name,created_at,due_date,due_kind,assignee_id,inbox_item_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [fields.id, fields.title, fields.relatedName ?? '', fields.category ?? 'unclassified', current.me.id, current.me.name, new Date().toISOString(),
      fields.dueDate ?? null, fields.dueKind ?? null, fields.assigneeId ?? null, fields.inboxItemId ?? null])).rows[0];
  if (row) return row;
  const existing = (await q('SELECT * FROM work_quick_memos WHERE id=$1', [fields.id])).rows[0];
  if (!existing) throw workError(404, '메모를 찾을 수 없습니다.');
  return existing;
}

// 포스트잇을 할 일로 만든다. 담당자 또는 기한이 있어야 한다.
export async function memoTask(q, row, body, current, createTask, id = row.id) {
  const input = normalizeWorkTask({ title: row.title, assigneeId: body.assigneeId, dueDate: body.dueDate,
    category: row.category, related: [], requestId: id }, [row.category]);
  if (!input.assigneeId && !input.dueDate) throw workError(400, '담당자 또는 기한을 지정해 주세요.');
  return createTask(q, input, current);
}

// 포스트잇을 오늘 업무일지 한 줄(완료된 할 일 + 계획 + 수행 기록)로 남긴다. id는 도장 흐름에서는 포스트잇 id, 이관에서는 이관 id다.
export async function recordExecution(q, row, assignee, current, now, createTask, id = row.id) {
  const date = seoulDate.format(now), iso = now.toISOString(), actor = current.me.id;
  const input = normalizeWorkTask({ title: row.title, assigneeId: assignee.id, category: row.category, related: [], requestId: id }, [row.category]);
  const task = await createTask(q, input, current, iso);
  const snapshot = JSON.stringify({ title: row.title, category: row.category, related: [], sourceMemoId: row.id });
  const planned = (await q(`INSERT INTO work_plans(id,task_id,assignee_id,work_date,period,snapshot,status,version,created_by,updated_by,created_at,updated_at)
    VALUES($1,$1,$2,$3,'unknown',$4,'planned',1,$5,$5,$6,$6) RETURNING *`, [id, assignee.id, date, snapshot, actor, iso])).rows[0];
  const performed = (await q(`INSERT INTO work_executions(id,task_id,plan_id,assignee_id,work_date,period,content,snapshot,status,version,created_by,updated_by,created_at,updated_at)
    VALUES($1,$1,$1,$2,$3,$4,$5,$6,'recorded',1,$7,$7,$8,$8) RETURNING *`,
    [id, assignee.id, date, Number(seoulHour.format(now)) < 12 ? 'morning' : 'afternoon', row.title, snapshot, actor, iso])).rows[0];
  await journalEvent(q, 'plan', planned, 'created', actor);
  await journalEvent(q, 'execution', performed, 'created', actor);
  return { task, plan: planFromRow(planned), execution: executionFromRow(performed) };
}

export function createQuickMemoStore(transaction, createTask) {
  async function read(q, id, lock = false) {
    const row = (await q(`SELECT * FROM work_quick_memos WHERE id=$1${lock ? q.forUpdate ?? '' : ''}`, [id])).rows[0];
    if (!row) throw workError(404, '메모를 찾을 수 없습니다.');
    return row;
  }

  return {
    quickMemos(closed, before, month = null, viewerId, current) {
      return transaction(async q => {
        const today=seoulToday();
        if(current&&!closed&&!before&&month===today.slice(0,7))await syncServiceMemos(q,current,today,insertQuickMemo);
        const order = closed && month === null ? 'closed_at' : 'created_at';
        const conditions = ['m.deleted_at IS NULL', closed ? 'm.closed_at IS NOT NULL' : 'm.closed_at IS NULL'];
        const values = [pageSize + 1];
        if (before) {
          const row = await read(q, workRequestId(before));
          values.push(row[order], row.id);
          conditions.push(`(m.${order} < $2 OR (m.${order} = $2 AND m.id < $3))`);
        }
        if (month !== null) {
          const first = workDate(month + '-01');
          const last = monthDates(month).at(-1);
          const start = new Date(first + 'T00:00:00+09:00').toISOString();
          const end = new Date(last + 'T23:59:59.999+09:00').toISOString();
          values.push(start, end);
          const inMonth = `m.created_at BETWEEN $${values.length - 1} AND $${values.length}`;
          conditions.push(!closed && month === seoulToday().slice(0, 7) ? `(${inMonth} OR m.due_date IS NOT NULL)` : inMonth);
        }
        const { rows } = await q(`${selection} WHERE ${conditions.join(' AND ')}
          ORDER BY m.${order} DESC,m.id DESC LIMIT $1`, values);
        const items = rows.slice(0, pageSize).map(row => publicMemo(row, viewerId));
        return { items, next: rows.length > pageSize ? items.at(-1).id : null };
      });
    },
    createQuickMemo(body, current, categories = workCategories) {
      const id = workRequestId(body.requestId);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title || title.length > 200 || /[\r\n]/.test(title)) throw workError(400, '메모를 한 줄로 200자까지 입력해 주세요.');
      const relatedName = body.relatedName ?? '';
      if (typeof relatedName !== 'string' || relatedName.length > 80 || /[\r\n]/.test(relatedName)) {
        throw workError(400, '관련자 이름을 한 줄로 80자까지 입력해 주세요.');
      }
      const category = body.category ?? 'unclassified';
      if (!categories.includes(category)) throw workError(400, '업무 구분을 다시 선택해 주세요.');
      const { dueDate, dueKind } = dueFields(body.dueDate, 'deadline');
      const assigneeId = dueAssignee(body.assigneeId, current);
      return transaction(async q => {
        const row = await insertQuickMemo(q, { id, title, relatedName: relatedName.trim(), category, dueDate, dueKind, assigneeId, inboxItemId: null }, current);
        if (row.deleted_at) throw workError(409, '이미 삭제된 메모입니다.');
        if (row.author_id !== current.me.id || row.title !== title || row.related_name !== relatedName.trim() || row.category !== category
          || (row.due_date ?? null) !== dueDate || (row.assignee_id ?? null) !== assigneeId) throw workError(409, '이미 사용된 메모 저장 요청입니다.');
        return publicMemo(row);
      });
    },
    async updateQuickMemoDue(id, body, current) {
      const due = body.dueDate === undefined ? null : dueFields(body.dueDate, body.dueKind);
      const assigneeId = body.assigneeId === undefined ? undefined : dueAssignee(body.assigneeId, current);
      const title = body.title === undefined ? undefined : memoTitle(body.title);
      return transaction(async q => {
        const row = await read(q, workRequestId(id), true);
        if (row.deleted_at || row.closed_at) throw workError(409, '완료되거나 삭제된 메모는 바꿀 수 없습니다.');
        await q('UPDATE service_change_memos SET manual=1 WHERE memo_id=$1',[id]);
        const saved = (await q('UPDATE work_quick_memos SET due_date=$1,due_kind=$2,assignee_id=$3,title=$4 WHERE id=$5 RETURNING *', [
          due ? due.dueDate : row.due_date, due ? due.dueKind : row.due_kind, assigneeId === undefined ? row.assignee_id : assigneeId, title ?? row.title, row.id])).rows[0];
        const source=(await q('SELECT kind FROM service_change_memos WHERE memo_id=$1',[id])).rows[0];
        return publicMemo({...saved,service_change:source?.kind}, current.me.id);
      });
    },
    deleteQuickMemo(id, current) {
      return transaction(async q => {
        const row = await read(q, workRequestId(id), true);
        if (row.author_id !== current.me.id) throw workError(403, '작성자만 포스트잇을 삭제할 수 있습니다.');
        if (row.closed_at) throw workError(409, '완료된 포스트잇은 삭제할 수 없습니다.');
        if (!row.deleted_at) {
          const now = new Date().toISOString();
          await q("UPDATE work_quick_memos SET deleted_at=$1,title='',related_name='' WHERE id=$2", [now, id]);
          // 받은 연락에 연결된 마지막 포스트잇(삭제 안 된 것)이 지워지면 그 연락이 추적에서 조용히 빠지지 않게 미확인으로 되돌린다.
          if (row.inbox_item_id) {
            const item = (await q(`SELECT status FROM inbox_items WHERE id=$1${q.forUpdate ?? ''}`, [row.inbox_item_id])).rows[0];
            const live = (await q('SELECT id FROM work_quick_memos WHERE inbox_item_id=$1 AND deleted_at IS NULL LIMIT 1', [row.inbox_item_id])).rows[0];
            if (item?.status === 'scheduled' && !live) {
              await q(`UPDATE inbox_items SET status='unreviewed',reviewed_by=$1,reviewed_at=$2,version=version+1 WHERE id=$3 RETURNING id`,
                [current.me.id, now, row.inbox_item_id]);
            }
          }
        }
        return { id };
      });
    },
    closeQuickMemo(id, body, current, convert) {
      const assignee = current.assignees.find(person => person.id === body.assigneeId);
      if (!convert && !assignee) throw workError(400, '수행한 담당자의 이름 도장을 선택해 주세요.');
      return transaction(async q => {
        const row = await read(q, workRequestId(id), true);
        if (row.deleted_at) throw workError(404, '삭제된 메모입니다.');
        if (row.closed_at) {
          if (convert && row.task_id) return { memo: publicMemo(row) };
          const existing = (await q('SELECT * FROM work_executions WHERE id=$1', [id])).rows[0];
          if (!convert && existing?.assignee_id === assignee.id && existing.status === 'recorded') {
            return { memo: publicMemo({ ...row, stamp_assignee_id: assignee.id }), execution: executionFromRow(existing) };
          }
          throw workError(409, '동료가 이미 처리한 메모입니다. 목록을 다시 확인해 주세요.');
        }
        let task, plan, execution;
        const now = new Date();
        if (convert) {
          task = await memoTask(q, row, body, current, createTask);
        } else {
          ({ task, plan, execution } = await recordExecution(q, row, assignee, current, now, createTask));
        }
        const saved = (await q(`UPDATE work_quick_memos SET closed_at=$1,closed_by_name=$2,task_id=$3
          WHERE id=$4 RETURNING *`, [now.toISOString(), convert ? current.me.name : assignee.name, convert ? task.id : null, id])).rows[0];
        return { memo: publicMemo({ ...saved, stamp_assignee_id: execution?.assigneeId }), task, plan, execution };
      });
    }
  };
}
