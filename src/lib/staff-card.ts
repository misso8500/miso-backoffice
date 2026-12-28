import type { StatusTone } from '../design/status';

export type StaffArea = 'qual' | 'work' | 'pay' | 'docs';
export type StaffCardData = {
  summary: { phone: string; status: string; trainingMissing: number; trainingDue: string | null; healthCheck: 'done' | 'missing' | 'unknown'; insurance: 'done' | 'todo' | 'none' };
  qualifications: { healthCheckYear: string | null; reporting: string; reportingDate: string; longevity: boolean | null };
  training: { year: string; missing: string[]; done: { item: string; date: string }[] };
  counseling: { latest: string | null; thisYear: { date: string; quarter: number; counselorName: string }[] };
  recipients: string[];
  payroll: { month: string; net: number | null; corrections: number }[];
  insurance: { acq: string | null; loss: string | null };
};

// 직원 카드 요약판 칩. 교육 자료가 없는 해(trainingDue null)와 폴더·서류가 없는 건강검진(unknown)은 칩을 두지 않는다.
export function staffChips(s: StaffCardData['summary']): { tone: StatusTone; label: string }[] {
  const chips: { tone: StatusTone; label: string }[] = [s.status ? { tone: 'todo', label: s.status } : { tone: 'warn', label: '재직 상태 없음' }];
  if (s.trainingDue) chips.push(s.trainingMissing ? { tone: 'late', label: `교육 미이수 ${s.trainingMissing}` } : { tone: 'done', label: '교육 이수' });
  if (s.healthCheck === 'done') chips.push({ tone: 'done', label: '건강검진 제출' });
  else if (s.healthCheck === 'missing') chips.push({ tone: 'warn', label: '건강검진 미제출' });
  if (s.insurance === 'todo') chips.push({ tone: 'warn', label: '보험 신고 확인' });
  return chips;
}
