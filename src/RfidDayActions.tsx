import { useEffect, useState } from 'react';
import { missFixReasonOrder, noteReasons, plainReasons, reasons, reasonText, TAG_ERROR, type ReviewCase } from '../shared/calendar-exceptions.mjs';
import { visitResult } from '../shared/rfid-compare-view.mjs';
import { isShort } from '../shared/claim-colors.mjs';
import { CLAIM_FLAGS } from '../shared/calendar-comparison.mjs';
import { claimBox, isExcluded, md } from './lib/rfid-claim-view';
import './design/rfid-compare.css';

export type ClaimInput = { kind: '태그미전송' | '시작미전송'; start: string; end: string; workerId: string };
export type Decision = { reason: string; note: string; done: boolean; claim?: ClaimInput; sameDay?: true; errorDate?: string; excluded?: true; fix?: Span };
export type Worker = { id: string; name: string };
type Span = { start: string; end: string };
const LONGTERM_FIX = '전산 정정';
// 미전송 방문을 청구 입력 없이 닫는 사유. 청구하지 않는 방문이라 시간·요양보호사를 받지 않는다.
const NO_CLAIM_REASONS = ['서비스 취소', '입원·일시중지'];
const MANUAL_BLOCKED = ['수급자 확인', '연결 확인', '예정', '진행 중'];
const shortDay = (iso: string) => { const d = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${d.slice(5, 7)}/${d.slice(8, 10)}`; };
const hm = (stamp?: string | null) => stamp ? stamp.slice(11, 16) : '';
const minutesOf = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00Z`) / 60000;
// "계획 60분 → 실제 90분." 총시간이 없으면 시작·종료로 잰다.
function overText(item: ReviewCase['item']) {
  const plan = item.plan as { date: string; start: string; end: string } | null;
  const actual = item.actual as { start: string; end: string | null; minutes: number | null } | null;
  if (!plan || !actual) return '';
  const real = actual.minutes ?? (actual.end ? (Date.parse(actual.end.replace(' ', 'T') + 'Z') - Date.parse(actual.start.replace(' ', 'T') + 'Z')) / 60000 : null);
  return real === null ? '' : `계획 ${minutesOf(plan.date, plan.end) - minutesOf(plan.date, plan.start)}분 → 실제 ${Math.round(real)}분.`;
}

function ReasonFields({ reason, note, disabled, onReason, onNote, options = reasons, errorDate = '', onErrorDate }: { reason: string; note: string; disabled: boolean; onReason: (v: string) => void; onNote: (v: string) => void; options?: readonly string[]; errorDate?: string; onErrorDate?: (v: string) => void }) {
  return <>
    <div className="rfid-cmp-row2">
      <label className="rfid-cmp-f">사유<select aria-label="사유" value={reason} disabled={disabled} onChange={e => onReason(e.target.value)}>
        <option value="">사유 선택</option>
        {options.map(v => <option key={v}>{v}</option>)}
      </select></label>
      <label className="rfid-cmp-f">메모<input aria-label="메모" placeholder={reason === '기타' ? '메모 (필수)' : '메모'} value={note} maxLength={500} disabled={disabled} onChange={e => onNote(e.target.value)}/></label>
    </div>
    {/* 태그 오류: 공시에 나온 오류 지정일을 함께 남긴다. */}
    {reason === TAG_ERROR && onErrorDate && <label className="rfid-cmp-f">오류 지정일 (공시 날짜, 필수)<input aria-label="오류 지정일" type="date" value={errorDate} disabled={disabled} onChange={e => onErrorDate(e.target.value)}/></label>}
  </>;
}

