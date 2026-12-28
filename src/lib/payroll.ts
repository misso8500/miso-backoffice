import type { WorkRow } from './payroll-work';
import { careGroup, coversWorkPeriod, payrollBirth, sameWorkType } from './payroll-work.ts';
import type { DayAdjust, DayBase } from '../../shared/payroll-days.mjs';
import type { HourRow, LedgerLine, PayrollSettings, RowTerms, TaxRow, WorkerProfile } from '../../shared/payroll-rules.mjs';
import type { EmploymentContract, EmploymentContractTerm, EmploymentWorkCondition, Recipient } from '../types';

// ---- 급여 구조 2 (근무시간 행·계약 값·옛 자료) ----

export type ServiceRosterRow = {
  id: string; name: string; checked: boolean;
  workers?: { workerId: string; workerName?: string; birthDate?: string; serviceType: string }[];
};
export type PayrollStatus = 'draft' | 'confirmed' | 'imported';
export type PayrollOverrides = Record<string, Record<string, number>>;
export type PayrollSnapshot = {
  settings: PayrollSettings; profiles: Record<string, WorkerProfile | undefined>; copays: Record<string, number>;
  lines: LedgerLine[]; confirmedAt: string; confirmedBy: string;
};
export type PayrollHistoryEntry = { at: string; by: string; action: string; reason?: string; [key: string]: unknown };
export type PayrollMonthV2 = {
  version: number; status: PayrollStatus; rows: HourRow[]; overrides: PayrollOverrides; dayAdjust?: DayAdjust; dayAdjustBase?: DayBase; snapshot: PayrollSnapshot | null;
  corrections: PayrollCorrection[]; history: PayrollHistoryEntry[]; legacy: unknown; updatedAt: string | null;
  /** 월 조회(GET)에만 온다: 명세서에 쓰는 기관명 */
  institution?: { name: string };
};
export type PayrollProfileEntry = { version: number; profile: WorkerProfile };

const fixedCare = '상근직';
const compact = (value: string) => value.normalize('NFC').replace(/\s/g, '');
/** 요양구분을 행 키에 쓰는 짧은 이름으로: 방문요양 → 방문, 가족요양 → 가족 */
export const careLabel = (value: string) => careGroup(value).replace(/^(방문|가족)요양$/, '$1');
const conditionCare = (condition: EmploymentWorkCondition) => condition.familyCare ? '가족' : condition.serviceType;

export const workerKeyOf = (name: string, birth: string) => JSON.stringify([compact(name), payrollBirth(birth)]);
export const hourRowKey = (row: Pick<HourRow, 'workerKey' | 'recipientId' | 'care'>) => `${row.workerKey}|${row.recipientId}|${row.care}`;

const validIn = (contract: EmploymentContract, month: string) =>
  !contract.isDraft && Boolean(contract.contractStartDate) && coversWorkPeriod(contract.contractStartDate, contract.contractEndDate, month);
const isMonthly = (contract: EmploymentContract) =>
  contract.contractTerms.length ? contract.contractTerms.some(term => term.wageType === '월급') : contract.wageType === '월급';
const recipientConditions = (contract: EmploymentContract, recipientId: string, month: string) =>
  contract.workConditions?.conditions.filter(item => item.recipientId === recipientId &&
    coversWorkPeriod(item.effectiveStartDate, item.effectiveEndDate, month)) ?? [];
const recipientConditionsAll = (contract: EmploymentContract, recipientId: string) =>
  Boolean(recipientId) && (contract.workConditions?.conditions.some(item => item.recipientId === recipientId) ?? false);
const caresMatch = (condition: EmploymentWorkCondition, care: string) => !conditionCare(condition) || sameWorkType(conditionCare(condition), care);

