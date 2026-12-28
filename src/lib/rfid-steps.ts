import type { StatusTone } from '../design/status';

export type RfidStep = { id: 'transfer' | 'calendar' | 'compare'; label: string; tone: StatusTone; text: string };

// RFID 확인의 세 단계: 전송내역 → 급여제공 달력 → 대조 결과. 앞 단계가 빠지면 대조는 기다린다.
export function rfidSteps({ transferVersion, calendarCount, open }: { transferVersion: number; calendarCount: number; open: number }): RfidStep[] {
  const transfer = transferVersion > 0, calendar = calendarCount > 0;
  return [
    { id: 'transfer', label: '① 전송내역', tone: transfer ? 'done' : 'todo', text: transfer ? '등록됨' : '올리지 않음' },
    { id: 'calendar', label: '② 급여제공 달력', tone: calendar ? 'done' : 'warn', text: calendar ? `${calendarCount}명 등록` : '등록 0명' },
    !transfer || !calendar
      ? { id: 'compare', label: '③ 대조 결과', tone: 'pending', text: '앞 단계 필요' }
      : { id: 'compare', label: '③ 대조 결과', tone: open ? 'late' : 'done', text: open ? `미해결 ${open}건` : '미해결 없음' },
  ];
}
