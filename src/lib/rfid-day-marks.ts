import type { StatusTone } from '../design/status';
import type { ClaimRecipient } from './claim-prep-print.ts';

type Mark = { tone: StatusTone; text: string };
const RANK: Record<string, number> = { late: 3, warn: 2, done: 1, todo: 0 };
const markOf = (v: ClaimRecipient['days'][number]): Mark =>
  v.mark === 'open' ? { tone: 'late', text: '미해결' } : v.mark === 'reason' ? { tone: 'warn', text: '사유' } : v.actual ? { tone: 'done', text: '전송' } : { tone: 'todo', text: '예정' };

// 저장된 대조 결과로 수급자 달력 칸을 칠한다. 같은 날 여러 방문이면 가장 심한 표시를 쓴다.
export function dayMarks(r: ClaimRecipient | undefined): Map<string, Mark> {
  const out = new Map<string, Mark>();
  for (const v of r?.days ?? []) {
    const m = markOf(v), old = out.get(v.date);
    if (!old || RANK[m.tone] > RANK[old.tone]) out.set(v.date, m);
  }
  return out;
}

// 수급자 줄 칩: 미해결 방문 수, 사유 방문 수, 모두 전송된 날 수.
export function recipientCounts(r: ClaimRecipient | undefined) {
  let open = 0, reason = 0, sent = 0;
  for (const v of r?.days ?? []) { if (v.mark === 'open') open++; else if (v.mark === 'reason') reason++; }
  for (const m of dayMarks(r).values()) if (m.tone === 'done') sent++;
  return { open, reason, sent };
}
