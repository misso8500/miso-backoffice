import {backupStatus} from './drive-backup-status.mjs';
import {sendInstitutionFile} from './institution-resources.mjs';
import { randomUUID } from 'node:crypto';
import { canManageCategories } from './work-recurrence.mjs';
import { recurrenceToday } from '../shared/work-recurrence.mjs';
import { handleInboxRequest } from './inbox-routes.mjs';

// Last day each store generated recurring tasks on (see handleWorkTasks).
const recurringEnsured = new WeakMap();

export const workCategories = ['unclassified', 'recipient', 'service', 'staff', 'operations', 'rights'];
export const workError = (status, message) => Object.assign(new Error(message), { status });
export const allowedWorkEmails = (env = process.env) => [...new Set((env.AUTH_ALLOWED_EMAILS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];

export function normalizeWorkTask(body, categories = workCategories) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw workError(400, '업무 내용을 확인해 주세요.');
  const text = (key, limit, required = false) => {
    const value = body[key] ?? '';
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw workError(400, `${key === 'title' ? '업무 제목' : '입력 내용'}을 확인해 주세요.`);
    return value.trim();
  };
  const title = text('title', 500, true), description = text('description', 5000), dueDate = text('dueDate', 10);
  if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || dueDate < '1000-01-01' || !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0, 10) !== dueDate)) throw workError(400, '기한을 실제 달력 날짜로 입력해 주세요.');
  if (!categories.includes(body.category)) throw workError(400, '업무 분류를 확인해 주세요.');
  const assigneeId = text('assigneeId', 100);
  const requestId = text('requestId', 36);
  if (requestId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) throw workError(400, '업무 저장 식별자를 확인해 주세요.');
  if (!Array.isArray(body.related) || body.related.length > 30) throw workError(400, '관련자는 30명까지 연결할 수 있습니다.');
  const related = [], seen = new Set();
  for (const item of body.related) {
    if (!item || !['recipient', 'worker'].includes(item.type) || typeof item.id !== 'string' || !item.id || item.id.length > 100) throw workError(400, '관련자 연결을 확인해 주세요.');
    const key = `${item.type}:${item.id}`;
    if (!seen.has(key)) { related.push({ type: item.type, id: item.id }); seen.add(key); }
  }
  return { title, description, assigneeId: assigneeId || null, dueDate: dueDate || null, category: body.category, related, requestId: requestId || null };
}

export async function readWorkBody(request, maxSize = 40000) {
  let size = 0; const chunks = [];
  for await (const chunk of request) {
    size += Buffer.byteLength(chunk);
    if (size > maxSize) throw workError(413, '입력 내용이 너무 큽니다.');
    chunks.push(Buffer.from(chunk));
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw workError(400, '입력 형식을 확인해 주세요.');
    return body;
  }
  catch { throw workError(400, '입력 형식을 확인해 주세요.'); }
}

