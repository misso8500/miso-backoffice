// 급여제공 달력(방문요양)으로 월 예상 급여비용과 등급 한도액을 비교한다. 가산은 계산하지 않는다.
import {normalizeGrade,unverifiedNotice,visitMinutes} from './care-rates.mjs';

// 달력 구분 칸은 자유 문자열('방문','가족' 등). 방문요양만 센다. 빈 값은 방문요양으로 본다.
// 가족인 요양보호사의 방문요양(가족요양)은 별도 수가표 없이 같은 방문요양 시간 구간 수가를 쓴다.
export const isVisitCare = (kind) => {
  const text = String(kind ?? '').trim();
  return !text || ((text.includes('방문') || text.includes('가족')) && !/목욕|간호/.test(text));
};
const minutesOf = (t) => {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(t ?? ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
};

export function planAmount(entries, rates) {
  let amount = 0, visits = 0, under30 = 0, invalid = 0, family = 0;
  const unknown = new Set();
  for (const e of entries ?? []) {
    if (!isVisitCare(e?.kind)) continue;
    const minutes = minutesOf(e?.end) - minutesOf(e?.start);
    if (!Number.isFinite(minutes) || minutes <= 0) { invalid++; continue; }
    if (minutes < 30) { under30++; continue; }
    const band = visitMinutes.filter(m => m <= minutes).at(-1);
    const rate = rates?.visit?.[band];
    visits++;
    if (String(e?.kind ?? '').includes('가족')) family++;
    if (rate == null) unknown.add(band); else amount += rate;
  }
  return { amount, visits, under30, invalid, family, unknownBands: [...unknown].sort((a, b) => a - b) };
}

export function limitStatus({ grade, entries, year, rates }) {
  const plan = planAmount(entries, rates);
  const key = normalizeGrade(grade);
  const limit = key ? rates?.limits?.[key] ?? null : null;
  const notes = ['가산 제외 추정치'];
  if (!key) notes.push('등급 미등록 · 한도 확인 불가');
  if (plan.unknownBands.length || rates?.verified === false) notes.push(rates?.notice ?? unverifiedNotice(year));
  if (plan.under30) notes.push(`30분 미만 ${plan.under30}회 제외`);
  if (plan.invalid) notes.push(`시간 확인 필요 ${plan.invalid}회`);
  if (plan.family) notes.push(`가족요양 ${plan.family}회 포함`);
  // 수가를 모르는 구간이 있으면 금액을 확정하지 않는다. 아는 부분만으로 한도를 넘으면 초과로 본다.
  const known = !plan.unknownBands.length;
  const over = limit == null ? null : plan.amount > limit ? true : known ? false : null;
  return { amount: known ? plan.amount : null, ...(known ? {} : { partialAmount: plan.amount }), limit, over,
    ratio: limit && known ? plan.amount / limit : null, notes };
}
