import { useEffect, useState } from 'react';
import { reasons, type ReviewCase } from '../shared/calendar-exceptions.mjs';
import { visitResult } from '../shared/rfid-compare-view.mjs';
import './design/rfid-compare.css';

type Decision = { reason: string; note: string; done: boolean };
const MANUAL_BLOCKED = ['수급자 확인', '연결 확인', '예정', '진행 중'];
const shortDay = (iso: string) => { const d = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${d.slice(5, 7)}/${d.slice(8, 10)}`; };

// 그날 패널·목록 펼침의 조치 세 가지와 기록.
export default function RfidDayActions({ entry, disabled, onManual, onSave, onDirty }: {
  entry: ReviewCase;
  disabled: boolean;
  onManual: (entry: ReviewCase) => void;
  onSave: (d: Decision) => Promise<void>;
  onDirty?: (dirty: boolean) => void;
}) {
  const [reason, setReason] = useState(''), [note, setNote] = useState('');
  const dirty = !!reason || !!note.trim();
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const r = visitResult(entry);
  const actionable = r.kind === 'edit' || r.kind === 'miss';
  const save = (d: Decision) => { void onSave(d).then(() => { setReason(''); setNote(''); }, () => {}); };
  const invalid = disabled || !reason || (reason === '기타' && !note.trim());
  return <div className="rfid-cmp-actions">
    {r.kind === 'ok' && <p className="rfid-cmp-quiet">정상 전송</p>}
    {actionable && <div className="rfid-cmp-acts">
      <div className="rfid-cmp-actrow">
        {!entry.orphan && !entry.item.flags.some(f => MANUAL_BLOCKED.includes(f)) &&
          <button type="button" disabled={disabled} onClick={() => onManual(entry)}>수기 기록지</button>}
        <button type="button" disabled={disabled} onClick={() => save({ reason: '전산 정정', note: '', done: true })}>롱텀에서 수정함</button>
      </div>
      <div className="rfid-cmp-actrow">
        <select aria-label="사유" value={reason} disabled={disabled} onChange={e => setReason(e.target.value)}>
          <option value="">사유 선택</option>
          {reasons.map(v => <option key={v}>{v}</option>)}
        </select>
        <input aria-label="메모" placeholder={reason === '기타' ? '메모 (필수)' : '메모'} value={note} maxLength={500} disabled={disabled} onChange={e => setNote(e.target.value)}/>
      </div>
      <div className="rfid-cmp-actrow">
        <button type="button" className="rfid-cmp-primary" disabled={invalid} onClick={() => save({ reason, note, done: true })}>사유 남기기</button>
        <button type="button" disabled={invalid} onClick={() => save({ reason, note, done: false })}>처리 중으로 저장</button>
      </div>
    </div>}
    {!!entry.history.length && <ul className="rfid-cmp-log">
      {entry.history.map(event => <li key={event.seq}>{[`${shortDay(event.at)} ${event.actor}`, event.reason === '전산 정정' ? '롱텀에서 수정함' : event.reason, event.note].filter(Boolean).join(' · ')}</li>)}
    </ul>}
  </div>;
}
