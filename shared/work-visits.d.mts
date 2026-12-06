export const visitAssigneeIds: readonly string[];
export function visitUrgency(month:string,today:string):'overdue'|'warning'|'normal';
export function applySavedRounding<Row extends { recipientId: string; rounding: { status: string; date: string; plannedDate?: string }; plannedDates: string[]; visitedDates: string[]; task: object | null }>(
  row: Row,
  saved: { recipientId: string; rounding: Row['rounding']; task: Row['task'] }
): Row;
