import { workError, newWorkId } from './work-tasks.mjs';
import { dueAssignee, dueFields, insertQuickMemo, memoTitle } from './work-quick-memos.mjs';
import { deadlineBucket } from '../shared/inbox-deadlines.mjs';

const statuses = ['unreviewed', 'scheduled', 'no_deadline'];
const sources = ['mail', 'notices', 'digest'];
const addressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const domainPattern = /^@[^\s@]+\.[^\s@]+$/;
const maxMemosPerReview = 20;
const staleAfterMs = 36 * 60 * 60 * 1000;
const staleMessage = '마지막 성공 후 36시간이 지났습니다.';

const senderRow = row => ({ id: row.id, pattern: row.pattern, label: row.label, createdAt: row.created_at });
const itemRow = row => ({ id: row.id, kind: row.kind, sourceKey: row.source_key, label: row.label, sender: row.sender, subject: row.subject,
  bodyText: row.body_text, linkUrl: row.link_url ?? null, receivedAt: row.received_at, status: row.status, reviewedBy: row.reviewed_by ?? null,
  reviewedAt: row.reviewed_at ?? null, version: Number(row.version), createdAt: row.created_at });
const linkedMemo = row => ({ id: row.id, title: row.title, dueDate: row.due_date ?? null, dueKind: row.due_kind ?? null, assigneeId: row.assignee_id ?? null,
  closedAt: row.closed_at ?? null, closedByName: row.closed_by_name ?? null, inboxItemId: row.inbox_item_id });
const attachmentRow = row => ({ id: row.id, filename: row.filename, mimeType: row.mime_type, size: Number(row.size), skippedReason: row.skipped_reason ?? null,
  hasContent: Boolean(row.has_content) });
const failureRow = row => ({ source: row.source, lastFailureAt: row.last_failure_at, lastSuccessAt: row.last_success_at ?? null, error: row.last_error ?? null });
// 기록된 실패와 함께, 실행 중 시간·메모리 제한으로 죽어 아무 기록도 못 남긴 작업도 보이도록 마지막 성공이 36시간보다 오래되면 실패로 본다.
const runFailures = async (q, now) => {
  const rows = (await q('SELECT * FROM inbox_runs ORDER BY source', [])).rows;
  return rows.flatMap(row => {
    if (row.last_failure_at && (!row.last_success_at || row.last_failure_at > row.last_success_at)) return [failureRow(row)];
    if (row.last_success_at && now.getTime() - Date.parse(row.last_success_at) > staleAfterMs) return [{ ...failureRow(row), error: staleMessage }];
    return [];
  });
};
const text = (value, label, max) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v || v.length > max) throw workError(400, `${label}을(를) ${max}자 이내로 입력해 주세요.`);
  return v;
};