export async function handleWorkTasks(request, response, sendJson, store, user, deps = {}) {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path !== '/api/work' && !path.startsWith('/api/work/')) return false;
  try {
    if (!user?.id) throw workError(401, '로그인이 필요합니다.');
    const emails = allowedWorkEmails();
    if (!emails.includes(user.email?.toLowerCase())) throw workError(403, '업무 공간 사용 권한이 없습니다.');
    const current = await store.members(user, emails);
    if (await handleInboxRequest(path, request, response, sendJson, store, current, deps)) return true;
    if (path === '/api/work/today') {
      if (request.method !== 'GET') throw workError(405, '오늘 조회만 지원합니다.');
      sendJson(response, 200, await store.today(new URL(request.url, 'http://localhost').searchParams.get('date'), current));
      return true;
    }
    const carePath = /^\/api\/work\/care-settings\/([^/]+)$/.exec(path);
    if (carePath) {
      const year = decodeURIComponent(carePath[1]);
      if (request.method === 'GET') sendJson(response, 200, await store.careSettings(year));
      else if (request.method === 'PUT') sendJson(response, 200, await store.saveCareSettings(year, await readWorkBody(request, 65536), current));
      else throw workError(405, '수가 설정은 GET과 PUT만 지원합니다.');
      return true;
    }
    const dutyPath = /^\/api\/work\/duties\/([^/]+)\/([^/]+)$/.exec(path);
    if (dutyPath) {
      if (request.method !== 'PUT') throw workError(405, '업무 체크는 PUT만 지원합니다.');
      sendJson(response, 200, await store.checkDuty(decodeURIComponent(dutyPath[1]), decodeURIComponent(dutyPath[2]), await readWorkBody(request, 4096), current));
      return true;
    }
    const dismissPath = /^\/api\/work\/quick-memos\/([^/]+)\/dismiss$/.exec(path);
    if (dismissPath) {
      if (request.method !== 'POST') throw workError(405, '포스트잇 닫기는 POST만 지원합니다.');
      sendJson(response, 200, await store.dismissQuickMemo(dismissPath[1], await readWorkBody(request, 4096), current));
      return true;
    }
    const memoPath = /^\/api\/work\/quick-memos(?:\/([^/]+)(?:\/(complete|convert|transfer))?)?$/.exec(path);
    if (memoPath) {
      const [, id, action] = memoPath;
      if (!id && request.method === 'GET') {
        const params = new URL(request.url, 'http://localhost').searchParams;
        const page = await store.quickMemos(params.get('closed') === '1', params.get('before'), params.get('month'), current.me.id, current);
        sendJson(response, 200, { ...page, categories: (await store.categories()).map(row => ({ id: row.id, name: row.name, active: Boolean(row.active) })) });
      } else if (id && !action && request.method === 'PUT') {
        sendJson(response, 200, await store.updateQuickMemoDue(id, await readWorkBody(request, 4096), current));
      } else if (id && !action && request.method === 'DELETE') {
        sendJson(response, 200, await store.deleteQuickMemo(id, current));
      } else if (action === 'transfer' && request.method === 'POST') {
        sendJson(response, 200, await store.transferQuickMemo(id, await readWorkBody(request, 4096), current));
      } else if (action !== 'transfer' && (!id || action) && request.method === 'POST') {
        const body = await readWorkBody(request, 4096);
        sendJson(response, 200, id
          ? await store.closeQuickMemo(id, body, current, action === 'convert')
          : await store.createQuickMemo(body, current, (await store.categories()).filter(row => row.active).map(row => row.id)).then(memo => ({ ...memo, canDelete: !memo.closedAt })));
      } else throw workError(405, '지원하지 않는 메모 요청입니다.');
      return true;
    }
    const transferPath = /^\/api\/work\/memo-transfers(?:\/([^/]+)\/(undo))?$/.exec(path);
    if (transferPath) {
      const [, transferId] = transferPath;
      if (!transferId && request.method === 'GET') sendJson(response, 200, { items: await store.recentMemoTransfers(current) });
      else if (transferId && request.method === 'POST') sendJson(response, 200, await store.undoMemoTransfer(decodeURIComponent(transferId), current));
      else throw workError(405, '지원하지 않는 이관 요청입니다.');
      return true;
    }
    const ledgerPath=/^\/api\/work\/sign-ledgers(?:\/([^/]+))?$/.exec(path);
    if(ledgerPath){
      const id=ledgerPath[1]?decodeURIComponent(ledgerPath[1]):'';
      if(!id&&request.method==='GET')sendJson(response,200,await store.signLedgerList());
      else if(!id&&request.method==='POST')sendJson(response,200,await store.saveSignLedger(null,await readWorkBody(request,200000),current));
      else if(id&&request.method==='GET')sendJson(response,200,await store.signLedgerDetail(id));
      else if(id&&request.method==='PUT')sendJson(response,200,await store.saveSignLedger(id,await readWorkBody(request,200000),current));
      else if(id&&request.method==='DELETE')sendJson(response,200,await store.deleteSignLedger(id,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 확인대장 요청입니다.');
      return true;
    }
    const counselingPath=/^\/api\/work\/staff-counseling(?:\/([^/]+)(\/archive)?)?$/.exec(path);
    if(counselingPath){
      const [,id,archive]=counselingPath;
      if(id==='context'&&!archive&&request.method==='GET')sendJson(response,200,await store.staffCounselingContext(current));
      else if(!id&&request.method==='GET')sendJson(response,200,await store.staffCounselingList());
      else if(!id&&request.method==='POST')sendJson(response,200,await store.saveStaffCounseling(null,await readWorkBody(request,90000),current));
      else if(id&&archive&&request.method==='POST')sendJson(response,200,await store.archiveStaffCounseling(id,await readWorkBody(request),current));
      else if(id&&!archive&&request.method==='GET')sendJson(response,200,await store.staffCounselingDetail(id));
      else if(id&&!archive&&request.method==='PUT')sendJson(response,200,await store.saveStaffCounseling(id,await readWorkBody(request,90000),current));
      else throw workError(405,'지원하지 않는 직원 상담일지 요청입니다.');return true;
    }
    const institutionPath=/^\/api\/work\/institution\/(contacts|template-settings|templates|guideline-settings|guidelines)(?:\/([^/]+)(\/download)?)?$/.exec(path);
    if(institutionPath){
      const [,resource,id,download]=institutionPath;
      if(resource==='contacts'&&!download){
        if(!id&&request.method==='GET')sendJson(response,200,await store.institutionContacts());
        else if(request.method===(id?'PUT':'POST'))sendJson(response,200,await store.saveInstitutionContact(id||null,await readWorkBody(request),current));
        else throw workError(405,'지원하지 않는 기관 연락처 요청입니다.');
      }else if(resource==='template-settings'&&!id){
        if(request.method==='GET')sendJson(response,200,await store.institutionTemplateSettings());
        else if(request.method==='PUT')sendJson(response,200,await store.saveInstitutionTemplateSettings(await readWorkBody(request),current));
        else throw workError(405,'지원하지 않는 서식 폴더 요청입니다.');
      }else if(resource==='templates'&&request.method==='GET'){
        if(id&&download)sendInstitutionFile(response,await store.downloadInstitutionTemplate(id));
        else if(!id)sendJson(response,200,await store.institutionTemplates());
        else throw workError(404,'서식 경로를 확인해 주세요.');
      }else if(resource==='guideline-settings'&&!id){
        if(request.method==='GET')sendJson(response,200,await store.institutionGuidelineSettings());
        else if(request.method==='PUT')sendJson(response,200,await store.saveInstitutionGuidelineSettings(await readWorkBody(request),current));
        else throw workError(405,'지원하지 않는 자료 폴더 요청입니다.');
      }else if(resource==='guidelines'&&request.method==='GET'){
        if(id&&download)sendInstitutionFile(response,await store.downloadInstitutionGuideline(id));
        else if(!id)sendJson(response,200,await store.institutionGuidelines());
        else throw workError(404,'자료 경로를 확인해 주세요.');
      }else throw workError(405,'지원하지 않는 공문 서식 요청입니다.');
      return true;
    }

    if(path==='/api/work/prospect-document-files'){
      if(request.method!=='GET')throw workError(405,'파일 목록 조회만 지원합니다.');
      sendJson(response,200,await store.prospectDocumentFiles(new URL(request.url,'http://localhost').searchParams.get('folderId')));return true;
    }
    const prospectRecipient=/^\/api\/work\/prospects\/([^/]+)\/recipient$/.exec(path);
    if(prospectRecipient){
      const id=decodeURIComponent(prospectRecipient[1]);
      if(request.method==='GET')sendJson(response,200,await store.prospectRecipients(id,new URL(request.url,'http://localhost').searchParams.get('query')??''));
      else if(request.method==='POST')sendJson(response,200,await store.connectProspectRecipient(id,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 수급자 연결 요청입니다.');
      return true;
    }
    const prospectAction=/^\/api\/work\/prospects\/([^/]+)\/(tasks|hold|hold\/resolve|convert)$/.exec(path);
    if(prospectAction){
      if(request.method!=='POST')throw workError(405,'지원하지 않는 신규 카드 요청입니다.');
      const id=decodeURIComponent(prospectAction[1]),method={tasks:'setProspectTask',hold:'holdProspect','hold/resolve':'resolveHold',convert:'convertProspect'}[prospectAction[2]];
      sendJson(response,200,await store[method](id,await readWorkBody(request),current));
      return true;
    }
    const prospectRoute=/^\/api\/work\/prospects(?:\/([^/]+))?(\/activities)?$/.exec(path);
    if(prospectRoute){
      const id=prospectRoute[1]?decodeURIComponent(prospectRoute[1]):null;
      if(prospectRoute[2]&&id&&request.method==='POST')sendJson(response,200,await store.addProspectActivity(id,await readWorkBody(request),current));
      else if(!prospectRoute[2]&&request.method==='GET')sendJson(response,200,id?await store.prospect(id):await store.prospects(current));
      else if(!prospectRoute[2]&&request.method===(id?'PUT':'POST'))sendJson(response,200,await store.saveProspect(id,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 잠재고객 요청입니다.');
      return true;
    }
    if(path==='/api/work/care-plan-import/preview'||path==='/api/work/care-plan-import/apply'){
      if(request.method!=='POST')throw workError(405,'지원하지 않는 가져오기 요청입니다.');
      const body=await readWorkBody(request,3000000);
      sendJson(response,200,path.endsWith('/preview')?await store.previewCarePlanImport(body):await store.applyCarePlanImport(body,current));return true;
    }
    if(path==='/api/work/recipient-import/preview'||path==='/api/work/recipient-import/apply') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 가져오기 요청입니다.');
      const body=await readWorkBody(request,3000000);
      sendJson(response,200,path.endsWith('/preview')?await store.previewRecipientImport(body):await store.applyRecipientImport(body));
      return true;
    }
    if(path==='/api/work/copay/import') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.importCopay(await readWorkBody(request,3000000),current));return true;
    }
    if(path==='/api/work/staff-directory/import/preview'||path==='/api/work/staff-directory/import/apply') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      const body=await readWorkBody(request,2000000);
      sendJson(response,200,path.endsWith('/preview')?await store.previewStaffImport(body):await store.applyStaffImport(body,current));
      return true;
    }
    const staffDrivePath = /^\/api\/work\/staff-directory\/([A-Za-z0-9_-]+)\/documents(?:\/([A-Za-z0-9_-]+))?$/.exec(path);
    if (staffDrivePath) {
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      if (request.method !== 'GET') throw workError(405, '조회만 지원합니다.');
      const [, id, fileId] = staffDrivePath;
      if (fileId) {
        const file = await store.staffDriveDocument(id, fileId);
        response.writeHead(200, { 'Content-Type': file.mimeType, 'Content-Length': file.bytes.length });
        response.end(file.bytes);
      } else sendJson(response, 200, await store.staffDriveDocuments(id));
      return true;
    }
    if(path==='/api/work/staff-directory/discard') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.discardStaffDirectoryEntry(await readWorkBody(request)));
      return true;
    }
    if(path==='/api/work/staff-directory') {
      if(request.method==='GET')sendJson(response,200,await store.staffDirectory());
      else if(request.method==='PUT')sendJson(response,200,await store.saveStaffProfile(await readWorkBody(request,100000),current));
      else if(request.method==='DELETE')sendJson(response,200,await store.deleteStaffProfile(await readWorkBody(request)));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/month-overview') {
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      const payroll=await store.payrollMonth(month);
      sendJson(response,200,await store.payrollAudit(month,payroll));
      return true;
    }
    if(path==='/api/work/payroll-audit') {
      const query=new URL(request.url,'http://localhost').searchParams;
      const month=query.get('month');
      if(request.method==='GET')sendJson(response,200,await store.payrollAudit(month,undefined,query.get('hours')==='1'));
      else if(request.method==='PUT')sendJson(response,200,await store.saveClaims(month,await readWorkBody(request,4000000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/payroll') {
      const query = new URL(request.url,'http://localhost').searchParams;
      const month = query.get('month');
      if(request.method==='GET')sendJson(response,200,query.get('view') === 'hours'
        ? await store.payrollPreviousHours(month) : await store.payrollMonth(month));
      else if(request.method==='PUT')sendJson(response,200,await store.savePayrollMonth(month,await readWorkBody(request,4000000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/payroll/confirm'||path==='/api/work/payroll/reopen') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      const body=await readWorkBody(request);
      sendJson(response,200,await (path.endsWith('/confirm')?store.confirmPayrollMonth(month,body,current):store.reopenPayrollMonth(month,body,current)));
      return true;
    }
    const requestPath=/^\/api\/work\/payroll\/requests(?:\/([^/]+))?$/.exec(path);
    if(requestPath) {
      const [,id]=requestPath;
      if(!id&&request.method==='GET')sendJson(response,200,await store.payrollRequests(new URL(request.url,'http://localhost').searchParams.get('month')));
      else if(!id&&request.method==='POST')sendJson(response,200,await store.createPayrollRequest(await readWorkBody(request,4096),current));
      else if(id&&request.method==='PUT')sendJson(response,200,await store.updatePayrollRequest(decodeURIComponent(id),await readWorkBody(request,4096),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    const correctionPath=/^\/api\/work\/payroll\/corrections(?:\/([^/]+))?$/.exec(path);
    if(correctionPath) {
      const [,id]=correctionPath;
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(!id&&request.method==='POST')sendJson(response,200,await store.addPayrollCorrection(month,await readWorkBody(request,8192),current));
      else if(id&&request.method==='PUT')sendJson(response,200,await store.updatePayrollCorrection(month,decodeURIComponent(id),await readWorkBody(request,4096),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/payroll/history-import') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.importPayrollHistory(await readWorkBody(request,3000000),current));return true;
    }
    if(path==='/api/work/payroll/reconcile') {
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.payrollReconcile(new URL(request.url,'http://localhost').searchParams.get('year')));return true;
    }
    if(path==='/api/work/payroll/settings') {
      const year=new URL(request.url,'http://localhost').searchParams.get('year');
      if(request.method==='GET')sendJson(response,200,await store.payrollSettings(year));
      else if(request.method==='PUT')sendJson(response,200,await store.savePayrollSettings(year,await readWorkBody(request,1000000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/payroll/profiles') {
      if(request.method==='GET')sendJson(response,200,await store.payrollProfiles());
      else if(request.method==='PUT')sendJson(response,200,await store.savePayrollProfile(new URL(request.url,'http://localhost').searchParams.get('key'),await readWorkBody(request,100000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/copay/carryover') {
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.copayCarryover(new URL(request.url,'http://localhost').searchParams.get('month')));
      return true;
    }
    if(path==='/api/work/copay') {
      const query = new URL(request.url,'http://localhost').searchParams;
      const month = query.get('month');
      if(request.method==='GET')sendJson(response,200,query.get('view') === 'payroll'
        ? await store.payrollCopays(month) : await store.copayMonth(month));
      else if(request.method==='PUT')sendJson(response,200,await store.saveCopay(month,await readWorkBody(request,1500000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    const periodicPath=/^\/api\/work\/periodic-checks\/(\d{4})\/(?:(records)|([12])(\/meeting)?)$/.exec(path);
    if(periodicPath){
      const [,year,records,half,meeting]=periodicPath;
      if(records&&request.method==='PUT')sendJson(response,200,await store.savePeriodicCheckRecords(year,await readWorkBody(request,200000),current));
      else if(half&&meeting&&request.method==='PUT')sendJson(response,200,await store.savePeriodicMeeting(year,half,await readWorkBody(request),current));
      else if(half&&!meeting&&request.method==='GET')sendJson(response,200,await store.periodicChecks(year,half));
      else throw workError(405,'지원하지 않는 정기 평가 현황 요청입니다.');
      return true;
    }
    const statusPath=/^\/api\/work\/recipient-year-status\/(\d{4})$/.exec(path);
    if(statusPath){
      if(request.method==='GET')sendJson(response,200,await store.recipientYearStatus(statusPath[1]));
      else if(request.method==='PUT')sendJson(response,200,await store.saveRecipientYearStatus(statusPath[1],await readWorkBody(request,400000),current));
      else throw workError(405,'지원하지 않는 수급자 현황 요청입니다.');
      return true;
    }
    const monthStatusPath=/^\/api\/work\/recipient-month-status\/(\d{4}-\d{2})$/.exec(path);
    if(monthStatusPath){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 월별 수급자 현황 요청입니다.');
      sendJson(response,200,await store.recipientMonthStatus(monthStatusPath[1]));
      return true;
    }
    if(path==='/api/work/operations-dashboard'&&request.method==='GET'){
      response.setHeader('Cache-Control','private, no-store');
      const params=new URL(request.url,'http://localhost').searchParams;
      sendJson(response,200,await store.operationsDashboard(params.get('month'),params.get('metric')));
      return true;
    }
    if(path==='/api/work/drive-backup-status'&&request.method==='GET'){
      response.setHeader('Cache-Control','private, no-store');
      sendJson(response,200,backupStatus());
      return true;
    }
    if(path==='/api/work/recipient-document-register'&&request.method==='GET'){
      const verify=new URL(request.url,'http://localhost').searchParams.get('verify')==='1';
      response.setHeader('Cache-Control','private, no-store');
      sendJson(response,200,await store.recipientRegister(verify));
      return true;
    }
    const rosterDocumentsPath=/^\/api\/work\/staff-year-roster\/(\d{4})\/documents$/.exec(path);
    if(rosterDocumentsPath){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 근무자 명단 서류 요청입니다.');
      const refresh=new URL(request.url,'http://localhost').searchParams.get('refresh')==='1';
      sendJson(response,200,await store.staffYearDocuments(rosterDocumentsPath[1],{refresh}));
      return true;
    }
    const rosterPath=/^\/api\/work\/staff-year-roster\/(\d{4})$/.exec(path);
    if(rosterPath){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 근무자 명단 요청입니다.');
      const register=new URL(request.url,'http://localhost').searchParams.get('register')==='1';
      sendJson(response,200,await store.staffYearRoster(rosterPath[1],register));
      return true;
    }
    const trainingPath=/^\/api\/work\/training\/(\d{4})(?:\/(items|records|certificates|sessions)(?:\/([A-Za-z0-9-]+))?)?$/.exec(path);
    if(trainingPath){
      const [,year,part,id]=trainingPath;
      if(!part&&request.method==='GET')sendJson(response,200,await store.staffTrainingYear(year));
      else if(part==='items'&&request.method==='PUT')sendJson(response,200,await store.saveStaffTrainingItems(year,await readWorkBody(request),current));
      else if(part==='records'&&request.method==='PUT')sendJson(response,200,await store.saveStaffTrainingRecords(year,await readWorkBody(request,400000),current));
      else if(part==='certificates'&&request.method==='GET')sendJson(response,200,await store.staffTrainingCertificates(year));
      else if(part==='sessions'&&!id&&request.method==='POST')sendJson(response,200,await store.createStaffTrainingSession(year,await readWorkBody(request,200000),current));
      else if(part==='sessions'&&id&&request.method==='DELETE')sendJson(response,200,await store.deleteStaffTrainingSession(year,id,current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/training/unlock'){
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      response.setHeader('Cache-Control','no-store');
      sendJson(response,200,await store.unlockStaffTrainingCredentials(await readWorkBody(request,2000),current));return true;
    }
    if(path==='/api/work/training/credentials/print'){
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      response.setHeader('Cache-Control','no-store');
      sendJson(response,200,await store.staffTrainingCredentialsForPrint(await readWorkBody(request,100000),request.headers['x-training-unlock'],current));return true;
    }
    const credentialPath=/^\/api\/work\/training\/credentials\/((?:profile|contract):[\w:-]{1,100})$/.exec(path);
    if(credentialPath){
      response.setHeader('Cache-Control','no-store');
      const key=decodeURIComponent(credentialPath[1]);
      if(request.method==='GET')sendJson(response,200,await store.staffTrainingCredential(key,request.headers['x-training-unlock'],current));
      else if(request.method==='PUT')sendJson(response,200,await store.saveStaffTrainingCredential(key,await readWorkBody(request,4000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/manual-record') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(request.method==='GET'){
        sendJson(response,200,await store.manualLibrary(month));
        return true;
      }
      if(!['POST','PUT'].includes(request.method))throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.manualRecord(month,await readWorkBody(request),current,request.method==='PUT'));
      return true;
    }
    const recruitRoute=/^\/api\/work\/recruit\/([^/]+)(\/copies)?$/.exec(path);
    if(recruitRoute){
      const id=decodeURIComponent(recruitRoute[1]);
      if(recruitRoute[2]){if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');sendJson(response,200,await store.recruitCopy(id,await readWorkBody(request),current));}
      else if(request.method==='GET')sendJson(response,200,await store.recruit(id));
      else if(request.method==='PUT')sendJson(response,200,await store.saveRecruit(id,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/staff-card'){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.staffCard(new URL(request.url,'http://localhost').searchParams.get('id')));
      return true;
    }
    if(path==='/api/work/person-related'){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.personRelated(new URL(request.url,'http://localhost').searchParams.get('name')));
      return true;
    }
    if(path==='/api/work/claim-prep') {
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.claimPrep(new URL(request.url,'http://localhost').searchParams.get('month')));
      return true;
    }
    if(path==='/api/work/manager-rfid') {
      if(request.method==='GET'){
        sendJson(response,200,await store.managerRounding(new URL(request.url,'http://localhost').searchParams.get('month')));
        return true;
      }
      if(request.method!=='PUT')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.saveManagerVisits(new URL(request.url,'http://localhost').searchParams.get('month'),await readWorkBody(request,500000),current));
      return true;
    }
    if(path==='/api/work/claim-prep-notes') {
      if(request.method!=='PUT')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.saveClaimNote(new URL(request.url,'http://localhost').searchParams.get('month'),await readWorkBody(request),current));
      return true;
    }
    if(path==='/api/work/claim-prep-checks') {
      if(request.method!=='PUT')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.saveClaimCheck(new URL(request.url,'http://localhost').searchParams.get('month'),await readWorkBody(request),current));
      return true;
    }
    if(path==='/api/work/calendar-reviews/direct'||path==='/api/work/calendar-reviews/direct/cancel'||path==='/api/work/calendar-reviews/cancel') {
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      const body=await readWorkBody(request);
      sendJson(response,200,await (path==='/api/work/calendar-reviews/cancel'?store.cancelCalendarReview(month,body,current)
        :path.endsWith('/cancel')?store.cancelDirectEntry(month,body,current):store.saveDirectEntry(month,body,current)));
      return true;
    }
    if(path==='/api/work/calendar-reviews') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(request.method==='GET')sendJson(response,200,await store.calendarReviews(month));
      else if(request.method==='PUT')sendJson(response,200,await store.saveCalendarReview(month,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/rfid-coverage' && request.method==='PUT') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      sendJson(response,200,await store.confirmTransferCoverage(month,await readWorkBody(request),current));
      return true;
    }
    if(path==='/api/work/rfid-imports/recipient') {
      if(request.method!=='PUT')throw workError(405,'지원하지 않는 요청입니다.');
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      sendJson(response,200,await store.replaceRecipientTransfers(month,await readWorkBody(request,500_000),current));
      return true;
    }
    if(path==='/api/work/rfid-imports') {
      const params=new URL(request.url,'http://localhost').searchParams;
      const month=params.get('month');
      if(request.method==='GET')sendJson(response,200,await store.transferMonth(month,params.get('version'),params.get('matching')==='1'));
      else if(request.method==='PUT')sendJson(response,200,await store.saveTransfers(month,await readWorkBody(request,3_500_000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/schedule-changes') {
      if(request.method==='GET'){const params=new URL(request.url,'http://localhost').searchParams;sendJson(response,200,await store.scheduleChanges(params.get('month'),params.get('recipientId')));}
      else if(request.method==='POST')sendJson(response,200,await store.addScheduleChange(await readWorkBody(request),current));
      else throw workError(405,'일정 변경 기록은 조회와 추가만 할 수 있습니다.');
      return true;
    }
    if(path==='/api/work/schedule-change-shares') {
      if(request.method!=='POST')throw workError(405,'보낸 기록은 추가만 할 수 있습니다.');
      sendJson(response,200,await store.addScheduleChangeShare(await readWorkBody(request),current));
      return true;
    }
    if(path==='/api/work/rfid') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(request.method==='GET')sendJson(response,200,await store.rfidMonth(month));
      else if(request.method==='PUT')sendJson(response,200,await store.saveRfid(month,await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/service-rounding') {
      if(request.method!=='PUT')throw workError(405,'지원하지 않는 요청입니다.');
      const body=await readWorkBody(request);
      sendJson(response,200,await store.saveServiceRounding(new URL(request.url,'http://localhost').searchParams.get('month'),body.recipientId,body,current));return true;
    }
    if(path==='/api/work/service-workers'){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      sendJson(response,200,await store.serviceWorkers());return true;
    }
    const historyRoute=/^\/api\/work\/recipients\/([^/]+)\/months$/.exec(path);
    if(historyRoute){
      if(request.method!=='GET')throw workError(405,'지원하지 않는 요청입니다.');
      const params=new URL(request.url,'http://localhost').searchParams;
      sendJson(response,200,await store.recipientMonthHistory(decodeURIComponent(historyRoute[1]),params.get('to'),Number(params.get('count')??6)));return true;
    }
    if(path==='/api/work/calendar-directory' && request.method==='GET'){
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      sendJson(response,200,await store.calendarDirectory(month));
      return true;
    }
    if(path==='/api/work/recipient-owners'){
      if(request.method==='GET')sendJson(response,200,await store.recipientOwners());
      else if(request.method==='PUT')sendJson(response,200,await store.assignOwners(await readWorkBody(request,500000),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if(path==='/api/work/scheduled-recipients'&&request.method==='GET') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      sendJson(response,200,await store.scheduledIds(month));
      return true;
    }
    if(path==='/api/work/service-month') {
      const month=new URL(request.url,'http://localhost').searchParams.get('month');
      if(request.method==='GET')sendJson(response,200,await store.recipientServiceMonth(month));
      else if(request.method==='PUT'){
        const body=await readWorkBody(request,3500000);
        sendJson(response,200,body.calendars===undefined?await store.saveServiceMonthChanges(month,body,current):await store.importCalendars(month,body,current));
      }
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    const pauseRoute=/^\/api\/work\/recipient-services\/([^/]+)\/(pause|resume)$/.exec(path);
    if(pauseRoute){
      if(request.method!=='POST')throw workError(405,'지원하지 않는 요청입니다.');
      const body=await readWorkBody(request);
      sendJson(response,200,await store[pauseRoute[2]==='pause'?'pauseService':'resumeService'](decodeURIComponent(pauseRoute[1]),body,current));
      return true;
    }
    const visitRoute=/^\/api\/work\/visits\/(\d{4}-\d{2})$/.exec(path);
    if(visitRoute){
      if(request.method==='GET')sendJson(response,200,await store.visitMonth(visitRoute[1]));
      else if(request.method==='POST')sendJson(response,200,await store.startVisit(visitRoute[1],await readWorkBody(request),current));
      else throw workError(405,'지원하지 않는 요청입니다.');
      return true;
    }
    if (path.startsWith('/api/work/records/')) {
      const recordCurrent = await store.staffRecordContext(new URL(request.url, 'http://localhost').searchParams.get('staffId'), current);
      const workspaceRoute = /^\/api\/work\/records\/workspace\/(\d{4}-\d{2})$/.exec(path);
      const monthRoute = /^\/api\/work\/records\/(attendance|journal)\/(\d{4}-\d{2})$/.exec(path);
      const accountRoute = /^\/api\/work\/records\/leave\/(\d{4})(\/account)?$/.exec(path);
      const signedFileRoute = /^\/api\/work\/records\/leave-plans\/([^/]+)\/signed-file$/.exec(path);
      const leaveRoute = /^\/api\/work\/records\/leave-plans(?:\/([^/]+))?$/.exec(path);
      if (path === '/api/work/records/profile' && request.method === 'GET') sendJson(response, 200, await store.recordProfile(recordCurrent));
      else if (path === '/api/work/records/profile' && request.method === 'PUT') sendJson(response, 200, await store.saveRecordProfile(await readWorkBody(request), recordCurrent));
      else if (workspaceRoute && request.method === 'PUT') sendJson(response, 200, await store.saveRecordWorkspace(workspaceRoute[1], await readWorkBody(request, 4000000), recordCurrent));
      else if (monthRoute && request.method === 'GET') sendJson(response, 200, await store.recordMonth(monthRoute[1], monthRoute[2], recordCurrent));
      else if (monthRoute && request.method === 'PUT') sendJson(response, 200, await store.saveRecordMonth(monthRoute[1], monthRoute[2], await readWorkBody(request, 4000000), recordCurrent));
      else if (accountRoute && !accountRoute[2] && request.method === 'GET') sendJson(response, 200, await store.leaveLedger(accountRoute[1], recordCurrent));
      else if (accountRoute?.[2] && request.method === 'PUT') sendJson(response, 200, await store.saveLeaveAccount(accountRoute[1], await readWorkBody(request), recordCurrent));
      else if (signedFileRoute && request.method === 'GET') sendJson(response, 200, await store.leaveSignedFile(decodeURIComponent(signedFileRoute[1]),recordCurrent));
      else if (signedFileRoute && request.method === 'PUT') sendJson(response, 200, await store.saveLeaveSignedFile(decodeURIComponent(signedFileRoute[1]),await readWorkBody(request,3000000),recordCurrent));
      else if (leaveRoute && (request.method === 'POST' && !leaveRoute[1] || request.method === 'PUT' && leaveRoute[1])) sendJson(response, 200, await store.saveLeavePlan(leaveRoute[1] ?? null, await readWorkBody(request), recordCurrent));
      else throw workError(404, '근무기록 API를 찾을 수 없습니다.');
      return true;
    }
    const mapCheck = /^\/api\/work\/task-maps\/runs\/([^/]+)\/check$/.exec(path);
    if (path === '/api/work/task-maps' || path === '/api/work/task-maps/start' || mapCheck) {
      if (path === '/api/work/task-maps' && request.method === 'GET') sendJson(response, 200, await store.taskMaps(new URL(request.url, 'http://localhost').searchParams.get('month') ?? undefined, true, current));
      else if (request.method === 'POST') {
        const body = await readWorkBody(request, 120000);
        sendJson(response, 200, mapCheck ? await store.checkTaskMap(mapCheck[1], body, current) : path.endsWith('/start') ? await store.startTaskMap(body, current) : await store.saveTaskMap(body, current));
      } else throw workError(405, '지원하지 않는 요청입니다.');
      return true;
    }
    const categoryRoute = /^\/api\/work\/categories(?:\/([^/]+))?$/.exec(path);
    const recurrenceRoute = /^\/api\/work\/recurrences(?:\/([^/]+))?$/.exec(path);
    // Recurring tasks are generated once per day per server instance, not on every read:
    // the check locks every rule, so running it on each page load made reads slow. Saving a
    // rule still generates its tasks immediately.
    if ((path === '/api/work/context' || path === '/api/work/tasks') && request.method === 'GET') {
      const today = recurrenceToday();
      let run = recurringEnsured.get(store);
      if (run?.day !== today) {
        run = { day: today, pending: store.ensureRecurring(today) };
        recurringEnsured.set(store, run);
      }
      try { await run.pending; }
      catch (error) {
        if (recurringEnsured.get(store) === run) recurringEnsured.delete(store);
        throw error;
      }
    }
    if (categoryRoute) {
      if (request.method === 'GET' && !categoryRoute[1]) sendJson(response, 200, { categories: await store.categories(), canManage: canManageCategories(current) });
      else if (request.method === 'POST' && !categoryRoute[1] || ['PUT','DELETE'].includes(request.method) && categoryRoute[1]) sendJson(response, 200, await store.categoryChange(categoryRoute[1] ?? null, await readWorkBody(request), current, request.method === 'DELETE'));
      else throw workError(405, '지원하지 않는 요청입니다.');
      return true;
    }
    if (recurrenceRoute) {
      if (request.method === 'GET' && !recurrenceRoute[1]) sendJson(response, 200, { rules: await store.recurrenceRules(current), leaveLinkedAssignees: await store.leaveLinkedAssignees(), month: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(new Date()) });
      else if (request.method === 'POST' && !recurrenceRoute[1] || request.method === 'PUT' && recurrenceRoute[1]) sendJson(response, 200, await store.saveRecurrence(recurrenceRoute[1] ?? null, await readWorkBody(request), current));
      else throw workError(405, '지원하지 않는 요청입니다.');
      return true;
    }
    const planRoute = /^\/api\/work\/plans\/([^/]+)\/(cancel|execute)$/.exec(path);
    const executionRoute = /^\/api\/work\/executions\/([^/]+)(\/cancel)?$/.exec(path);
    if (path === '/api/work/calendar' && request.method === 'GET') {
      const query = new URL(request.url, 'http://localhost').searchParams;
      sendJson(response, 200, await store.calendar(query.get('from'), query.get('to'), query.get('assignee') ?? 'all', current));
    } else if (path === '/api/work/day' && request.method === 'GET') {
      const query = new URL(request.url, 'http://localhost').searchParams;
      sendJson(response, 200, await store.day(query.get('date'), query.get('assignee') ?? 'all', current));
    } else if (path === '/api/work/plans' && request.method === 'POST') sendJson(response, 201, await store.createPlan(await readWorkBody(request), current));
    else if (planRoute && request.method === 'POST') {
      const body = await readWorkBody(request), id = decodeURIComponent(planRoute[1]);
      sendJson(response, 200, planRoute[2] === 'cancel' ? await store.cancelPlan(id, body.version, current) : await store.recordPlan(id, body, current));
    } else if (path === '/api/work/executions' && request.method === 'POST') sendJson(response, 201, await store.recordManual(await readWorkBody(request), current));
    else if (executionRoute && (request.method === 'PUT' && !executionRoute[2] || request.method === 'POST' && executionRoute[2])) {
      const body = await readWorkBody(request), id = decodeURIComponent(executionRoute[1]);
      sendJson(response, 200, executionRoute[2] ? await store.cancelExecution(id, body.version, current) : await store.updateExecution(id, body, current));
    } else if (path === '/api/work/context' && request.method === 'GET') {
      const [categories, references] = await Promise.all([store.categories(), store.references()]);
      sendJson(response, 200, { ...current, categories: categories.filter(row => row.active).map(row => row.id), categoryLabels: Object.fromEntries(categories.map(row => [row.id, row.name])), canManageCategories: canManageCategories(current), references });
    }
    else if (path === '/api/work/tasks' && request.method === 'GET') {
      const query = new URL(request.url, 'http://localhost').searchParams;
      sendJson(response, 200, await store.list(current, query.get('assignee') ?? 'all', query.get('status') ?? 'open'));
    } else if (path === '/api/work/tasks' && request.method === 'POST') sendJson(response, 201, await store.create(normalizeWorkTask(await readWorkBody(request), (await store.categories()).map(row => row.id)), current));
    else {
      const match = /^\/api\/work\/tasks\/([^/]+)(\/cancel|\/history|\/complete|\/reopen)?$/.exec(path);
      if (!match) throw workError(404, '업무 API를 찾을 수 없습니다.');
      const id = decodeURIComponent(match[1]);
      if (request.method === 'GET' && match[2] === '/history') sendJson(response, 200, await store.history(id));
      else if (request.method === 'PUT' && !match[2]) {
        const body = await readWorkBody(request);
        sendJson(response, 200, await store.update(id, normalizeWorkTask(body, (await store.categories()).map(row => row.id)), body.version, current));
      } else if (request.method === 'POST' && match[2] === '/cancel') {
        const body = await readWorkBody(request);
        sendJson(response, 200, await store.cancel(id, body.version, current));
      } else if (request.method === 'POST' && ['/complete', '/reopen'].includes(match[2])) {
        const body = await readWorkBody(request);
        sendJson(response, 200, await store.complete(id, body.version, current, match[2] === '/reopen'));
      } else throw workError(405, '지원하지 않는 요청입니다.');
    }
  } catch (error) {
    const status = [400, 401, 403, 404, 405, 409, 413, 422, 502, 503].includes(error.status) ? error.status : 500;
    sendJson(response, status, { error: status === 500 ? '업무를 저장하거나 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' : error.message });
  }
  return true;
}

export const newWorkId = () => randomUUID();
