import type { ViewId } from '../lib/navigation';

export function guideKey(userId: string, view: ViewId, item?: string): string {
  return `miso:guide-dismissed:${userId}:${view}${item ? ':' + item : ''}`;
}

/** Storage may throw (private mode, blocked site data): treat that as "not dismissed". */
export function isGuideDismissed(storage: Pick<Storage, 'getItem'>, key: string): boolean {
  try { return storage.getItem(key) !== null; } catch { return false; }
}

export function dismissGuide(storage: Pick<Storage, 'setItem'>, key: string): void {
  try { storage.setItem(key, '1'); } catch { /* ignore: card just comes back next time */ }
}

/** Dismissed if this exact key was just closed in this session, or storage says so. Derived from the key on every render. */
export function isGuideHidden(storage: Pick<Storage, 'getItem'> | null, key: string, closedKey: string | null): boolean {
  return closedKey === key || (storage !== null && isGuideDismissed(storage, key));
}
