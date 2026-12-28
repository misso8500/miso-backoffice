import { escapeHtml as esc, monthLabel, type BundleSection } from './print-bundle.ts';

export type ClaimDay = {
  date: string;
  plan: { start: string; end: string } | null;
  actual: { start: string; end: string; minutes: number | null; worker: string } | null;
  mark: 'open' | 'reason' | null;
  flags: string[];
  reason: string;
};
export type ClaimRecipient = { key: string; name: string; careNumber: string; hasCalendar: boolean; days: ClaimDay[]; open: number; reasoned: number };
export type ClaimPrep = { month: string; through: string; rfidVersion: number; recipients: ClaimRecipient[] };

const span = (t: { start: string; end: string } | null) => t ? `${t.start}–${t.end}` : '—';
const SYMBOL = { open: '●', reason: '○' } as const;

// One page per recipient: a 7-column month calendar with anomalies marked, then the anomaly list with reasons.
export function recipientPage(r: ClaimRecipient, month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const cells: string[] = Array.from({ length: lead }, () => '<div class="cp-blank"></div>');
  for (let d = 1; d <= last; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const visits = r.days.filter(x => x.date === date);
    const mark = visits.some(v => v.mark === 'open') ? 'open' : visits.some(v => v.mark === 'reason') ? 'reason' : null;
    const lines = visits.map(v => `<span class="cp-visit">${v.mark ? SYMBOL[v.mark] + ' ' : ''}${esc(span(v.plan))} / ${esc(span(v.actual))}</span>`).join('');
    cells.push(`<div class="cp-day${mark ? ' cp-' + mark : ''}"><span class="cp-date">${d}</span>${lines}</div>`);
  }
  const marked = r.days.filter(v => v.mark);
  const rows = marked.map(v => `<tr class="cp-row cp-${v.mark}"><td>${SYMBOL[v.mark!]} ${esc(v.date.slice(5).replace('-', '.'))}</td><td>${esc(span(v.plan))}</td><td>${esc(span(v.actual))}</td><td>${esc(v.flags.join(' · ') || '—')}</td><td>${esc(v.reason || '—')}</td></tr>`).join('');
  const week = ['일', '월', '화', '수', '목', '금', '토'].map(w => `<div class="cp-week">${w}</div>`).join('');
  return `<article class="cp-page"><header class="cp-head"><h2>${esc(r.name)}</h2><span>${esc(r.careNumber || '인정번호 없음')}</span><span>${monthLabel(month)}</span>${r.hasCalendar ? '' : '<span>달력 미등록</span>'}<span class="cp-legend">● 미해결 ${r.open} · ○ 사유 ${r.reasoned} · 칸: 계획 / 실제</span></header>`
    + `<div class="cp-grid">${week}${cells.join('')}</div>`
    + (marked.length ? `<table class="cp-table"><thead><tr><th>날짜</th><th>계획</th><th>실제</th><th>확인 사항</th><th>사유</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="cp-none">✓ 이상 건 없음</p>')
    + '</article>';
}

export function claimSections(list: ClaimRecipient[], month: string, markedOnly: boolean): BundleSection[] {
  return list.filter(r => !markedOnly || r.open || r.reasoned)
    .map(r => ({ id: r.key, title: r.name, html: recipientPage(r, month), note: `● ${r.open} · ○ ${r.reasoned}` }));
}
