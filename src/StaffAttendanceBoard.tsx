import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { CalendarBoard } from './design/CalendarBoard';
import { PanelLayout, SidePanel } from './design/SidePanel';
import { StatusChip } from './design/StatusChip';
import { EmptyForm } from './design/EmptyForm';
import { GuideSlide } from './design/GuideSlide';
import type { StatusTone } from './design/status';
import { applyPresetToDates, dayEvidence, fitToVisits, journalLine, monthSummary, type Preset } from '../shared/attendance-board.mjs';
import { visitTagIssues } from '../shared/staff-records.mjs';
import { recurrenceToday } from '../shared/work-recurrence.mjs';
import StaffClockInput from './StaffClockInput';
import type { StaffMonth, StaffProfile, StaffRow } from './lib/staff-records';
import './design/attendance-board.css';

type Props = {
  month: string; profile: StaffProfile; attendance: StaffMonth; journal: StaffMonth | null;
  editable: boolean; busy: boolean;
  onChangeAttendance(rows: StaffRow[]): void; onChangeJournal(rows: StaffRow[]): void;
  onSave(): void; onConfirm(): void; onReopen(reason: string): void; onSubmit(at: string | null): void; onPrint(): void; onPreview(): void;
  /** 직함별 근태 보기에서 다른 직함의 날짜는 비워 둔다. */
  visibleDate?: (date: string) => boolean;
  userId: string; onOpenManual?: () => void;
};

const presets: [string, Exclude<Preset, { custom: unknown }>][] = [['종일 근무', 'full'], ['오전 반차', 'amHalf'], ['오후 반차', 'pmHalf'], ['연차', 'leave'], ['휴무', 'off']];

export function skippedLine(skipped: { reason: 'future' | 'plannedLeave' }[]) {
  if (!skipped.length) return '';
  const future = skipped.filter(s => s.reason === 'future').length, leave = skipped.length - future;
  const parts = [future ? `미래 ${future}` : '', leave ? `연차 계획 ${leave}` : ''].filter(Boolean).join(', ');
  return `${skipped.length}일은 건너뛰었습니다(${parts}).`;
}

function dayCell(row: StaffRow, issues: number, profile: Pick<StaffProfile, 'startTime'>): { text?: string; tone?: StatusTone } {
  const half = row.kind === 'leave' && row.leaveDays === 0.5 && row.start && row.end;
  const text = half ? `${row.start > profile.startTime ? '오전' : '오후'} 반차 ${row.start}–${row.end.slice(0, 2)}` : row.kind === 'work' ? `${row.start.slice(0, 2)}–${row.end.slice(0, 2)}` : row.kind === 'leave' ? '연차' : row.kind === 'off' ? '휴무' : row.kind === 'pending' ? '미입력' : row.kind === 'absent' ? '결근' : '기타';
  const tone: StatusTone | undefined = issues ? 'warn' : row.kind === 'absent' ? 'late' : row.kind === 'pending' ? 'todo' : undefined;
  return { text, tone };
}

const weekdayNames = ['일', '월', '화', '수', '목', '금', '토'];
const weekdayOf = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();

const dateTitle = (date: string) => { const [, m, d] = date.split('-').map(Number); return `${m}월 ${d}일 (${['일', '월', '화', '수', '목', '금', '토'][new Date(date + 'T12:00:00Z').getUTCDay()]})`; };

