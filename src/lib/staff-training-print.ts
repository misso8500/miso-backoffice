// What the printed training completion sheet shows in each caregiver × item cell, and the
// completed/due count used both on screen and on paper (only items the caregiver must take count).
export type CompletionMethod = 'online' | 'center' | 'other';
export type CompletionEntry = { date: string; method: CompletionMethod };
export type CompletionCell = { kind: 'done' | 'missing' | 'unknown' | 'none'; text: string };

const methodLabels: Record<CompletionMethod, string> = { online: '온라인', center: '센터 대면', other: '기타' };

// required: true (must take), false (not this year / optional), null (birth year unknown).
export function completionCell(entry: CompletionEntry | null, required: boolean | null | undefined): CompletionCell {
  if (entry) return { kind: 'done', text: `${entry.date.slice(5).replace('-', '.')} ${methodLabels[entry.method]}` };
  if (required === true) return { kind: 'missing', text: '미수료' };
  if (required === null) return { kind: 'unknown', text: '생년 확인' };
  return { kind: 'none', text: '—' };
}

export function completionProgress(itemIds: string[], required: Record<string, boolean | null>, entryOf: (itemId: string) => CompletionEntry | null): { done: number; due: number } {
  const due = itemIds.filter(id => required[id] === true);
  return { done: due.filter(id => entryOf(id)).length, due: due.length };
}
