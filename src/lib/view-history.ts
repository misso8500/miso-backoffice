import { useEffect, useRef } from 'react';
import { isViewId, type NavGroup, type ViewId } from './navigation';

/** What one browser history entry stands for: a screen, or a screen with a phone sheet open over it. */
export type HistoryEntry = { view: ViewId; sheet?: NavGroup['id'] };

/** The screen named by `?view=` when it is a known one; otherwise `fallback`. */
export function viewFromSearch(search: string, fallback: ViewId): ViewId {
  const view = new URLSearchParams(search).get('view');
  return isViewId(view) ? view : fallback;
}

/** `search` with `view` set to the given screen; other query values stay as they were. */
export function searchForView(search: string, view: ViewId): string {
  const params = new URLSearchParams(search);
  params.set('view', view);
  return `?${params.toString()}`;
}

function entryUrl(view: ViewId) {
  return `${location.pathname}${searchForView(location.search, view)}${location.hash}`;
}

/**
 * Keeps the browser history in step with the screen so the browser/Android back button returns to the previous screen.
 * - Every screen change (menu, tabs, handoffs between screens) adds an entry; a change made by back/forward does not.
 * - An open phone sheet is its own entry, so back closes only the sheet. Closing it by button, backdrop or Esc walks
 *   that entry back; picking a screen in it replaces the entry with the new screen.
 * - Back to a screen the current one will not leave (unsaved input declined, busy save) re-adds the current entry,
 *   so screen, address and history agree.
 */
export function useViewHistory({ view, sheet, go, closeSheet }: {
  view: ViewId;
  sheet: NavGroup['id'] | null;
  go: (view: ViewId) => boolean;
  closeSheet: () => void;
}): void {
  const latest = useRef({ view, sheet, go, closeSheet });
  latest.current = { view, sheet, go, closeSheet };
  /** What the current history entry stands for. null before the first render wrote it. */
  const top = useRef<{ view: ViewId; sheet: NavGroup['id'] | null } | null>(null);

  useEffect(() => {
    const was = top.current;
    if (!was) history.replaceState({ view } satisfies HistoryEntry, '', entryUrl(view));
    else if (was.view !== view) {
      // A screen picked from the sheet takes the sheet's place, so back returns to the screen under the sheet.
      if (was.sheet) history.replaceState({ view } satisfies HistoryEntry, '', entryUrl(view));
      else history.pushState({ view } satisfies HistoryEntry, '', entryUrl(view));
      if (sheet) history.pushState({ view, sheet } satisfies HistoryEntry, '', entryUrl(view));
    } else if (was.sheet !== sheet) {
      if (sheet && was.sheet) history.replaceState({ view, sheet } satisfies HistoryEntry, '', entryUrl(view));
      else if (sheet) history.pushState({ view, sheet } satisfies HistoryEntry, '', entryUrl(view));
      else history.back(); // closed on screen: walk its entry; the popstate that follows finds nothing to do
    }
    top.current = { view, sheet };
  }, [view, sheet]);

  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      const { view: current, sheet: open, go: move, closeSheet: close } = latest.current;
      const state = event.state as Partial<HistoryEntry> | null;
      const target = state && isViewId(state.view) ? state.view : viewFromSearch(location.search, current);
      if (open) { top.current = { view: current, sheet: null }; close(); return; }
      if (target === current) {
        // Already here (e.g. the entry walked after closing a sheet, or forward onto a sheet entry).
        if (state?.sheet || !state?.view) history.replaceState({ view: current } satisfies HistoryEntry, '', entryUrl(current));
        top.current = { view: current, sheet: null };
        return;
      }
      top.current = { view: target, sheet: null };
      if (move(target)) return;
      top.current = { view: current, sheet: null };
      history.pushState({ view: current } satisfies HistoryEntry, '', entryUrl(current));
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
}
