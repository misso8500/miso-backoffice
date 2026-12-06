import { useSyncExternalStore } from 'react';
import { workToday } from './work-tasks';

// The month a social worker is processing, shared by the "이번 달 방문요양" screens
// (서비스 관리 → 서비스 매칭 → 라운딩 → RFID 확인 → 본인부담금) so moving between them keeps the month.
// Memory only: a reload starts again from the current month.
const validMonth = (value: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
let current = workToday().slice(0, 7);
const listeners = new Set<() => void>();

export const getServiceMonth = () => current;

export function setServiceMonth(value: string) {
  if (!validMonth(value) || value === current) return;
  current = value;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useServiceMonth(): [string, (value: string) => void] {
  return [useSyncExternalStore(subscribe, getServiceMonth, getServiceMonth), setServiceMonth];
}