export function resolveTerms(row: Pick<HourRow, 'contractId' | 'recipientId' | 'care' | 'fixed'>, contract: EmploymentContract | undefined, month: string): RowTerms | null {
  if (!contract || !validIn(contract, month)) return null;
  const mode = row.fixed ? '월급' : '시급';
  // 계약의 taxableExtraPay는 첫 항목의 기타 월 수당(비과세)을 비춘 값일 뿐이라 과세 추가수당은 늘 0이다(호봉 등은 계약 임금에 포함).
  const shared = { taxableExtra: 0, travel: contract.workConditions?.monthlyTravelAllowance || 0 };
  const fromTerm = (term: EmploymentContractTerm, vehiclePerVisit = 0): RowTerms => ({
    wage: term.wageAmount, ...shared, meal: term.nonTaxableMealAllowance || 0, otherNonTaxable: term.otherNonTaxablePay || 0,
    vehiclePerVisit, vehicleMonthly: term.nonTaxableVehicleAllowance || 0
  });
  // 항목 없는 옛 계약: 기타 월 수당은 taxableExtraPay 칸에 저장되어 있다(App.tsx 계약 편집과 같은 대응).
  const fromContract = (): RowTerms | null => contract.wageType === mode
    ? { wage: contract.wageAmount, ...shared, meal: contract.nonTaxableMealAllowance || 0, otherNonTaxable: contract.taxableExtraPay || 0,
      vehiclePerVisit: 0, vehicleMonthly: contract.nonTaxableVehicleAllowance || 0 } : null;
  const anyConditions = recipientConditionsAll(contract, row.recipientId);
  if (!row.fixed && anyConditions) {
    const matched = recipientConditions(contract, row.recipientId, month).filter(item => caresMatch(item, row.care));
    if (matched.length !== 1) return null;
    const term = contract.contractTerms.find(item => item.id === matched[0].termId);
    return term && term.wageType === mode ? fromTerm(term, matched[0].vehicleSupportPerVisit || 0) : null;
  }
  if (!contract.contractTerms.length) return fromContract();
  // 월급제: 그달 걸쳐 있는 근로조건이 가리키는 항목이 있으면 그것으로 좁힌다.
  const termIds = new Set((row.fixed ? contract.workConditions?.conditions ?? [] : [])
    .filter(item => coversWorkPeriod(item.effectiveStartDate, item.effectiveEndDate, month)).map(item => item.termId));
  const ofMode = contract.contractTerms.filter(term => term.wageType === mode);
  const narrowed = ofMode.filter(term => termIds.has(term.id ?? ''));
  const terms = narrowed.length ? narrowed : ofMode;
  return terms.length === 1 ? fromTerm(terms[0]) : null;
}

const blankHourRow = (): HourRow => ({
  id: crypto.randomUUID(), workerKey: '', workerName: '', birth: '', contractId: '', recipientId: '', recipientName: '', care: '',
  fixed: false, hours: null, holidayHours: 0, laborDayHours: 0, visits: null, expectedVisits: null, fullAttendance: null,
  vehicleTrips: 0, longevityRatio: 0, educationPay: 0, terms: null
});

function linkedContract(name: string, birth: string, recipientId: string, care: string, month: string, contracts: EmploymentContract[]) {
  const candidates = contracts.filter(contract => validIn(contract, month) &&
    compact(contract.workerName) === compact(name) && payrollBirth(contract.workerBirthDate ?? '') === payrollBirth(birth));
  const linked = candidates.filter(contract => recipientConditionsAll(contract, recipientId)
    ? recipientConditions(contract, recipientId, month).some(item => caresMatch(item, care))
    : contract.recipientAssignments.some(item => item.recipientId === recipientId));
  return linked.length === 1 ? linked[0] : undefined;
}

