// Shared pieces of the printed official sheets (연도별 근무자 명단, 연도별 수급자 현황):
// the system's purple read from :root, HTML escaping and the 공문 date style.

export type PaperTheme = { accent: string; accentSoft: string; text: string; line: string; muted: string };

// Fallbacks match src/styles.css; the live values are read from :root when printing.
export const defaultPaperTheme: PaperTheme = { accent: '#6f5a9f', accentSoft: '#f3edf9', text: '#45394e', line: '#d8c8e8', muted: '#78717f' };

export function liveTheme(): PaperTheme {
  if (typeof document === 'undefined') return defaultPaperTheme;
  const style = getComputedStyle(document.documentElement), read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    accent: read('--accent-strong', defaultPaperTheme.accent), accentSoft: read('--surface-tint-strong', defaultPaperTheme.accentSoft),
    text: read('--text-strong', defaultPaperTheme.text), line: read('--line-strong', defaultPaperTheme.line), muted: read('--text-tertiary', defaultPaperTheme.muted),
  };
}

export const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function koreanDate(value: string): string {
  const [y, m, d] = value.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

// A sheet inside an on-screen preview frame: grey desk, white A4 page with a soft shadow.
export function previewDocument(css: string, markup: string, page: { width: string; height: string; padding: string }): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}
html{background:#e9e5ee}body{width:${page.width};min-height:${page.height};margin:16px auto;padding:${page.padding};background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.15)}</style></head><body>${markup}</body></html>`;
}
