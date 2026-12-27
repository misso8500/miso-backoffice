import type { ReactNode } from 'react';
import './design.css';

export function PostitCard({ title, meta, selected, dimmed, badge, onClick }: {
  title: ReactNode; meta?: ReactNode; selected?: boolean; dimmed?: boolean; badge?: ReactNode; onClick?: () => void;
}) {
  const body = (
    <>
      <strong className="ds-postit-title">{title}</strong>
      {meta != null && <span className="ds-postit-meta">{meta}</span>}
      {dimmed && badge != null && <span className="ds-postit-badge">{badge}</span>}
    </>
  );
  const common = { className: 'ds-postit', 'data-selected': selected ? '' : undefined, 'data-dimmed': dimmed ? '' : undefined };
  return onClick
    ? <button type="button" {...common} aria-pressed={selected ?? false} onClick={onClick}>{body}</button>
    : <div {...common}>{body}</div>;
}
