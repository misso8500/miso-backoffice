// 급여 계산 규칙: 브라우저 미리보기와 서버 확정이 같은 함수를 쓴다.
export function defaultPayrollSettings(year) {
  return {
    year,
    minimumWage: 10320,
    baseHours: 160,
    annualLeaveRate: 633,
    longevityUnit: 50000,
    pension: 0.0475,
    health: 0.03595,
    careRatio: 0.1314,
    employment: 0.009,
    employerEmployment: 0.0115,
    accident: 0,
    taxTable: [],
    slipNotes: [
      '휴일수당: 일요일·공휴일 근무 시간에 최저시급의 50%를 더해 지급합니다.',
      '문의 사항은 센터로 연락해 주세요.',
    ].join('\n'),
  };
}

export const floor10 = (n) => Math.floor(n / 10) * 10;
const round = (n) => Math.round(n);
const round10 = (n) => Math.round(n / 10) * 10;
const round3 = (n) => Math.round(n * 1000) / 1000;

export function incomeTax(taxable, dependents, table) {
  const thousand = taxable / 1000;
  if (thousand < 770) return 0;
  const row = (table || []).find((r) => thousand >= r.from && thousand < r.to);
  if (!row || !row.amounts.length) return null;
  const idx = Math.min(Math.max(Math.trunc(dependents) || 1, 1), row.amounts.length) - 1;
  return row.amounts[idx];
}

export function defaultWorkerProfile() {
  return {
    dependents: 1,
    longevity: false,
    severe: {},
    insured: { pension: false, health: false, employment: false },
    severance: null,
    fixedDeductions: {},
    position: '',
  };
}

const ITEM_KEYS = ['base', 'weeklyHoliday', 'weeklyHolidayHours', 'annualLeave', 'holiday', 'laborDay', 'longevity', 'severe', 'education', 'vehicle', 'meal', 'otherNonTaxable'];
const PAY_KEYS = ITEM_KEYS.filter((k) => k !== 'weeklyHolidayHours');
const NON_TAXABLE_KEYS = ['vehicle', 'meal', 'otherNonTaxable'];
const emptyItems = () => Object.fromEntries(ITEM_KEYS.map((k) => [k, 0]));

export function payRow(row, profile, s) {
  const t = row.terms;
  if (!t) return { issue: '계약 확인 필요' };
  if (row.hours == null && !row.fixed) return { issue: '근무시간 미입력' };
  const time = row.fixed ? s.baseHours : row.hours;
  const total = row.fixed ? t.wage + t.taxableExtra : round(t.wage * row.hours);
  const base = round(s.minimumWage * time);
  const annualLeave = round(s.annualLeaveRate * time);
  const weeklyHoliday = total - base - annualLeave;
  const prorate = (x) => (row.fullAttendance === false && row.expectedVisits && row.visits != null
    ? round10((x / row.expectedVisits) * row.visits) : x);
  const severeUnit = profile.severe?.[row.recipientId] || 0;
  return {
    base,
    weeklyHoliday,
    weeklyHolidayHours: round3(time / 4 / 5),
    annualLeave,
    holiday: round(s.minimumWage * row.holidayHours * 0.5),
    laborDay: round(s.minimumWage * row.laborDayHours),
    longevity: profile.longevity ? round(row.longevityRatio * s.longevityUnit) : 0,
    severe: severeUnit ? round((row.visits || 0) * severeUnit) : 0,
    education: row.educationPay || 0,
    vehicle: round(row.vehicleTrips * t.vehiclePerVisit),
    meal: prorate(t.meal),
    otherNonTaxable: prorate(t.otherNonTaxable + t.travel),
  };
}

