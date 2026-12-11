// Periodic evaluations a social worker enters in 롱텀케어 (2026 방문요양 평가매뉴얼 지표 15·16·24).
// This app only records the date each was done, and shows what is due by when.
export type PeriodicItemId = 'needs' | 'fall' | 'sore' | 'cognitive' | 'result';
export type PeriodicItem = { id: PeriodicItemId; label: string; cycle: 'year' | 'half'; newRecipient: boolean };
export type Half = 1 | 2;
export type CheckEntry = { date: string } | { na: true; reason: string };
export type CellStatus = { kind: 'done' | 'na' | 'overdue' | 'soon' | 'due'; text: string };

// newRecipient: for a recipient whose service starts within the period, it is due by the start date.
export const periodicItems: PeriodicItem[] = [
  { id: 'needs', label: '욕구사정', cycle: 'year', newRecipient: true },
  { id: 'fall', label: '낙상위험도', cycle: 'half', newRecipient: true },
  { id: 'sore', label: '욕창위험도', cycle: 'half', newRecipient: true },
  { id: 'cognitive', label: '인지기능', cycle: 'half', newRecipient: true },
  { id: 'result', label: '급여제공 결과평가', cycle: 'half', newRecipient: false }
];

export function halfRange(year: number, half: Half) {
  return half === 1 ? { start: `${year}-01-01`, end: `${year}-06-30` } : { start: `${year}-07-01`, end: `${year}-12-31` };
}
// Yearly items are stored once per year, half-yearly ones once per half.
export function itemKey(id: PeriodicItemId, half: Half) {
  return periodicItems.find(item => item.id === id)?.cycle === 'year' ? id : `${id}:${half}`;
}
export function itemDeadline(item: PeriodicItem, year: number, half: Half, serviceStartDate: string) {
  const period = item.cycle === 'year' ? { start: `${year}-01-01`, end: `${year}-12-31` } : halfRange(year, half);
  const isNew = Boolean(serviceStartDate) && serviceStartDate >= period.start && serviceStartDate <= period.end;
  return item.newRecipient && isNew ? serviceStartDate : period.end;
}
const days = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
const short = (date: string) => date.slice(5).replace('-', '.');
export function cellStatus(entry: CheckEntry | null, deadline: string, today: string): CellStatus {
  if (entry && 'date' in entry) return { kind: 'done', text: short(entry.date) };
  if (entry) return { kind: 'na', text: '해당 없음' };
  const left = days(today, deadline);
  if (left < 0) return { kind: 'overdue', text: '미실시' };
  if (left <= 30) return { kind: 'soon', text: `임박 ${short(deadline)}` };
  return { kind: 'due', text: `${short(deadline)}까지` };
}
