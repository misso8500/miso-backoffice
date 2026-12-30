import {validatePlanResponse} from '../shared/validate-plan-response.mjs';
import { getAuthHeaders, authFailureEvent } from "./auth";
import { workOperationEvent } from './WorkOperationStatus';
import { monthlyCache, directoryCache, clearSessionCaches, workCache, useWorkCacheIdentity, applyWorkMutation } from './lib/work-cache';
import type {
  EmploymentContract,
  EmploymentContractInput,
  BackofficeState,
  Recipient,
  RecipientPlanState,
  RecipientPlanInput,
  RecipientInput,
  RestoreRecipientInput,
  TerminateContractInput
} from "./types";

export const API_UNAVAILABLE_MESSAGE =
  "API 서버에 연결할 수 없습니다. 터미널에서 `npm run api`를 실행한 뒤 다시 시도하세요.";

export const directoryChangedEvent = 'miso-directory-changed';

export const requestJson = async <T,>(path: string, options?: RequestInit, background = false): Promise<T> => {
  const method=(options?.method ?? 'GET').toUpperCase();
  const cached=/^\/api\/work\/(?:context|tasks|task-maps|day|calendar|recurrences|categories|service-month)(?:[/?]|$)/.test(path) && method==='GET';
  const reusable = method === 'GET' && !options?.signal && !options?.headers && options?.cache !== 'no-store';
  const monthlyRead = reusable && /^\/api\/work\/(rfid\?month=\d{4}-\d{2}|payroll\/(settings\?year=\d{4}|profiles))$/.test(path);
  const directoryRead = reusable &&
    ['/api/recipients','/api/employment-contracts','/api/backoffice-users'].includes(path);
  const snapshot = directoryRead ? directoryCache : monthlyRead ? monthlyCache : null;
  let snapshotHeaders: Awaited<ReturnType<typeof getAuthHeaders>> | undefined;
  if(directoryRead || path.startsWith('/api/work/')) {
    try {
      const headers = await getAuthHeaders();
      useWorkCacheIdentity(JSON.stringify(headers));
      if (snapshot) snapshotHeaders = headers;
    }
    catch(error) { clearSessionCaches(); throw error; }
  }
  const tracked = path.startsWith('/api/') && !(method === 'GET' && background);
  const id = crypto.randomUUID();
  const notify = (phase: 'start' | 'success' | 'error') => { if (tracked) window.dispatchEvent(new CustomEvent(workOperationEvent, { detail: { id, phase, read: method === 'GET' } })); };
  notify('start');
  try {
    const load = () => requestJsonImpl<T>(path, options, snapshotHeaders);
    const force = options?.cache === 'reload' || options?.cache === 'no-store';
    const result = snapshot
      ? structuredClone(await snapshot.get<T>(path, load, { force, freshOnly: true }))
      : cached ? await workCache.get<T>(path, load, { force, freshOnly: path.startsWith('/api/work/service-month?') }) : await load();
    if(path.startsWith('/api/work/') && method!=='GET') applyWorkMutation(path,result);
    if(path.startsWith('/api/recipients') && method!=='GET') workCache.invalidate(key=>key==='/api/work/context'||key.startsWith('/api/work/service-month?'));
    if (method !== 'GET') {
      const endpoint = path.split('?')[0];
      const directory = /^\/api\/(?:recipients|work\/recipient-services|work\/recipient-owners)(?:\/|$)/.test(endpoint) ||
        /^\/api\/work\/(?:recipient-import|care-plan-import)\/apply$/.test(endpoint) ? 'recipient'
        : /^\/api\/employment-contracts(?:\/|$)/.test(endpoint) ? 'worker' : null;
      if (directory) {
        // Recipient names and addresses are embedded in contract assignments.
        directoryCache.clear();
        monthlyCache.clear();
        window.dispatchEvent(new CustomEvent(directoryChangedEvent, { detail: directory }));
      }
    }
    notify('success'); return result;
  }
  catch (error) {
    if (method !== 'GET') { directoryCache.clear(); monthlyCache.clear(); }
    if(path.startsWith('/api/work/') && method!=='GET') workCache.invalidate(()=>true);
    notify('error'); throw error;
  }
};

