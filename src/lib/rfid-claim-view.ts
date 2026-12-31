import { CLAIM_FLAGS } from '../../shared/calendar-comparison.mjs';
import { visitResult } from '../../shared/rfid-compare-view.mjs';
import type { ReviewCase } from '../../shared/calendar-exceptions.mjs';

// 청구 규칙 달(2026-12~)의 RFID 확인 화면 규칙. 예전 달은 이 파일을 쓰지 않는다.
export const DIRECT_FLAG = '직접 입력';
export const isDirect = (entry: ReviewCase) => entry.orphan && entry.item.flags.includes(DIRECT_FLAG);

/** 그날 패널에서 이 방문에 보일 처리 영역. */
export type ClaimBox = 'claim' | 'twice' | 'end' | 'reason' | 'edit' | 'auto' | 'dup' | 'ok' | 'wait';
export function claimBox(entry: ReviewCase): ClaimBox {
  const r = visitResult(entry);
  if (r.kind === 'wait') return 'wait';
  if (r.kind === 'miss' && r.miss === 'tag' && !entry.orphan) return 'claim';
  if (r.kind === 'edit') return 'edit';
  if (entry.item.flags.includes(CLAIM_FLAGS.twice)) return 'twice';
  if (r.kind === 'miss') return 'end';
  if (r.kind === 'reason') return 'reason';
  if (r.kind === 'fixed') return 'auto';
  if (r.kind === 'dup') return 'dup';
  return 'ok';
}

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

/** 첫 사유 플래그 이름(칩 글자). */
export function reasonLabel(entry: ReviewCase) {
  const flags = entry.item.flags;
  return [CLAIM_FLAGS.endMissing, CLAIM_FLAGS.long, CLAIM_FLAGS.over, CLAIM_FLAGS.twice, CLAIM_FLAGS.outside].find(f => flags.includes(f)) ?? '사유 필요';
}

// "2026-12-05 10:00" → "12/05".
export const md = (stamp: string) => `${stamp.slice(5, 7)}/${stamp.slice(8, 10)}`;
// ISO → 한국 시각 "12/19 14:20".
export const kstStamp = (iso: string) => { const t = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${t.slice(5, 7)}/${t.slice(8, 10)} ${t.slice(11, 16)}`; };

/**
 * 달력 색(2026-12-31 시안): 빨강 = 태그·시작미전송(청구 시간 직접 입력), 주황 = 종료미전송·전송수정(과 롱텀에서 고칠 시간 차이),
 * 보라 = 그 밖의 사유 필요(210분 이상·시간 초과·1일 2회·계획 외). 할 일이 없는 방문은 null.
 */
export type ClaimColor = 'red' | 'orange' | 'purple';
export function claimColor(entry: ReviewCase): ClaimColor | null {
  if (isDirect(entry)) return 'red';
  const box = claimBox(entry), r = visitResult(entry);
  if (box === 'claim') return 'red';
  // 수급자 확인·연결 확인 같은 자료 문제는 전송수정할 일이 아니라 색을 두지 않는다.
  if (box === 'edit' && r.check) return null;
  if (box === 'end' || box === 'edit' || box === 'auto' || r.correctedAt) return 'orange';
  if (box === 'twice' || box === 'reason') return 'purple';
  return null;
}
/** 칸 오른쪽 위 스티커: ! = 롱텀에서 전송수정해야 함(시간 차이 등·롱텀 종료 비어 있음), ✓ = 롱텀에서 전송수정됨. */
export function fixSticker(entry: ReviewCase): 'need' | 'done' | null {
  if (entry.open && ((claimBox(entry) === 'edit' && !visitResult(entry).check) || entry.item.flags.includes(CLAIM_FLAGS.endBlank))) return 'need';
  return visitResult(entry).correctedAt ? 'done' : null;
}