// 그날 패널·목록 펼침의 처리 영역과 기록.
// claimRules 달(2026-12~)은 항목마다 다른 처리(청구 입력·사유·자동 포함)를, 예전 달은 조치 세 가지를 보인다.
export default function RfidDayActions({ entry, disabled, onManual, onSave, onCancel, onDirty, claimRules = false, workers, outside, sameDayLead = true, onDirect }: {
  entry: ReviewCase;
  disabled: boolean;
  onManual: (entry: ReviewCase) => void;
  onSave: (d: Decision) => Promise<void>;
  /** 남긴 사유·청구 입력을 취소한다(취소 이벤트). */
  onCancel?: () => void;
  onDirty?: (dirty: boolean) => void;
  claimRules?: boolean;
  /** 근로자 명부(사용 중인 사람). 불러오는 중이면 undefined. */
  workers?: Worker[];
  /** 같은 날 계획 외 전송 시각. 시작미전송의 기본값이 된다. */
  outside?: Span;
  /** 1일 2회는 그날 첫 방문에만 입력 칸을 둔다. */
  sameDayLead?: boolean;
  onDirect?: (init: { date: string; start: string; end: string }) => void;
}) {
  const plan = entry.item.plan, actual = entry.item.actual;
  const [reason, setReason] = useState(''), [note, setNote] = useState(''), [errorDate, setErrorDate] = useState('');
  // 기본값: 계획 근처에 태그가 한 번만 찍혔으면 시작미전송(그 시각이 종료), 일정 없는 전송이면 그 전송 시각.
  const tagOnly = (entry.item as { tagOnly?: string }).tagOnly;
  const firstKind: ClaimInput['kind'] = tagOnly ? '시작미전송' : '태그미전송';
  const planSpan = plan ? { start: plan.start, end: tagOnly ?? plan.end } : actual ? { start: hm(actual.start), end: hm(actual.end) } : { start: '09:00', end: '12:00' };
  const [kind, setKind] = useState<ClaimInput['kind']>(firstKind);
  const [times, setTimes] = useState<Span>(planSpan);
  const [workerId, setWorkerId] = useState('');
  const [editing, setEditing] = useState(false);
  // 수기 수정(미만전송 등): 롱텀에서 고쳤지만 자료에 안 남은 시각.
  const short = claimRules && entry.item.flags.includes('시간 차이') && !!actual?.end && isShort(entry.item);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixTimes, setFixTimes] = useState<Span>({ start: plan?.start ?? '09:00', end: plan?.end ?? '12:00' });
  // 계획의 요양보호사가 명부에 있을 때만 미리 고른다. 없으면 직접 골라야 저장된다.
  const fallback = workers?.find(w => w.name === plan?.worker)?.id ?? '';
  // 사유·메모뿐 아니라 구분·시각·요양보호사를 바꿔도 저장 전 변경으로 본다.
  const dirty = fixOpen || !!reason || !!note.trim() || kind !== firstKind || times.start !== planSpan.start || times.end !== planSpan.end || (!!workerId && workerId !== fallback);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const r = visitResult(entry);
  const reset = () => { setFixOpen(false); setReason(''); setNote(''); setErrorDate(''); setEditing(false); setKind(firstKind); setTimes(planSpan); setWorkerId(''); };
  const save = (d: Decision) => { void onSave(d.reason === TAG_ERROR ? { ...d, errorDate } : d).then(reset, () => {}); };
  const invalid = disabled || (short && reason === LONGTERM_FIX && !fixOpen) || !reason || (reason === '기타' && !note.trim()) || (reason === TAG_ERROR && !errorDate);
  const log = !!entry.history.length && <ul className="rfid-cmp-log">
    {entry.history.map(event => <li key={event.seq}>{[`${shortDay(event.at)} ${event.actor}`, event.cancelled ? '사유 취소' : reasonText(event), event.fix && `수기 수정 ${event.fix.start}–${event.fix.end}`, event.note].filter(Boolean).join(' · ')}</li>)}
  </ul>;
  const lastEvent = entry.history.at(-1);
  // 지금 살아 있는 사유(또는 청구 입력)가 있을 때만 취소할 수 있다.
  const cancellable = !!onCancel && !!lastEvent && !lastEvent.cancelled && !!(lastEvent.reason || lastEvent.claim);
  const cancelBtn = cancellable && <button type="button" disabled={disabled} onClick={onCancel}>사유 취소</button>;
  const manual = !entry.orphan && !entry.item.flags.some(f => MANUAL_BLOCKED.includes(f)) &&
    <button type="button" disabled={disabled} onClick={() => onManual(entry)}>수기 기록지</button>;

  // 하나로 확정에서 뺀 전송: 할 일 없음. [사유 취소]로 되돌린다.
  if (claimRules && isExcluded(entry)) return <div className="rfid-cmp-actions">
    <p className="rfid-cmp-quiet">하나로 확정에서 뺀 전송입니다{lastEvent?.note ? ` · ${lastEvent.note}` : ''}. 청구·근무 근거에 넣지 않습니다.</p>
    {cancelBtn && <div className="rfid-cmp-actrow">{cancelBtn}</div>}
    {log}
  </div>;
  if (!claimRules || claimBox(entry) === 'edit') {
    const actionable = r.kind === 'edit' || r.kind === 'miss';
    return <div className="rfid-cmp-actions">
      {r.kind === 'ok' && <p className="rfid-cmp-quiet">정상 전송</p>}
      {short && plan && actual && <p className="rfid-cmp-note"><b>미만전송</b> · {overText(entry.item)} {lastEvent?.fix && !entry.open ? `수정 기록 ${lastEvent.fix.start}–${lastEvent.fix.end}` : '자동전송으로 표시돼도 롱텀에서 수정한 시각과 사유를 기록해 주세요.'}</p>}
      {actionable && <div className="rfid-cmp-acts">
        <div className="rfid-cmp-actrow">
          {manual}
          <button type="button" disabled={disabled} onClick={() => {
            if (!short) return save({ reason: LONGTERM_FIX, note: '', done: true });
            setFixOpen(true);
            setReason(reason || LONGTERM_FIX);
          }}>롱텀에서 수정함</button>
        </div>
        <div className="rfid-cmp-actrow">
          <select aria-label="사유" value={reason} disabled={disabled} onChange={e => setReason(e.target.value)}>
            <option value="">사유 선택</option>
            {plainReasons.map(v => <option key={v}>{v}</option>)}
          </select>
          <input aria-label="메모" placeholder={reason === '기타' ? '메모 (필수)' : '메모'} value={note} maxLength={500} disabled={disabled} onChange={e => setNote(e.target.value)}/>
        </div>
        {short && reason === LONGTERM_FIX && !fixOpen && <p>전산 정정은 고친 시작·종료 시각을 함께 입력해 주세요.</p>}
        {claimRules && actual && <div className="rfid-cmp-actrow">
          <button type="button" aria-pressed={fixOpen} disabled={disabled} onClick={() => setFixOpen(o => !o)}>수기로 시간 고치기</button>
        </div>}
        {claimRules && fixOpen && <div className="rfid-cmp-box" data-tone="fix">
          <p><b>수기 수정</b> · 롱텀에서 시간을 고쳤지만 전송자료에 남지 않을 때(미만전송 등) 고친 시각을 적고 사유와 함께 마감합니다.</p>
          <div className="rfid-cmp-row2">
            <label className="rfid-cmp-f">고친 시작<input aria-label="고친 시작" type="time" value={fixTimes.start} disabled={disabled} onChange={e => setFixTimes(t => ({ ...t, start: e.target.value }))}/></label>
            <label className="rfid-cmp-f">고친 종료<input aria-label="고친 종료" type="time" value={fixTimes.end} disabled={disabled} onChange={e => setFixTimes(t => ({ ...t, end: e.target.value }))}/></label>
          </div>
        </div>}
        <div className="rfid-cmp-actrow">
          <button type="button" className="rfid-cmp-primary" disabled={invalid || (fixOpen && !(fixTimes.start && fixTimes.end && fixTimes.start < fixTimes.end))} onClick={() => save(fixOpen ? { reason, note, done: true, fix: fixTimes } : { reason, note, done: true })}>{fixOpen ? '고친 시간과 사유 남기기' : '사유 남기기'}</button>
          {!fixOpen && <button type="button" disabled={invalid} onClick={() => save({ reason, note, done: false })}>처리 중으로 저장</button>}
        </div>
      </div>}
      {cancelBtn && <div className="rfid-cmp-actrow">{cancelBtn}</div>}
      {log}
    </div>;
  }

  const box = claimBox(entry);
  const claim = entry.history.at(-1)?.claim;
  const fixedNote = r.correctedAt && box !== 'auto' && <p className="rfid-cmp-quiet">전송수정({md(r.correctedAt)} 수정)도 이 사유로 함께 남습니다.</p>;
  const recorded = !entry.open && !editing;
  const fix = recorded && (box === 'claim' || box === 'twice' || box === 'end' || box === 'reason' || box === 'auto') && entry.history.length > 0 &&
    <div className="rfid-cmp-actrow"><button type="button" disabled={disabled} onClick={() => setEditing(true)}>사유 고치기</button>{cancelBtn}</div>;
  const claimLine = claim && <p className="rfid-cmp-claimline"><b>청구 입력</b> {claim.kind} · {claim.start}–{claim.end} · {claim.worker.name}</p>;

  // 정상 전송·중복 전송: 할 일은 없지만 동행 같은 참고 사유를 덧붙일 수 있다(청구 밑작업 사유 기록에 나온다).
  const noted = entry.history.at(-1)?.reason;
  const noteValid = !disabled && noteReasons.includes(reason) && (reason !== '기타' || !!note.trim());
  const noteBox = actual && (editing ? <div className="rfid-cmp-box" data-tone="reason">
    <p><b>참고 사유</b> · 청구 밑작업의 사유 기록에 함께 나옵니다.</p>
    <ReasonFields reason={reason} note={note} disabled={disabled} onReason={setReason} onNote={setNote} options={noteReasons}/>
    <div className="rfid-cmp-actrow">
      <button type="button" className="rfid-cmp-primary" disabled={!noteValid} onClick={() => save({ reason, note, done: true })}>사유 남기기</button>
      <button type="button" disabled={disabled} onClick={reset}>취소</button>
    </div>
  </div> : <div className="rfid-cmp-actrow"><button type="button" disabled={disabled} onClick={() => setEditing(true)}>{noted ? '사유 고치기' : '사유 달기'}</button>{noted && cancelBtn}</div>);

  if (box === 'wait') return <div className="rfid-cmp-actions">{log}</div>;
  if (box === 'ok') return <div className="rfid-cmp-actions"><p className="rfid-cmp-quiet">정상 전송</p>{noteBox}{log}</div>;
  // 전송수정(2026-12-31): 왜 고쳤는지 사유를 남겨야 청구 전 점검이 끝난다. 나중에 소명할 기록이다.
  if (box === 'auto') return <div className="rfid-cmp-actions">
    {recorded ? fix : <div className="rfid-cmp-box" data-tone="fix">
      <p><b>전송수정 · {md(r.correctedAt ?? '')} 수정</b></p>
      <p className="rfid-cmp-quiet">롱텀에서 고친 시간으로 청구됩니다. 왜 고쳤는지 남겨야 청구 전 점검이 끝납니다. 나중에 소명할 때 쓰는 기록입니다.</p>
      <ReasonFields reason={reason} note={note} disabled={disabled} onReason={setReason} onNote={setNote} errorDate={errorDate} onErrorDate={setErrorDate} options={missFixReasonOrder}/>
      <div className="rfid-cmp-actrow">
        <button type="button" className="rfid-cmp-primary" disabled={invalid} onClick={() => save({ reason, note, done: true })}>사유 남기기</button>
      </div>
    </div>}
    {log}
  </div>;
  if (box === 'dup') return <div className="rfid-cmp-actions">
    <p className="rfid-cmp-quiet">중복 전송 · 같은 방문을 한 번 더 보낸 전송입니다. 따로 할 일은 없습니다.</p>{noteBox}{log}
  </div>;

  if (box === 'claim') {
    const defaults = (k: ClaimInput['kind']) => k === '시작미전송' && outside && !tagOnly ? outside : planSpan;
    const choose = (k: ClaimInput['kind']) => { setKind(k); setTimes(defaults(k)); };
    const picked = workers?.some(w => w.id === workerId) ? workerId : fallback;
    const noClaim = NO_CLAIM_REASONS.includes(reason);
    const bad = invalid || (!noClaim && (!picked || !times.start || !times.end || times.start >= times.end));
    const label = noClaim ? '사유 남기기' : !picked && !invalid ? '요양보호사를 골라 주세요' : '기입하고 사유 남기기';
    return <div className="rfid-cmp-actions">
      {claimLine}
      {recorded ? fix : <div className="rfid-cmp-box" data-tone="miss">
        <p><b>{noClaim ? '청구하지 않는 방문' : '롱텀 급여청구에 직접 넣을 시간'}</b></p>
        {noClaim ? <p className="rfid-cmp-note">취소한 방문은 일정 변경에서 취소로 기록해 주세요.</p> : <>
        <div className="rfid-cmp-seg" role="group" aria-label="구분">
          {(['태그미전송', '시작미전송'] as const).map(k => <button type="button" key={k} aria-pressed={kind === k} disabled={disabled} onClick={() => choose(k)}>{k}</button>)}
        </div>
        {kind === '시작미전송' && <p className="rfid-cmp-note">{tagOnly ? `${tagOnly}에 태그가 한 번만 찍혔습니다(종료 시각으로 채워 두었습니다). 시작 시각을 확인해 적어 주세요.` : <>롱텀 실전송내역에서 시작 시각을 확인해 적어 주세요.{outside ? ` 실시간전송내용의 같은 날 전송(${outside.start}–${outside.end})을 채워 두었습니다.` : ''}</>}</p>}
        <div className="rfid-cmp-row2">
          <label className="rfid-cmp-f">시작<input aria-label="시작" type="time" value={times.start} disabled={disabled} onChange={e => setTimes(t => ({ ...t, start: e.target.value }))}/></label>
          <label className="rfid-cmp-f">종료<input aria-label="종료" type="time" value={times.end} disabled={disabled} onChange={e => setTimes(t => ({ ...t, end: e.target.value }))}/></label>
        </div>
        <label className="rfid-cmp-f">요양보호사<select aria-label="요양보호사" value={picked} disabled={disabled || !workers?.length} onChange={e => setWorkerId(e.target.value)}>
          {workers ? workers.length ? <><option value="">요양보호사 선택</option>{workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</> : <option value="">근로자 명부에 고를 사람이 없습니다</option> : <option value="">근로자 명부를 불러오는 중</option>}
        </select></label>
        </>}
        <ReasonFields reason={reason} note={note} disabled={disabled} onReason={setReason} onNote={setNote} errorDate={errorDate} onErrorDate={setErrorDate} options={missFixReasonOrder}/>
        <div className="rfid-cmp-actrow">
          <button type="button" className="rfid-cmp-primary" disabled={bad} onClick={() => save(noClaim ? { reason, note, done: true } : { reason, note, done: true, claim: { kind, start: times.start, end: times.end, workerId: picked } })}>{label}</button>
          {manual}
        </div>
      </div>}
      {log}
    </div>;
  }

  // 1일 2회 · 210분 이상 · 서비스 시간 초과 · 종료미전송 · 계획 외 전송: 사유와 메모만 남긴다.
  const twice = box === 'twice';
  const endBlank = entry.item.flags.includes(CLAIM_FLAGS.endBlank);
  const outsideFlag = entry.item.flags.includes(CLAIM_FLAGS.outside);
  const head = twice ? <p><b>1일 2회 전송</b> · 그날 한 번만 적으면 두 방문 모두에 남습니다.</p>
    : box === 'end' ? endBlank ? <p className="rfid-cmp-note">롱텀에서 종료 시각을 먼저 입력해 주세요. 입력한 뒤 요양요원전송내역을 다시 올리면 그 시각이 들어옵니다.</p>
      : <p><b>종료미전송</b> · 사유를 남겨야 청구 점검이 끝납니다.</p>
    : outsideFlag ? <p><b>계획 외 전송</b> · 일정이 없어 쓰지 못한 전송입니다. 실제 서비스였는지 사유를 남겨 주세요.</p>
    : !entry.item.flags.includes(CLAIM_FLAGS.long) && entry.item.flags.includes(CLAIM_FLAGS.over) ? <p><b>서비스 시간 초과</b> · {overText(entry.item)} 사유를 남겨야 청구 점검이 끝납니다.</p>
    : <p><b>210분 이상 전송</b> · 사유를 남겨야 청구 점검이 끝납니다.</p>;
  if (twice && !sameDayLead && entry.open) return <div className="rfid-cmp-actions"><p className="rfid-cmp-quiet">1일 2회 · 같은 날 첫 방문에서 함께 남깁니다.</p>{log}</div>;
  return <div className="rfid-cmp-actions">
    {recorded ? <>{fixedNote}{fix}</> : <div className="rfid-cmp-box" data-tone="reason">
      {head}
      {fixedNote}
      <ReasonFields reason={reason} note={note} disabled={disabled} onReason={setReason} onNote={setNote} errorDate={errorDate} onErrorDate={setErrorDate} options={box === 'end' ? missFixReasonOrder : reasons}/>
      <div className="rfid-cmp-actrow">
        <button type="button" className="rfid-cmp-primary" disabled={invalid} onClick={() => save(twice ? { reason, note, done: true, sameDay: true } : { reason, note, done: true })}>{twice ? '그날 방문 모두에 사유 남기기' : '사유 남기기'}</button>
      </div>
      {outsideFlag && !plan && actual?.end && onDirect && <div className="rfid-cmp-actrow">
        <button type="button" disabled={disabled} onClick={() => onDirect({ date: entry.item.date, start: hm(actual.start), end: hm(actual.end) })}>이 시간으로 일정 없는 날 기입</button>
      </div>}
    </div>}
    {log}
  </div>;
}
