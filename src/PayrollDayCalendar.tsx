import { useEffect, useMemo, useState } from 'react';
import { GridBoard, type GridCell } from './design/GridBoard';
import { PanelLayout, SidePanel } from './design/SidePanel';
import { StatusChip } from './design/StatusChip';
import { MaterialLine } from './design/MaterialLine';
import './design/payroll-days.css';
import { requestJson } from './storage';
import { proposeHours, type HourEvidence } from './lib/payroll-rfid';
import { adjustTone, dayEvidence, type DayAdjust, type DayBase, type DayEvidenceMap } from '../shared/payroll-days.mjs';
import type { HourRow } from '../shared/payroll-rules.mjs';
import type { EmploymentContract, Recipient } from './types';

type Props = {
  month: string; rows: HourRow[]; contracts: EmploymentContract[]; recipients: Recipient[]; locked: boolean;
  dayAdjust: DayAdjust; dayBase: DayBase; onDayAdjust: (next: DayAdjust, base: DayBase) => void; onChange: (rows: HourRow[]) => void;
};
const hoursText = (value: number) => `${Math.round(value * 100) / 100}시간`;
const daysOf = (month: string) => {
  const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};

/** 요양보호사 × 날짜 칸. 전송(RFID) 시간을 바탕으로 하루 지급 시간을 사유와 함께 조정한다. */
export default function PayrollDayCalendar({ month, rows, contracts, recipients, locked, dayAdjust, dayBase, onDayAdjust, onChange }: Props) {
  const [source, setSource] = useState<HourEvidence>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ rowId: string; colId: string } | null>(null);
  useEffect(() => {
    let ignore = false;
    setSource(undefined); setError('');
    requestJson<HourEvidence>('/api/work/payroll-audit?month=' + month + '&hours=1', { cache: 'reload' })
      .then(value => { if (!ignore) setSource(value); })
      .catch(cause => { if (!ignore) setError(cause instanceof Error ? cause.message : 'RFID 자료 조회 실패'); });
    return () => { ignore = true; };
  }, [month]);

  // 전송 근거는 RFID 초안(proposeHours)과 같은 방식으로 행에 붙인다. 초안이 쓸 수 있는 행(확인 필요 아님)만 기본 시간이 된다.
  const { evidence, base } = useMemo(() => {
    const evidence: DayEvidenceMap = {}, base: Record<string, Record<string, number>> = {};
    for (const proposal of source ? proposeHours(month, source, rows, contracts, recipients) : []) {
      if (!proposal.row) continue;
      const id = proposal.row.id;
      for (const item of proposal.items) {
        ((evidence[id] ??= {})[item.date] ??= []).push({ minutes: item.minutes, flag: item.flag, service: item.service });
        if (!proposal.reason) base[id] = { ...base[id], [item.date]: (base[id]?.[item.date] ?? 0) + (item.minutes ?? 0) / 60 };
      }
    }
    return { evidence, base };
  }, [month, source, rows, contracts, recipients]);

  const hourly = rows.filter(row => !row.fixed);
  const label = (row: HourRow) => `${row.workerName || '근로자 미확인'} · ${row.recipientName || '수급자 미선택'}`;
  const dates = daysOf(month);
  const transferHours = (rowId: string, date: string) => dayEvidence(evidence, rowId, date).transferMinutes / 60;
  const cell = (rowId: string, date: string): GridCell | null => {
    const paid = dayAdjust[rowId]?.[date]?.hours ?? null, transfer = transferHours(rowId, date);
    const tone = adjustTone(transfer, paid);
    if (!tone) return null;
    return { tone, text: hoursText(paid ?? transfer), title: paid == null ? '전송 시간' : `전송 ${hoursText(transfer)} · 지급 ${hoursText(paid)}` };
  };

  // 월 시간은 바뀐 날만 더하고 뺀다: 새 값 - (옛 조정값, 없으면 그날 전송 시간). 다른 날의 시간은 그대로다.
  const half = (value: number) => Math.round(value * 100) / 100;
  function commit(row: HourRow, date: string, entry: { hours: number; reason: string } | null) {
    const days = dayAdjust[row.id] ?? {};
    const baseTotal = Object.values(base[row.id] ?? {}).reduce((sum, value) => sum + value, 0);
    const current = row.hours ?? half(baseTotal);
    const before = days[date]?.hours ?? base[row.id]?.[date] ?? 0;
    const { [date]: _old, ...rest } = days;
    const nextDays = entry ? { ...rest, [date]: entry } : rest;
    const { [row.id]: _row, ...others } = dayAdjust;
    const { [row.id]: savedBase, ...otherBase } = dayBase;
    const hadAny = Object.keys(days).length > 0, hasAny = Object.keys(nextDays).length > 0;
    onDayAdjust(hasAny ? { ...others, [row.id]: nextDays } : others, hasAny ? { ...otherBase, [row.id]: hadAny ? savedBase ?? null : row.hours } : otherBase);
    const hours = hasAny ? half(current - before + (entry?.hours ?? base[row.id]?.[date] ?? 0)) : (hadAny ? savedBase ?? null : row.hours);
    onChange(rows.map(item => item.id === row.id ? { ...item, hours } : item));
  }

  const row = hourly.find(item => item.id === selected?.rowId);
  const ready = Boolean(source);
  const panel = <SidePanel open={Boolean(selected && row)} title={row && selected ? `${label(row)} · ${selected.colId.slice(8)}일` : '날짜'} onClose={() => setSelected(null)}>
    {row && selected && <DayPanel key={row.id + selected.colId} locked={locked} ready={ready} failed={Boolean(error)}
      entry={dayAdjust[row.id]?.[selected.colId]} evidence={dayEvidence(evidence, row.id, selected.colId)} monthTotal={row.hours}
      onSave={(hours, reason) => { commit(row, selected.colId, { hours, reason }); setSelected(null); }}
      onClear={() => { commit(row, selected.colId, null); setSelected(null); }} />}
  </SidePanel>;

  return <section className="payroll-days" aria-label={`${month} 날짜별 근로시간`}>
    {error && <p role="alert">{error}</p>}
    {!source && !error && <p role="status">RFID 전송 자료를 불러오는 중입니다.</p>}
    {source && !source.rfidVersion && <MaterialLine missing="RFID 전송 자료" enables="날짜별 전송 시간 비교" />}
    {!hourly.length ? <MaterialLine missing="시급 근무 행" enables="날짜별 근로시간" /> :
      <PanelLayout panel={panel}>
        <GridBoard rows={hourly.map(item => ({ id: item.id, label: label(item) }))}
          columns={dates.map(date => ({ id: date, label: `${Number(date.slice(8))}일` }))}
          cell={cell} selected={selected} onCellClick={(rowId, colId) => setSelected({ rowId, colId })} />
      </PanelLayout>}
  </section>;
}

