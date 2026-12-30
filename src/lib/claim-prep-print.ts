import { escapeHtml as esc, monthLabel, type BundleSection } from './print-bundle.ts';
import { MANAGER_RESULT_LABEL, type JudgedManagerVisit, type ManagerCounts, type ManagerMissing } from '../../shared/manager-rfid.mjs';

export type ClaimPlan = { start: string; end: string; worker?: string; original?: { start: string; end: string; worker: string }; cancelled?: boolean; changeId?: string };
export type ClaimDay = {
  date: string;
  plan: ClaimPlan | null;
  actual: { start: string; end: string; minutes: number | null; worker: string } | null;
  mark: 'open' | 'reason' | null;
  flags: string[];
  reason: string;
  review?: { signature: string; previous: number; orphan: boolean; open: boolean; status: '' | 'done' | 'progress' };
  corrected?: { at: string; key: string; reason: string; note: string };
};
export type ClaimVisit = { date: string; start: string; end: string; worker?: { name: string } | string };
export type ClaimChange = { id: string; date: string; kind: 'time' | 'cancel' | 'add' | 'substitute' | 'revert'; before: ClaimVisit | null; after: ClaimVisit | null; reason: string; actorName: string; createdAt: string };
export type ClaimManager = JudgedManagerVisit & { noteKey: string };
export type ClaimRecipient = {
  key: string; name: string; careNumber: string; hasCalendar: boolean; days: ClaimDay[]; open: number; reasoned: number;
  changes?: ClaimChange[]; manager?: ClaimManager[]; corrected?: number; managerOpen?: number; managerReasoned?: number; managerMissing?: boolean;
};
export type ClaimPrep = {
  month: string; through: string; rfidVersion: number; recipients: ClaimRecipient[];
  manager?: { version: number; fileName: string; updatedAt: string; counts: ManagerCounts } | null; missingManager?: ManagerMissing[];
};

const span = (t: { start: string; end: string } | null | undefined) => t ? `${t.start}–${t.end}` : '—';
const SYMBOL = { open: '●', reason: '○' } as const;
export const CHANGE_LABEL: Record<ClaimChange['kind'], string> = { time: '시간 변경', cancel: '취소', add: '방문 추가', substitute: '요원 대체', revert: '되돌림' };
const workerName = (v: ClaimVisit | null) => !v?.worker ? '' : typeof v.worker === 'string' ? v.worker : v.worker.name;
export const changeText = (c: ClaimChange) => {
  const before = c.before ? `${span(c.before)}${workerName(c.before) ? ' ' + workerName(c.before) : ''}` : '';
  const after = c.after ? `${span(c.after)}${workerName(c.after) ? ' ' + workerName(c.after) : ''}` : '';
  return [CHANGE_LABEL[c.kind], before && after ? `${before} → ${after}` : before || after].filter(Boolean).join(' · ');
};
/** 확인할 것(RFID 미해결·관리자 방문 확인 필요)이 남았는지. */
export const pendingCount = (r: ClaimRecipient) => r.open + (r.managerOpen ?? 0);
export const reasonedCount = (r: ClaimRecipient) => r.reasoned + (r.managerReasoned ?? 0);
const needsLook = (r: ClaimRecipient) => pendingCount(r) > 0 || reasonedCount(r) > 0 || !!r.managerMissing;

