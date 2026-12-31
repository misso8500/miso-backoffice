export declare const LONGTERM_POSITIONS: readonly ['센터장', '사회복지사', '사무원'];
export type LongtermGroup = '센터장' | '사회복지사' | '요양보호사' | '사무원';
export type AttendancePerson = {
  staffId: string; name: string; title: string; status: 'none' | 'draft' | 'confirmed'; confirmedAt: string | null; submittedAt: string | null;
  days: { date: string; mark: string }[]; workDays: number; leaveDays: number; hours: number; pending: number;
};
export type AttendanceBoard = { people: AttendancePerson[]; counts: { total: number; confirmed: number; submitted: number } };
export type InsurancePerson = { key: string; name: string; reason?: string };
export type InsuranceChanges = { join: InsurancePerson[]; leave: InsurancePerson[]; keep: InsurancePerson[]; counts: { previous: number; current: number; join: number; leave: number; keep: number } };
export type HourDetail = { recipientId: string; name: string; identityLabel: string; care: '방문' | '가족'; count: number; minutes: number };
export type Over60Person = { details: HourDetail[]; workerKey: string; name: string; hours: number; visit: number; family: number; monthsOver60: number | null; longevity: string | null };
export type Over60 = { status: 'none' | 'calendar'; ambiguous: number; below: Over60Person[]; list: Over60Person[]; near: Over60Person[] };
export type LaborCost = { month: string; status: 'none' | 'pending' | 'ready'; groups: Record<LongtermGroup, { count: number; gross: number; employer: number }>; unset: string[]; accidentZero: boolean };
export type LongtermCheck = { doneOn: string; note: string; updatedBy: string; updatedAt: string };
export type Longterm = { attendance: AttendanceBoard; insurance: InsuranceChanges; over60: Over60; laborCost: LaborCost; checks: Record<string, LongtermCheck> };

export declare function previousMonth(month: string): string;
export declare function attendanceBoard(month: string, staff: { staffId: string; name: string; title: string; doc: unknown }[]): AttendanceBoard;
export declare function insuranceChanges(month: string, prev: { name: string; birth: string; serviceType: string; recipient: string }[], cur: { name: string; birth: string; serviceType: string; recipient: string }[], ends: { name: string; birth: string; date: string }[]): InsuranceChanges;
export declare function formatHours(hours: number): string;
export declare function laborCost(month: string, payroll: unknown, profiles: Map<string, { position?: string }>): LaborCost;
export declare function checkKeys(longterm: Pick<Longterm, 'insurance' | 'over60' | 'laborCost'>): Set<string>;
type CalendarVisit = import('./service-calendar.mjs').ScheduleEntry & {workerId?: string; cancelled?: boolean};
export declare function calendarHours(
  people: {id: string; name: string; identityLabel?: string; schedule?: CalendarVisit[]}[],
  assignments: {recipientId: string; workerId: string; name: string}[],
  unused?: Set<CalendarVisit>
): Over60;
