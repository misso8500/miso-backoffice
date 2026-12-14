export type DeadlineBucket = 'overdue' | 'today' | 'd3' | 'd7' | 'later';
export function seoulToday(now?: Date): string;
export function daysUntil(dueDate: string, today: string): number;
export function deadlineBucket(dueDate: string, today: string, kind?: 'deadline' | 'effective'): DeadlineBucket;
export function deadlineLabel(dueDate: string, today: string, kind?: 'deadline' | 'effective'): string;
