import { visitResult } from '../../shared/rfid-compare-view.mjs';
import type { ReviewCase } from '../../shared/calendar-exceptions.mjs';

// 청구 규칙 달(2026-12~)의 RFID 확인 화면 규칙. 예전 달은 이 파일을 쓰지 않는다.
// 방문 분류(처리 영역·색·스티커)는 청구 밑작업과 같이 쓰려고 shared/claim-colors.mjs에 있다.
import { claimBox } from '../../shared/claim-colors.mjs';
export { DIRECT_FLAG, isDirect, isExcluded, claimBox, claimColor, fixSticker, reasonLabel, claimLabel, type ClaimBox, type ClaimColor } from '../../shared/claim-colors.mjs';

/** 숫자 줄 칸: 정상 전송·전송수정은 전부, 사유 필요(사유 없는 전송수정 포함)·미전송은 아직 남은 것만 센다. */
export type ClaimFilter = 'ok' | 'auto' | 'reason' | 'miss';
export function claimMatches(entry: ReviewCase, filter: ClaimFilter) {
  const r = visitResult(entry);
  if (filter === 'ok') return r.kind === 'ok';
  if (filter === 'auto') return !!r.correctedAt;
  if (!entry.open) return false;
  const box = claimBox(entry);
  return filter === 'miss' ? box === 'claim' : box === 'twice' || box === 'end' || box === 'reason' || box === 'edit' || box === 'auto';
}
export function claimTally(cases: ReviewCase[]) {
  const out = { ok: 0, auto: 0, reason: 0, miss: 0 };
  for (const entry of cases) {
    if (entry.item.plan && (entry.item.plan as { cancelled?: boolean }).cancelled) continue;
    for (const k of ['ok', 'auto', 'reason', 'miss'] as const) if (claimMatches(entry, k)) out[k]++;
  }
  return out;
}

// "2026-12-05 10:00" → "12/05".
export const md = (stamp: string) => `${stamp.slice(5, 7)}/${stamp.slice(8, 10)}`;
// ISO → 한국 시각 "12/19 14:20".
export const kstStamp = (iso: string) => { const t = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${t.slice(5, 7)}/${t.slice(8, 10)} ${t.slice(11, 16)}`; };
