// 롱텀 청구 전 입력 네 칸(출근부·배상책임보험·60시간·인건비 비율)의 계산. 롱텀에 넣는 숫자는 저장하지 않고 시스템 자료로 보여 준다.
import { personKey } from './employment-events.mjs';

export const LONGTERM_POSITIONS = ['센터장', '사회복지사', '사무원'];
const GROUPS = ['센터장', '사회복지사', '요양보호사', '사무원'];

export function previousMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
const monthDates = month => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};
const half = n => Math.round(n * 100) / 100;
const byName = (a, b) => a.name.localeCompare(b.name, 'ko');

function dayMark(r) {
  if (!r) return '';
  if (r.kind === 'pending') return '?';
  if (r.kind === 'leave') return r.leaveDays === 0.5 ? '½' : '연';
  if (r.kind === 'work' || r.hours > 0) return String(half(r.hours));
  return '';
}

/** 상근 직원 전원의 그달 출근부를 한 표로. staff: {staffId,name,title,doc}[] (doc 없으면 'none'). */
export function attendanceBoard(month, staff) {
  const dates = monthDates(month);
  const people = staff.map(({ staffId, name, title, doc }) => {
    const rows = new Map((doc?.payload?.rows ?? []).map(r => [r.date, r]));
    const list = [...rows.values()];
    return {
      staffId, name, title,
      status: doc ? (doc.status === 'confirmed' ? 'confirmed' : 'draft') : 'none',
      confirmedAt: doc?.confirmedAt ?? null,
      submittedAt: doc?.payload?.submittedAt ?? null,
      days: dates.map(date => ({ date, mark: dayMark(rows.get(date)) })),
      workDays: list.filter(r => r.kind === 'work' || (r.kind === 'leave' && r.hours > 0)).length,
      leaveDays: half(list.filter(r => r.kind === 'leave').reduce((s, r) => s + r.leaveDays, 0)),
      hours: half(list.reduce((s, r) => s + (Number(r.hours) || 0), 0)),
      pending: list.filter(r => r.kind === 'pending').length,
    };
  });
  return { people, counts: { total: people.length, confirmed: people.filter(p => p.status === 'confirmed').length, submitted: people.filter(p => p.submittedAt).length } };
}

/** 방문요양(가족요양 제외) 요양보호사의 지난달·이번 달 비교. 사람 키는 이름+생년월일이라 계약을 갱신해도 같은 사람이다. */
export function insuranceChanges(month, prev, cur, ends) {
  const label = Number(month.slice(5)) + '월';
  const group = list => {
    const map = new Map();
    for (const w of list) {
      const key = personKey(w.name, w.birth);
      const p = map.get(key) ?? { key, name: String(w.name).trim(), visit: [], family: [] };
      (w.serviceType === '방문' ? p.visit : p.family).push(w.recipient);
      map.set(key, p);
    }
    return map;
  };
  const before = group(prev), after = group(cur);
  const ended = new Map(ends.filter(e => e.date?.startsWith(month)).map(e => [personKey(e.name, e.birth), e.date]));
  const recips = p => [...new Set(p.visit.filter(Boolean))].join(', ');
  const join = [], leave = [], keep = [];
  for (const p of after.values()) {
    if (!p.visit.length) continue;
    const end = ended.get(p.key);
    if (end) { leave.push({ key: p.key, name: p.name, reason: `${end.slice(5).replace('-', '/')} 근로계약 종료` }); continue; }
    const old = before.get(p.key);
    if (old?.visit.length) keep.push({ key: p.key, name: p.name });
    else join.push({ key: p.key, name: p.name, reason: `${old?.family.length ? '가족요양 → 방문요양' : '방문요양 시작'}${recips(p) ? ' · ' + recips(p) : ''}` });
  }
  for (const p of before.values()) {
    if (!p.visit.length || after.get(p.key)?.visit.length) continue;
    const end = ended.get(p.key);
    leave.push({ key: p.key, name: p.name, reason: end ? `${end.slice(5).replace('-', '/')} 근로계약 종료` : after.get(p.key)?.family.length ? '방문요양 → 가족요양' : `${label} 방문요양 매칭 없음` });
  }
  [join, leave, keep].forEach(l => l.sort(byName));
  const count = map => [...map.values()].filter(p => p.visit.length).length;
  return { join, leave, keep, counts: { previous: count(before), current: count(after), join: join.length, leave: leave.length, keep: keep.length } };
}

/** 이번 달 60시간 이상 근무자. 방문·가족 시간을 합치고 월급제 행은 뺀다. 지난 달 수·장기근속은 자료가 없어 null. */
export function over60(rows, status) {
  const people = new Map();
  for (const r of rows) {
    if (r.fixed || r.care === '상근직' || !r.workerKey) continue;
    const p = people.get(r.workerKey) ?? { workerKey: r.workerKey, name: r.workerName ?? '', hours: 0, visit: 0, family: 0, monthsOver60: null, longevity: null };
    const h = Number(r.hours) || 0;
    p.hours = half(p.hours + h);
    if (String(r.care).includes('가족')) p.family = half(p.family + h); else p.visit = half(p.visit + h);
    people.set(r.workerKey, p);
  }
  const all = [...people.values()].sort((a, b) => b.hours - a.hours || byName(a, b));
  return { status: all.length ? status : 'none', list: all.filter(p => p.hours >= 60), near: all.filter(p => p.hours >= 50 && p.hours < 60) };
}

/** 지급된 달의 급여대장으로 직위별 인원·급여총액·기관 사회보험부담금. */
export function laborCost(month, payroll, profiles) {
  const groups = Object.fromEntries(GROUPS.map(g => [g, { count: 0, gross: 0, employer: 0 }]));
  const base = { month, groups, unset: [], accidentZero: false };
  if (!payroll) return { ...base, status: 'none' };
  if (!['confirmed', 'imported'].includes(payroll.status) || !payroll.snapshot?.lines) return { ...base, status: 'pending' };
  let accident = 0;
  for (const l of payroll.snapshot.lines) {
    // 요양보호사는 수급자 매칭으로만 정한다. 직접 고른 직위는 센터장·사회복지사·사무원만 센다.
    const chosen = (profiles.get(l.workerKey)?.position || l.position || '').trim();
    const position = l.recipients?.length ? '요양보호사' : LONGTERM_POSITIONS.includes(chosen) ? chosen : '';
    if (!position) { base.unset.push(l.workerName); continue; }
    const d = l.deductions ?? {}, e = l.employer ?? {};
    const g = groups[position];
    g.count++;
    g.gross += Number(l.gross) || 0;
    g.employer += [d.pension, d.health, d.care, e.employment, e.accident].reduce((s, n) => s + (Number(n) || 0), 0);
    accident += Number(e.accident) || 0;
  }
  base.unset.sort((a, b) => a.localeCompare(b, 'ko'));
  return { ...base, status: 'ready', accidentZero: payroll.snapshot.lines.length > 0 && accident === 0 };
}

/** 지금 체크를 남길 수 있는 항목 키. */
export function checkKeys(longterm) {
  const keys = new Set();
  const ins = longterm.insurance;
  ins.join.forEach(p => keys.add('insurance|join|' + p.key));
  ins.leave.forEach(p => keys.add('insurance|leave|' + p.key));
  if (ins.keep.length) keys.add('insurance|keep');
  if (longterm.over60.status !== 'none') keys.add('over60');
  if (longterm.laborCost.status === 'ready' && !longterm.laborCost.unset?.length) keys.add('laborCost');
  return keys;
}
