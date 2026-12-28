// Compares this month's longterm copay table with last month's, person by person (§7.5 step 8 "이월 변동").
export const copayIdentity = r => r.recipientId ? `id:${r.recipientId}` : `name:${String(r.name ?? '').trim().replace(/\s/g, '')}:${r.grade}`;
const FIELDS = ['copay', 'grade', 'rate', 'usage', 'extra'];
const norm = v => v === undefined ? null : v;

const byName = r => copayIdentity({ name: r.name, grade: r.grade });

export function carryover(previous, current) {
  const before = new Map(previous.map(r => [copayIdentity(r), r]));
  // A row linked to the roster in only one of the two months is still matched by name and grade.
  const looseBefore = new Map();
  for (const r of previous) { const k = byName(r); looseBefore.set(k, looseBefore.has(k) ? null : r); }
  const linkedNow = new Set(current.filter(r => r.recipientId).map(r => r.recipientId));
  const used = new Set(), changed = [], added = [];
  for (const r of current) {
    const key = copayIdentity(r);
    let old = before.get(key);
    if (!old) {
      const loose = looseBefore.get(byName(r));
      // Only across a link change: one side linked, the other not, and not already claimed.
      if (loose && !used.has(loose) && Boolean(loose.recipientId) !== Boolean(r.recipientId) && !(loose.recipientId && linkedNow.has(loose.recipientId))) old = loose;
    }
    if (old) used.add(old);
    if (!old) { added.push({ key, name: r.name, kind: 'new', fields: [] }); continue; }
    const fields = FIELDS.filter(f => norm(old[f]) !== norm(r[f])).map(field => ({ field, before: norm(old[field]), after: norm(r[field]) }));
    if (fields.length) changed.push({ key, name: r.name, kind: 'changed', fields, gap: Math.abs((r.copay ?? 0) - (old.copay ?? 0)) });
  }
  const gone = previous.filter(r => !used.has(r)).map(r => ({ key: copayIdentity(r), name: r.name, kind: 'gone', fields: [] }));
  changed.sort((a, b) => b.gap - a.gap);
  return [...changed.map(({ gap, ...c }) => c), ...added, ...gone];
}
