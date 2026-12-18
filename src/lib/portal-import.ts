import { isPortalOrigin, portalOrigins } from '../../shared/portal-bookmarklet.mjs';
import { fillPortalDetail, portalFileLimit, uploadPortalAttachment, type PortalNeed } from './inbox';

export type PortalDetailProgress = { done: number; total: number };
export type PortalDetailResult = { filled: number; failed: number; bigFiles: number; files: number; error?: string };
type DetailMessage = { type: 'miso-portal-detail'; sourceKey: string; body?: string; files?: { name: string; size: number; data: string }[]; error?: string };
type DoneMessage = { type: 'miso-portal-done'; error?: string };

const bytesOf = (base64: string) => { const text = atob(base64); const bytes = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i); return bytes; };
const quietLimit = 90000;

/** One post: files first (one request each), then the body, so a post cut off midway is asked for again next time. */
async function save(message: DetailMessage): Promise<{ files: number; bigFiles: number }> {
  const skipped: { filename: string; size: number }[] = [];
  let files = 0;
  for (const file of message.files ?? []) {
    const name = file.name || '첨부파일';
    if (!file.data) { skipped.push({ filename: name, size: file.size }); continue; }
    const bytes = bytesOf(file.data);
    if (bytes.length > portalFileLimit) { skipped.push({ filename: name, size: bytes.length }); continue; }
    await uploadPortalAttachment(message.sourceKey, name, bytes);
    files += 1;
  }
  await fillPortalDetail(message.sourceKey, message.body ?? '', skipped);
  return { files, bigFiles: skipped.length };
}

/**
 * Asks the 장기요양정보시스템 window that opened this one for the posts still without a body, and saves each as it arrives.
 * Only messages from that window, on the long-term-care site, are taken.
 */
export function receivePortalDetails(needs: PortalNeed[], onProgress: (progress: PortalDetailProgress) => void): Promise<PortalDetailResult> {
  const portal = window.opener as Window | null;
  if (!needs.length) return Promise.resolve({ filled: 0, failed: 0, bigFiles: 0, files: 0 });
  if (!portal || portal.closed) return Promise.resolve({ filled: 0, failed: needs.length, bigFiles: 0, files: 0, error: '장기요양정보시스템 창을 찾지 못했습니다.' });
  return new Promise(resolve => {
    const result: PortalDetailResult = { filled: 0, failed: 0, bigFiles: 0, files: 0 };
    let chain = Promise.resolve(), handled = 0, quiet = 0;
    const finish = (error?: string) => {
      window.removeEventListener('message', listen); window.clearTimeout(quiet);
      void chain.then(() => resolve({ ...result, failed: result.failed + Math.max(0, needs.length - handled), ...(error ? { error } : {}) }));
    };
    const wait = () => { window.clearTimeout(quiet); quiet = window.setTimeout(() => finish('장기요양정보시스템 창의 응답이 멈췄습니다.'), quietLimit); };
    function listen(event: MessageEvent) {
      if (event.source !== portal || !isPortalOrigin(event.origin)) return;
      const data = event.data as DetailMessage | DoneMessage | null;
      if (data?.type === 'miso-portal-done') { finish(data.error); return; }
      if (data?.type !== 'miso-portal-detail' || !needs.some(need => need.sourceKey === data.sourceKey)) return;
      wait();
      chain = chain.then(async () => {
        if (data.error) result.failed += 1;
        else {
          try { const saved = await save(data); result.filled += 1; result.files += saved.files; result.bigFiles += saved.bigFiles; }
          catch { result.failed += 1; }
        }
        handled += 1;
        onProgress({ done: handled, total: needs.length });
      });
    }
    window.addEventListener('message', listen);
    wait();
    // The portal may live on either host name; a message to the wrong one is dropped by the browser.
    for (const origin of portalOrigins) portal.postMessage({ type: 'miso-portal-need', items: needs }, origin);
    onProgress({ done: 0, total: needs.length });
  });
}