// One page per recipient: a 7-column month calendar with anomalies marked, then the anomaly list with reasons,
// manager visits, corrected transmissions and schedule changes.
export function recipientPage(r: ClaimRecipient, month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const manager = r.manager ?? [];
  const cells: string[] = Array.from({ length: lead }, () => '<div class="cp-blank"></div>');
  for (let d = 1; d <= last; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const visits = r.days.filter(x => x.date === date);
    const mv = manager.filter(x => x.date === date);
    const all = [...visits.map(v => v.mark), ...mv.map(v => v.mark)];
    const mark = all.includes('open') ? 'open' : all.includes('reason') ? 'reason' : null;
    const lines = visits.map(v => `<span class="cp-visit">${v.mark ? SYMBOL[v.mark] + ' ' : ''}${esc(span(v.plan))} / ${esc(span(v.actual))}${v.corrected ? ' ✎' : ''}${v.plan?.changeId ? ' ⇄' : ''}</span>`).join('')
      + mv.map(v => `<span class="cp-visit">${v.mark ? SYMBOL[v.mark] + ' ' : ''}관 ${esc(v.start)}</span>`).join('');
    cells.push(`<div class="cp-day${mark ? ' cp-' + mark : ''}"><span class="cp-date">${d}</span>${lines}</div>`);
  }
  const marked = r.days.filter(v => v.mark);
  const rows = marked.map(v => `<tr class="cp-row cp-${v.mark}"><td>${SYMBOL[v.mark!]} ${esc(v.date.slice(5).replace('-', '.'))}</td><td>${esc(span(v.plan))}</td><td>${esc(span(v.actual))}</td><td>${esc(v.flags.join(' · ') || '—')}</td><td>${esc(v.reason || '—')}</td></tr>`).join('');
  const week = ['일', '월', '화', '수', '목', '금', '토'].map(w => `<div class="cp-week">${w}</div>`).join('');
  const mrows = manager.map(v => `<tr class="cp-mgr${v.mark ? ' cp-' + v.mark : ''}"><td>${v.mark ? SYMBOL[v.mark] + ' ' : ''}${esc(v.date.slice(5).replace('-', '.'))}</td><td>${esc(span(v))} · ${esc(v.manager)}</td><td>${esc(v.plans.map(p => `${span(p)} ${p.worker}`).join(', ') || '—')}</td><td>${esc(v.worker)}</td><td>${esc(MANAGER_RESULT_LABEL[v.result])}</td><td>${esc(v.reason ? v.reason + (v.note ? ' · ' + v.note : '') : '—')}</td></tr>`).join('');
  const fixed = r.days.filter(v => v.corrected);
  const frows = fixed.map(v => `<tr><td>✎ ${esc(v.date.slice(5).replace('-', '.'))}</td><td>${esc(span(v.actual))}</td><td>수정 ${esc(v.corrected!.at.slice(5, 10).replace('-', '/'))}</td><td>${esc(v.corrected!.reason ? v.corrected!.reason + (v.corrected!.note ? ' · ' + v.corrected!.note : '') : '—')}</td></tr>`).join('');
  const changes = r.changes ?? [];
  const crows = changes.map(c => `<tr><td>⇄ ${esc(c.date.slice(5).replace('-', '.'))}</td><td>${esc(changeText(c))}</td><td>${esc(c.reason || '—')}</td><td>${esc(c.actorName || '—')}</td></tr>`).join('');
  const table = (title: string, head: string[], body: string) => body ? `<h3 class="cp-sub">${title}</h3><table class="cp-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>` : '';
  const legend = `● 미해결 ${pendingCount(r)} · ○ 사유 ${reasonedCount(r)}${fixed.length ? ` · ✎ 수정 전송 ${fixed.length}` : ''}${changes.length ? ` · ⇄ 일정 변경 ${changes.length}` : ''} · 칸: 계획 / 실제`;
  return `<article class="cp-page"><header class="cp-head"><h2>${esc(r.name)}</h2><span>${esc(r.careNumber || '인정번호 없음')}</span><span>${monthLabel(month)}</span>${r.hasCalendar ? '' : '<span>달력 미등록</span>'}${r.managerMissing ? '<span>관리자 방문 없음</span>' : ''}<span class="cp-legend">${legend}</span></header>`
    + `<div class="cp-grid">${week}${cells.join('')}</div>`
    + (marked.length ? `<table class="cp-table"><thead><tr><th>날짜</th><th>계획</th><th>실제</th><th>확인 사항</th><th>사유</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="cp-none">✓ 이상 건 없음</p>')
    + table('관리자 방문', ['날짜', '방문', '그날 달력', '요양요원', '판정', '사유'], mrows)
    + table('수정 전송', ['날짜', '전송', '수정일', '사유'], frows)
    + table('일정 변경', ['날짜', '변경', '사유', '기록'], crows)
    + '</article>';
}

export function claimSections(list: ClaimRecipient[], month: string, markedOnly: boolean): BundleSection[] {
  return list.filter(r => !markedOnly || needsLook(r))
    .map(r => ({ id: r.key, title: r.name, html: recipientPage(r, month), note: `● ${pendingCount(r)} · ○ ${reasonedCount(r)}` }));
}
