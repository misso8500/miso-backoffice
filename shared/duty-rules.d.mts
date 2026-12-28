export type DutyId = 'payroll' | 'visits' | 'insurance' | 'copayDocs' | 'monitoring' | 'hireReport' | 'staffCounsel' | 'insuranceAcq' | 'insuranceLoss' | 'severance';
export type Duty = { id: DutyId; title: string; due: string; kind: 'monthly' | 'quarter' | 'half' | 'event'; ref?: string };
export type DutyTone = 'done' | 'late' | 'warn' | 'todo';
export function addDays(iso: string, n: number): string;
export function daysBetween(from: string, to: string): number;
export function payday(month: string, holidays?: string[]): string;
export function dutiesFor(month: string, options?: { holidays?: string[]; hires?: { name: string; contractDate: string; birth?: string }[]; staffEvents?: { name: string; birth?: string; kind: 'hire' | 'leave'; date: string }[] }): Duty[];
export function dueTone(due: string, doneAt: string | null, today: string): DutyTone;
export function sortTodo<T extends { due: string | null; mine: boolean }>(items: T[], today: string): T[];
