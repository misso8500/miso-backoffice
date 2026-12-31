import { formatHours } from '../../shared/claim-longterm.mjs';
import { escapeHtml as esc, monthLabel, type BundleSection } from './print-bundle.ts';
import { MANAGER_RESULT_LABEL, type JudgedManagerVisit, type ManagerCounts, type ManagerMissing } from '../../shared/manager-rfid.mjs';
import type { Longterm } from '../../shared/claim-longterm.mjs';
import { claimRulesFor } from '../../shared/calendar-comparison.mjs';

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
  /** 2026-12~: RFID 확인 달력과 같은 색·칩 글자·스티커, 미전송에 입력한 청구 시간. */
  color?: 'red' | 'orange' | 'purple'; label?: string; sticker?: 'need' | 'done'; input?: { kind: string; start: string; end: string }; excluded?: boolean;
  /** 정상 전송·전송수정·중복 전송에 덧붙인 참고 사유(2026-12~). */
  noteOnly?: boolean;
};
export type ClaimVisit = { date: string; start: string; end: string; worker?: { name: string } | string };
export type ClaimChange = { id: string; date: string; kind: 'time' | 'cancel' | 'add' | 'substitute' | 'revert'; before: ClaimVisit | null; after: ClaimVisit | null; reason: string; actorName: string; createdAt: string };
export type ClaimManager = JudgedManagerVisit & { noteKey: string };
/** 급여청구 직접 입력: 태그·시작 미전송 기입(direct:false)과 일정 없는 날 직접 입력(direct:true). */
export type ClaimEntryRow = { date: string; kind: string; start: string; end: string; worker: string; reason: string; note: string; direct?: boolean };
export type ReasonLogRow = { date: string; flags: string[]; time: string; reason: string; note: string; actor: string; at?: string };
export type AutoIncludedRow = { date: string; time: string; correctedAt: string; note?: string };
export type ClaimRecipient = {
  key: string; name: string; careNumber: string; hasCalendar: boolean; days: ClaimDay[]; open: number; reasoned: number;
  changes?: ClaimChange[]; manager?: ClaimManager[]; corrected?: number; managerOpen?: number; managerReasoned?: number; managerMissing?: boolean;
  claims?: ClaimEntryRow[]; reasonLog?: ReasonLogRow[]; autoIncluded?: AutoIncludedRow[]; missingReasons?: number;
};
export type ClaimPrep = {
  month: string; through: string; rfidVersion: number; recipients: ClaimRecipient[];
  manager?: { version: number; fileName: string; updatedAt: string; counts: ManagerCounts } | null; missingManager?: ManagerMissing[];
  longterm?: Longterm;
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
export const needsLook = (r: ClaimRecipient) => pendingCount(r) > 0 || reasonedCount(r) > 0 || !!r.managerMissing || !!r.claims?.length || !!r.missingReasons;

export type ClaimCounts = { missing: number; claims: number; reasoned: number; auto: number; manager: number };
/** 청구 규칙 달(2026-12~)의 요약 수: 사유 미기록 · 급여청구 직접 입력 · 사유 기록 · 전송수정 · 관리자 방문 확인 필요. */
export const claimCounts = (list: ClaimRecipient[]): ClaimCounts => list.reduce((c, r) => ({
  missing: c.missing + (r.missingReasons ?? 0), claims: c.claims + (r.claims?.length ?? 0),
  reasoned: c.reasoned + (r.reasonLog ?? []).filter(x => x.reason).length, auto: c.auto + (r.autoIncluded?.length ?? 0) + (r.reasonLog ?? []).filter(x => x.flags.includes('전송수정')).length, manager: c.manager + (r.managerOpen ?? 0),
}), { missing: 0, claims: 0, reasoned: 0, auto: 0, manager: 0 });
export const COUNT_LABELS: [keyof ClaimCounts, string][] = [['missing', '사유 미기록'], ['claims', '급여청구 직접 입력'], ['reasoned', '사유 기록'], ['auto', '전송수정'], ['manager', '관리자 방문 확인 필요']];
export const countsText = (c: ClaimCounts) => COUNT_LABELS.map(([k, label]) => `${label} ${c[k]}`).join(' · ');

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const md = (date: string) => `${date.slice(5, 7)}/${date.slice(8, 10)}(${WEEK[new Date(date.slice(0, 10) + 'T00:00:00Z').getUTCDay()]})`;
const slash = (stamp: string) => stamp.slice(5, 10).replace('-', '/');
// 날짜·시각을 KST로 짧게(12/22). at은 ISO(UTC) 또는 'YYYY-MM-DD hh:mm' 형식.
const kstDay = (at: string) => { const t = Date.parse(at); return /Z$|[+-]\d\d:\d\d$/.test(at) && Number.isFinite(t) ? slash(new Date(t + 9 * 3600000).toISOString()) : slash(at); };

// 사유 기록 줄의 항목 색(달력과 같다)과, 사유를 빨갛게 강조할 줄(미전송·전송수정).
const STRONG = /미전송|전송기록 없음|청구 시간 미기입|전송수정|수정 전송/;
export const strongRow = (flags: string[]) => flags.some(f => STRONG.test(f));
export function tagColor(flags: string[]): 'red' | 'orange' | 'blue' | 'purple' {
  const all = flags.join(' ');
  if (/관리자/.test(all)) return 'blue';
  if (/종료미전송|전송수정|수정 전송|시간 차이|제공자 변경|일정 수정/.test(all)) return 'orange';
  if (/미전송|전송기록 없음|청구 시간 미기입|직접 입력|계획 외 전송/.test(all)) return 'red';
  return 'purple';
}

/** 2026-12~ 인쇄: RFID 확인 달력과 같은 칸(월요일 시작). 색·칩·스티커·입력 시간은 서버가 준 값. */
const RANK = { red: 3, orange: 2, purple: 1 } as const;
const TONE = { red: 'miss', orange: 'orange', purple: 'purple' } as const;
function claimGrid(r: ClaimRecipient, month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const manager = r.manager ?? [], direct = (r.claims ?? []).filter(c => c.direct);
  const cells: string[] = Array.from({ length: lead }, () => '<div class="cq-cell cq-blank"></div>');
  for (let d = 1; d <= last; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const days = r.days.filter(x => x.date === date && !x.excluded), mv = manager.filter(x => x.date === date), dc = direct.filter(x => x.date === date);
    const colored = days.filter(x => x.color);
    const top = (list: ClaimDay[]) => list.reduce<ClaimDay | undefined>((a, b) => !a || RANK[b.color!] > RANK[a.color!] ? b : a, undefined);
    const open = top(colored.filter(x => x.mark === 'open')), chosen = open ?? top(colored);
    const mgOpen = mv.some(v => v.mark === 'open');
    const tone = chosen ? TONE[chosen.color!] : dc.length ? 'miss' : mgOpen ? 'mgr' : days.some(x => x.actual) ? 'ok' : '';
    const done = (!!chosen && !open) || (!chosen && !!dc.length);
    const first = chosen ?? days[0];
    const sticker = days.some(x => x.sticker === 'need') ? 'need' : days.some(x => x.sticker === 'done') ? 'done' : '';
    let body = `<span class="cq-n">${d}</span>` + (sticker ? `<b class="cq-stk" data-k="${sticker}">${sticker === 'need' ? '!' : '✓'}</b>` : '');
    if (first) {
      body += `<span class="cq-plan">${esc(first.plan ? first.plan.cancelled ? '취소' : span(first.plan) : '계획 없음')}</span>`;
      body += first.input ? `<span class="cq-input">${esc(first.input.start)}–${esc(first.input.end)} <small>입력</small></span>` : `<span>${esc(first.actual ? span(first.actual) : '태그 없음')}</span>`;
    }
    body += mv.map(v => `<span class="cq-mg">관 ${esc(v.start)}–${esc(v.end)}</span>`).join('');
    if (first?.color) body += `<span class="cq-chip" data-tone="${TONE[first.color]}">${esc(first.label ?? '')}</span>`;
    body += dc.map(c => `<span class="cq-chip" data-tone="miss">직접 입력 ${esc(c.start)}–${esc(c.end)}</span>`).join('');
    body += mv.filter(v => v.mark === 'open').map(v => `<span class="cq-chip" data-tone="mgr">관리자 ${esc(MANAGER_RESULT_LABEL[v.result])}</span>`).join('');
    if (days.length > 1) body += `<small class="cq-extra">외 ${days.length - 1}건</small>`;
    cells.push(`<div class="cq-cell"${tone ? ` data-tone="${tone}"` : ''}${done ? ' data-done' : ''}>${body}</div>`);
  }
  const week = ['월', '화', '수', '목', '금', '토', '일'].map(w => `<div class="cq-wd">${w}</div>`).join('');
  const legend = '<p class="cq-legend"><i data-c="red">미전송·계획 외</i><i data-c="orange">종료미전송·전송수정</i><i data-c="blue">관리자</i><i data-c="purple">그 밖의 사유</i><span>! 롱텀 수정 필요 · ✓ 전송수정됨</span></p>';
  return legend + `<div class="cq-grid">${week}${cells.join('')}</div>`;
}

/** 2026-12~ 인쇄 위쪽: 급여청구 직접 입력 표 → 사유 기록 표 → 자동 포함 줄. 빈 표는 그리지 않는다. */
function claimTables(r: ClaimRecipient): string {
  const claims = r.claims ?? [], log = r.reasonLog ?? [], auto = r.autoIncluded ?? [];
  const table = (cls: string, title: string, small: string, head: string[], body: string) => body
    ? `<section class="${cls}"><h3 class="cp-sub">${title} <small>${small}</small></h3><table class="cp-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></section>` : '';
  // 사유를 남긴 줄은 노란 바탕. 미전송·전송수정 줄은 사유를 빨간 굵은 글씨로 더 강조한다(2026-12-31 사용자).
  const crows = claims.map(c => `<tr${c.reason ? ' class="cp-has cp-strong"' : ''}><td class="cp-t">${esc(md(c.date))}</td><td><span class="cp-tag" data-c="red">${esc(c.kind)}</span>${c.direct ? ' <small>(일정 없음)</small>' : ''}</td><td class="cp-t">${esc(c.start)}–${esc(c.end)}</td><td>${esc(c.worker)}</td>${c.reason ? `<td class="cp-why">${esc(c.reason)}${c.note ? ` <small>· ${esc(c.note)}</small>` : ''}</td>` : '<td class="cp-missing">미기록</td>'}</tr>`).join('');
  const lrows = log.map(x => {
    const cls = x.reason ? ` class="cp-has${strongRow(x.flags) ? ' cp-strong' : ''}"` : '';
    return `<tr${cls}><td class="cp-t">${esc(md(x.date))}</td><td><span class="cp-tag" data-c="${tagColor(x.flags)}">${esc(x.flags.join(' · '))}</span></td><td class="cp-t">${esc(x.time)}</td>${x.reason ? `<td class="cp-why">${esc(x.reason)}</td>` : '<td class="cp-missing">미기록</td>'}<td>${esc(x.note)}</td><td>${esc([x.at ? kstDay(x.at) : '', x.actor].filter(Boolean).join(' '))}</td></tr>`;
  }).join('');
  const autoLine = auto.length ? `<p class="cp-auto">자동 포함(전송수정) ${auto.map(a => `${esc(slash(a.date))} ${esc(a.time)} (${esc(slash(a.correctedAt))} 수정${a.note ? ' · ' + esc(a.note) : ''})`).join(' · ')}</p>` : '';
  return table('cp-direct', '급여청구 직접 입력', '롱텀 급여청구 화면에 이 시간을 넣습니다', ['날짜', '구분', '시작~종료', '요양보호사', '사유'], crows)
    + table('cp-log', '사유 기록', '종료미전송 · 210분 이상 · 서비스 시간 초과 · 1일 2회 · 계획 외 전송 · 관리자 방문', ['날짜', '항목', '시간', '사유', '메모', '기록한 사람'], lrows)
    + autoLine;
}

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
    const direct = (r.claims ?? []).filter(x => x.direct && x.date === date);
    const all = [...visits.map(v => v.mark), ...mv.map(v => v.mark)];
    const mark = all.includes('open') ? 'open' : all.includes('reason') ? 'reason' : null;
    const lines = visits.map(v => `<span class="cp-visit">${v.mark ? SYMBOL[v.mark] + ' ' : ''}${esc(span(v.plan))} / ${esc(span(v.actual))}${v.corrected ? ' ✎' : ''}${v.plan?.changeId ? ' ⇄' : ''}</span>`).join('')
      + mv.map(v => `<span class="cp-visit">${v.mark ? SYMBOL[v.mark] + ' ' : ''}관 ${esc(v.start)}</span>`).join('')
      + direct.map(c => `<span class="cp-visit">직접 ${esc(c.start)}–${esc(c.end)}</span>`).join('');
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
  const head = `<article class="cp-page"><header class="cp-head"><h2>${esc(r.name)}</h2><span>${esc(r.careNumber || '인정번호 없음')}</span><span>${monthLabel(month)}</span>${r.hasCalendar ? '' : '<span>달력 미등록</span>'}${r.managerMissing ? '<span>관리자 방문 없음</span>' : ''}`;
  const grid = `<div class="cp-grid">${week}${cells.join('')}</div>`;
  // 2026-12~: 머리(사유 미기록 배지) → 급여청구 직접 입력 → 사유 기록 → 자동 포함 줄 → 달력 → 일정 변경.
  if (claimRulesFor(month)) {
    const tables = claimTables(r);
    // 2026-12-31 시안: 달력(RFID 확인과 같은 칸) → 급여청구 직접 입력 → 사유 기록(사유 강조) → 일정 변경.
    return head + (r.missingReasons ? `<span class="cp-warn">사유 미기록 ${r.missingReasons}건</span>` : '') + '</header>'
      + claimGrid(r, month)
      + (tables || '<p class="cp-none">✓ 이상 건 없음</p>')
      + table('일정 변경', ['날짜', '변경', '사유', '기록'], crows)
      + '</article>';
  }
  return head + `<span class="cp-legend">${legend}</span></header>`
    + grid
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

const mname = (m: string) => `${Number(m.slice(5))}월`;
const doneText = (c?: { doneOn: string; note: string }) => c ? `✓ ${c.doneOn.slice(5).replace('-', '/')}${c.note ? ' · ' + c.note : ''}` : '□ 아직';
/** 인쇄 묶음 첫 장: 롱텀 청구 전 입력 네 칸. */
export function longtermSection(lt: Longterm, month: string): BundleSection {
  const { attendance: a, insurance: ins, over60, laborCost: c, checks } = lt;
  const att = a.people.map(p => `<tr><td>${esc(p.name)} · ${esc(p.title)}</td><td>${p.workDays}</td><td>${p.leaveDays}</td><td>${p.hours}</td><td>${p.status === 'none' ? '출근부 없음' : p.status === 'draft' ? '초안' : p.submittedAt ? '확정 · 롱텀 제출 ' + esc(p.submittedAt.slice(5, 10).replace('-', '/')) : '확정 · 제출 전'}</td></tr>`).join('');
  const insRows = [...ins.join.map(p => ['가입 필요', p, 'insurance|join|' + p.key] as const), ...ins.leave.map(p => ['해지 확인', p, 'insurance|leave|' + p.key] as const)]
    .map(([kind, p, key]) => `<tr><td>${kind}</td><td>${esc(p.name)}</td><td>${esc(p.reason ?? '')}</td><td>${esc(doneText(checks[key]))}</td></tr>`).join('')
    + (ins.keep.length ? `<tr><td>유지</td><td colspan="2">${ins.keep.length}명</td><td>${esc(doneText(checks['insurance|keep']))}</td></tr>` : '');
  const o60 = over60.list.map(p => `<tr><td>${esc(p.name)}</td><td>${formatHours(p.hours)}</td><td>${formatHours(p.visit)} / ${formatHours(p.family)}</td></tr>`).join('');
  const groups = (['센터장', '사회복지사', '요양보호사', '사무원'] as const).filter(g => g !== '사무원' || c.groups.사무원.count)
    .map(g => `<tr><td>${g}</td><td>${c.groups[g].count}</td><td>${c.groups[g].gross.toLocaleString('ko-KR')}</td><td>${c.groups[g].employer.toLocaleString('ko-KR')}</td></tr>`).join('');
  const table = (head: string[], body: string) => body ? `<table class="cp-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>` : '<p class="cp-none">해당 없음</p>';
  const html = `<article class="cp-page"><header class="cp-head"><h2>롱텀 청구 전 입력</h2><span>${monthLabel(month)}</span></header>`
    + `<h3 class="cp-sub">출근부 · 상근 ${a.counts.total}명 · 확정 ${a.counts.confirmed} · 롱텀 제출 ${a.counts.submitted}</h3>` + table(['직원', '근무일', '연차', '총시간', '상태'], att)
    + `<h3 class="cp-sub">배상책임보험 · 방문요양 ${ins.counts.previous}명 → ${ins.counts.current}명</h3>` + table(['구분', '요양보호사', '근거', '롱텀 처리'], insRows)
    + `<h3 class="cp-sub">60시간 이상 · ${mname(month)} 급여일정 달력 기준 · ${esc(doneText(checks.over60))}</h3>` + (over60.status === 'none' ? '<p class="cp-none">근무시간 없음</p>' : table(['요양보호사', '시간', '방문 / 가족'], o60))
    + `<h3 class="cp-sub">인건비 비율 · ${mname(c.month)} 급여대장 · ${esc(doneText(checks.laborCost))}</h3>`
    + (c.status === 'ready' ? table(['직위', '인원', '급여총액', '기관 사회보험부담금'], groups) + (c.unset.length ? `<p class="cp-none">직위 미설정: ${esc(c.unset.join(', '))}</p>` : '') : `<p class="cp-none">${c.status === 'none' ? '급여대장 없음' : '급여대장 확정 전'}</p>`)
    + '</article>';
  return { id: 'longterm', title: '롱텀 청구 전 입력', html, note: '' };
}
