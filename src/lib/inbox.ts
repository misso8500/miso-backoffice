import { getAuthHeaders, authFailureEvent } from '../auth';
import { requestJson } from '../storage';
import { workApiError } from '../../shared/work-api-error.mjs';
import { downloadApiFile } from './download-file';

export type InboxStatus = 'unreviewed' | 'scheduled' | 'no_deadline' | 'dismissed';
export type InboxMemo = { id: string; title: string; dueDate: string | null; dueKind: 'deadline' | 'effective' | null; assigneeId: string | null; closedAt: string | null; closedByName: string | null; inboxItemId: string };
export type InboxItem = {
  id: string; kind: 'mail' | 'notice'; sourceKey: string; label: string; sender: string; subject: string; bodyText: string; linkUrl: string | null;
  receivedAt: string; status: InboxStatus; reviewedBy: string | null; reviewedAt: string | null; version: number; createdAt: string;
  attachmentCount: number; memos: InboxMemo[];
  /** Who dismissed it by hand; null for a rule. */
  reviewedByName?: string | null;
  dismissedReason?: 'rule' | 'manual' | null; dismissedRule?: string | null; dismissedRuleId?: string | null;
};
export type InboxAttachment = { id: string; filename: string; mimeType: string; size: number; skippedReason: string | null; hasContent: boolean };
export type InboxDetail = Omit<InboxItem, 'attachmentCount'> & { attachments: InboxAttachment[]; dismissedRuleActive?: boolean };
export type InboxSender = { id: string; pattern: string; label: string; createdAt: string };
export type InboxFilterField = 'subject' | 'sender';
export type InboxFilter = { id: string; field: InboxFilterField; pattern: string; createdAt: string };
export type InboxItemRef = Pick<InboxItem, 'id' | 'version'>;
export type InboxFailure = { source: string; lastFailureAt: string | null; lastSuccessAt: string | null; error: string | null };
export type InboxConnection = { mail: { configured: boolean; account: string }; appUrl: boolean; cron: boolean; senders: number };
export type InboxSource = { key: string; name: string; label: string; url: string };
export type InboxSummary = {
  unreviewed: number; dismissed?: number; failures: InboxFailure[]; lastSuccessAt: { mail: string | null; notices: string | null; digest: string | null };
  connection?: InboxConnection; sources?: InboxSource[];
};
export type InboxMemoInput = { title: string; dueDate: string; dueKind: 'deadline' | 'effective'; assigneeId: string };
export type InboxCollectResult = { mail: { saved: number; remaining?: boolean }; notices: { saved: number } };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  try { return await requestJson<T>(path, options); } catch (error) { throw workApiError(error, import.meta.env.DEV); }
}
const base = '/api/work/inbox';
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const loadInboxItems = (status: InboxStatus | 'all') => request<InboxItem[]>(`${base}?${new URLSearchParams({ status })}`);
export const loadInboxItem = (id: string) => request<InboxDetail>(`${base}/${encodeURIComponent(id)}`);
export const loadInboxSummary = () => request<InboxSummary>(`${base}/summary`);
export const collectInbox = () => request<InboxCollectResult>(`${base}/collect`, { method: 'POST' });
export type PortalNeed = { sourceKey: string; blbdId: string; artiNo: string };
export type PortalImportResult = { received: number; kept: number; saved: number; needDetail: PortalNeed[]; unnumbered: number };
const portalKey = 'miso.portalImport';
/** Rows the 장기요양정보시스템 bookmark handed over on this visit, taken once. */
export function takePortalRows(): unknown[] | null {
  const raw = sessionStorage.getItem(portalKey);
  if (!raw) return null;
  sessionStorage.removeItem(portalKey);
  try { const rows = JSON.parse(raw); return Array.isArray(rows) ? rows : null; } catch { return null; }
}
export const importPortalNotices = (items: unknown[]) => request<PortalImportResult>(`${base}/portal`, post({ items }));
export const fillPortalDetail = (sourceKey: string, body: string, skipped: { filename: string; size: number }[]) =>
  request<{ id: string }>(`${base}/portal/detail`, post({ sourceKey, body, skipped }));
