import { useState } from 'react';
import type { LedgerLine } from '../shared/payroll-rules.mjs';
import { StatusChip } from './design/StatusChip';
import { addPayrollCorrection, advancePayrollCorrection, correctionBase, correctionOrder, isAdjustCorrection, type PayrollImportedCorrection, type PayrollMonthV2 } from './lib/payroll';
import './design/payroll-corrections.css';

const won = (value: number) => (Number(value) || 0).toLocaleString('ko-KR') + '원';

/** 확정 후 정정: 확정 스냅샷은 그대로 두고 정정 기록만 덧붙인다. */
export default function PayrollCorrections({ month, data, lines, busy, onSaved, onError }: {
  month: string; data: PayrollMonthV2; lines: LedgerLine[]; busy: boolean; onSaved: (next: PayrollMonthV2) => void; onError: (message: string) => void;
}) {
  const sorted = [...lines].sort((a, b) => a.workerName.localeCompare(b.workerName, 'ko'));
  const [workerKey, setWorkerKey] = useState('');
  const [original, setOriginal] = useState('');
  const [corrected, setCorrected] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [saving, setSaving] = useState(false);
  const adjust = data.corrections.filter(isAdjustCorrection);
  const imported = data.corrections.filter((item): item is PayrollImportedCorrection => !isAdjustCorrection(item));
  const today = new Date().toLocaleDateString('sv-SE');
  const [dates, setDates] = useState<Record<string, string>>({});
  const disabled = busy || saving;

  function pick(key: string) {
    setWorkerKey(key);
    const line = lines.find(item => item.workerKey === key);
    setOriginal(line ? String(correctionBase(data.corrections, key, line.net)) : '');
  }
  async function run(job: () => Promise<PayrollMonthV2>) {
    setSaving(true);
    try { onSaved(await job()); return true; }
    catch (cause) { onError(cause instanceof Error ? cause.message : '정정을 저장하지 못했습니다.'); return false; }
    finally { setSaving(false); }
  }
  async function submit() {
    const ok = await run(() => addPayrollCorrection(month, data.version, { workerKey, original: Number(original), corrected: Number(corrected), reason: reason.trim(), evidence: evidence.trim() }));
    if (ok) { setWorkerKey(''); setOriginal(''); setCorrected(''); setReason(''); setEvidence(''); }
  }
  const ready = workerKey && original !== '' && corrected !== '' && Number(original) !== Number(corrected) && reason.trim();

  return <section className="payroll-corrections" aria-labelledby="payroll-corrections-title">
    <h3 id="payroll-corrections-title" className="payroll-corrections-heading">급여 정정 {adjust.length + imported.length}건</h3>
    <form className="payroll-corrections-form" onSubmit={event => { event.preventDefault(); if (ready) void submit(); }}>
      <label>직원<select value={workerKey} disabled={disabled} onChange={event => pick(event.target.value)}>
        <option value="">선택</option>{sorted.map(line => <option key={line.workerKey} value={line.workerKey}>{line.workerName}</option>)}</select></label>
      <label>원래 금액<input inputMode="numeric" value={original} readOnly disabled={disabled} /></label>
      <label>정정 금액<input inputMode="numeric" value={corrected} disabled={disabled} onChange={event => setCorrected(event.target.value.replace(/[^\d]/g, ''))} /></label>
      <label>사유<input value={reason} maxLength={500} disabled={disabled} onChange={event => setReason(event.target.value)} /></label>
      <label>근거 메모<input value={evidence} maxLength={1000} disabled={disabled} onChange={event => setEvidence(event.target.value)} /></label>
      <button type="submit" className="primary-button" disabled={disabled || !ready}>정정 추가</button>
    </form>
    {!!(adjust.length + imported.length) && <ul>
      {adjust.map(item => <li key={item.id} data-correction>
        <span className="payroll-corrections-text"><strong>{item.workerName} {correctionOrder(data.corrections, item.id)}차</strong>
          {' '}{won(item.original)} → {won(item.corrected)} · {item.direction === 'pay' ? '추가 지급' : '반환'} {won(item.diff)}
          <small>{item.reason}{item.evidence ? ` · ${item.evidence}` : ''}{item.transferDate ? ` · ${item.transferDate}` : ''}</small></span>
        {item.status === 'requested' && <><StatusChip tone="warn" label="처리 전" />
          <label className="payroll-corrections-date">{item.direction === 'pay' ? '이체일' : '반환일'}<input type="date" value={dates[item.id] ?? today} disabled={disabled}
            onChange={event => setDates(old => ({ ...old, [item.id]: event.target.value }))} /></label>
          <button type="button" className="secondary-button" disabled={disabled || !(dates[item.id] ?? today)} onClick={() => void run(() => advancePayrollCorrection(month, data.version, item.id, 'done', dates[item.id] ?? today))}>
            {item.direction === 'pay' ? '이체 완료' : '반환 완료'}</button></>}
        {item.status === 'done' && <><StatusChip tone="todo" label={item.direction === 'pay' ? '이체 완료' : '반환 완료'} />
          <button type="button" className="secondary-button" disabled={disabled} onClick={() => void run(() => advancePayrollCorrection(month, data.version, item.id, 'checked'))}>확인</button></>}
        {item.status === 'checked' && <StatusChip tone="done" label="확인" />}
      </li>)}
      {imported.map((item, index) => <li key={'imported-' + index} data-correction>
        <span className="payroll-corrections-text"><strong>{item.workerName} 착오분</strong>
          {' '}{won(item.before.net)} → {won(item.after.net)}{item.paid != null ? ` · 정산 ${won(item.paid)}` : ''}</span>
        <StatusChip tone="done" label="가져옴" />
      </li>)}
    </ul>}
  </section>;
}
