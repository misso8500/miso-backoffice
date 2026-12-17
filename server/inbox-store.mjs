import { workError, newWorkId } from './work-tasks.mjs';
import { dueAssignee, dueFields, insertQuickMemo, memoTitle } from './work-quick-memos.mjs';
import { deadlineBucket } from '../shared/inbox-deadlines.mjs';
import { senderMatches } from './inbox-mail.mjs';
import { filterDescription } from '../shared/inbox-filters.mjs';

const statuses = ['unreviewed', 'scheduled', 'no_deadline', 'dismissed'];
const sources = ['mail', 'notices', 'digest'];
const addressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const domainPattern = /^@[^\s@]+\.[^\s@]+$/;
const maxMemosPerReview = 20;
const staleAfterMs = 36 * 60 * 60 * 1000;
const staleMessage = '마지막 성공 후 36시간이 지났습니다.';
const maxBatch = 200;
const dayMs = 24 * 60 * 60 * 1000;
const staleItemMessage = '다른 사용자가 이미 처리했습니다. 목록을 다시 불러와 주세요.';

const senderRow = row => ({ id: row.id, pattern: row.pattern, label: row.label, createdAt: row.created_at });
const itemRow = row => ({ id: row.id, kind: row.kind, sourceKey: row.source_key, label: row.label, sender: row.sender, subject: row.subject,
  bodyText: row.body_text, linkUrl: row.link_url ?? null, receivedAt: row.received_at, status: row.status, reviewedBy: row.reviewed_by ?? null,
  reviewedAt: row.reviewed_at ?? null, reviewedByName: row.reviewed_by_name ?? null, version: Number(row.version), createdAt: row.created_at,
  dismissedReason: row.dismissed_reason ?? null, dismissedRule: row.dismissed_rule ?? null, dismissedRuleId: row.dismissed_rule_id ?? null });
const filterRow = row => ({ id: row.id, field: row.field, pattern: row.pattern, createdAt: row.created_at });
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

