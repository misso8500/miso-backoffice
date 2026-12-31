import {recipientRegister} from './document-register.mjs';
import {createOwnerStore} from './recipient-owners.mjs';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import {createCalendarReviewStore} from './calendar-exceptions.mjs';
import { createTransferStore } from './rfid-import.mjs';
import { snapshotReader } from './read-snapshot.mjs';
import { createQuickMemoStore } from './work-quick-memos.mjs';
import { createTodayStore } from './work-today.mjs';
import { createCareSettingsStore } from './care-settings.mjs';
import { createMemoTransferStore } from './work-memo-transfers.mjs';
import {createCarePlanImportStore} from './care-plan-import.mjs';
import {createRecipientBasicInfoStore} from './recipient-basic-info.mjs';
import {createStaffCounselingStore} from './staff-counseling.mjs';
import {createSignLedgerStore} from './sign-ledger.mjs';
import {createInstitutionStore} from './institution-resources.mjs';
import {createRecipientImportStore} from './recipient-import.mjs';
import {createProspectStore} from './prospects.mjs';
import {createScheduleChangeStore} from './schedule-changes.mjs';
import {createServicePauseStore, heldTaskSql, assertVisitAvailable} from './service-pauses.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import { createRfidStore } from './work-rfid.mjs';
import { createVisitStore } from './work-visits.mjs';
import { createRecipientServiceMonthStore } from './recipient-service-months.mjs';
import { createStaffTrainingStore } from './staff-training.mjs';
import { createStaffYearRosterStore } from './staff-year-roster.mjs';
import { createStaffYearDocumentsStore } from './staff-year-documents.mjs';
import { createRecipientYearStatusStore } from './recipient-year-status.mjs';
import { createPeriodicCheckStore } from './recipient-periodic-checks.mjs';
import {visitDesignId} from './visit-work-link.mjs';
import {roundingValue} from './recipient-service-rounding.mjs';
import { createServiceRoundingStore } from './recipient-service-rounding.mjs';
import { createRecipientMonthHistoryStore } from './recipient-month-history.mjs';
import { createTaskMapStore } from './work-task-map.mjs';
import { readFileSync } from 'node:fs';
import { newWorkId, workError } from './work-tasks.mjs';
import { fixedWorkAssignees } from '../shared/work-assignees.mjs';
import { createWorkJournalStore, executionFromRow, lockTask, cancelTaskPlans } from './work-journal.mjs';
import { createRecurrenceStore, validateWorkCategory } from './work-recurrence.mjs';
import { createStaffRecordStore } from './staff-records.mjs';
import { createStaffDirectoryStore } from './staff-directory.mjs';
import { createPayrollStore } from './payroll.mjs';
import { createPayrollRequestStore } from './payroll-requests.mjs';
import { createRecruitStore } from './recruit.mjs';
import { createStaffCardStore } from './staff-card.mjs';
import { createCopayStore } from './copay-store.mjs';
import { createInboxStore } from './inbox-store.mjs';

const member = row => ({ id: row.id, name: row.name, email: row.email, linked: Boolean(row.auth_id) });
const task = row => ({ id: row.id, requesterId: row.requester_id, assigneeId: row.roster_assignee_id ?? row.assignee_id,
  title: row.title, description: row.description, category: row.category, dueDate: row.due_date,
  onHold: Boolean(row.visit_on_hold), related: JSON.parse(row.related), status: row.status === 'open' && row.completed_at ? 'done' : row.status, completedAt: row.completed_at ?? null, version: Number(row.version),
  createdAt: row.created_at, updatedAt: row.updated_at, updatedBy: row.updated_by });

