export type TaxRow = { from: number; to: number; amounts: number[] };
export type PayrollSettings = {
  year: number; minimumWage: number; baseHours: number; annualLeaveRate: number; longevityUnit: number;
  pension: number; health: number; careRatio: number; employment: number; employerEmployment: number; accident: number;
  taxTable: TaxRow[]; slipNotes: string;
};
export type RowTerms = { wage: number; taxableExtra: number; meal: number; otherNonTaxable: number; travel: number; vehiclePerVisit: number; vehicleMonthly: number };
export type HourRow = {
  id: string; workerKey: string; workerName: string; birth: string; contractId: string; recipientId: string; recipientName: string; care: string;
  fixed: boolean; hours: number | null; holidayHours: number; laborDayHours: number; visits: number | null; expectedVisits: number | null;
  fullAttendance: boolean | null; vehicleTrips: number; longevityRatio: number; educationPay: number; terms: RowTerms | null;
};
export type WorkerProfile = {
  dependents: number; longevity: boolean; severe: Record<string, number>;
  insured: { pension: boolean; health: boolean; employment: boolean };
  severance: boolean | null; fixedDeductions: Partial<Record<'pension' | 'health' | 'care' | 'employment', number>>; position: string;
};
export type RowPay = {
  base: number; weeklyHoliday: number; weeklyHolidayHours: number; annualLeave: number; holiday: number; laborDay: number;
  longevity: number; severe: number; education: number; vehicle: number; meal: number; otherNonTaxable: number;
};
export type LedgerLine = {
  workerKey: string; workerName: string; birth: string; position: string; care: string; recipients: string[]; hours: number;
  items: RowPay; gross: number; nonTaxable: number; taxable: number;
  deductions: { incomeTax: number; localTax: number; pension: number; health: number; care: number; employment: number };
  deductionTotal: number; copay: number; net: number; severance: number;
  employer: { employment: number; accident: number };
  overridden: string[]; computed: Record<string, number>; issues: string[];
  /** 가져온 지난 급여: 원본 대장의 계약 시급 */
  wage?: number;
  /** 가져온 지난 급여: 행마다 시급이 달랐음 */
  wageMixed?: boolean;
};
export function defaultPayrollSettings(year: number): PayrollSettings;
export function normalizeBirth(value: unknown): string;
export function floor10(n: number): number;
export function incomeTax(taxable: number, dependents: number, table: TaxRow[]): number | null;
export function defaultWorkerProfile(): WorkerProfile;
export function payRow(row: HourRow, profile: WorkerProfile, s: PayrollSettings): RowPay | { issue: string };
export function workerLedger(rows: HourRow[], profile: WorkerProfile, s: PayrollSettings, copays: Record<string, number>, overrides: Record<string, number>): LedgerLine;
export const ledgerColumns: { key: string; label: string }[];
