// Builds one printable document: a cover with a table of contents, then each section on its own pages.
export type BundleSection = { id: string; title: string; html: string; note?: string };
export type BundleInput = { title: string; month: string; createdAt: string; sections: BundleSection[]; excluded?: string[]; warnings?: string[] };

export const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const monthLabel = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;

export function bundleMarkup({ title, month, createdAt, sections, excluded = [], warnings = [] }: BundleInput): string {
  const toc = sections.map((s, i) => `<li><span class="pb-no">${i + 1}</span><span>${escapeHtml(s.title)}</span>${s.note ? `<span class="pb-note">${escapeHtml(s.note)}</span>` : ''}</li>`).join('');
  const warn = warnings.map(w => `<p class="pb-warning">○ ${escapeHtml(w)}</p>`).join('');
  const skip = excluded.length ? `<p class="pb-excluded">제외: ${excluded.map(escapeHtml).join(', ')}</p>` : '';
  const cover = `<section class="pb-cover"><h1>${escapeHtml(title)}</h1><p class="pb-month">${monthLabel(month)}</p><p class="pb-created">만든 날 ${escapeHtml(createdAt)}</p>${warn}${skip}<ol class="pb-toc">${toc}</ol></section>`;
  return cover + sections.map(s => `<section class="pb-section" data-id="${escapeHtml(s.id)}">${s.html}</section>`).join('');
}
