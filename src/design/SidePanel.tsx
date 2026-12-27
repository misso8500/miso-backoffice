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

  const onCloseRef = useRef(onClose);
  const mobileRef = useRef(mobile);
  onCloseRef.current = onClose;
  mobileRef.current = mobile;

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    return () => { returnTo.current?.focus?.(); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !mobileRef.current || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || cur === panelRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
      else if (!panelRef.current.contains(cur)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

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

/** 넓은 화면에서 판은 줄어들고 패널은 오른쪽 열에 놓인다. 패널이 닫히면 열도 사라진다. */
export function PanelLayout({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  return (
    <div className="ds-panel-layout">
      <div className="ds-panel-layout-main">{children}</div>
      <div className="ds-panel-slot">{panel}</div>
    </div>
  );
}
