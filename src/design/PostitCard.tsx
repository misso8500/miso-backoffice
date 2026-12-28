import type { ReactNode } from 'react';
import './design.css';

export function PostitCard({ title, meta, selected, pressed, dimmed, badge, onClick }: {
  title: ReactNode; meta?: ReactNode; selected?: boolean; /** 켜고 끄는 버튼일 때만 준다. selected는 모양만 바꾼다. */ pressed?: boolean; dimmed?: boolean; badge?: ReactNode; onClick?: () => void;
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
    ? <button type="button" {...common} aria-pressed={pressed} onClick={onClick}>{body}</button>
    : <div {...common}>{body}</div>;
}
