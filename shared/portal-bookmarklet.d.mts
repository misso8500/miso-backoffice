export type PortalRow = { category: string; title: string; postedAt: string; blbdId?: string; artiNo?: string };
export function portalBookmarklet(origin: string): string;
export function readPortalHash(hash: string): PortalRow[] | null;
export function isPortalOrigin(origin: string): boolean;
export const portalOrigins: string[];