function createWorkStore(transaction, canEdit, options = {}, pool) {
  const read = snapshotReader(transaction, pool);
  const staffDirectory = () => createStaffDirectoryStore(transaction, options);
  const refs = async q => {
    const recipients = (await q(`SELECT id,name,enabled,is_draft FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name`, [])).rows;
    // Only look up years for people who need disambiguation.
    const duplicates=recipientLabels(recipients);
    if(duplicates.size) {
      const years=(await q(`SELECT id,substr(birth_date,1,4) AS year FROM recipients WHERE ${recipientNotDeleted()}`,[])).rows;
      const byId=new Map(years.map(r=>[r.id,r.year]));
      for(const person of recipients)if(duplicates.has(person.id))person.birth_date=byId.get(person.id);
    }
    const labels=recipientLabels(recipients);
    const workers = (await q('SELECT id,worker_name,contract_start_date,contract_end_date,is_draft FROM employment_contracts WHERE enabled = TRUE ORDER BY worker_name,contract_start_date DESC', [])).rows;
    return [
      ...recipients.filter(r=>r.enabled).map(r => ({ id: r.id, type: 'recipient', name: r.name, info: labels.get(r.id) || '', isDraft: Boolean(r.is_draft) })),
      ...workers.map(r => ({ id: r.id, type: 'worker', name: r.worker_name, info: `${r.contract_start_date || '기간 미입력'} ~ ${r.contract_end_date || '종료일 미입력'}`, isDraft: Boolean(r.is_draft) }))
    ];
  };
  const related = async (q, input, previous = []) => {
    const available = await refs(q), result = [];
    for (const link of input) {
      // Existing disabled references remain readable, but cannot be newly attached.
      const reference = available.find(r => r.id === link.id && r.type === link.type) ?? previous.find(r => r.id === link.id && r.type === link.type);
      if (!reference) throw workError(400, '연결할 수급자 또는 근로계약을 찾을 수 없습니다. 명부를 다시 불러와 주세요.');
      result.push({ id: reference.id, type: reference.type, name: reference.name, info: reference.info });
    }
    return result;
  };
  const authorizeVersion = (row, version, current) => {
    if (!row) throw workError(404, '업무를 찾을 수 없습니다.');
    if (!canEdit(task(row), current.me.id)) throw workError(403, '이 업무를 수정하거나 취소할 권한이 없습니다.');
    if (!Number.isInteger(version) || version !== Number(row.version)) throw workError(409, '다른 사용자가 업무를 변경했습니다. 입력을 보존한 채 최신 목록을 불러와 주세요.');
    if (row.status === 'cancelled') throw workError(409, '이미 취소된 업무입니다. 최신 목록을 확인해 주세요.');
  };
  const validateAssignee = (input, current, previousId = null) => {
    if (input.assigneeId && input.assigneeId !== previousId && !current.assignees.some(m => m.id === input.assigneeId)) throw workError(400, '지정된 세 명의 담당자 중에서 선택해 주세요.');
  };
  const event = async (q, row, kind, actor) => {
    await q('INSERT INTO work_task_events(id,task_id,version,actor_id,kind,payload,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [newWorkId(), row.id, row.version, actor, kind, JSON.stringify(task(row)), row.updated_at]);
  };
  const visitHooks={
    async ensure(q,month,current){
      if(!current)return;
      const rows=(await q('SELECT * FROM recipient_service_rounding WHERE month=$1',[month])).rows;
      for(const row of rows){
        const payload=JSON.parse(row.payload);
        if(payload.visitRunId||!payload.date||!payload.assigneeId||!['coordinating','paperwork','visited'].includes(payload.status))continue;
        const taskRow=(await q('SELECT t.* FROM work_visit_tasks v JOIN work_tasks t ON t.id=v.task_id WHERE v.month=$1 AND v.recipient_id=$2',[month,row.recipient_id])).rows[0];
        if(taskRow?.status==='cancelled')continue;
        if((await q('SELECT id FROM recipient_service_pauses WHERE recipient_id=$1 AND returned_date IS NULL',[row.recipient_id])).rows.length)continue;
        if(taskRow&&(await q('SELECT task_id FROM work_visit_holds WHERE task_id=$1 AND released_at IS NULL',[taskRow.id])).rows.length)continue;
        await createServiceRoundingStore(fn=>fn(q),task,event).saveServiceRounding(month,row.recipient_id,{...roundingValue(row,taskRow),confirmComplete:true},current);
      }
    },
    async changeExecution(q,execution,change,current){
      const row=(await q('SELECT r.* FROM recipient_service_rounding r JOIN work_visit_tasks v ON r.month=v.month AND r.recipient_id=v.recipient_id WHERE v.task_id=$1',[execution.task_id])).rows[0];
      if(!row)throw workError(404,'연결된 방문 기록을 찾을 수 없습니다.');
      const payload=JSON.parse(row.payload),linked=(await q('SELECT * FROM work_tasks WHERE id=$1',[execution.task_id])).rows[0];
      if(payload.executionId!==execution.id)throw workError(409,'연결된 방문 기록이 변경되었습니다. 다시 불러와 주세요.');
      const value=roundingValue(row,linked);
      await createServiceRoundingStore(fn=>fn(q),task,event).saveServiceRounding(row.month,row.recipient_id,{...value,status:change.cancel?'coordinating':'visited',date:change.cancel?(value.plannedDate||value.date):change.date,assigneeId:change.cancel?(payload.plannedAssigneeId||value.assigneeId):change.assigneeId,actualPeriod:change.period,actualContent:change.content,actualExecutionVersion:Number(execution.version),confirmComplete:true},current);
      return executionFromRow((await q('SELECT * FROM work_executions WHERE id=$1',[execution.id])).rows[0]);
    },
    async record(q,plan,body,current){
      const row=(await q('SELECT r.* FROM recipient_service_rounding r JOIN work_visit_tasks v ON r.month=v.month AND r.recipient_id=v.recipient_id WHERE v.task_id=$1',[plan.task_id])).rows[0];
      if(!row)throw workError(404,'연결된 라운딩 계획을 찾을 수 없습니다.');
      const payload=JSON.parse(row.payload);
      if(payload.planId!==plan.id)throw workError(409,'방문 계획이 변경되었습니다. 새로고침 후 확인해 주세요.');
      const existing=(await q("SELECT * FROM work_executions WHERE plan_id=$1 AND status='recorded'",[plan.id])).rows[0];
      const date=body.date||plan.work_date;
      if(existing&&existing.period===body.period&&existing.work_date===date)return executionFromRow(existing);
      if(Number(existing?.version??0)!==body.executionVersion)throw workError(409,'방문 수행이 변경되었습니다. 새로고침 후 확인해 주세요.');
      const linked=(await q('SELECT * FROM work_tasks WHERE id=$1',[plan.task_id])).rows[0];
      await createServiceRoundingStore(fn=>fn(q),task,event).saveServiceRounding(row.month,row.recipient_id,{...roundingValue(row,linked),status:'visited',date,confirmComplete:true,actualPeriod:body.period,executionRequestId:body.requestId},current);
      const refreshed=(await q('SELECT payload FROM recipient_service_rounding WHERE month=$1 AND recipient_id=$2',[row.month,row.recipient_id])).rows[0];
      const execution=(await q('SELECT * FROM work_executions WHERE id=$1',[JSON.parse(refreshed.payload).executionId])).rows[0];
      return executionFromRow(execution);
    },
    async complete(q,run,body,current){
      const row=(await q('SELECT * FROM recipient_service_rounding WHERE month=$1 AND recipient_id=$2',[run.sourceMonth,run.sourceRecipientId])).rows[0];
      if(!row)throw workError(404,'라운딩 계획을 찾을 수 없습니다.');
      const linked=(await q('SELECT t.* FROM work_visit_tasks v JOIN work_tasks t ON t.id=v.task_id WHERE v.month=$1 AND v.recipient_id=$2',[run.sourceMonth,run.sourceRecipientId])).rows[0];
      await createServiceRoundingStore(fn=>fn(q),task,event).saveServiceRounding(run.sourceMonth,run.sourceRecipientId,{...roundingValue(row,linked),date:body.actualDate||run.date,status:'visited',confirmComplete:true,visitRunId:run.id,visitMapVersion:body.version},current);
      const saved=(await q('SELECT * FROM work_map_runs WHERE id=$1',[run.id])).rows[0];
      return {id:saved.id,...JSON.parse(saved.payload),version:Number(saved.version)};
    }
  };
  async function createTask(q, input, current, completedAt = null) {
    validateAssignee(input, current);
    await validateWorkCategory(q, input.category);
    const links = input.related.length ? await related(q, input.related) : [], now = new Date().toISOString();
    const id = input.requestId || newWorkId();
    const row = (await q(`INSERT INTO work_tasks(id,requester_id,roster_assignee_id,title,description,category,due_date,related,status,version,created_at,updated_at,updated_by,completed_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'open',1,$9,$10,$11,$12) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [id, current.me.id, input.assigneeId, input.title, input.description, input.category, input.dueDate, JSON.stringify(links), now, now, current.me.id, completedAt])).rows[0];
    if (!row) {
      const existing = (await q('SELECT * FROM work_tasks WHERE id=$1', [id])).rows[0];
      const sameLinks = JSON.stringify(JSON.parse(existing.related).map(({ id, type }) => ({ type, id }))) === JSON.stringify(input.related);
      if (existing.requester_id !== current.me.id || existing.version !== 1 || existing.title !== input.title || existing.description !== input.description || task(existing).assigneeId !== input.assigneeId || existing.category !== input.category || existing.due_date !== input.dueDate || existing.completed_at !== completedAt || !sameLinks) throw workError(409, '이 등록 요청은 이미 처리되었습니다. 최신 목록에서 확인해 주세요.');
      return { ...task(existing), canEdit: canEdit(task(existing), current.me.id) };
    }
    await event(q, row, 'created', current.me.id);
    return { ...task(row), canEdit: canEdit(task(row), current.me.id) };
  }
  return {
    ...createRecipientBasicInfoStore(transaction),
    ...createOwnerStore(transaction),
    ...createRecipientImportStore(transaction),
    ...createCarePlanImportStore(transaction),
    ...createStaffCounselingStore(transaction),
    ...createSignLedgerStore(transaction),
    ...createInstitutionStore(transaction),
    ...createProspectStore(transaction),
    ...createQuickMemoStore(transaction, createTask),
    ...createTodayStore(transaction),
    ...createCareSettingsStore(transaction),
    ...createMemoTransferStore(transaction, createTask, event),
    ...createInboxStore(transaction),
    ...createTransferStore(transaction),
    ...createCalendarReviewStore(transaction),
    ...createRfidStore(transaction, read),
    ...createScheduleChangeStore(transaction),
    ...createCopayStore(transaction, read),
    ...createPayrollStore(transaction, read, Boolean(pool?.query)),
    ...createPayrollRequestStore(transaction),
    ...createRecruitStore(transaction),
    ...createStaffCardStore(transaction),
    ...staffDirectory(),
    ...createPeriodicCheckStore(transaction),
    ...createStaffTrainingStore(transaction, id => staffDirectory().staffDriveDocuments(id)),
    recipientRegister:verify=>recipientRegister(transaction,verify),
    ...createStaffYearRosterStore(transaction),
    ...createStaffYearDocumentsStore(transaction, id => staffDirectory().staffDriveDocuments(id)),
    ...createRecipientYearStatusStore(transaction),
    ...createRecipientServiceMonthStore(transaction, read),
    ...createServiceRoundingStore(transaction,task,event),
    // Selection, caregiver matching and rounding edits made on the service screen are saved
    // together: one request, one transaction. Any failure (validation, version conflict)
    // rolls back every row, so nothing is half-saved.
    saveServiceMonthChanges(month,body,current){
      const roundings=body?.roundings??[];
      if(!body||!Array.isArray(roundings)||roundings.length>1000||roundings.some(item=>!item||typeof item.recipientId!=='string')||new Set(roundings.map(item=>item.recipientId)).size!==roundings.length)throw workError(400,'저장할 라운딩 변경 내용을 확인해 주세요.');
      if(body.recipientIds===undefined&&!roundings.length)throw workError(400,'저장할 변경 내용이 없습니다.');
      return transaction(async q=>{
        if(body.rfidVersion!==undefined){
          const latest=(await q('SELECT version FROM work_rfid_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[month])).rows[0];
          if(!latest||latest.version!==body.rfidVersion)throw workError(409,'RFID 전송내용이 갱신됐습니다. 새로고침 후 배정을 다시 확인해 주세요.');
        }
        const inner=fn=>fn(q),months=createRecipientServiceMonthStore(inner),rounding=createServiceRoundingStore(inner,task,event);
        // Completing a visit writes execution records and has its own confirm step, so it is not batched.
        for(const item of roundings)await rounding.saveServiceRounding(month,item.recipientId,{...item,confirmComplete:false},current);
        return body.recipientIds===undefined?months.recipientServiceMonth(month):months.saveRecipientServiceMonth(month,body,current,body.rfidVersion?'RFID 초안 확인':'직접 변경');
      });
    },
    ...createServicePauseStore(transaction,event),
    ...createVisitStore(transaction, task, event),
    ...createRecipientMonthHistoryStore(transaction),
    ...createTaskMapStore(transaction, related, visitHooks),
    ...createStaffRecordStore(transaction),
    ...createRecurrenceStore(transaction, async (q, row, actor) => {
      const locked = await lockTask(q, row.id);
      if (!locked || locked.status !== 'open' || locked.completed_at) return;
      const saved = (await q("UPDATE work_tasks SET status='cancelled',version=version+1,updated_by=$1,updated_at=$2 WHERE id=$3 RETURNING *", [actor, new Date().toISOString(), row.id])).rows[0];
      await cancelTaskPlans(q, row.id, actor);
      await event(q, saved, 'cancelled', actor);
    }),
    ...createWorkJournalStore(transaction, related, visitHooks),
    members(user, emails) {
      return transaction(async q => {
        const now = new Date().toISOString();
        for (const assignee of fixedWorkAssignees) await q('INSERT INTO work_assignees(id,name,sort_order) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,sort_order=excluded.sort_order RETURNING id', [assignee.id, assignee.name, assignee.order]);
        for (const email of emails) await q('INSERT INTO work_members(id,email,name,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id', [newWorkId(), email, email, now]);
        const me = (await q('UPDATE work_members SET auth_id=$1,name=$2 WHERE email=$3 AND (auth_id IS NULL OR auth_id=$4) RETURNING *', [user.id, user.name, user.email.toLowerCase(), user.id])).rows[0];
        if (!me) throw workError(409, '구성원 계정 연결을 확인해 주세요.');
        const members = (await q('SELECT * FROM work_members ORDER BY name,id', [])).rows.filter(r => emails.includes(r.email)).map(member);
        return { me: member(me), members, assignees: fixedWorkAssignees.map(({ id, name }) => ({ id, name })) };
      });
    },
    references() { return transaction(q => refs(q)); },
    history(id) {
      return transaction(async q => {
        if (!(await q('SELECT id FROM work_tasks WHERE id=$1', [id])).rows.length) throw workError(404, '업무를 찾을 수 없습니다.');
        const rows = (await q('SELECT e.*,m.name AS actor_name FROM work_task_events e JOIN work_members m ON m.id=e.actor_id WHERE e.task_id=$1 ORDER BY e.version DESC', [id])).rows;
        return rows.map(row => ({ version: Number(row.version), kind: row.kind, actorName: row.actor_name, createdAt: row.created_at, task: JSON.parse(row.payload) }));
      });
    },
    async list(current, assignee, status) {
      if (assignee !== 'all' && assignee !== 'unassigned' && ![...current.members, ...current.assignees].some(m => m.id === assignee)) throw workError(400, '담당자 필터를 확인해 주세요.');
      if (!['open', 'done', 'cancelled', 'all'].includes(status)) throw workError(400, '업무 상태를 확인해 주세요.');
      return transaction(async q => {
        const conditions = [], values = [];
        if (assignee === 'unassigned') conditions.push('COALESCE(roster_assignee_id,assignee_id) IS NULL');
        else if (assignee !== 'all') { values.push(assignee); conditions.push(`COALESCE(roster_assignee_id,assignee_id)=$${values.length}`); }
        if (status !== 'all') { values.push(status === 'done' ? 'open' : status); conditions.push(`status=$${values.length}`); }
        if (status === 'open') conditions.push('completed_at IS NULL');
        if (status === 'done') conditions.push('completed_at IS NOT NULL');
        const rows = (await q(`SELECT *,${heldTaskSql} AS visit_on_hold FROM work_tasks${conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''} ORDER BY created_at DESC,id DESC`, values)).rows;
        const sources=new Map((await q('SELECT v.task_id,r.payload FROM work_visit_tasks v JOIN recipient_service_rounding r ON r.month=v.month AND r.recipient_id=v.recipient_id',[])).rows.map(row=>[row.task_id,Boolean(JSON.parse(row.payload).visitRunId)]));
        return rows.map(row => ({ ...task(row), sourceDesignId:sources.get(row.id)?visitDesignId:undefined, canEdit: row.status !== 'cancelled' && canEdit(task(row), current.me.id) }));
      });
    },
    create(input, current) { return transaction(q => createTask(q, input, current)); },
    async update(id, input, version, current) {
      return transaction(async q => {
        const previous = await lockTask(q, id);
        authorizeVersion(previous, version, current);
        await assertVisitAvailable(q,id);
        await validateWorkCategory(q, input.category, previous.category);
        validateAssignee(input, current, task(previous).assigneeId);
        const isRoster = current.assignees.some(m => m.id === input.assigneeId);
        const links = await related(q, input.related, JSON.parse(previous.related));
        const row = (await q(`UPDATE work_tasks SET assignee_id=$1,title=$2,description=$3,category=$4,due_date=$5,related=$6,version=version+1,updated_at=$7,updated_by=$8,roster_assignee_id=$11
          WHERE id=$9 AND version=$10 AND status='open' RETURNING *`, [isRoster ? null : input.assigneeId, input.title, input.description, input.category, input.dueDate, JSON.stringify(links), new Date().toISOString(), current.me.id, id, version, isRoster ? input.assigneeId : null])).rows[0];
        if (!row) throw workError(409, '다른 사용자가 업무를 변경했습니다. 최신 목록을 불러와 주세요.');
        await event(q, row, 'updated', current.me.id);
        return { ...task(row), canEdit: canEdit(task(row), current.me.id) };
      });
    },
    cancel(id, version, current) {
      return transaction(async q => {
        const previous = await lockTask(q, id);
        authorizeVersion(previous, version, current);
        const row = (await q(`UPDATE work_tasks SET status='cancelled',version=version+1,updated_at=$1,updated_by=$2 WHERE id=$3 AND version=$4 AND status='open' RETURNING *`, [new Date().toISOString(), current.me.id, id, version])).rows[0];
        if (!row) throw workError(409, '다른 사용자가 업무를 변경했습니다. 최신 목록을 불러와 주세요.');
        await cancelTaskPlans(q, id, current.me.id);
        await event(q, row, 'cancelled', current.me.id);
        return { ...task(row), canEdit: false };
      });
    },
    complete(id, version, current, reopen = false) {
      return transaction(async q => {
        const visit=(await q('SELECT r.* FROM recipient_service_rounding r JOIN work_visit_tasks v ON r.month=v.month AND r.recipient_id=v.recipient_id WHERE v.task_id=$1',[id])).rows[0];
        if(visit&&JSON.parse(visit.payload).visitRunId){
          const linked=(await q('SELECT * FROM work_tasks WHERE id=$1',[id])).rows[0];authorizeVersion(linked,version,current);
          if(Boolean(linked.completed_at)===!reopen)throw workError(409,'업무 완료 상태가 이미 변경되었습니다. 다시 확인해 주세요.');
          const value=roundingValue(visit,linked);
          return (await createServiceRoundingStore(fn=>fn(q),task,event).saveServiceRounding(visit.month,visit.recipient_id,{...value,taskVersion:version,status:reopen?'coordinating':'visited',date:reopen?(value.plannedDate||value.date):value.date,assigneeId:reopen?(JSON.parse(visit.payload).plannedAssigneeId||value.assigneeId):value.assigneeId,confirmComplete:true},current)).task;
        }

        const previous = await lockTask(q, id);
        authorizeVersion(previous, version, current);
        await assertVisitAvailable(q,id);
        if (Boolean(previous.completed_at) === !reopen) throw workError(409, '업무 완료 상태가 이미 변경되었습니다. 다시 확인해 주세요.');
        const now = new Date().toISOString();
        const row = (await q("UPDATE work_tasks SET completed_at=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE id=$4 AND version=$5 AND status='open' RETURNING *", [reopen ? null : now, current.me.id, now, id, version])).rows[0];
        if (!row) throw workError(409, '다른 사용자가 업무를 변경했습니다.');
        await event(q, row, 'updated', current.me.id);
        return { ...task(row), canEdit: canEdit(task(row), current.me.id) };
      });
    }
  };
}

// 정리됨(dismissed) 상태가 생기기 전에 만든 SQLite 표: 열은 ALTER로 더하고, 상태 CHECK는 SQLite가 고칠 수 없으므로 표를 새로 만들어 옮긴다.
function migrateInboxItems(db, inboxSchema) {
  const columns = db.prepare('PRAGMA table_info(inbox_items)').all();
  for (const name of ['dismissed_reason', 'dismissed_rule', 'dismissed_rule_id']) {
    if (!columns.some(column => column.name === name)) db.exec(`ALTER TABLE inbox_items ADD COLUMN ${name} TEXT`);
  }
  if (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='inbox_items'").get().sql.includes("'dismissed'")) return;
  const definition = /CREATE TABLE IF NOT EXISTS inbox_items \(([\s\S]*?)\r?\n\);/.exec(inboxSchema)[1];
  const index = /CREATE INDEX IF NOT EXISTS idx_inbox_items_status[^;]*;/.exec(inboxSchema)[0];
  const foreignKeys = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`CREATE TABLE inbox_items_new (${definition}\n)`);
      const names = db.prepare('PRAGMA table_info(inbox_items_new)').all().map(column => column.name).join(',');
      db.exec(`INSERT INTO inbox_items_new(${names}) SELECT ${names} FROM inbox_items;
        DROP TABLE inbox_items;
        ALTER TABLE inbox_items_new RENAME TO inbox_items;
        ${index}`);
      if (db.prepare('PRAGMA foreign_key_check(inbox_attachments)').all().length) throw new Error('inbox_items migration broke a foreign key');
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } finally { if (foreignKeys) db.exec('PRAGMA foreign_keys=ON'); }
}

// 옛 SQLite 파일: destination CHECK에 'payroll'이 없으면 표를 다시 만든다.
function migrateMemoTransfers(db, schema) {
  if (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='work_memo_transfers'").get().sql.includes("'payroll'")) return;
  const definition = /CREATE TABLE IF NOT EXISTS work_memo_transfers \(([\s\S]*?)\r?\n\);/.exec(schema)[1];
  const index = /CREATE UNIQUE INDEX IF NOT EXISTS work_memo_transfers_live[^;]*;/.exec(schema)[0];
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE work_memo_transfers_new (${definition}\n);
      INSERT INTO work_memo_transfers_new SELECT * FROM work_memo_transfers;
      DROP TABLE work_memo_transfers;
      ALTER TABLE work_memo_transfers_new RENAME TO work_memo_transfers;
      ${index}`);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

// options: { driveReaderFor } — see createStaffDirectoryStore.
export function createSqliteWorkStore(db, canEdit, options = {}) {
  db.exec(readFileSync(new URL('./care-plan-import-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./payroll-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./recruit-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./staff-directory-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./copay-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./work-task-schema.sql', import.meta.url), 'utf8'));
  const inboxSchema = readFileSync(new URL('./inbox-schema.sql', import.meta.url), 'utf8');
  db.exec(inboxSchema);
  migrateInboxItems(db, inboxSchema);
  const memoColumns = db.prepare('PRAGMA table_info(work_quick_memos)').all();
  if (!memoColumns.some(column => column.name === 'related_name')) {
    db.exec("ALTER TABLE work_quick_memos ADD COLUMN related_name TEXT NOT NULL DEFAULT ''");
  }
  if (!memoColumns.some(column => column.name === 'deleted_at')) {
    db.exec('ALTER TABLE work_quick_memos ADD COLUMN deleted_at TEXT');
  }
  if (!memoColumns.some(column => column.name === 'category')) {
    db.exec("ALTER TABLE work_quick_memos ADD COLUMN category TEXT NOT NULL DEFAULT 'unclassified'");
  }
  for (const name of ['due_date', 'due_kind', 'assignee_id', 'inbox_item_id']) {
    if (!memoColumns.some(column => column.name === name)) db.exec(`ALTER TABLE work_quick_memos ADD COLUMN ${name} TEXT`);
  }
  db.exec(readFileSync(new URL('./prospects-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./schedule-changes-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./manager-rfid-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./institution-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./staff-counseling-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./sign-ledger-schema.sql', import.meta.url), 'utf8'));
  if (!db.prepare('PRAGMA table_info(work_tasks)').all().some(column => column.name === 'roster_assignee_id')) db.exec('ALTER TABLE work_tasks ADD COLUMN roster_assignee_id TEXT REFERENCES work_assignees(id)');
  if (!db.prepare('PRAGMA table_info(work_tasks)').all().some(column => column.name === 'completed_at')) db.exec('ALTER TABLE work_tasks ADD COLUMN completed_at TEXT');
  db.exec(readFileSync(new URL('./work-journal-schema.sql', import.meta.url), 'utf8'));
  const memoTransferSchema = readFileSync(new URL('./work-memo-transfer-schema.sql', import.meta.url), 'utf8');
  db.exec(memoTransferSchema);
  migrateMemoTransfers(db, memoTransferSchema);
  db.exec(readFileSync(new URL('./work-duty-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./care-settings-schema.sql', import.meta.url), 'utf8'));
  if (!db.prepare('PRAGMA table_info(staff_record_events)').all().some(column => column.name === 'actor_id')) db.exec('ALTER TABLE staff_record_events ADD COLUMN actor_id TEXT REFERENCES work_members(id)');
  db.exec('UPDATE staff_record_events SET actor_id=owner_id WHERE actor_id IS NULL');
  let pending = Promise.resolve();
  const transaction = fn => {
    const result = pending.then(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = await fn(async (sql, values) => {
          const params = [];
          const query = sql.replace(/\$(\d+)/g, (_, n) => { params.push(values[Number(n) - 1]); return '?'; });
          const rows = db.prepare(query).all(...params);
          return { rows, rowCount: rows.length };
        });
        db.exec('COMMIT'); return value;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    });
    pending = result.catch(() => {});
    return result;
  };
  return createWorkStore(transaction, canEdit, options);
}

export function createPostgresWorkStore(pool, canEdit) {
  const transaction = async fn => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const query = (sql, values) => client.query(sql, values);
      query.forUpdate = ' FOR UPDATE';
      const value = await fn(query);
      await client.query('COMMIT'); return value;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  };
  const store = createWorkStore(transaction, canEdit, {}, pool);
  const synchronize = store.members;
  // Only bootstrap missing accounts or repair a changed profile/roster.
  // Normal requests still verify the authenticated identity against the DB.
  const lookup = async (user, emails) => {
    const client = await pool.connect();
    let rows;
    try {
      ({ rows } = await client.query(`
        SELECT id, name, email, auth_id, NULL AS sort_order FROM work_members
        UNION ALL
        SELECT id, name, NULL, NULL, sort_order FROM work_assignees
        ORDER BY name, id`, []));
    } finally { client.release(); }
    const allowed = new Set(emails);
    const members = rows.filter(row => row.email != null && allowed.has(row.email));
    const me = members.find(row => row.email === user.email.toLowerCase());
    const ready = fixedWorkAssignees.every(a => rows.some(row =>
      row.email == null && row.id === a.id && row.name === a.name && row.sort_order === a.order));
    if (!ready || !me || me.auth_id !== user.id || me.name !== user.name || members.length !== allowed.size) {
      return synchronize(user, emails);
    }
    return { me: member(me), members: members.map(member), assignees: fixedWorkAssignees.map(({id,name}) => ({id,name})) };
  };
  // A page may start multiple API requests for the same authenticated member.
  // Share only the in-flight check, never a completed authorization result.
  const checking = new Map();
  store.members = (user, emails) => {
    const key = JSON.stringify([user.id, user.email, user.name, emails]);
    if (!checking.has(key)) {
      checking.set(key, lookup(user, emails).finally(() => checking.delete(key)));
    }
    return checking.get(key);
  };
  return store;
}
