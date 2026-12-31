import { normalizeNumber } from '../shared/service-calendar.mjs';
import { evidence, isUnused } from '../shared/calendar-exceptions.mjs';
import { claimReasonFlags, reasonText } from '../shared/calendar-exceptions.mjs';
import { isShort, claimColor, claimLabel, fixSticker, isExcluded } from '../shared/claim-colors.mjs';
import { judgeManagerVisits, MANAGER_RESULT_LABEL } from '../shared/manager-rfid.mjs';
import { CLAIM_FLAGS, claimRulesFor, correctedFlag } from '../shared/calendar-comparison.mjs';
// 청구 밑작업(§7.5 step 9): 수급자별로 그 달의 계획·RFID 판정·수정 전송·일정 변경·관리자 방문을 한 달력에 모은다.
// RFID 판정과 사유는 RFID 확인과 같은 대조·처리 이력을 쓴다. 관리자 방문과 수정 전송 사유는 work_claim_prep_notes에 있다.
const hm = v => v ? String(v).slice(11, 16) || String(v).slice(0, 5) : '';
const lastReason = history => {
  const last = history.at(-1);
  if (!last?.reason) return '';
  return last.note ? `${reasonText(last)} · ${last.note}` : reasonText(last);
};
export const noteKey = { manager: key => 'manager|' + key, corrected: item => 'corrected|' + evidence(item) };

