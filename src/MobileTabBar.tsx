import { useEffect, useRef } from 'react';
import { CalendarDays, Code, FolderOpen, House, UserRound, Users } from 'lucide-react';
import './MobileTabBar.css';
import { groupOf, navGroups, viewTitles, type NavGroup, type ViewId } from './lib/navigation';

const icons: Record<NavGroup['icon'], typeof House> = { House, CalendarDays, UserRound, Users, FolderOpen, Code };

/**
 * Phones only: one tab per navGroup fixed at the bottom. A group with one screen opens it directly;
 * the others open a sheet listing their screens, with the account and 로그아웃 at the end.
 * App owns `sheetGroup` so the back button can close the sheet.
 */
export default function MobileTabBar({ active, sheetGroup, onOpenSheet, onGo, account, badges }: {
  active: ViewId;
  sheetGroup: NavGroup['id'] | null;
  onOpenSheet: (group: NavGroup['id'] | null) => void;
  onGo: (view: ViewId) => boolean;
  account: { name: string; email: string; onSignOut: () => void };
  /** Short status text shown after a screen's name in the sheet (e.g. 미확인 3). */
  badges?: Partial<Record<ViewId, string>>;
}) {
  const current = groupOf(active).id, sheet = navGroups.find(group => group.id === sheetGroup) ?? null;
  const sheetRef = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!sheet) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onOpenSheet(null); return; }
      // Modal: Tab and Shift+Tab cycle through the sheet's buttons.
      if (event.key !== 'Tab' || !sheetRef.current) return;
      const buttons = [...sheetRef.current.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const first = buttons[0], last = buttons[buttons.length - 1], inside = sheetRef.current.contains(document.activeElement);
      if (!first) return;
      if (event.shiftKey && (!inside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (!inside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keys);
    (sheetRef.current?.querySelector<HTMLButtonElement>('[aria-current="page"]') ?? sheetRef.current?.querySelector('button'))?.focus();
    return () => { document.removeEventListener('keydown', keys); opener.current?.focus(); };
  }, [sheet, onOpenSheet]);

  function choose(group: NavGroup, button: HTMLButtonElement) {
    // Focus returns to the pressed tab when the sheet closes, also for a single-screen tab pressed over an open sheet.
    opener.current = button;
    if (group.views.length === 1) { if (onGo(group.views[0])) onOpenSheet(null); return; }
    onOpenSheet(sheetGroup === group.id ? null : group.id);
  }

  return <>
    {sheet && <div className="mobile-sheet-backdrop" onClick={() => onOpenSheet(null)} />}
    {sheet && <div ref={sheetRef} className="mobile-sheet" role="dialog" aria-modal="true" aria-label={`${sheet.title} 화면 목록`}>
      <h2>{sheet.title}</h2>
      <div className="mobile-sheet-views">
        {sheet.views.map(view => <button key={view} type="button" className={view === active ? 'is-current' : ''}
          aria-current={view === active ? 'page' : undefined} onClick={() => { if (onGo(view)) onOpenSheet(null); }}>
          {view === active ? `✓ ${viewTitles[view]} (지금 화면)` : viewTitles[view]}{badges?.[view] && <span className="nav-badge">{badges[view]}</span>}
        </button>)}
      </div>
      <div className="mobile-sheet-account">
        <span><strong>{account.name}</strong><small>{account.email}</small></span>
        <button type="button" className="secondary-button" onClick={account.onSignOut}>로그아웃</button>
      </div>
    </div>}
    <nav className="mobile-tab-bar" aria-label="아래쪽 메뉴">
      {navGroups.map(group => { const Icon = icons[group.icon]; return (
        <button key={group.id} type="button" className={group.id === current ? 'is-current' : ''}
          aria-current={group.id === current ? 'true' : undefined} aria-expanded={group.views.length > 1 ? sheetGroup === group.id : undefined}
          onClick={event => choose(group, event.currentTarget)}>
          <Icon size={22} aria-hidden="true" /><span>{group.tabLabel}</span>
        </button>); })}
    </nav>
  </>;
}