// 제목은 공백을 하나로 줄이고 앞뒤를 자른 뒤 대소문자 없이 비교한다.
const squash = value => String(value ?? '').replace(/\s+/g, ' ').trim();
/** The first rule a collected item matches, or null. Sender rules only apply to mail. */
export function filterMatch(item, filters) {
  const subject = squash(item.subject).toLowerCase();
  for (const filter of filters) {
    if (filter.field === 'subject' && subject.includes(squash(filter.pattern).toLowerCase())) return filter;
    if (filter.field === 'sender' && item.kind === 'mail' && senderMatches(item.sender, [{ pattern: filter.pattern, label: '' }])) return filter;
  }
  return null;
}
function filterInput(body) {
  const field = body?.field;
  if (field !== 'subject' && field !== 'sender') throw workError(400, '규칙 종류를 확인해 주세요.');
  const raw = typeof body?.pattern === 'string' ? squash(body.pattern) : '';
  if (!raw || raw.length > 100) throw workError(400, '규칙에 쓸 말을 100자 이내로 입력해 주세요.');
  if (field === 'subject') return { field, pattern: raw };
  const pattern = raw.toLowerCase();
  if (!addressPattern.test(pattern) && !domainPattern.test(pattern)) throw workError(400, '메일 주소(a@b.kr) 또는 도메인(@b.kr) 형식으로 입력해 주세요.');
  return { field, pattern };
}
function itemRefs(body, verb) {
  const items = body?.items;
  if (!Array.isArray(items) || !items.length || items.length > maxBatch) throw workError(400, `${verb} 연락을 1건 이상 ${maxBatch}건 이하로 골라 주세요.`);
  if (items.some(ref => typeof ref?.id !== 'string' || !ref.id || !Number.isInteger(ref.version))) throw workError(400, `${verb} 연락을 확인해 주세요.`);
  if (new Set(items.map(ref => ref.id)).size !== items.length) throw workError(400, `같은 연락이 두 번 들어 있습니다.`);
  return items;
}
const liveFilters = async q => (await q('SELECT * FROM inbox_filters WHERE deleted_at IS NULL ORDER BY created_at,id', [])).rows;
// 살아 있는 같은 규칙이 있으면 그것을, 없으면 새로 넣은 규칙을 돌려준다.
async function addFilter(q, input) {
  const same = (await liveFilters(q)).find(row => row.field === input.field && row.pattern.toLowerCase() === input.pattern.toLowerCase());
  if (same) return { row: same, existed: true };
  const row = (await q('INSERT INTO inbox_filters(id,field,pattern,created_at) VALUES($1,$2,$3,$4) RETURNING *', [newWorkId(), input.field, input.pattern, new Date().toISOString()])).rows[0];
  return { row, existed: false };
}
// Locks every chosen item and checks it before anything changes, so one problem cancels the whole batch.
// Rows are locked in id order so two overlapping batches cannot deadlock each other on Postgres.
async function lockItems(q, refs, allowed, statusMessage) {
  for (const ref of [...refs].sort((a, b) => a.id.localeCompare(b.id))) {
    const row = (await q(`SELECT id,status,version FROM inbox_items WHERE id=$1${q.forUpdate ?? ''}`, [ref.id])).rows[0];
    if (!row) throw workError(404, '받은 연락을 찾을 수 없습니다. 목록을 다시 불러와 주세요.');
    if (ref.version !== Number(row.version)) throw workError(409, staleItemMessage);
    if (!allowed.includes(row.status)) throw workError(409, statusMessage(row.status));
  }
}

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
    const row = (await q(`SELECT i.*,m.name AS reviewed_by_name FROM inbox_items i LEFT JOIN work_members m ON m.id=i.reviewed_by WHERE i.id=$1`, [id])).rows[0];
    if (!row) throw workError(404, '받은 연락을 찾을 수 없습니다.');
    const ruleActive = row.dismissed_rule_id ? Boolean((await q('SELECT id FROM inbox_filters WHERE id=$1 AND deleted_at IS NULL', [row.dismissed_rule_id])).rows[0]) : false;
    const attachments = (await q('SELECT id,filename,mime_type,size,skipped_reason,(content IS NOT NULL) AS has_content FROM inbox_attachments WHERE item_id=$1 ORDER BY filename,id', [id])).rows;
    return { ...itemRow(row), dismissedRuleActive: ruleActive, attachments: attachments.map(attachmentRow), memos: (await memosFor(q, [id])).get(id) };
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
    inboxFilters() {
      return transaction(async q => (await liveFilters(q)).map(filterRow));
    },
    async saveInboxFilter(body) {
      const input = filterInput(body);
      return transaction(async q => {
        const { row, existed } = await addFilter(q, input);
        if (existed) throw workError(409, '이미 있는 규칙입니다.');
        return filterRow(row);
      });
    },
    deleteInboxFilter(id) {
      return transaction(async q => {
        const row = (await q('SELECT id,deleted_at FROM inbox_filters WHERE id=$1', [id])).rows[0];
        if (!row) throw workError(404, '규칙을 찾을 수 없습니다.');
        if (!row.deleted_at) await q('UPDATE inbox_filters SET deleted_at=$1 WHERE id=$2 RETURNING id', [new Date().toISOString(), id]);
        return { id };
      });
    },
    async dismissInboxItems(body, current) {
      const refs = itemRefs(body, '정리할');
      const rule = body.rule == null ? null : filterInput(body.rule);
      return transaction(async q => {
        await lockItems(q, refs, ['unreviewed', 'no_deadline'], status => status === 'scheduled'
          ? '포스트잇이 이어진 연락은 정리할 수 없습니다.' : '이미 정리된 연락이 섞여 있습니다. 목록을 다시 불러와 주세요.');
        const added = rule ? (await addFilter(q, rule)).row : null;
        const now = new Date().toISOString();
        for (const ref of refs) {
          await q(`UPDATE inbox_items SET status='dismissed',dismissed_reason='manual',dismissed_rule=NULL,dismissed_rule_id=NULL,reviewed_by=$1,reviewed_at=$2,version=version+1
            WHERE id=$3 RETURNING id`, [current.me.id, now, ref.id]);
        }
        return { dismissed: refs.length, ...(added ? { rule: filterRow(added) } : {}) };
      });
    },
    async restoreInboxItems(body, current) {
      const refs = itemRefs(body, '되돌릴');
      return transaction(async q => {
        await lockItems(q, refs, ['dismissed'], () => '정리된 연락만 되돌릴 수 있습니다. 목록을 다시 불러와 주세요.');
        const now = new Date().toISOString();
        for (const ref of refs) {
          await q(`UPDATE inbox_items SET status='unreviewed',dismissed_reason=NULL,dismissed_rule=NULL,dismissed_rule_id=NULL,reviewed_by=$1,reviewed_at=$2,version=version+1
            WHERE id=$3 RETURNING id`, [current.me.id, now, ref.id]);
        }
        return { restored: refs.length };
      });
    },
    saveCollected(items) {
      return transaction(async q => {
        let saved = 0;
        const filters = await liveFilters(q);
        for (const input of items) {
          const id = newWorkId(), now = new Date().toISOString();
          // 규칙에 맞는 연락은 지우지 않고 정리됨으로 넣는다(처음 맞은 규칙 하나만 기록).
          const hit = filterMatch(input, filters);
          const row = (await q(`INSERT INTO inbox_items(id,kind,source_key,label,sender,subject,body_text,link_url,received_at,status,version,created_at,reviewed_at,dismissed_reason,dismissed_rule,dismissed_rule_id)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,$12,$13,$14,$15) ON CONFLICT(source_key) DO NOTHING RETURNING id`,
          [id, input.kind, input.sourceKey, input.label, input.sender, input.subject, input.bodyText ?? '', input.linkUrl ?? null, input.receivedAt,
            hit ? 'dismissed' : 'unreviewed', now, hit ? now : null, hit ? 'rule' : null, hit ? filterDescription(hit) : null, hit ? hit.id : null])).rows[0];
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
    /** Of these source keys, the ones already saved, with their body (장기요양정보시스템 글이 본문을 받았는지 보려고). */
    async inboxBodies(sourceKeys) {
      if (!sourceKeys.length) return [];
      return transaction(async q => {
        const marks = sourceKeys.map((_, i) => `$${i + 1}`).join(',');
        const { rows } = await q(`SELECT id,source_key,body_text FROM inbox_items WHERE source_key IN (${marks})`, sourceKeys);
        return rows.map(row => ({ id: row.id, sourceKey: row.source_key, bodyText: row.body_text }));
      });
    },
    /** Puts a fetched body on a saved item; the version stays so an open review form is not knocked out. */
    async fillInboxBody(sourceKey, bodyText, skipped = []) {
      return transaction(async q => {
        const item = (await q('SELECT id FROM inbox_items WHERE source_key=$1', [sourceKey])).rows[0];
        if (!item) throw workError(404, '받은 연락을 찾을 수 없습니다.');
        await q('UPDATE inbox_items SET body_text=$1 WHERE id=$2 RETURNING id', [bodyText, item.id]);
        for (const file of skipped) {
          if ((await q('SELECT id FROM inbox_attachments WHERE item_id=$1 AND filename=$2', [item.id, file.filename])).rows[0]) continue;
          await q(`INSERT INTO inbox_attachments(id,item_id,filename,mime_type,size,content,skipped_reason) VALUES($1,$2,$3,$4,$5,NULL,$6) RETURNING id`,
            [newWorkId(), item.id, file.filename, file.mimeType, file.size, file.skippedReason]);
        }
        return { id: item.id };
      });
    },
    /** One attachment for a saved item; the same file name twice keeps the first. */
    async addInboxAttachment(sourceKey, file) {
      return transaction(async q => {
        const item = (await q('SELECT id FROM inbox_items WHERE source_key=$1', [sourceKey])).rows[0];
        if (!item) throw workError(404, '받은 연락을 찾을 수 없습니다.');
        const found = (await q('SELECT id FROM inbox_attachments WHERE item_id=$1 AND filename=$2', [item.id, file.filename])).rows[0];
        if (found) return { id: found.id, added: false };
        const id = newWorkId();
        await q(`INSERT INTO inbox_attachments(id,item_id,filename,mime_type,size,content,skipped_reason) VALUES($1,$2,$3,$4,$5,$6,NULL) RETURNING id`,
          [id, item.id, file.filename, file.mimeType, file.size, file.content]);
        return { id, added: true };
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
        if (status === 'all') conditions.push("i.status<>'dismissed'");
        const { rows } = await q(`SELECT i.*,m.name AS reviewed_by_name,(SELECT COUNT(*) FROM inbox_attachments a WHERE a.item_id=i.id) AS attachment_count
          FROM inbox_items i LEFT JOIN work_members m ON m.id=i.reviewed_by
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
        if (!Number.isInteger(body.version) || body.version !== Number(row.version)) throw workError(409, staleItemMessage);
        if (row.status === 'dismissed') throw workError(409, '먼저 미확인으로 되돌려 주세요.');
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
        const dismissed = Number((await q("SELECT COUNT(*) AS n FROM inbox_items WHERE status='dismissed'", [])).rows[0].n);
        return { unreviewed, dismissed, failures: await runFailures(q, now) };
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
        // 지난 24시간 안에 규칙으로 정리되어 저장된 것(되돌린 것은 빠진다).
        const autoDismissed = Number((await q("SELECT COUNT(*) AS n FROM inbox_items WHERE status='dismissed' AND dismissed_reason='rule' AND reviewed_at>$1",
          [new Date(now.getTime() - dayMs).toISOString()])).rows[0].n);
        return { ...result, unreviewed, autoDismissed };
      });
    }
  };
}