export default function StaffAttendanceBoard({ month, profile, attendance, journal, editable, busy, onChangeAttendance, onChangeJournal, onSave, onConfirm, onReopen, onSubmit, onPrint, onPreview, visibleDate, userId, onOpenManual }: Props) {
  const doc = attendance.document, rows = doc.payload.rows, visits = attendance.visits ?? [];
  const today = recurrenceToday();
  const initial = () => [rows.find(r => r.date === today)?.date ?? rows[0]?.date].filter(Boolean) as string[];
  const [selected, setSelected] = useState<string[]>(initial);
  // On a phone the panel is a modal sheet: open it only when a date is tapped.
  const [open, setOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia?.('(max-width: 767px)').matches);
  // On a phone the sheet opens when the pointer gesture ends, so its scrim does not cover the calendar mid-drag.
  // While a gesture runs the panel keeps showing the previous selection, so its height (and the page scroll) cannot change under the pointer.
  const gesture = useRef(false);
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const [rangeMode, setRangeMode] = useState(false); // 터치용: 다음 탭이 범위를 늘린다
  const rangeBase = useRef<string | null>(null), rangeRef = useRef(false), spanRef = useRef<(a: string, b: string) => string[]>(() => []);
  const picked = useRef(false); // a day was selected during this gesture
  useEffect(() => {
    const finish = (e: Event) => {
      if (!gesture.current) return;
      gesture.current = false; setFrozen(null);
      if (e.type === 'pointerup' && picked.current) {
        setOpen(true);
        // 범위 모드: 끌기가 아닌 탭(한 칸)만 범위로 늘린다.
        if (rangeRef.current && rangeBase.current) { const base = rangeBase.current; setRangeMode(false); setSelected(cur => cur.length === 1 && cur[0] !== base ? spanRef.current(base, cur[0]) : cur); }
      }
      picked.current = false;
    };
    window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish);
    return () => { window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish); };
  }, []);
  const [skipped, setSkipped] = useState(''), [message, setMessage] = useState('');
  const [custom, setCustom] = useState({ start: profile.startTime, end: profile.endTime });
  const [reason, setReason] = useState('');
  // A new selection starts with empty notes and the profile's times, not the last day's leftovers.
  useEffect(() => { setReason(''); setCustom({ start: profile.startTime, end: profile.endTime }); }, [selected.join(','), profile.startTime, profile.endTime]);
  useEffect(() => { setSelected(initial()); setSkipped(''); setMessage(''); gesture.current = false; picked.current = false; setFrozen(null); setRangeMode(false); }, [month]);

  const spanDates = (a: string, b: string) => { const [lo, hi] = [a, b].sort(); return rows.map(r => r.date).filter(d => d >= lo && d <= hi); };
  rangeRef.current = rangeMode; spanRef.current = spanDates;
  const summary = monthSummary(rows, visits);
  const summaryText = [summary.workHours && `근무 ${summary.workHours}h`, summary.workDays && `출근 ${summary.workDays}일`, summary.leaveDays && `연차 ${summary.leaveDays}일`, summary.offDays && `휴무 ${summary.offDays}일`, summary.issues && `⚠ 확인 필요 ${summary.issues}일`, summary.pending && `미입력 ${summary.pending}일`].filter(Boolean).join(' · ');
  const confirmed = doc.status === 'confirmed', journalConfirmed = journal?.document.status === 'confirmed';
  const disabled = busy || !editable;

  function apply(preset: Preset) {
    setMessage('');
    try {
      const result = applyPresetToDates(rows, selected, preset, { profile, today, leaveDates: attendance.leaveDates ?? [] });
      setSkipped(skippedLine(result.skipped));
      onChangeAttendance(result.rows);
    } catch (error) { setMessage(error instanceof Error && error.message === '시작 시각이 종료 시각보다 빨라야 합니다.' ? '출근 시각이 퇴근 시각보다 빨라야 합니다.' : error instanceof Error ? error.message : '적용하지 못했습니다.'); }
  }
  // 요일·평일·미입력 묶음으로 여러 날을 한 번에 고른다(다시 누르면 그 묶음만 뺀다).
  const shownRows = rows.filter(r => !visibleDate || visibleDate(r.date));
  const dateGroups = [
    { label: '평일 전체', dates: shownRows.filter(r => ![0, 6].includes(weekdayOf(r.date))).map(r => r.date) },
    ...[1, 2, 3, 4, 5, 6, 0].map(day => ({ label: weekdayNames[day], dates: shownRows.filter(r => weekdayOf(r.date) === day).map(r => r.date) })),
    { label: '확인 필요', dates: shownRows.filter(r => r.kind === 'pending').map(r => r.date) },
  ];
  function pickGroup(dates: string[], on: boolean) {
    const next = on ? [...new Set([...selected, ...dates])].sort() : selected.filter(d => !dates.includes(d));
    setSelected(next); setSkipped(''); setMessage(''); if (next.length) setOpen(true);
  }
  const replace = (next: StaffRow) => onChangeAttendance(rows.map(r => r.date === next.date ? next : r));

  const shown = frozen ?? selected;
  const date = shown.length === 1 ? shown[0] : null;
  const row = date ? rows.find(r => r.date === date) : undefined;
  const issues = row ? visitTagIssues(row, visits) : [];
  const evidence = date ? dayEvidence(date, { visits, executions: attendance.executions }) : null;
  const fitted = row ? fitToVisits(row, visits, profile) : null;
  const journalRow = date ? journal?.document.payload.rows.find(r => r.date === date) : undefined;
  const journalReadOnly = busy || !journal || journalConfirmed;
  const updateJournal = (patch: Partial<StaffRow>) => { if (journal && journalRow) onChangeJournal(journal.document.payload.rows.map(r => r.date === journalRow.date ? { ...r, ...patch, reviewed: false } : r)); };

  const panel = <SidePanel open={open && shown.length > 0} title={date ? dateTitle(date) : `${shown.length}일 선택`} onClose={() => setOpen(false)}>
    <div className="attendance-board-panel">
      {skipped && <p className="attendance-board-skipped" role="status">{skipped}</p>}
      {message && <p className="attendance-board-error" role="alert">{message}</p>}
      <section aria-label="근무 형태">
        <div className="attendance-board-presets">
          {presets.map(([label, preset]) => <button type="button" key={label} className="secondary-button" disabled={disabled} onClick={() => apply(preset)}>{label}</button>)}
          <button type="button" className="secondary-button" disabled={disabled} onClick={() => apply({ custom })}>직접 입력</button>
        </div>
        <EmptyForm fields={[{ label: '출근', value: row?.kind === 'work' ? row.start : '' }, { label: '퇴근', value: row?.kind === 'work' ? row.end : '' }]} />
        <div className="attendance-board-custom">
          {/* 시각은 900·1830처럼 숫자만 써도 된다(Enter·칸 이동 시 반영). */}
          <label>출근<StaffClockInput label="직접 입력 출근" value={custom.start} disabled={disabled} onCommit={start => setCustom(c => ({ ...c, start }))} /></label>
          <label>퇴근<StaffClockInput label="직접 입력 퇴근" value={custom.end} after={custom.start} disabled={disabled} onCommit={end => setCustom(c => ({ ...c, end }))} /></label>
        </div>
      </section>
      {row && (issues.length > 0 || evidence?.openTag) && <section className="attendance-board-issues" aria-label="확인 필요">
        <h3>⚠ 확인 필요</h3>
        <ul>{issues.map(text => <li key={text}>{text}</li>)}</ul>
        <div className="attendance-board-actions">
          <button type="button" className="secondary-button" disabled={disabled || !fitted} onClick={() => fitted && replace(fitted)}>시간을 RFID에 맞추기</button>
          {evidence?.openTag && <StatusChip tone="warn" label="종료 미전송" />}
        </div>
        <label>사유<input value={reason} maxLength={200} disabled={disabled} onChange={e => setReason(e.target.value)} /></label>
        <button type="button" className="secondary-button" disabled={disabled || !reason.trim()} onClick={() => { replace({ ...row, reviewed: false, note: row.note ? `${row.note} / ${reason.trim()}` : reason.trim() }); setReason(''); }}>그대로 두고 사유 남기기</button>
      </section>}
      {evidence && <section aria-label="이날의 근거">
        <h3>이날의 근거</h3>
        {!evidence.visits.length && !evidence.executions.length ? <p className="attendance-board-empty">근거 없음</p> : <ul className="attendance-board-evidence">
          {evidence.visits.map((v, i) => <li key={'v' + i}>{v.recipient} · {v.start}–{v.end || '종료 미전송'}</li>)}
          {evidence.executions.map(e => <li key={e.id}>{e.fromMemo && <span className="attendance-board-memo">포스트잇</span>}{e.content}</li>)}
        </ul>}
      </section>}
      {date && <section aria-label="업무 내용">
        <h3>업무 내용(업무일지)</h3>
        {!journal ? <p className="attendance-board-empty">업무일지를 불러오지 못했습니다.</p> : !journalRow ? <p className="attendance-board-empty">업무일지에 이 날짜가 없습니다.</p> : <>
          {journalConfirmed && <p className="attendance-board-empty">확정된 업무일지입니다. 읽기만 할 수 있습니다.</p>}
          <label>오전<textarea aria-label="오전 업무 내용" maxLength={5000} readOnly={journalReadOnly} value={journalRow.morning} onChange={e => updateJournal({ morning: e.target.value })} /></label>
          <label>오후<textarea aria-label="오후 업무 내용" maxLength={5000} readOnly={journalReadOnly} value={journalRow.afternoon} onChange={e => updateJournal({ afternoon: e.target.value })} /></label>
          {!journalRow.morning && !journalRow.afternoon && evidence && <button type="button" className="secondary-button" disabled={journalReadOnly} onClick={() => updateJournal(journalLine(date, evidence))}>근거로 채우기</button>}
        </>}
      </section>}
    </div>
  </SidePanel>;

  return <div className="attendance-board">
    <GuideSlide view="records" userId={userId} onOpenManual={onOpenManual} />
    <p className="attendance-board-summary" role="status">{summaryText || '이달 기록이 없습니다.'}</p>
    <div className="attendance-board-steps">
      <StatusChip tone={confirmed ? 'done' : 'todo'} label="출근부 확정" />
      <StatusChip tone={journalConfirmed ? 'done' : 'todo'} label="업무일지 확정" />
      <button type="button" className="secondary-button" disabled={busy} onClick={onPrint}><Printer size={15} />{confirmed ? '인쇄' : '가안 인쇄'}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={onPreview}>서식 미리보기</button>
      <label className="attendance-board-submit"><input type="checkbox" checked={Boolean(doc.payload.submittedAt)} disabled={busy || !confirmed} onChange={e => onSubmit(e.target.checked ? new Date().toISOString() : null)} />롱텀 제출</label>
    </div>
    <div className="staff-bulk-row" role="group" aria-label="여러 날 한 번에 고르기"><strong>날짜 고르기</strong>{dateGroups.map(({ label, dates }) => {
      const all = dates.length > 0 && dates.every(d => selected.includes(d));
      return <button type="button" className="staff-bulk-chip" key={label} aria-label={label.length === 1 ? `${label}요일 선택` : `${label} 선택`} aria-pressed={all} disabled={busy || !dates.length} onClick={() => pickGroup(dates, !all)}>{label}</button>;
    })}{selected.length > 0 && <button type="button" className="staff-bulk-chip" disabled={busy} onClick={() => setSelected([])}>선택 해제</button>}<span aria-live="polite">{selected.length}일 선택</span></div>
    <button type="button" className="secondary-button" aria-pressed={rangeMode} onClick={() => setRangeMode(on => !on)}>범위로 고르기</button>
    <PanelLayout panel={panel}>
      <div onPointerDownCapture={e => { if (e.isPrimary && e.button === 0) { gesture.current = true; picked.current = false; rangeBase.current = selected[0] ?? null; setFrozen(selected); } }}>
      <CalendarBoard month={month} selected={selected} onSelect={dates => {
        if (rangeMode && !gesture.current && dates.length === 1 && selected.length) { setRangeMode(false); dates = spanDates(selected[0], dates[0]); }
        setSelected(dates); if (gesture.current) picked.current = true; else setOpen(true); setSkipped(''); setMessage(''); }} day={d => { const r = visibleDate && !visibleDate(d) ? undefined : rows.find(x => x.date === d); return r ? dayCell(r, visitTagIssues(r, visits).length, profile) : null; }} />
      </div>
    </PanelLayout>
    <div className="attendance-board-bar">
      <button type="button" className="secondary-button" disabled={busy} onClick={onSave}>저장</button>
      {editable ? <>
        <button type="button" className="primary-button" disabled={busy} onClick={onConfirm}>이달 확정</button>
      </> : <button type="button" className="secondary-button" disabled={busy} onClick={() => { const text = window.prompt('확정 문서를 다시 수정하는 사유를 입력해 주세요.'); if (text?.trim()) onReopen(text); }}>수정 사유 남기고 다시 열기</button>}
    </div>
  </div>;
}
