import { useState } from 'react';
import { attendanceKindPatch, workedHours } from '../shared/staff-records.mjs';
import type { StaffProfile, StaffRow } from './lib/staff-records';
import StaffClockInput from './StaffClockInput';

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
const weekdayOf = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();

// Pick many days (by weekday, by what is still open, or in the table) and give them the same 근태 and times.
export default function StaffAttendanceBulkBar({ rows, selected, profile, disabled, dirty, onSelect, onApply, onSave }: {
  rows: StaffRow[]; selected: Set<string>; profile: Pick<StaffProfile, 'startTime' | 'endTime' | 'hours'>; disabled: boolean; dirty: boolean;
  onSelect: (dates: Set<string>) => void; onApply: (update: (row: StaffRow) => Partial<StaffRow>) => void; onSave: () => void;
}) {
  const [start, setStart] = useState(profile.startTime), [end, setEnd] = useState(profile.endTime);
  const groups = [
    { label: '평일 전체', dates: rows.filter(row => ![0, 6].includes(weekdayOf(row.date))) },
    ...[1, 2, 3, 4, 5, 6, 0].map(day => ({ label: weekdays[day], dates: rows.filter(row => weekdayOf(row.date) === day) })),
    { label: '확인 필요', dates: rows.filter(row => row.kind === 'pending') },
  ];
  const toggle = (dates: string[], on: boolean) => {
    const next = new Set(selected);
    for (const date of dates) if (on) next.add(date); else next.delete(date);
    onSelect(next);
  };
  const hours = workedHours(start, end, profile), idle = disabled || !selected.size;
  return <div className="staff-bulk-bar" role="group" aria-label="여러 날 한 번에 입력">
    <div className="staff-bulk-row"><strong>날짜 고르기</strong>{groups.map(({ label, dates }) => {
      const all = dates.length > 0 && dates.every(row => selected.has(row.date));
      return <button type="button" className="staff-bulk-chip" key={label} aria-label={label.length === 1 ? `${label}요일 선택` : `${label} 선택`} aria-pressed={all} disabled={disabled || !dates.length} onClick={() => toggle(dates.map(row => row.date), !all)}>{label}</button>;
    })}{selected.size > 0 && <button type="button" className="staff-bulk-chip" disabled={disabled} onClick={() => onSelect(new Set())}>선택 해제</button>}</div>
    <div className="staff-bulk-row"><strong aria-live="polite">{selected.size}일 선택</strong>
      <StaffClockInput label="일괄 출근" value={start} disabled={disabled} onCommit={setStart}/><span aria-hidden="true">~</span><StaffClockInput label="일괄 퇴근" value={end} after={start} disabled={disabled} onCommit={setEnd}/>
      <button type="button" className="primary-button" disabled={idle || !hours} onClick={() => onApply(() => ({ kind: 'work', start, end, hours }))}>출근 {hours}시간으로 입력</button>
      <button type="button" className="secondary-button" disabled={idle} onClick={() => onApply(row => attendanceKindPatch(row, 'off', profile))}>휴무로</button>
      <button type="button" className="secondary-button" disabled={idle} onClick={() => onApply(row => ({ ...attendanceKindPatch(row, 'leave', profile), leaveDays: 1 }))}>연차로</button>
      <button type="button" className="secondary-button staff-bulk-save" disabled={disabled || !dirty} onClick={onSave}>{dirty ? '변경 내용 저장' : '저장됨'}</button></div>
  </div>;
}