if(typeof window!=='undefined') {
  window.addEventListener(authFailureEvent,clearSessionCaches);
  window.addEventListener('miso-work-session-change',clearSessionCaches);
  const revalidate=async()=>{try {useWorkCacheIdentity(JSON.stringify(await getAuthHeaders()));await workCache.revalidate();}catch{clearSessionCaches();}};
  window.addEventListener('focus',()=>{void revalidate();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void revalidate();});
}

const requestJsonImpl = async <T,>(path: string, options?: RequestInit, verifiedHeaders?: Awaited<ReturnType<typeof getAuthHeaders>>): Promise<T> => {
  let response: Response;
  const authHeaders = verifiedHeaders ?? await getAuthHeaders();

  try {
    response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
        ...authHeaders
      }
    });
  } catch (error) {
    // 화면이 취소한 요청은 서버 연결 실패가 아니다.
    if (options?.signal?.aborted) throw error;
    throw new Error(API_UNAVAILABLE_MESSAGE);
  }

  if (response.status === 401 || response.status === 403) {
    window.dispatchEvent(new Event(authFailureEvent));
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? API_UNAVAILABLE_MESSAGE);
  }

  return response.json() as Promise<T>;
};

const normalizeRecipient = (recipient: Recipient): Recipient => ({
  ...recipient,
  serviceType: recipient.serviceType ?? "방문",
  caregiverRequirements: recipient.caregiverRequirements ?? "",
  reductionType: recipient.reductionType ?? "일반",
  relatedPeople: recipient.relatedPeople ?? "",
  enabled: recipient.enabled ?? true,
  recontractCount: recipient.recontractCount ?? 0
});

export const loadRecipients = async (background = false, reload = false) => {
  const recipients = await requestJson<Recipient[]>("/api/recipients", reload ? {cache:"reload"} : undefined, background);
  return recipients.map(normalizeRecipient);
};

export const loadRecipient = (recipientId: string) =>
  requestJson<Recipient>(`/api/recipients/${recipientId}`).then(normalizeRecipient);

export const createRecipient = (recipient: RecipientInput) =>
  requestJson<Recipient>("/api/recipients", {
    method: "POST",
    body: JSON.stringify({ ...recipient, enabled: recipient.enabled ?? true })
  }).then(normalizeRecipient);

export type RecipientDraftRow = {
  id: string;
  name: string;
  birthDate: string;
  longTermCareNumber: string;
  careGrade: string;
  phone: string;
  address: string;
};

export const saveRecipientDraftRows = (rows: RecipientDraftRow[]) =>
  requestJson<{ recipients: Recipient[] }>("/api/recipients/bulk-drafts", {
    method: "POST", body: JSON.stringify({ rows })
  }).then(({ recipients }) => recipients.map(normalizeRecipient));

export const updateRecipient = (recipient: RecipientInput) =>
  requestJson<Recipient>(`/api/recipients/${recipient.id}`, {
    method: "PUT",
    body: JSON.stringify({ ...recipient, enabled: recipient.enabled ?? true })
  }).then(normalizeRecipient);

export const updateRecipientContact = (id:string,input:{phone:string;address:string;representativeName:string;representativeRelation:string;representativePhone:string;updatedAt:string}) =>
  requestJson<Recipient>(`/api/recipients/${id}/contact`,{method:'PUT',body:JSON.stringify(input)}).then(normalizeRecipient);

export const terminateContract = (recipientId: string, input: TerminateContractInput) =>
  requestJson<Recipient>(`/api/recipients/${recipientId}/terminate`, {
    method: "POST",
    body: JSON.stringify(input)
  })
    .then(normalizeRecipient)
    .catch((error) => {
      if (error instanceof Error && error.message === "Not found") {
        throw new Error("계약해지 API를 찾을 수 없습니다. `npm run api`를 재시작하세요.");
      }

      throw error;
    });

export const restoreRecipient = (recipientId: string, input: RestoreRecipientInput) =>
  requestJson<Recipient>(`/api/recipients/${recipientId}/restore`, {
    method: "POST",
    body: JSON.stringify(input)
  })
    .then(normalizeRecipient)
    .catch((error) => {
      if (error instanceof Error && error.message === "Not found") {
        throw new Error("계약복구 API를 찾을 수 없습니다. `npm run api`를 재시작하세요.");
      }

      throw error;
    });

