import type { StaffProfile, RecordSource, StaffRow, VisitEvidence } from '../src/lib/staff-records';
type Profile = Pick<StaffProfile, 'startTime' | 'endTime' | 'hours'>;
export type Preset = 'full' | 'amHalf' | 'pmHalf' | 'leave' | 'off' | { custom: { start: string; end: string } };
export type DayEvidence = { visits: VisitEvidence[]; executions: (RecordSource & { fromMemo: boolean })[]; openTag: boolean };
/** amHalf/pmHalf return kind 'leave', leaveDays 0.5, with the worked start/end/hours kept. */
export function applyPreset(row: StaffRow, preset: Preset, profile: Profile): StaffRow;
export function applyPresetToDates(rows: StaffRow[], dates: string[], preset: Preset, ctx: { profile: Profile; today: string; leaveDates: { date: string; days: number }[] }): { rows: StaffRow[]; skipped: { date: string; reason: 'future' | 'plannedLeave' }[] };
export function monthSummary(rows: StaffRow[], visits: VisitEvidence[]): { workHours: number; workDays: number; leaveDays: number; offDays: number; pending: number; issues: number };
export function dayEvidence(date: string, source: { visits?: VisitEvidence[]; executions?: (RecordSource & { fromMemo?: boolean })[] }): DayEvidence;
export function fitToVisits(row: StaffRow, visits: VisitEvidence[], profile: Profile): StaffRow | null;
export function journalLine(date: string, evidence: DayEvidence): { morning: string; afternoon: string };
