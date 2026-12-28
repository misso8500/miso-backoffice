import { normalizeNumber } from '../shared/service-calendar.mjs';
// 청구 밑작업(§7.5 step 9): per recipient, the month's planned and sent visits with anomalies marked.
// Built from the same comparison and review history as RFID 확인; nothing here is stored.
const hm = v => v ? String(v).slice(11, 16) || String(v).slice(0, 5) : '';
const lastReason = history => {
  const last = history.at(-1);
  if (!last?.reason) return '';
  return last.note ? `${last.reason} · ${last.note}` : last.reason;
};

export function claimPrepFrom(month, people, cases, batch) {
  const byKey = new Map();
  const keyOf = (number, name) => normalizeNumber(number) || `name:${name}`;
  for (const p of people) {
    const k = keyOf(p.careNumber, p.name);
    if (!byKey.has(k)) byKey.set(k, { key: k, name: p.name, careNumber: p.careNumber || '', hasCalendar: (p.schedule ?? []).length > 0, days: [], open: 0, reasoned: 0 });
  }
  for (const { item, history, open, orphan } of cases) {
    const k = keyOf(item.number, item.name);
    if (!byKey.has(k)) byKey.set(k, { key: k, name: item.name, careNumber: item.number || '', hasCalendar: false, days: [], open: 0, reasoned: 0 });
    const r = byKey.get(k);
    if (orphan && !open && !lastReason(history)) continue;
    const marked = item.flags.length > 0;
    const reason = marked ? lastReason(history) : '';
    const mark = open ? 'open' : reason ? 'reason' : null;
    if (mark === 'open') r.open++; else if (mark === 'reason') r.reasoned++;
    r.days.push({
      date: item.date,
      plan: item.plan ? { start: item.plan.start, end: item.plan.end } : null,
      actual: item.actual ? { start: hm(item.actual.start), end: hm(item.actual.end), minutes: item.actual.minutes ?? null, worker: item.actual.worker } : null,
      mark, flags: item.flags, reason,
    });
  }
  const recipients = [...byKey.values()].filter(r => r.days.length || r.hasCalendar);
  for (const r of recipients) r.days.sort((a, b) => a.date.localeCompare(b.date) || (a.plan?.start ?? a.actual?.start ?? '').localeCompare(b.plan?.start ?? b.actual?.start ?? ''));
  const rank = r => r.open ? 0 : r.reasoned ? 1 : 2;
  recipients.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
  return { month, through: batch.through || '', rfidVersion: batch.version || 0, recipients };
}