export const deleteRecipient = (recipientId: string) =>
  requestJson<{ ok: boolean }>(`/api/recipients/${recipientId}`, {
    method: "DELETE"
  });

export const loadBackofficeState = () =>
  requestJson<BackofficeState>("/api/backoffice-users");

const normalizeEmploymentContract = (contract: EmploymentContract): EmploymentContract => ({
  ...contract,
  enabled: contract.enabled ?? true,
  breakMinutes: Number(contract.breakMinutes ?? 0),
  wageAmount: Number(contract.wageAmount ?? 0),
  nonTaxableVehicleAllowance: Number(contract.nonTaxableVehicleAllowance ?? 0),
  nonTaxableMealAllowance: Number(contract.nonTaxableMealAllowance ?? 0),
  taxableExtraPay: Number(contract.taxableExtraPay ?? 0),
  workplaceType: contract.workplaceType ?? "office",
  recipientAssignments: contract.recipientAssignments ?? [],
  insuranceSnapshots: contract.insuranceSnapshots ?? [],
  contractTerms: contract.contractTerms ?? []
});

export const loadEmploymentContracts = async (background = false, reload = false) => {
  const contracts = await requestJson<EmploymentContract[]>("/api/employment-contracts", reload ? {cache:"reload"} : undefined, background);
  return contracts.map(normalizeEmploymentContract);
};

export type EmploymentDraftRow = {
  id: string;
  workerName: string;
  residentRegistrationNumber: string;
  workerPhone: string;
  primaryBank: string;
  bankAccountNumber: string;
  contractStartDate: string;
  contractEndDate: string;
};

export const saveEmploymentDraftRows = (rows: EmploymentDraftRow[]) =>
  requestJson<{ contracts: EmploymentContract[] }>("/api/employment-contracts/bulk-drafts", {
    method: "POST", body: JSON.stringify({ rows })
  }).then(({ contracts }) => contracts.map(normalizeEmploymentContract));

export const createEmploymentContract = (contract: EmploymentContractInput) =>
  requestJson<EmploymentContract>("/api/employment-contracts", {
    method: "POST",
    body: JSON.stringify({ ...contract, enabled: contract.enabled ?? true })
  }).then(normalizeEmploymentContract);

export const updateEmploymentContract = (contract: EmploymentContractInput) =>
  requestJson<EmploymentContract>(`/api/employment-contracts/${contract.id}`, {
    method: "PUT",
    body: JSON.stringify({ ...contract, enabled: contract.enabled ?? true })
  }).then(normalizeEmploymentContract);

export const updateRecipientServicePeriod = (id: string, input: { serviceStartDate: string; serviceEndDate: string; reason: 'renewal' | 'correction'; updatedAt: string }) =>
  requestJson<Recipient>(`/api/recipients/${id}/service-period`, { method: 'PUT', body: JSON.stringify(input) });

export type RecipientPeriodEvent = { id: string; type: string; serviceStartDate: string; serviceEndDate: string; memo?: string; createdAt: string; contractExpiredDate?: string };
export const loadRecipientPeriodEvents = (id: string) => requestJson<RecipientPeriodEvent[]>(`/api/recipients/${id}/contract-events`);

export const loadRecipientPlan = (id: string) => requestJson<RecipientPlanState>(`/api/recipients/${id}/plan`).then(validatePlanResponse);
export const saveRecipientPlan = (id: string, input: RecipientPlanInput) => requestJson<RecipientPlanState>(`/api/recipients/${id}/plan`, { method: 'PUT', body: JSON.stringify(input) }).then(validatePlanResponse);

export const updateRecipientCareNumber=(id:string,input:{longTermCareNumber:string;updatedAt:string})=>requestJson<Recipient>(`/api/recipients/${id}/care-number`,{method:'PUT',body:JSON.stringify(input)}).then(normalizeRecipient);

export const saveRecipientBasicInfo=(id:string,input:import('../shared/recipient-basic-info.mjs').RecipientBasicInfoValues & {updatedAt:string;completeRegistration:boolean;periodReason:'initial'|'renewal'|'correction'})=>requestJson<Recipient>(`/api/recipients/${id}/basic-info`,{method:'PUT',body:JSON.stringify(input)}).then(normalizeRecipient);
