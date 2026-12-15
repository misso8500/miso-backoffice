// 옛 급여 근무 행(workRows) 형식과 계약 연결에 쓰는 작은 도우미. 새 급여 구조는 lib/payroll.ts.
export type WorkRow = {
  id: string; date: string; worker: string; birth: string; recipient: string; care: string;
  minutes: number | null; holiday: number | null; fixed: boolean;
  recipientId: string; contractId: string; source: string;
  longevityEligible?: boolean | null;
  intensiveEligible?: boolean | null;
  inputs?: { expected: number | null; visits: number | null; laborDay: number | null; vehicle: number | null;
    extra: number | null; fullAttendance: boolean | null; longevity: number | null; intensive: number | null; copay: number | null };
};

export function coversWorkPeriod(start: string, end: string | undefined, period: string) {
  return (!start || start.slice(0, period.length) <= period) && (!end || end.slice(0, period.length) >= period);
}

const clean = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, '');
export const careGroup = (value: string) => clean(value).split('(')[0];
const workTypeKey = (value: string) => careGroup(value).replace(/^(방문|가족)요양$/, '$1');
export const sameWorkType = (first: string, second: string) => workTypeKey(first) === workTypeKey(second);
export function payrollBirth(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}` : value.trim();
}
