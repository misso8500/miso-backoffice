import { useEffect, useRef, useState, type ReactNode } from 'react';
import './design.css';

const MOBILE_QUERY = '(max-width: 767px)';

function useIsMobile() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(MOBILE_QUERY);
    if (!mq) return;
    const on = () => setMobile(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}

export function SidePanel({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const panelRef = useRef<HTMLElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const mobile = useIsMobile();

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      returnTo.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      {mobile && <div className="ds-panel-scrim" onClick={onClose} aria-hidden="true" />}
      <aside
        ref={panelRef}
        className="ds-panel"
        role="dialog"
        aria-modal={mobile ? true : undefined}
        aria-label={title}
        tabIndex={-1}
      >
        <header className="ds-panel-head">
          <h2 className="ds-panel-title">{title}</h2>
          <button type="button" className="ds-panel-close" onClick={onClose} aria-label="닫기">닫기</button>
        </header>
        <div className="ds-panel-body">{children}</div>
      </aside>
    </>
  );
}
