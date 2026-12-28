import type { HourRow } from './payroll-rules.mjs';

export type DayAdjustEntry = { hours: number; reason: string; by?: string; at?: string };
export type DayAdjust = Record<string, Record<string, DayAdjustEntry>>;
/** rowId → 첫 조정 전 월 시간 */
export type DayBase = Record<string, number | null>;
export type DayVisit = { minutes: number | null; flag?: string; service?: string };
export type DayEvidenceMap = Record<string, Record<string, DayVisit[]>>;
export function dayTotals(dayAdjust: DayAdjust | undefined, rowId: string): number;
export function applyDayAdjust(rows: HourRow[], dayAdjust: DayAdjust | undefined, base?: Record<string, Record<string, number>>): HourRow[];
export function dayEvidence(evidence: DayEvidenceMap | undefined, rowId: string, date: string): { transferMinutes: number; visits: DayVisit[] };
export function adjustTone(transfer: number, paid: number | null): 'done' | 'warn' | null;