export function createInboxStore(transaction) {
  const memosFor = async (q, ids) => {
    const byItem = new Map(ids.map(id => [id, []]));
    if (!ids.length) return byItem;
    const marks = ids.map((_, i) => `$${i + 1}`).join(',');
    const { rows } = await q(`SELECT id,title,due_date,due_kind,assignee_id,closed_at,closed_by_name,inbox_item_id FROM work_quick_memos
      WHERE deleted_at IS NULL AND inbox_item_id IN (${marks}) ORDER BY created_at,id`, ids);
    for (const row of rows) byItem.get(row.inbox_item_id)?.push(linkedMemo(row));
    return byItem;
  };
  const detail = async (q, id) => {
    const row = (await q('SELECT * FROM inbox_items WHERE id=$1', [id])).rows[0];
    if (!row) throw workError(404, '받은 연락을 찾을 수 없습니다.');
    const attachments = (await q('SELECT id,filename,mime_type,size,skipped_reason,(content IS NOT NULL) AS has_content FROM inbox_attachments WHERE item_id=$1 ORDER BY filename,id', [id])).rows;
    return { ...itemRow(row), attachments: attachments.map(attachmentRow), memos: (await memosFor(q, [id])).get(id) };
  };

  return {
    inboxSenders() {
      return transaction(async q => (await q('SELECT * FROM inbox_senders ORDER BY label,pattern', [])).rows.map(senderRow));
    },
    async saveInboxSender(body) {
      const pattern = text(body?.pattern, '발신처 주소', 200).toLowerCase();
      if (!addressPattern.test(pattern) && !domainPattern.test(pattern)) throw workError(400, '메일 주소(a@b.kr) 또는 도메인(@b.kr) 형식으로 입력해 주세요.');
      const label = text(body?.label, '이름', 80);
      return transaction(async q => {
        const row = (await q('INSERT INTO inbox_senders(id,pattern,label,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(pattern) DO NOTHING RETURNING *',
          [newWorkId(), pattern, label, new Date().toISOString()])).rows[0];
        if (!row) throw workError(409, '이미 등록된 발신처입니다.');
        return senderRow(row);
      });
    },
    deleteInboxSender(id) {
      return transaction(async q => {
        await q('DELETE FROM inbox_senders WHERE id=$1 RETURNING id', [id]);
        return { id };
      });
    },
    saveCollected(items) {
      return transaction(async q => {
        let saved = 0;
        for (const input of items) {
          const id = newWorkId();
          const row = (await q(`INSERT INTO inbox_items(id,kind,source_key,label,sender,subject,body_text,link_url,received_at,status,version,created_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'unreviewed',1,$10) ON CONFLICT(source_key) DO NOTHING RETURNING id`,
          [id, input.kind, input.sourceKey, input.label, input.sender, input.subject, input.bodyText ?? '', input.linkUrl ?? null, input.receivedAt, new Date().toISOString()])).rows[0];
          if (!row) continue;
          saved += 1;
          for (const file of input.attachments ?? []) {
            await q(`INSERT INTO inbox_attachments(id,item_id,filename,mime_type,size,content,skipped_reason) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
              [newWorkId(), id, file.filename, file.mimeType, file.size, file.content ?? null, file.skippedReason ?? null]);
          }
        }
        return { saved };
      });
    },
    async inboxRun(source) {
      if (!sources.includes(source)) throw workError(400, '알 수 없는 수집 종류입니다.');
      return transaction(async q => {
        const row = (await q('SELECT * FROM inbox_runs WHERE source=$1', [source])).rows[0];
        return { source, cursor: row?.cursor ?? null, lastSuccessAt: row?.last_success_at ?? null, lastFailureAt: row?.last_failure_at ?? null, lastError: row?.last_error ?? null };
      });
    },
    async recordInboxRun(source, result) {
      if (!sources.includes(source)) throw workError(400, '알 수 없는 수집 종류입니다.');
      const now = new Date().toISOString();
      return transaction(async q => {
        if (result.ok) {
          await q(`INSERT INTO inbox_runs(source,cursor,last_success_at) VALUES($1,$2,$3)
            ON CONFLICT(source) DO UPDATE SET cursor=COALESCE($2,inbox_runs.cursor),last_success_at=$3,last_error=NULL RETURNING source`, [source, result.cursor ?? null, now]);
        } else {
          // 실패여도 일부 출처가 읽혔으면 커서는 저장한다(last_success_at은 건드리지 않는다).
          await q(`INSERT INTO inbox_runs(source,cursor,last_failure_at,last_error) VALUES($1,$2,$3,$4)
            ON CONFLICT(source) DO UPDATE SET cursor=COALESCE($2,inbox_runs.cursor),last_failure_at=$3,last_error=$4 RETURNING source`,
          [source, result.cursor ?? null, now, String(result.error ?? '알 수 없는 오류').slice(0, 500)]);
        }
        return { source };
      });
    },
    async inboxList({ status = 'unreviewed', label } = {}) {
      if (status !== 'all' && !statuses.includes(status)) throw workError(400, '상태를 확인해 주세요.');
      return transaction(async q => {
        const conditions = [], values = [];
        if (status !== 'all') { values.push(status); conditions.push(`i.status=$${values.length}`); }
        if (label) { values.push(label); conditions.push(`i.label=$${values.length}`); }
        const { rows } = await q(`SELECT i.*,(SELECT COUNT(*) FROM inbox_attachments a WHERE a.item_id=i.id) AS attachment_count FROM inbox_items i
          ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY i.received_at DESC,i.id DESC`, values);
        const memos = await memosFor(q, rows.map(row => row.id));
        return rows.map(row => ({ ...itemRow(row), attachmentCount: Number(row.attachment_count), memos: memos.get(row.id) }));
      });
    },
    inboxItem(id) {
      return transaction(q => detail(q, id));
    },
    inboxAttachment(id) {
      return transaction(async q => {
        const row = (await q('SELECT filename,mime_type,content FROM inbox_attachments WHERE id=$1', [id])).rows[0];
        if (!row?.content) throw workError(404, '첨부 파일 내용이 없습니다.');
        return { filename: row.filename, mimeType: row.mime_type, content: Buffer.from(row.content) };
      });
    },
    async reviewInboxItem(id, body, current) {
      const decision = body?.decision;
      if (!['schedule', 'none', 'reopen'].includes(decision)) throw workError(400, '확인 결정을 확인해 주세요.');
      let memos = [];
      if (decision === 'schedule') {
        if (!Array.isArray(body.memos) || !body.memos.length || body.memos.length > maxMemosPerReview) throw workError(400, '포스트잇을 1개 이상 20개 이하로 입력해 주세요.');
        memos = body.memos.map(input => {
          if (!input?.dueDate) throw workError(400, '마감일을 입력해 주세요.');
          return { title: memoTitle(input.title), ...dueFields(input.dueDate, input.dueKind), assigneeId: dueAssignee(input.assigneeId, current) };
        });
      }
      return transaction(async q => {
        const row = (await q(`SELECT * FROM inbox_items WHERE id=$1${q.forUpdate ?? ''}`, [id])).rows[0];
        if (!row) throw workError(404, '받은 연락을 찾을 수 없습니다.');
        if (!Number.isInteger(body.version) || body.version !== Number(row.version)) throw workError(409, '다른 사용자가 이미 처리했습니다. 목록을 다시 불러와 주세요.');
        if (decision === 'none' && row.status !== 'unreviewed') throw workError(409, '확인 전인 항목만 "마감 없음"으로 정할 수 있습니다.');
        if (decision === 'reopen' && row.status !== 'no_deadline') throw workError(409, '"마감 없음"인 항목만 다시 열 수 있습니다.');
        if (decision === 'schedule' && row.status === 'no_deadline') throw workError(409, '"마감 없음" 항목은 먼저 다시 열어 주세요.');
        for (const memo of memos) {
          await insertQuickMemo(q, { id: newWorkId(), title: memo.title, relatedName: '', category: 'unclassified', dueDate: memo.dueDate,
            dueKind: memo.dueKind, assigneeId: memo.assigneeId, inboxItemId: id }, current);
        }
        const status = decision === 'schedule' ? 'scheduled' : decision === 'none' ? 'no_deadline' : 'unreviewed';
        await q('UPDATE inbox_items SET status=$1,reviewed_by=$2,reviewed_at=$3,version=version+1 WHERE id=$4 RETURNING id', [status, current.me.id, new Date().toISOString(), id]);
        return detail(q, id);
      });
    },
    inboxSummary(now = new Date()) {
      return transaction(async q => {
        const unreviewed = Number((await q("SELECT COUNT(*) AS n FROM inbox_items WHERE status='unreviewed'", [])).rows[0].n);
        return { unreviewed, failures: await runFailures(q, now) };
      });
    },
    digestData(today, now = new Date()) {
      return transaction(async q => {
        const failures = await runFailures(q, now);
        const memos = (await q(`SELECT id,title,due_date,due_kind,assignee_id,closed_at,closed_by_name,inbox_item_id FROM work_quick_memos
          WHERE due_date IS NOT NULL AND closed_at IS NULL AND deleted_at IS NULL ORDER BY due_date,created_at,id`, [])).rows.map(linkedMemo);
        const result = { failures, overdue: [], today: [], d3: [], d7: [] };
        // 지난 시행일은 'later'가 되어 요약에서 빠진다(지난 마감·제목 건수에 들어가지 않는다).
        for (const memo of memos) result[deadlineBucket(memo.dueDate, today, memo.dueKind ?? 'deadline')]?.push(memo);
        const unreviewed = (await q("SELECT id,label,subject,received_at FROM inbox_items WHERE status='unreviewed' ORDER BY received_at ASC,id", [])).rows
          .map(row => ({ id: row.id, label: row.label, subject: row.subject, receivedAt: row.received_at }));
        return { ...result, unreviewed };
      });
    }
  };
}
