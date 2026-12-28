// 연도별 방문요양 수가·월 한도액·관공서 공휴일 기본값. 설정 저장값(서버)이 코드 기본값보다 우선한다.
// 순수 규칙만 둔다(I/O 없음).

export const visitMinutes = [30, 60, 90, 120, 150, 180, 210, 240];
export const gradeKeys = ['1등급', '2등급', '3등급', '4등급', '5등급', '인지지원등급'];

const range = (month, from, to) => {
  const out = [];
  for (let d = from; d <= to; d++) out.push(`${month}-${String(d).padStart(2, '0')}`);
  return out;
};

export const careYearDefaults = {
  2026: {
    verified: true,
    source: '국민건강보험공단 월 한도액 및 급여비용(2026.1.1. 기준)',
    visit: { 30: 17450, 60: 25320, 90: 34120, 120: 43430, 150: 50640, 180: 57020, 210: 63530, 240: 70080 },
    limits: { '1등급': 2512900, '2등급': 2331200, '3등급': 1528200, '4등급': 1409700, '5등급': 1208900, '인지지원등급': 676320 },
    holidaysVerified: true,
    holidaySource: '한국천문연구원 월력 자료',
    holidays: [
      '2026-01-01', ...range('2026-02', 16, 18), '2026-03-01', '2026-03-02', '2026-05-05', '2026-05-24', '2026-05-25',
      '2026-06-03', '2026-06-06', '2026-07-17', '2026-08-15', '2026-08-17', ...range('2026-09', 24, 26),
      '2026-10-03', '2026-10-05', '2026-10-09', '2026-12-25',
    ],
  },
  2027: {
    verified: false,
    source: '언론 보도(복지부 발표 인용), 공식 고시 확인 전',
    visit: { 30: null, 60: null, 90: null, 120: null, 150: null, 180: 59190, 210: null, 240: null },
    limits: { '1등급': 2891400, '2등급': 2682300, '3등급': 1586300, '4등급': 1462000, '5등급': 1254900, '인지지원등급': 700200 },
    holidaysVerified: false,
    holidaySource: '한국천문연구원 월력 자료, 2027은 월력요항 공식 발표 전',
    holidays: [
      '2027-01-01', ...range('2027-02', 6, 9), '2027-03-01', '2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13',
      '2027-06-06', '2027-07-17', '2027-07-19', '2027-08-15', '2027-08-16', ...range('2027-09', 14, 16),
      '2027-10-03', '2027-10-04', '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27',
    ],
  },
};

export const unverifiedNotice = (year) => `${year} 수가표 확인 필요`;

// 수급자 등급 칸 값('1등급'~'5등급','인지지원등급')을 표준 키로 바꾼다. 모르는 값은 null.
export function normalizeGrade(value) {
  const text = String(value ?? '').replace(/\s+/g, '');
  if (!text) return null;
  if (text.includes('인지')) return '인지지원등급';
  const match = /^([1-5])(?:등급)?$/.exec(text);
  return match ? `${match[1]}등급` : null;
}

const money = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function resolveRates(year, stored) {
  const base = careYearDefaults[Number(year)];
  const saved = stored?.rates ?? stored ?? {};
  const visit = {}, limits = {};
  const overriddenKeys = [];
  for (const m of visitMinutes) {
    const own = saved.visit && Object.hasOwn(saved.visit, m) ? money(saved.visit[m]) : undefined;
    if (own !== undefined && own !== null) overriddenKeys.push(`visit:${m}`);
    visit[m] = own ?? base?.visit?.[m] ?? null;
  }
  for (const g of gradeKeys) {
    const own = saved.limits && Object.hasOwn(saved.limits, g) ? money(saved.limits[g]) : undefined;
    if (own !== undefined && own !== null) overriddenKeys.push(`limit:${g}`);
    limits[g] = own ?? base?.limits?.[g] ?? null;
  }
  const verified = Boolean(base?.verified) || overriddenKeys.length === visitMinutes.length + gradeKeys.length;
  return {
    year: Number(year), visit, limits, verified, source: base?.source ?? '',
    overridden: overriddenKeys.length > 0, overriddenKeys,
    ...(verified ? {} : { notice: unverifiedNotice(year) }),
  };
}

export function resolveHolidays(year, stored) {
  return describeHolidays(year, stored).dates;
}

export function describeHolidays(year, stored) {
  const base = careYearDefaults[Number(year)];
  const saved = stored?.holidays ?? stored ?? {};
  const prefix = `${Number(year)}-`;
  const clean = (list) => [...new Set((Array.isArray(list) ? list : []).filter(d => isDate(d) && d.startsWith(prefix)))].sort();
  const added = clean(saved.added), removed = clean(saved.removed);
  const defaults = base?.holidays ?? [];
  const dates = [...new Set([...defaults.filter(d => !removed.includes(d)), ...added])].sort();
  return {
    dates, added, removed, defaults,
    verified: Boolean(base?.holidaysVerified), source: base?.holidaySource ?? '',
    overridden: added.length > 0 || removed.length > 0,
  };
}

// 저장 전 형식 검사. 값이 비어 있어도 막지 않고, 형식이 틀린 값만 거른다.
export function cleanOverrides(input) {
  const out = { rates: { visit: {}, limits: {} }, holidays: { added: [], removed: [] } };
  const rates = input?.rates ?? {};
  for (const [k, v] of Object.entries(rates.visit ?? {})) {
    if (!visitMinutes.includes(Number(k))) return { error: '수가 시간 구간을 확인해 주세요.' };
    if (v === null || v === '') continue;
    if (money(v) === null || v > 100000000) return { error: '수가는 0 이상의 숫자로 입력해 주세요.' };
    out.rates.visit[k] = money(v);
  }
  for (const [k, v] of Object.entries(rates.limits ?? {})) {
    if (!gradeKeys.includes(k)) return { error: '등급을 확인해 주세요.' };
    if (v === null || v === '') continue;
    if (money(v) === null || v > 100000000) return { error: '한도액은 0 이상의 숫자로 입력해 주세요.' };
    out.rates.limits[k] = money(v);
  }
  for (const key of ['added', 'removed']) {
    const list = input?.holidays?.[key] ?? [];
    if (!Array.isArray(list) || list.length > 100 || list.some(d => !isDate(d))) return { error: '공휴일 날짜를 YYYY-MM-DD로 입력해 주세요.' };
    out.holidays[key] = [...new Set(list)].sort();
  }
  return out;
}
