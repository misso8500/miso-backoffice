import type { StaffPayload, StaffProfile, RecordSource, LeavePlan, StaffRow, VisitEvidence } from '../src/lib/staff-records';
export function monthDays(month: string): string[];
export function documentDraft(kind: string, month: string, profile: StaffProfile, executions?: RecordSource[]): StaffPayload;
export function appendExecutionCandidates(payload: StaffPayload, executions: RecordSource[]): StaffPayload;
export function leaveTotals(granted: number, openingUsed: number, plans: LeavePlan[], attendanceRows?: StaffRow[]): {granted:number;used:number;remaining:number;planned:number;available:number};
export function attendanceDraft(rows: StaffRow[], context: { profile: Pick<StaffProfile,'startTime'|'endTime'|'hours'>; visits?: VisitEvidence[]; leaveDates?: {date:string;days:number}[]; today: string }): StaffRow[];
export function visitTagIssues(row: Pick<StaffRow,'date'|'kind'|'start'|'end'> & { leaveDays?: number }, visits?: VisitEvidence[]): string[];
