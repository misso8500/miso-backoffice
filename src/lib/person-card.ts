import type { StatusTone } from '../design/status';

export type Area = 'visit' | 'contract' | 'health' | 'recruit' | 'history' | 'admin';
export type OldSection = 'basic' | 'months' | 'documents' | 'plan' | 'admin';

// 예전 탭 이름(다른 화면에서 넘겨줌)과 새 영역 이름을 영역으로 맞춘다.
export function areaOf(section: OldSection | Area | undefined): Area {
  switch (section) {
    case 'basic': case undefined: return 'visit';
    case 'plan': case 'documents': return 'contract';
    case 'months': return 'history';
    default: return section;
  }
}

const addDays = (date: string, n: number) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function contractState(start: string, end: string, today: string): { tone: StatusTone; label: string } {
  if (!start || !end) return { tone: 'todo', label: '계약기간 없음' };
  if (end < today) return { tone: 'late', label: '계약 종료' };
  if (end <= addDays(today, 30)) return { tone: 'warn', label: `종료 임박 ${end.slice(5)}` };
  return { tone: 'done', label: '계약 중' };
}

const most = (list: { worker: string }[]) => {
  const n = new Map<string, number>();
  for (const { worker } of list) if (worker) n.set(worker, (n.get(worker) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};
// 담당 요양요원: 이번 달 전송이 가장 많은 사람, 없으면 급여제공 달력에서 가장 많은 사람.
export function mainCaregiver(transfers: { worker: string }[], schedule: { worker: string }[]): string {
  return most(transfers) || most(schedule);
}