export function workerLedger(rows, profile, s, copays, overrides) {
  const issues = [];
  const items = emptyItems();
  for (const row of rows) {
    const p = payRow(row, profile, s);
    if ('issue' in p) { issues.push(p.issue); continue; }
    for (const k of ITEM_KEYS) items[k] = round3(items[k] + p[k]);
  }
  const first = rows[0] || {};
  const unique = (xs) => [...new Set(xs)];
  const hours = round3(rows.reduce((a, r) => a + (r.hours || 0), 0));
  const copay = rows.reduce((a, r) => (String(r.care || '').startsWith('가족') ? a + (copays?.[r.recipientId] || 0) : a), 0);
  const sumPay = () => PAY_KEYS.reduce((a, k) => a + items[k], 0);
  const gross0 = sumPay();
  const nonTaxable0 = NON_TAXABLE_KEYS.reduce((a, k) => a + items[k], 0);
  const taxable0 = gross0 - nonTaxable0;

  const fixed = profile.fixedDeductions || {};
  const pick = (key, on, calc) => (fixed[key] != null ? fixed[key] : on ? calc() : 0);
  const pension = pick('pension', profile.insured.pension, () => floor10(taxable0 * s.pension));
  const health = pick('health', profile.insured.health, () => floor10(taxable0 * s.health));
  const care = pick('care', profile.insured.health, () => floor10(health * s.careRatio));
  const employment = pick('employment', profile.insured.employment, () => floor10(taxable0 * s.employment));
  const tax = incomeTax(taxable0, profile.dependents, s.taxTable);
  if (tax === null) issues.push('간이세액표 범위 밖');
  const itax = tax ?? 0;
  const deductions = { incomeTax: itax, localTax: floor10(itax * 0.1), pension, health, care, employment };

  const isSeverance = profile.severance ?? (rows.some((r) => r.fixed) || hours >= 60);
  const out = {
    workerKey: first.workerKey ?? '',
    workerName: first.workerName ?? '',
    birth: first.birth ?? '',
    position: profile.position || '',
    care: unique(rows.map((r) => r.care).filter(Boolean)).join('/'),
    recipients: [...new Map(rows.filter((r) => r.recipientName).map((r) => [r.recipientId, r.recipientName])).values()],
    hours,
    items,
    gross: gross0,
    nonTaxable: nonTaxable0,
    taxable: taxable0,
    deductions,
    deductionTotal: 0,
    copay,
    net: 0,
    severance: isSeverance ? floor10(taxable0 / 12) : 0,
    employer: { employment: floor10(taxable0 * s.employerEmployment), accident: floor10(taxable0 * s.accident) },
    overridden: [],
    computed: {},
    issues: unique(issues),
  };

  for (const [path, value] of Object.entries(overrides || {})) {
    const [group, key] = path.split('.');
    let target; let prop;
    if (path === 'copay') { target = out; prop = 'copay'; }
    else if (group === 'items' && key in items) { target = out.items; prop = key; }
    else if (group === 'deductions' && key in deductions) { target = out.deductions; prop = key; }
    else continue;
    out.computed[path] = target[prop];
    target[prop] = value;
    out.overridden.push(path);
  }
  out.gross = sumPay();
  out.nonTaxable = NON_TAXABLE_KEYS.reduce((a, k) => a + items[k], 0);
  out.taxable = out.gross - out.nonTaxable;
  out.deductionTotal = Object.values(out.deductions).reduce((a, b) => a + b, 0);
  out.net = floor10(out.gross - out.deductionTotal - out.copay);
  return out;
}

export const ledgerColumns = [
  ['no', '번호'], ['workerName', '성명'], ['birth', '생년월일'], ['care', '구분'], ['hours', '근무시간'],
  ['items.base', '기본급'], ['recipients', '서비스 수급자'], ['wage', '계약 시급'],
  ['items.weeklyHolidayHours', '주휴 시간'], ['items.weeklyHoliday', '주휴수당'], ['items.holiday', '휴일수당'],
  ['items.education', '요양보호사 보수교육'], ['items.laborDay', '근로자의날 수당'], ['items.longevity', '장기근속장려금'],
  ['items.annualLeave', '연차수당'], ['items.severe', '중증 수급자 가산'], ['items.vehicle', '비과세 차량수당'],
  ['items.meal', '비과세 식대'], ['items.otherNonTaxable', '비과세 기타수당'], ['gross', '지급총액'],
  ['taxable', '비과세 제외(4대보험 신고금액)'], ['deductions.incomeTax', '갑근세'], ['deductions.localTax', '주민세'],
  ['deductions.pension', '국민연금'], ['deductions.health', '건강보험'], ['deductions.care', '장기요양'],
  ['deductions.employment', '고용보험'], ['deductionTotal', '공제액'], ['copay', '본인부담금'], ['net', '실지급액'],
  ['severance', '퇴직금'], ['employer.employment', '고용(회사)'], ['employer.accident', '산재(회사)'],
].map(([key, label]) => ({ key, label }));