/** 서비스 대상 매칭과 그달 유효한 월급제 계약으로 근무시간 행을 준비한다. 이미 있는 행은 입력값을 두고 계약 값만 다시 찾는다. */
export function buildMonthRows(month: string, roster: ServiceRosterRow[], contracts: EmploymentContract[], recipients: Recipient[], existing: HourRow[]): HourRow[] {
  const byId = new Map(contracts.map(contract => [contract.id, contract]));
  const refreshed = existing.map(row => ({ ...row, terms: resolveTerms(row, byId.get(row.contractId), month) }));
  const keys = new Set(refreshed.map(hourRowKey));
  const added: HourRow[] = [];
  const push = (row: HourRow) => {
    const key = hourRowKey(row);
    if (keys.has(key)) return;
    keys.add(key);
    added.push({ ...row, terms: resolveTerms(row, byId.get(row.contractId), month) });
  };
  for (const person of roster.filter(item => item.checked)) {
    const recipient = recipients.find(item => item.id === person.id);
    for (const worker of person.workers ?? []) {
      const listed = byId.get(worker.workerId);
      const workerName = listed?.workerName ?? worker.workerName ?? '';
      const birth = payrollBirth(listed?.workerBirthDate ?? worker.birthDate ?? '');
      if (!workerName) continue;
      // 근로조건이 정한 구분(가족요양 표시 포함)이 서비스 대상의 구분과 다르고 하나뿐이면 그것을 쓴다.
      const types = [...new Set((listed && validIn(listed, month) ? recipientConditions(listed, person.id, month) : []).map(conditionCare).filter(Boolean))];
      const care = careLabel(types.find(type => sameWorkType(type, worker.serviceType)) ?? (types.length === 1 ? types[0] : worker.serviceType));
      const contract = linkedContract(workerName, birth, person.id, care, month, contracts) ?? (listed && validIn(listed, month) ? listed : undefined);
      push({ ...blankHourRow(), workerKey: workerKeyOf(workerName, birth), workerName, birth, contractId: contract?.id ?? '',
        recipientId: person.id, recipientName: recipient?.name ?? person.name, care });
    }
  }
  const monthly = contracts.filter(contract => validIn(contract, month) && isMonthly(contract))
    .sort((a, b) => b.contractStartDate.localeCompare(a.contractStartDate));
  for (const contract of monthly) {
    const birth = payrollBirth(contract.workerBirthDate ?? '');
    push({ ...blankHourRow(), workerKey: workerKeyOf(contract.workerName, birth), workerName: contract.workerName, birth,
      contractId: contract.id, care: fixedCare, fixed: true });
  }
  return [...refreshed, ...added];
}

type LegacyWorkRow = Partial<WorkRow>;
const halfStep = (minutes: unknown) => typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0
  ? Math.min(744, Math.round(minutes / 30) / 2) : null;
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** 옛 급여 자료(workRows)의 연결·분 단위 시간을 새 근무시간 행으로 옮긴다. 같은 근로자·수급자·구분은 합친다. */
export function migrateLegacyRows(legacy: { workRows?: unknown[] } | null, month: string, contracts: EmploymentContract[], recipients: Recipient[]): HourRow[] {
  const source = legacy && Array.isArray(legacy.workRows) ? legacy.workRows : [];
  const byId = new Map(contracts.map(contract => [contract.id, contract]));
  const groups = new Map<string, { row: HourRow; minutes: number; holiday: number }>();
  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const old = item as LegacyWorkRow;
    const workerName = typeof old.worker === 'string' ? old.worker.trim() : '';
    if (!workerName) continue;
    const birth = payrollBirth(typeof old.birth === 'string' ? old.birth : '');
    const fixed = old.fixed === true;
    const recipientId = fixed ? '' : typeof old.recipientId === 'string' ? old.recipientId : '';
    const recipient = recipients.find(person => person.id === recipientId);
    const care = fixed ? fixedCare : careLabel(typeof old.care === 'string' ? old.care : '');
    const contractId = typeof old.contractId === 'string' && byId.get(old.contractId) && validIn(byId.get(old.contractId)!, month) ? old.contractId : '';
    const inputs = (old.inputs ?? {}) as Partial<NonNullable<WorkRow['inputs']>>;
    const row: HourRow = {
      ...blankHourRow(), workerKey: workerKeyOf(workerName, birth), workerName, birth, contractId, recipientId,
      recipientName: fixed ? '' : recipient?.name ?? (typeof old.recipient === 'string' ? old.recipient : ''), care, fixed,
      visits: count(inputs.visits), expectedVisits: count(inputs.expected),
      fullAttendance: typeof inputs.fullAttendance === 'boolean' ? inputs.fullAttendance : null,
      vehicleTrips: count(inputs.vehicle) ?? 0, longevityRatio: count(inputs.longevity) ?? 0
    };
    // 새 구조의 hours는 휴일 근무를 포함한 전체 시간이다. 옛 엑셀 가져오기 행(source 있음)의 minutes는 이미 휴일을 포함하고,
    // 직접 입력한 행은 휴일을 따로 적었으므로 더한다. 합치기 전에 행마다 계산한다.
    const holiday = count(old.holiday) ?? 0;
    const minutes = (count(old.minutes) ?? 0) + (old.source ? 0 : holiday);
    const key = hourRowKey(row);
    const group = groups.get(key);
    if (!group) { groups.set(key, { row, minutes, holiday }); continue; }
    group.minutes += minutes;
    group.holiday += holiday;
    const merged = group.row;
    merged.contractId ||= row.contractId;
    merged.visits ??= row.visits;
    merged.expectedVisits ??= row.expectedVisits;
    merged.fullAttendance ??= row.fullAttendance;
    merged.vehicleTrips ||= row.vehicleTrips;
    merged.longevityRatio ||= row.longevityRatio;
  }
  return [...groups.values()].map(({ row, minutes, holiday }) => ({
    ...row, hours: !minutes && !holiday && !row.fixed ? null : halfStep(minutes), holidayHours: halfStep(holiday) ?? 0,
    terms: resolveTerms(row, byId.get(row.contractId), month)
  }));
}

