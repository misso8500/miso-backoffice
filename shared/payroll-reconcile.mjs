import { payRow, workerLedger, defaultWorkerProfile } from './payroll-rules.mjs';

// 급여 계산 대조: 가져온 지난 급여 줄(원본 금액)을 앱 계산 규칙으로 다시 계산해 항목별로 맞춰 본다. 읽기 전용.
// 가져온 줄에 남는 입력값: 근무시간(hours), 첫 행 계약 시급(wage), 비과세 제외(taxable), 지급 항목·공제 금액, 본인부담금.
// - 기본급·연차수당·주휴 시간: 근무시간 + 연도 설정(최저시급·연차 단가)
// - 주휴수당: 근무시간 × 계약 시급 − 기본급 − 연차수당 (시급이 있을 때만)
// - 공제(4대보험·주민세)·퇴직금·고용(회사)·지급총액·공제액·실지급액: 원본 지급 항목을 그대로 넣고 규칙으로 다시 계산
// - 갑근세: 근로자 급여 정보(공제대상가족 수)가 있을 때만 간이세액표로 계산
// 가입 여부는 급여 정보가 있으면 그것을, 없으면 원본 금액이 0보다 크면 가입으로 본다.

const ITEM_KEYS = ['base', 'weeklyHoliday', 'weeklyHolidayHours', 'annualLeave', 'holiday', 'laborDay', 'longevity', 'severe', 'education', 'vehicle', 'meal', 'otherNonTaxable'];
export const reconcileColumns = [
  ['items.base', '기본급'], ['items.weeklyHolidayHours', '주휴 시간'], ['items.weeklyHoliday', '주휴수당'], ['items.annualLeave', '연차수당'],
  ['gross', '지급총액'], ['taxable', '비과세 제외'],
  ['deductions.incomeTax', '갑근세'], ['deductions.localTax', '주민세'], ['deductions.pension', '국민연금'], ['deductions.health', '건강보험'],
  ['deductions.care', '장기요양'], ['deductions.employment', '고용보험'], ['deductionTotal', '공제액'], ['net', '실지급액'],
  ['severance', '퇴직금'], ['employer.employment', '고용(회사)'],
].map(([key, label]) => ({ key, label }));

const get = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const round3 = n => Math.round(n * 1000) / 1000;

/** 한 사람: { workerName, care, hours, wage, noInput, cells: [{key,label,imported,computed,diff}] }. computed=null은 대조 불가. */
export function reconcileLine(line, settings, profile) {
  const hours = Number(line.hours) || 0, wage = typeof line.wage === 'number' && line.wage > 0 ? line.wage : null;
  const noInput = hours <= 0;
  const items = Object.fromEntries(ITEM_KEYS.map(k => [k, Number(line.items?.[k]) || 0]));
  const d = line.deductions ?? {};
  const base = profile ?? defaultWorkerProfile();
  const used = { ...base, insured: profile ? base.insured : { pension: d.pension > 0, health: d.health > 0 || d.care > 0, employment: d.employment > 0 },
    fixedDeductions: profile ? base.fixedDeductions : {}, severance: profile ? base.severance : (line.severance > 0) };
  // 원본 지급 항목을 그대로 넣어 공제·합계만 규칙으로 계산한다. 갑근세는 급여 정보가 없으면 원본을 넣는다(대조 안 함).
  const overrides = { ...Object.fromEntries(ITEM_KEYS.map(k => [`items.${k}`, items[k]])), copay: Number(line.copay) || 0,
    ...(profile ? {} : { 'deductions.incomeTax': Number(d.incomeTax) || 0 }) };
  const row = { id: 'r', workerKey: '', workerName: '', birth: '', contractId: '', recipientId: '', recipientName: '', care: '', fixed: false,
    hours, holidayHours: 0, laborDayHours: 0, visits: null, expectedVisits: null, fullAttendance: null, vehicleTrips: 0, longevityRatio: 0, educationPay: 0,
    terms: { wage: wage ?? 0, taxableExtra: 0, meal: 0, otherNonTaxable: 0, travel: 0, vehiclePerVisit: 0, vehicleMonthly: 0 } };
  const calc = workerLedger([row], used, settings, {}, overrides);
  const pay = noInput ? null : payRow(row, used, settings);
  const computedOf = key => {
    if (key === 'items.base' || key === 'items.annualLeave' || key === 'items.weeklyHolidayHours') return pay ? pay[key.slice(6)] : null;
    if (key === 'items.weeklyHoliday') return pay && wage && !line.wageMixed ? pay.weeklyHoliday : null;
    if (key === 'deductions.incomeTax') return profile && settings?.taxTable?.length && !calc.issues.includes('간이세액표 범위 밖') ? calc.deductions.incomeTax : null;
    // 공제·퇴직금은 원본 비과세 제외 금액 기준이 아니라 원본 지급 항목에서 다시 계산한 값이다.
    return get(calc, key) ?? null;
  };
  const cells = reconcileColumns.map(({ key, label }) => {
    const imported = Number(get(line, key)) || 0, computed = computedOf(key);
    return { key, label, imported, computed, diff: computed === null ? null : round3(computed - imported) };
  });
  return { workerName: line.workerName ?? '', care: line.care ?? '', hours, wage, noInput, cells };
}

/** 한 달: 사람별 대조와 합계 줄(항목별 합, 대조 불가 칸이 섞이면 computed 합은 대조한 사람만). */
export function reconcileMonth(lines, settings, profiles = {}) {
  const people = lines.map(line => reconcileLine(line, settings, profiles[line.workerKey]));
  const totals = reconcileColumns.map(({ key, label }, i) => {
    const cells = people.map(p => p.cells[i]);
    const imported = round3(cells.reduce((a, c) => a + c.imported, 0));
    const checked = cells.filter(c => c.computed !== null);
    const computed = checked.length === cells.length && cells.length ? round3(checked.reduce((a, c) => a + c.computed, 0)) : null;
    return { key, label, imported, computed, diff: computed === null ? null : round3(computed - imported) };
  });
  const mismatches = people.reduce((a, p) => a + p.cells.filter(c => c.diff).length, 0);
  return { people, totals, mismatches };
}
