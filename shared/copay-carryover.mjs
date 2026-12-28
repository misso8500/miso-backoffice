// Compares this month's longterm copay table with last month's, person by person (§7.5 step 8 "이월 변동").
export const copayIdentity = r => r.recipientId ? `id:${r.recipientId}` : `name:${String(r.name ?? '').trim().replace(/\s/g, '')}:${r.grade}`;
const FIELDS = ['copay', 'grade', 'rate', 'usage', 'extra'];
const norm = v => v === undefined ? null : v;

export function carryover(previous, current) {
  const before = new Map(previous.map(r => [copayIdentity(r), r]));
  const seen = new Set(), changed = [], added = [];
  for (const r of current) {
    const key = copayIdentity(r), old = before.get(key);
    seen.add(key);
    if (!old) { added.push({ key, name: r.name, kind: 'new', fields: [] }); continue; }
    const fields = FIELDS.filter(f => norm(old[f]) !== norm(r[f])).map(field => ({ field, before: norm(old[field]), after: norm(r[field]) }));
    if (fields.length) changed.push({ key, name: r.name, kind: 'changed', fields, gap: Math.abs((r.copay ?? 0) - (old.copay ?? 0)) });
  }
  const gone = previous.filter(r => !seen.has(copayIdentity(r))).map(r => ({ key: copayIdentity(r), name: r.name, kind: 'gone', fields: [] }));
  changed.sort((a, b) => b.gap - a.gap);
  return [...changed.map(({ gap, ...c }) => c), ...added, ...gone];
}
