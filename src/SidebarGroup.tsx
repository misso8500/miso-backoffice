import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

// In the top-tab layout only one group's menu is open at a time, shown as a dropdown under its tab.
export const TopNavigationContext = createContext<{ openGroup: string | null; setOpenGroup: (title: string | null) => void } | null>(null);

/**
 * PC sidebar: a section heading with its screens always shown.
 * Top tabs (PC) and phones (`collapsible`): a toggle button that opens the group.
 */
export default function SidebarGroup({ title, active = false, collapsible = false, children }: {
  title: string; active?: boolean; collapsible?: boolean; children: ReactNode;
}) {
  const top = useContext(TopNavigationContext);
  const [sideOpen, setSideOpen] = useState(active);
  const panelId = useId(), titleId = useId(), panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) setSideOpen(true); }, [active]);
  if (!top && !collapsible) {
    return <section className={`sidebar-group is-heading${active ? ' is-current' : ''}`} aria-labelledby={titleId}>
      <h2 id={titleId} className="sidebar-group-title">{title}</h2>
      <div className="sidebar-group-items">{children}</div>
    </section>;
  }
  const open = top ? top.openGroup === title : sideOpen;
  const toggle = () => {
    if (!top) { setSideOpen(value => !value); return; }
    // A group with a single screen behaves as a plain tab.
    const items = panel.current?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? [];
    if (items.length === 1) { top.setOpenGroup(null); items[0].click(); return; }
    top.setOpenGroup(open ? null : title);
  };
  return <div className={`sidebar-group${active ? ' is-current' : ''}`}>
    <button type="button" className="sidebar-group-toggle" aria-expanded={open} aria-controls={panelId} onClick={toggle}><span>{title}</span><ChevronDown size={15} aria-hidden="true"/></button>
    <div id={panelId} ref={panel} className="sidebar-group-items" hidden={!open} onClick={top ? event => { if ((event.target as HTMLElement).closest('button')) top.setOpenGroup(null); } : undefined}>{children}</div>
  </div>;
}
