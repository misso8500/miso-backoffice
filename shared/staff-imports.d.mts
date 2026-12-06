import type { StaffRow } from '../src/lib/staff-records';
export type LongtermDay = Pick<StaffRow, 'date' | 'kind' | 'start' | 'end' | 'hours' | 'leaveDays' | 'note'>;
export type TalkJournalDay = { date: string; morning: string[]; afternoon: string[]; other: string[] };
export function recognizedHours(start: string, end: string): number;
export function longtermAttendance(grid: unknown[][], options: { month: string; name: string }): { days: LongtermDay[]; worked: number; sheetWorked: number | null; sheetLeave: number | null; sheetTotal: number | null };
export function applyLongtermAttendance(rows: StaffRow[], days: LongtermDay[]): StaffRow[];
export function readTalkJournal(value: unknown, options: { month: string }): { worker: string; days: TalkJournalDay[] };
export function applyTalkJournal(rows: StaffRow[], days: TalkJournalDay[]): { rows: StaffRow[]; filled: number; kept: number };