const planOf = p => {
  if (!p) return null;
  const out = { start: p.start, end: p.end, worker: p.worker ?? '' };
  if (p.original) out.original = { start: p.original.start, end: p.original.end, worker: p.original.worker ?? '' };
  if (p.cancelled) out.cancelled = true;
  if (p.changeId) out.changeId = p.changeId;
  return out;
};
const DIRECT = '직접 입력';
const FIXED = '전송수정';
const MISSING = '전송기록 없음';
// 미전송 방문을 청구 입력 없이 닫아도 되는 사유(청구하지 않는 방문).
const NO_CLAIM_REASONS = ['서비스 취소', '입원·일시중지'];
const byDate = (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
const visitTime = item => item.actual ? `${hm(item.actual.start)}–${item.actual.end ? hm(item.actual.end) : '(롱텀 입력 필요)'}` : item.plan ? `${item.plan.start}–${item.plan.end}` : '';
const changeOf = c => ({ id: c.id, date: c.date, kind: c.kind, before: c.before, after: c.after, reason: c.reason, actorName: c.actorName || '', createdAt: c.createdAt });

export function claimPrepFrom(month, people, cases, batch, extra = {}) {
  const { changes = new Map(), manager = null, notes = new Map() } = extra;
  const claimRules = claimRulesFor(month);
  const byKey = new Map();
  const keyOf = (number, name) => normalizeNumber(number) || `name:${name}`;
  const blank = (k, name, careNumber, hasCalendar) => ({ key: k, name, careNumber, hasCalendar, days: [], claims: [], reasonLog: [], autoIncluded: [], missingReasons: 0, changes: [], manager: [], open: 0, reasoned: 0, corrected: 0, managerOpen: 0, managerReasoned: 0 });
  for (const p of people) {
    const k = keyOf(p.careNumber, p.name);
    if (!byKey.has(k)) byKey.set(k, blank(k, p.name, p.careNumber || '', (p.schedule ?? []).length > 0));
    const r = byKey.get(k);
    for (const c of changes.get(p.id) ?? []) r.changes.push(changeOf(c));
  }
  for (const entry of cases) {
    if (isUnused(entry)) continue;
    const { item, history, open, orphan } = entry;
    const k = keyOf(item.number, item.name);
    if (!byKey.has(k)) byKey.set(k, blank(k, item.name, item.number || '', false));
    const r = byKey.get(k);
    const last = history.at(-1);
    // 2026-12~: 급여청구 직접 입력(태그·시작 미전송 기입과 일정 없는 날 직접 입력)은 청구 표로 모은다.
    if (claimRules && last?.claim) r.claims.push({ date: item.date, kind: last.claim.kind, start: last.claim.start, end: last.claim.end, worker: last.claim.worker?.name ?? '',
      reason: reasonText(last), note: last.note ?? '', direct: item.flags.includes(DIRECT) });
    // 직접 입력은 계획도 전송도 없어 달력 칸(days)에 넣지 않는다. 인쇄·화면 달력은 claims로 그린다.
    if (claimRules && orphan && item.flags.includes(DIRECT)) continue;
    if (orphan && !open && !lastReason(history)) continue;
    const marked = item.flags.length > 0;
    const reason = marked ? lastReason(history) : '';
    const mark = open ? 'open' : reason ? 'reason' : null;
    if (mark === 'open') r.open++; else if (mark === 'reason') r.reasoned++;
    const correctedAt = item.actual?.correctedAt || '';
    const day = {
      date: item.date,
      plan: planOf(item.plan),
      actual: item.actual ? { start: hm(item.actual.start), end: hm(item.actual.end), minutes: item.actual.minutes ?? null, worker: item.actual.worker } : null,
      mark, flags: item.flags, reason,
      // RFID 확인의 처리 기록(PUT /api/work/calendar-reviews)에 그대로 쓰는 값.
      review: { signature: evidence(item), previous: history.at(-1)?.seq ?? 0, orphan, open, status: history.length ? history.at(-1).done ? 'done' : 'progress' : '' },
    };
    // 2026-12~: RFID 확인 달력과 같은 색·스티커·칩 글자, 미전송에 입력한 청구 시간.
    if (claimRules) {
      const color = claimColor(entry);
      if (color) { day.color = color; day.label = claimLabel(entry, color, true); }
      const sticker = fixSticker(entry);
      if (sticker) day.sticker = sticker;
      if (!item.actual && last?.claim) day.input = { kind: last.claim.kind, start: last.claim.start, end: last.claim.end };
      // 하나로 확정에서 뺀 전송: 달력 칸에는 그리지 않는다(확정한 방문으로 보인다).
      if (isExcluded(entry)) day.excluded = true;
    }
    if (correctedAt) {
      r.corrected++;
      const n = notes.get(noteKey.corrected(item));
      day.corrected = { at: correctedAt, key: noteKey.corrected(item), reason: n?.reason ?? '', note: n?.note ?? '' };
    }
    if (claimRules && !last?.claim) {
      const need = claimReasonFlags(item);
      // 2026-12~: 미전송 방문은 청구 입력으로 닫는다. 청구 입력 없이 닫힌 방문은 청구 시간 미기입으로 남는다.
      if (!open && item.flags.includes(MISSING) && !NO_CLAIM_REASONS.includes(last?.reason)) {
        r.reasonLog.push({ date: item.date, flags: ['청구 시간 미기입'], time: visitTime(item), reason: '', note: lastReason(history), actor: '', at: '' });
      } else if (!need.length && !open && !orphan && item.actual && last?.reason) {
        // 정상 전송·전송수정·중복 전송에 덧붙인 참고 사유.
        day.noteOnly = true;
        const kind = item.flags.includes(correctedFlag) ? FIXED : item.flags.includes(CLAIM_FLAGS.dup) ? '중복 전송' : '정상 전송';
        r.reasonLog.push({ date: item.date, flags: [kind], time: visitTime(item), reason: last.reason, note: last.note ?? '', actor: last.actor ?? '', at: last.at ?? '' });
      } else if (need.length) {
        const kept = !open && last?.reason;
        r.reasonLog.push({ date: item.date, flags: item.flags.filter(f => need.includes(f)).map(f => f === correctedFlag ? FIXED : f === CLAIM_FLAGS.outside ? '미전송' : f === '시간 차이' && kept && last.fix ? '전송수정(수기)' : f === '시간 차이' && isShort(item) ? '미만전송' : f), time: kept && last.fix ? `수기 수정 ${last.fix.start}–${last.fix.end} (전송 ${visitTime(item)})` : visitTime(item),
          reason: kept ? reasonText(last) : '', note: kept ? last.note ?? '' : '', actor: kept ? last.actor ?? '' : '', at: kept ? last.at ?? '' : '' });
      }
      // 전송수정은 자동 포함이 아니라 사유 기록 표에 '전송수정'으로 남는다(2026-12-31 사용자 결정: 소명용 사유 필수).
    }
    r.days.push(day);
  }
  let managerInfo = null, missingManager = [];
  if (manager) {
    const reasons = new Map([...notes].filter(([k]) => k.startsWith('manager|')).map(([k, v]) => [k.slice(8), v]));
    const judged = judgeManagerVisits(manager.rows, people, reasons);
    for (const v of judged.visits) {
      const k = keyOf(v.number, v.name);
      if (!byKey.has(k)) byKey.set(k, blank(k, v.name, v.number, false));
      const r = byKey.get(k);
      r.manager.push({ ...v, noteKey: noteKey.manager(v.key) });
      if (v.mark === 'open') r.managerOpen++; else if (v.mark === 'reason') r.managerReasoned++;
      if (claimRules && v.result !== 'ok') {
        const n = notes.get(noteKey.manager(v.key));
        r.reasonLog.push({ date: v.date, flags: [`관리자 방문 · ${MANAGER_RESULT_LABEL[v.result]}`], time: `${v.start}–${v.end} · ${v.manager}`,
          reason: v.reason, note: v.note, actor: v.reason ? n?.updatedByName ?? '' : '', at: v.reason ? n?.updatedAt ?? '' : '' });
      }
    }
    for (const r of byKey.values()) r.manager.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    missingManager = judged.missing;
    managerInfo = { version: manager.version, fileName: manager.fileName, updatedAt: manager.updatedAt, counts: judged.counts };
  }
  const missingKeys = new Set(missingManager.map(m => keyOf(m.careNumber, m.name)));
  const recipients = [...byKey.values()].filter(r => r.days.length || r.hasCalendar || r.manager.length || r.claims.length);
  for (const r of recipients) {
    r.claims.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    r.reasonLog.sort(byDate);
    r.autoIncluded.sort(byDate);
    r.missingReasons = r.reasonLog.filter(x => !x.reason).length;
    r.days.sort((a, b) => a.date.localeCompare(b.date) || (a.plan?.start ?? a.actual?.start ?? '').localeCompare(b.plan?.start ?? b.actual?.start ?? ''));
    r.changes.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    r.managerMissing = !!manager && missingKeys.has(r.key);
  }
  const rank = r => r.open || r.managerOpen || r.missingReasons ? 0 : r.reasoned || r.managerReasoned || r.claims.length ? 1 : r.managerMissing ? 2 : 3;
  recipients.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
  return { month, through: batch.through || '', rfidVersion: batch.version || 0, manager: managerInfo, missingManager, recipients };
}
