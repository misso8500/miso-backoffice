import './design.css';
import { statusMeta, type StatusTone } from './status';

export function StatusChip({ tone, label, title }: { tone: StatusTone; label?: string; title?: string }) {
  const meta = statusMeta(tone);
  const text = label ?? meta.defaultLabel;
  return (
    <span className="ds-chip" data-tone={tone} style={{ color: `var(${meta.colorVar})` }} title={title ?? text}>
      <span className="ds-chip-symbol" aria-hidden="true">{meta.symbol}</span>
      <span className="ds-chip-text">{text}</span>
    </span>
  );
}