/** 지난달 근무시간: 키는 `workerKey|recipientId|care` */
type PreviousHoursRow = Pick<HourRow,'workerKey'|'recipientId'|'care'|'hours'>;
export function previousHours(rows: PreviousHoursRow[]) {
  return new Map<string, number | null>(rows.map(row => [hourRowKey(row), row.hours]));
}

const taxTableIssue = '간이세액표 범위 밖';
/** 머리의 "확인 필요": 간이세액표가 비어 있으면 그 문제는 따로 알리므로 세지 않는다. */
export function headerIssues<T extends { issues: string[] }>(lines: T[], noTaxTable: boolean) {
  return lines.map(line => noTaxTable ? { ...line, issues: line.issues.filter(issue => issue !== taxTableIssue) } : line)
    .filter(line => line.issues.length);
}

// API: storage.ts는 브라우저 전용 모듈을 불러오므로 필요할 때만 읽는다(Node 테스트에서 이 파일을 불러올 수 있게).
async function api<T>(path: string, method = 'GET', body?: unknown, reload = false) {
  const { requestJson } = await import('../storage');
  return requestJson<T>(path, body === undefined ? { method, ...(reload ? {cache:'reload' as const} : {}) } : { method, body: JSON.stringify(body) });
}
const monthQuery = (month: string) => '?month=' + encodeURIComponent(month);

export const loadPreviousHours = (month: string) => api<{rows: PreviousHoursRow[]}>('/api/work/payroll' + monthQuery(month) + '&view=hours');
export const loadPayrollMonth = (month: string) => api<PayrollMonthV2>('/api/work/payroll' + monthQuery(month));
export const savePayrollMonth = (month: string, version: number, rows: HourRow[], overrides: PayrollOverrides, dayAdjust?: DayAdjust, dayAdjustBase?: DayBase) =>
  api<PayrollMonthV2>('/api/work/payroll' + monthQuery(month), 'PUT', { version, rows, overrides, ...(dayAdjust ? { dayAdjust, dayAdjustBase: dayAdjustBase ?? {} } : {}) });
export const confirmPayrollMonth = (month: string, version: number) =>
  api<PayrollMonthV2>('/api/work/payroll/confirm' + monthQuery(month), 'POST', { version });
export const reopenPayrollMonth = (month: string, version: number, reason: string) =>
  api<PayrollMonthV2>('/api/work/payroll/reopen' + monthQuery(month), 'POST', { version, reason });
export const loadPayrollSettings = (year: number, reload = false) =>
  api<{ version: number; settings: PayrollSettings }>('/api/work/payroll/settings?year=' + year, 'GET', undefined, reload);
export const savePayrollSettings = (year: number, version: number, settings: PayrollSettings) =>
  api<{ version: number; settings: PayrollSettings }>('/api/work/payroll/settings?year=' + year, 'PUT', { version, settings });
export const loadPayrollProfiles = (reload = false) => api<{ profiles: Record<string, PayrollProfileEntry> }>('/api/work/payroll/profiles', 'GET', undefined, reload);
export const savePayrollProfile = (workerKey: string, version: number, profile: WorkerProfile) =>
  api<PayrollProfileEntry>('/api/work/payroll/profiles?key=' + encodeURIComponent(workerKey), 'PUT', { version, profile });

