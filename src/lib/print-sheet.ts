// Prints a sheet from a hidden frame and removes the frame when printing ends (or after 5 minutes at most).
export function printSheet(title: string, css: string, markup: string) {
  const frame = document.createElement('iframe'); frame.title = title; frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;top:0;border:0';
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  frame.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}</style></head><body>${markup}</body></html>`;
  const cleanup = () => frame.remove();
  frame.onload = () => { frame.contentWindow?.addEventListener('afterprint', cleanup, { once: true }); frame.contentWindow?.focus(); frame.contentWindow?.print(); };
  document.body.appendChild(frame); setTimeout(cleanup, 300000);
}
