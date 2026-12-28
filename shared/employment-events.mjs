import { normalizeBirth } from './payroll-rules.mjs';
// 입사·퇴사 날짜 규칙. 한 사람의 근로계약을 이어 붙여(갱신은 앞 계약 종료 다음 날 이하로 시작) 첫 시작을 입사, 마지막 종료를 퇴사로 본다.
const DAY = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const next = (iso) => new Date(toMs(iso) + DAY).toISOString().slice(0, 10);
const valid = (iso) => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(toMs(iso));

export const nameKey = (name) => String(name ?? '').normalize('NFC').replace(/\s/g, '');
export const birthKey = (birth) => normalizeBirth(birth) || String(birth ?? '').trim();
export const personKey = (name, birth = '') => JSON.stringify([nameKey(name), birthKey(birth)]);

/** contracts: { name, birth?, start, end? }[] (초안·미사용 계약은 호출자가 뺀다). → { name, birth, kind: 'hire'|'leave', date }[] */
export function employmentEvents(contracts) {
  const people = new Map();
  for (const c of contracts) {
    if (!c.name || !valid(c.start)) continue;
    const key = personKey(c.name, c.birth ?? '');
    if (!people.has(key)) people.set(key, { name: String(c.name).trim(), birth: birthKey(c.birth), list: [] });
    people.get(key).list.push({ start: c.start, end: valid(c.end) ? c.end : null });
  }
  const events = [];
  for (const { name, birth, list } of people.values()) {
    list.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    let chain = null;
    const close = () => {
      if (chain?.end) events.push({ name, birth, kind: 'leave', date: chain.end });
    };
    for (const c of list) {
      if (chain && (chain.end === null || c.start <= next(chain.end))) {
        chain.end = chain.end === null || c.end === null ? null : (c.end > chain.end ? c.end : chain.end);
        continue;
      }
      close();
      chain = { start: c.start, end: c.end };
      events.push({ name, birth, kind: 'hire', date: c.start });
    }
    close();
  }
  return events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name, 'ko')));
}

/** 귀속월 안의 입사·퇴사. → Map<personKey, ('hire'|'leave')[]> */
export function monthEvents(events, month) {
  const map = new Map();
  for (const e of events) {
    if (e.date.slice(0, 7) !== month) continue;
    const key = personKey(e.name, e.birth);
    map.set(key, [...(map.get(key) ?? []), e.kind]);
  }
  return map;
}