export const uploadPortalAttachment = (sourceKey: string, filename: string, bytes: Uint8Array) =>
  request<{ id: string; added: boolean }>(`${base}/portal/attachment?${new URLSearchParams({ item: sourceKey, name: filename })}`,
    { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/octet-stream' } });
/** Files bigger than this are listed on the item but opened from the portal (the server takes one ~4.5MB request). */
export const portalFileLimit = 4 * 1024 * 1024;
export const loadInboxSenders = () => request<InboxSender[]>(`${base}/senders`);
export const addInboxSender = (pattern: string, label: string) => request<InboxSender>(`${base}/senders`, post({ pattern, label }));
export const deleteInboxSender = (id: string) => request<{ id: string }>(`${base}/senders/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const loadInboxFilters = () => request<InboxFilter[]>(`${base}/filters`);
export const addInboxFilter = (field: InboxFilterField, pattern: string) => request<InboxFilter>(`${base}/filters`, post({ field, pattern }));
export const deleteInboxFilter = (id: string) => request<{ id: string }>(`${base}/filters/${encodeURIComponent(id)}`, { method: 'DELETE' });
const refsOf = (items: InboxItemRef[]) => items.map(({ id, version }) => ({ id, version }));
export const dismissInboxItems = (items: InboxItemRef[], rule?: { field: InboxFilterField; pattern: string }) =>
  request<{ dismissed: number; rule?: InboxFilter }>(`${base}/dismiss`, post({ items: refsOf(items), ...(rule ? { rule } : {}) }));
export const restoreInboxItems = (items: InboxItemRef[]) => request<{ restored: number }>(`${base}/restore`, post({ items: refsOf(items) }));
export const scheduleInboxItem = (item: Pick<InboxDetail, 'id' | 'version'>, memos: InboxMemoInput[]) =>
  request<InboxDetail>(`${base}/${encodeURIComponent(item.id)}/review`, post({ decision: 'schedule', version: item.version, memos }));
export const markInboxNoDeadline = (item: Pick<InboxDetail, 'id' | 'version'>) =>
  request<InboxDetail>(`${base}/${encodeURIComponent(item.id)}/review`, post({ decision: 'none', version: item.version }));
export const reopenInboxItem = (item: Pick<InboxDetail, 'id' | 'version'>) =>
  request<InboxDetail>(`${base}/${encodeURIComponent(item.id)}/review`, post({ decision: 'reopen', version: item.version }));
export const editInboxMemo = (id: string, fields: { dueDate: string; dueKind: 'deadline' | 'effective'; assigneeId: string }) =>
  request<unknown>(`/api/work/quick-memos/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(fields) });

// Same allowlist as the server's inline attachments: PDF and plain raster images only.
export const canViewAttachment = (mimeType: string) => /^(application\/pdf|image\/(png|jpeg|gif|webp|bmp))$/i.test(mimeType.trim());
const attachmentPath = (id: string) => `${base}/attachments/${encodeURIComponent(id)}`;
export const downloadInboxAttachment = (file: Pick<InboxAttachment, 'id' | 'filename'>) => downloadApiFile(attachmentPath(file.id), file.filename);

/** The sign-in token travels in a header, so the file is fetched with it and shown from a blob address in a new tab. */
export async function viewInboxAttachment(file: Pick<InboxAttachment, 'id'>): Promise<void> {
  // Opened first, while the click still counts, then pointed at the file once it has arrived.
  const tab = window.open('', '_blank');
  try {
    const response = await fetch(`${attachmentPath(file.id)}?inline=1`, { headers: await getAuthHeaders(), signal: AbortSignal.timeout(60000) });
    if (response.status === 401 || response.status === 403) window.dispatchEvent(new Event(authFailureEvent));
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || '첨부 파일을 열지 못했습니다.');
    const url = URL.createObjectURL(await response.blob());
    if (!tab) throw new Error('새 창이 막혀 있습니다. 팝업을 허용하거나 내려받기를 눌러 주세요.');
    tab.opener = null;
    tab.location.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) { tab?.close(); throw error; }
}

const seoulParts = (iso: string) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(p => [p.type, p.value]));
  return { md: `${Number(parts.month)}/${Number(parts.day)}`, hm: `${parts.hour}:${parts.minute}` };
};
/** `12/14` in Seoul time. */
export const seoulMonthDay = (iso: string) => Number.isNaN(Date.parse(iso)) ? '' : seoulParts(iso).md;
/** `12/14 05:00` in Seoul time. */
export const seoulMonthDayTime = (iso: string) => { if (Number.isNaN(Date.parse(iso))) return ''; const p = seoulParts(iso); return `${p.md} ${p.hm}`; };
/** `2026-12-20` as `12/20`. */
export const monthDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** `"금천구청" <a@b.kr>` as `금천구청`; a bare address stays as it is. */
export function senderName(sender: string): string {
  const name = sender.replace(/<[^>]*>/, '').replace(/^[\s"']+|[\s"']+$/g, '');
  return name || sender.replace(/[<>]/g, '').trim();
}

export const failureLabels: Record<string, string> = { mail: '메일 가져오기', notices: '공단 글 가져오기', digest: '요약 메일 보내기' };
