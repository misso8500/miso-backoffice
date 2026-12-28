import type { LedgerLine, PayrollSettings, WorkerProfile } from './payroll-rules.mjs';
export type ReconcileCell = { key: string; label: string; imported: number; computed: number | null; diff: number | null };
export type ReconcilePerson = { workerName: string; care: string; hours: number; wage: number | null; noInput: boolean; cells: ReconcileCell[] };
export type ReconcileMonth = { people: ReconcilePerson[]; totals: ReconcileCell[]; mismatches: number };
export const reconcileColumns: { key: string; label: string }[];
export function reconcileLine(line: LedgerLine, settings: PayrollSettings, profile?: WorkerProfile): ReconcilePerson;
export function reconcileMonth(lines: LedgerLine[], settings: PayrollSettings, profiles?: Record<string, WorkerProfile>): ReconcileMonth;