export type HistoryImportMonth = {
  month: string; sheet: string; lines: LedgerLine[]; totals: Record<string, number>; sourceTotals: Record<string, number> | null;
  difference: Record<string, number> | null; status: PayrollStatus; skip: string;
};
export type HistoryImportResult = {
  months: HistoryImportMonth[]; corrections: unknown[]; taxTable: TaxRow[] | null; ignoredSheets: unknown[]; warnings: string[];
  imported?: string[]; skipped?: { month: string; reason: string }[];
  correctionsSkipped?: { month: string; workerName: string; reason: string }[]; taxTableFilled?: number[];
};
export const importPayrollHistory = (input: { file: string; filename: string; upTo?: string; apply?: boolean; acknowledged?: boolean }) =>
  api<HistoryImportResult>('/api/work/payroll/history-import', 'POST', input);

// ---- 급여 적용 요청 ----
export type PayrollRequestStatus = 'requested' | 'applied' | 'checked';
export type PayrollRequest = {
  id: string; month: string; workerKey: string; workerName: string; item: string; amount: number | null; note: string;
  sourceMemoId: string | null; status: PayrollRequestStatus; requestedBy: string; requestedAt: string;
  appliedBy: string | null; appliedAt: string | null; checkedBy: string | null; checkedAt: string | null; version: number;
};
export type PayrollRequestWorker = { key: string; name: string };
export const loadPayrollRequests = (month: string) =>
  api<{ requests: PayrollRequest[]; workers: PayrollRequestWorker[] }>('/api/work/payroll/requests?month=' + month, 'GET', undefined, true);
export const advancePayrollRequest = (request: PayrollRequest, status: 'applied' | 'checked') =>
  api<PayrollRequest>('/api/work/payroll/requests/' + encodeURIComponent(request.id), 'PUT', { status, version: request.version });

// ---- 확정 후 급여 정정 ----
export type PayrollAdjustCorrection = {
  id: string; kind: 'adjust'; workerKey: string; workerName: string; original: number; corrected: number; diff: number;
  direction: 'pay' | 'recover'; reason: string; evidence: string; transferDate: string | null; status: 'requested' | 'done' | 'checked'; by: string; at: string;
};
/** 지난 급여 가져오기에서 붙은 착오분(kind 없음) */
export type PayrollImportedCorrection = { kind?: undefined; month: string; workerName: string; birth?: string;
  before: { gross: number; net: number }; after: { gross: number; net: number }; paid: number | null };
export type PayrollCorrection = PayrollAdjustCorrection | PayrollImportedCorrection;
export const isAdjustCorrection = (value: PayrollCorrection | null | undefined): value is PayrollAdjustCorrection => value?.kind === 'adjust';
/** 새 정정의 원래 금액: 마지막 정정 금액, 없으면 확정 실지급액 */
export function correctionBase(corrections: PayrollCorrection[], workerKey: string, net: number) {
  const last = corrections.filter(isAdjustCorrection).filter(item => item.workerKey === workerKey).at(-1);
  return last ? last.corrected : Math.round(net);
}
/** 근로자별 정정 차수(1부터, 남긴 순서) */
export function correctionOrder(corrections: PayrollCorrection[], id: string) {
  const adjust = corrections.filter(isAdjustCorrection);
  const target = adjust.find(item => item.id === id);
  return target ? adjust.filter(item => item.workerKey === target.workerKey).findIndex(item => item.id === id) + 1 : 0;
}
export const addPayrollCorrection = (month: string, version: number, input: { workerKey: string; original: number; corrected: number; reason: string; evidence: string }) =>
  api<PayrollMonthV2>('/api/work/payroll/corrections' + monthQuery(month), 'POST', { version, ...input });
export const advancePayrollCorrection = (month: string, version: number, id: string, status: 'done' | 'checked', transferDate?: string) =>
  api<PayrollMonthV2>('/api/work/payroll/corrections/' + encodeURIComponent(id) + monthQuery(month), 'PUT', { version, status, ...(transferDate ? { transferDate } : {}) });
export type PayrollReconcileResult = { year: number; taxTable: boolean; months: (import('../../shared/payroll-reconcile.mjs').ReconcileMonth & { month: string })[] };
export const loadPayrollReconcile = (year: number) => api<PayrollReconcileResult>('/api/work/payroll/reconcile?year=' + year, 'GET', undefined, true);
