export type StatusTone = 'late' | 'warn' | 'done' | 'todo' | 'pending';

export interface StatusMeta {
  symbol: '●' | '○' | '✓' | '·';
  colorVar: string;
  defaultLabel: string;
}

const META: Record<StatusTone, StatusMeta> = {
  late: { symbol: '●', colorVar: '--state-danger', defaultLabel: '늦음' },
  warn: { symbol: '●', colorVar: '--state-warning', defaultLabel: '확인 필요' },
  done: { symbol: '✓', colorVar: '--state-success', defaultLabel: '완료' },
  todo: { symbol: '○', colorVar: '--ink-muted', defaultLabel: '할 일' },
  pending: { symbol: '·', colorVar: '--ink-muted', defaultLabel: '준비 중' },
};

export function statusMeta(tone: StatusTone): StatusMeta {
  return META[tone];
}
