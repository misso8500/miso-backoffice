import { requestJson } from '../storage';

export type MemoDestination = 'task' | 'journal' | 'rfid' | 'payroll';

export type TransferBody =
  | { destination: 'task'; assigneeId?: string; dueDate?: string }
  | { destination: 'journal'; assigneeId: string }
  | { destination: 'rfid'; recipientId: string; date: string; assigneeId: string }
  | { destination: 'payroll'; month: string; workerKey: string; item: string; amount?: number; assigneeId: string };

export type PublicTransfer = {
  id: string;
  memoId: string;
  memoTitle: string;
  destination: MemoDestination;
  target: Record<string, unknown>;
  createdAt: string;
  createdBy: string;
  undoneAt: string | null;
};

// Memo shape is owned by the quick-memo module; kept loose here.
export type TransferResult = { memo: Record<string, unknown> & { id: string }; transfer: PublicTransfer };

// requestJson attaches getAuthHeaders and throws Error(server `error` text) on failure.
export const transferMemo = (memoId: string, body: TransferBody) =>
  requestJson<TransferResult>(`/api/work/quick-memos/${encodeURIComponent(memoId)}/transfer`, { method: 'POST', body: JSON.stringify(body) });

export const listRecentTransfers = async () =>
  (await requestJson<{ items: PublicTransfer[] }>('/api/work/memo-transfers', { cache: 'no-store' })).items;

export const undoTransfer = (id: string) =>
  requestJson<TransferResult>(`/api/work/memo-transfers/${encodeURIComponent(id)}/undo`, { method: 'POST', body: '{}' });