function DayPanel({ locked, ready, failed, entry, evidence, monthTotal, onSave, onClear }: {
  locked: boolean; ready: boolean; failed: boolean; entry?: { hours: number; reason: string };
  evidence: { transferMinutes: number; visits: { minutes: number | null; flag?: string; service?: string }[] };
  monthTotal: number | null; onSave: (hours: number, reason: string) => void; onClear: () => void;
}) {
  const transfer = evidence.transferMinutes / 60;
  const [hours, setHours] = useState(String(entry?.hours ?? transfer));
  const [reason, setReason] = useState(entry?.reason ?? '');
  const value = Number(hours);
  const valid = hours !== '' && Number.isFinite(value) && value >= 0 && value <= 24 && Number.isInteger(value * 2);
  const tone = adjustTone(transfer, valid ? value : null);
  return <div className="payroll-days-panel">
    <section aria-label="전송 시간">
      <h3>전송 시간</h3>
      <p>{hoursText(transfer)} ({evidence.transferMinutes}분)</p>
      {evidence.visits.length ? <ul>{evidence.visits.map((visit, i) =>
        <li key={i}>{visit.service ?? '방문'} · {visit.minutes == null ? '시간 미확인' : `${visit.minutes}분`}{visit.flag ? ` · ${visit.flag}` : ''}</li>)}</ul>
        : <MaterialLine missing="이 날의 전송 기록" enables="전송 시간 비교" />}
    </section>
    <label>지급 시간(시간)<input type="number" min={0} max={24} step={0.5} disabled={locked} value={hours} aria-label="지급 시간"
      onChange={event => setHours(event.target.value)} /></label>
    <label>사유<textarea maxLength={200} disabled={locked} value={reason} aria-label="사유" onChange={event => setReason(event.target.value)} /></label>
    {!ready && <StatusChip tone={failed ? 'warn' : 'pending'} label={failed ? '전송내역 불러오지 못함' : '전송내역 불러오는 중'} />}
    {valid && tone && <StatusChip tone={tone} label={tone === 'warn' ? '전송과 다름' : '전송과 같음'} />}
    <p>월 합계 {monthTotal == null ? '미입력' : hoursText(monthTotal)}</p>
    <div className="payroll-days-actions">
      <button type="button" className="primary-button" disabled={locked || !ready || !valid || !reason.trim()} onClick={() => onSave(value, reason.trim())}>저장</button>
      {entry && <button type="button" className="secondary-button" disabled={locked || !ready} onClick={onClear}>조정 지우기</button>}
    </div>
  </div>;
}
