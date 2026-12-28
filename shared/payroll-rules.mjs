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
    slipNotes: '휴일수당: 일요일·공휴일 근무 시간에 최저시급의 50%를 더해 지급합니다.',
  };
}

// 생년월일 맞춤: 근로계약·급여 정보·지난 급여 가져오기가 같은 근로자 키를 만들도록 한 곳에서 정한다.
// 'YYYY-MM-DD'·'YYYY.MM.DD'·'YYYYMMDD', 'YYMMDD', 'YYMMDD-N…'(뒤는 가려져도 됨). 읽지 못하면 ''.
// 6자리는 7번째 자리(1·2·5·6 → 19xx, 3·4·7·8 → 20xx, 9·0 → 18xx)로, 없으면 올해 두 자리보다 크면 19xx, 아니면 20xx.
export function normalizeBirth(value) {
  const s = String(value ?? '').trim();
  const full = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(s);
  if (full) return validDate(+full[1], +full[2], +full[3]);
  const compact = /^(1[89]|20)(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (compact) return validDate(+(compact[1] + compact[2]), +compact[3], +compact[4]);
  const m = /^(\d{2})(\d{2})(\d{2})(\d)?/.exec(s.replace(/[^\d*]/g, ''));
  if (!m) return '';
  const yy = +m[1], g = m[4];
  const century = g ? ({ 1: 1900, 2: 1900, 5: 1900, 6: 1900, 3: 2000, 4: 2000, 7: 2000, 8: 2000, 9: 1800, 0: 1800 })[g]
    : (yy > new Date().getFullYear() % 100 ? 1900 : 2000);
  return validDate(century + yy, +m[2], +m[3]);
}
function validDate(y, mo, d) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : '';
}

// 소수 오차(780000×0.009 = 7019.999…)로 10원이 덜 버려지지 않게 1e-6 단위로 맞춘 뒤 버린다.
// 입력(시간·요율·금액)은 소수 6자리 이하만 의미가 있다고 보고 그 밖의 부동소수 잡음만 지운다.
const settle = (n) => Math.round(n * 1e6) / 1e6;
export const floor10 = (n) => Math.floor(settle(n) / 10) * 10;
const round = (n) => Math.round(settle(n));
const round10 = (n) => Math.round(settle(n) / 10) * 10;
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
    // 월 비과세 차량수당(계약값)은 횟수와 상관없이 그대로 더한다. 옛 행에는 없을 수 있다.
    vehicle: round(row.vehicleTrips * t.vehiclePerVisit) + (t.vehicleMonthly || 0),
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
  // 월급 행은 기준 근무시간(baseHours)으로 센다: 가져온 대장도 월급 근로자를 160시간으로 보여 준다.
  const hours = round3(rows.reduce((a, r) => a + (r.fixed ? s.baseHours : r.hours || 0), 0));
  const familyIds = new Set(rows.filter((r) => String(r.care || '').startsWith('가족')).map((r) => r.recipientId));
  let copay = [...familyIds].reduce((a, id) => a + (copays?.[id] || 0), 0);
  const ov = overrides || {};
  // 가족요양 수급자의 본인부담금이 없으면(0은 값으로 인정) 덮어쓰기 없이는 확정하지 않는다.
  if ([...familyIds].some((id) => !(id != null && copays && Object.hasOwn(copays, id))) && !Object.hasOwn(ov, 'copay')) issues.push('본인부담금 없음');
  const overridden = [];
  const computed = {};
  // 덮어쓰기를 적용: 덮기 전 값은 computed에 남긴다.
  const apply = (path, value) => {
    if (!Object.hasOwn(ov, path)) return value;
    computed[path] = value;
    overridden.push(path);
    return ov[path];
  };
  const sumPay = () => PAY_KEYS.reduce((a, k) => a + items[k], 0);

  for (const k of ITEM_KEYS) items[k] = apply(`items.${k}`, items[k]);
  const gross = sumPay();
  const nonTaxable = NON_TAXABLE_KEYS.reduce((a, k) => a + items[k], 0);
  const taxable = gross - nonTaxable;

  const fixed = profile.fixedDeductions || {};
  const insure = (key, on, calc) => (on ? (fixed[key] != null ? fixed[key] : calc()) : 0);
  const tax = incomeTax(taxable, profile.dependents, s.taxTable);
  if (tax === null) issues.push('간이세액표 범위 밖');
  const itax = apply('deductions.incomeTax', tax ?? 0);
  const localTax = apply('deductions.localTax', floor10(itax * 0.1));
  const pension = apply('deductions.pension', insure('pension', profile.insured.pension, () => floor10(taxable * s.pension)));
  const health = apply('deductions.health', insure('health', profile.insured.health, () => floor10(taxable * s.health)));
  const care = apply('deductions.care', insure('care', profile.insured.health, () => floor10(health * s.careRatio)));
  const employment = apply('deductions.employment', insure('employment', profile.insured.employment, () => floor10(taxable * s.employment)));
  const deductions = { incomeTax: itax, localTax, pension, health, care, employment };
  copay = apply('copay', copay);
  const deductionTotal = Object.values(deductions).reduce((a, b) => a + b, 0);

  const isSeverance = profile.severance ?? (rows.some((r) => r.fixed) || hours >= 60);
  const net = floor10(gross - deductionTotal - copay);
  if (net < 0) issues.push('실지급액 음수');
  return {
    workerKey: first.workerKey ?? '',
    workerName: first.workerName ?? '',
    birth: first.birth ?? '',
    position: profile.position || '',
    care: unique(rows.map((r) => r.care).filter(Boolean)).join('/'),
    recipients: [...new Map(rows.filter((r) => r.recipientName).map((r) => [r.recipientId, r.recipientName])).values()],
    hours,
    items,
    gross,
    nonTaxable,
    taxable,
    deductions,
    deductionTotal,
    copay,
    net,
    severance: isSeverance ? floor10(taxable / 12) : 0,
    employer: { employment: floor10(taxable * s.employerEmployment), accident: floor10(taxable * s.accident) },
    overridden,
    computed,
    issues: unique(issues),
  };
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
