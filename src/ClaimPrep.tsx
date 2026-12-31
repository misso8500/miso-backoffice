import { useCallback, useEffect, useMemo, useState } from 'react';
import PageHeading from './PageHeading';
import { StatusChip } from './design/StatusChip';
import { MaterialLine } from './design/MaterialLine';
import { PrintBundleButton } from './design/PrintBundle';
import { monthWeeks, dayLabel } from './design/calendar';
import { bundleMarkup, monthLabel } from './lib/print-bundle';
import { ClaimPrepLongterm } from './ClaimPrepLongterm';
import { claimSections, longtermSection, changeText, pendingCount, reasonedCount, needsLook, claimCounts, countsText, COUNT_LABELS, type ClaimCounts, type ClaimEntryRow, type ClaimDay, type ClaimManager, type ClaimPrep as ClaimData, type ClaimRecipient } from './lib/claim-prep-print';
import { MANAGER_REASONS, MANAGER_RESULT_LABEL } from '../shared/manager-rfid.mjs';
import { plainReasons as RFID_REASONS } from '../shared/calendar-exceptions.mjs';
import { CLAIM_FLAGS, claimRulesFor } from '../shared/calendar-comparison.mjs';
import { useServiceMonth } from './lib/service-month';
import { requestJson } from './storage';
import type { ViewId } from './lib/navigation';
import claimCss from './design/claim-prep.css?raw';
import './design/claim-prep.css';
import './design/rfid-compare.css';

const shift = (month: string, n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const failure = (e: unknown) => e instanceof Error ? e.message : '저장하지 못했습니다.';
const span = (t: { start: string; end: string } | null | undefined) => t ? `${t.start}–${t.end}` : '없음';
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
type Tone = 'open' | 'reason' | 'fixed' | 'ok' | 'none';

// 그날 가장 먼저 볼 것: 미해결 > 사유 > 수정 전송 > 정상.
function dayTone(days: ClaimDay[], manager: ClaimManager[], claims = 0): Tone {
  const marks = [...days.map(d => d.mark), ...manager.map(m => m.mark)];
  if (marks.includes('open')) return 'open';
  if (marks.includes('reason')) return 'reason';
  if (days.some(d => d.corrected)) return 'fixed';
  return days.length || manager.length || claims ? 'ok' : 'none';
}
/** 청구 규칙 달 요약 줄: 사유 미기록 · 급여청구 직접 입력 · 사유 기록 · 전송수정 · 관리자 방문 확인 필요. */
function CountLine({ counts, label, className }: { counts: ClaimCounts; label: string; className: string }) {
  return <p className={className} aria-label={label} title={countsText(counts)}>
    {COUNT_LABELS.map(([k, text], i) => <span key={k} data-k={k} data-zero={counts[k] ? undefined : ''}>{i ? ' · ' : ''}{text} {counts[k]}</span>)}
  </p>;
}
const rfidChip = (d: ClaimDay) => d.mark === 'open' ? `● ${d.flags[0] ?? '확인 필요'}` : d.mark === 'reason' ? '○ 사유' : d.corrected ? `✎ 수정 ${Number(d.corrected.at.slice(5, 7))}/${Number(d.corrected.at.slice(8, 10))}` : d.actual ? '✓' : '';

/** 사유 고르기 + 메모. 기타는 메모가 있어야 저장된다. */
function ReasonForm({ options, reason, note, busy, onSave, onClear, withDone }: {
  options: string[]; reason: string; note: string; busy: boolean;
  onSave: (reason: string, note: string, done: boolean) => void; onClear?: () => void; withDone?: boolean;
}) {
  const [r, setR] = useState(reason || options[0]), [n, setN] = useState(note), [done, setDone] = useState(true);
  useEffect(() => { setR(reason || options[0]); setN(note); }, [reason, note, options]);
  const blocked = busy || (r === '기타' && !n.trim());
  return <div className="claim-reason">
    <label>사유<select value={r} onChange={e => setR(e.target.value)}>{options.map(o => <option key={o}>{o}</option>)}</select></label>
    <label>메모<textarea rows={2} value={n} maxLength={500} placeholder={r === '기타' ? '기타는 메모가 필요합니다' : '메모 (선택)'} onChange={e => setN(e.target.value)}/></label>
    <div className="claim-reason-actions">
      {withDone && <label className="claim-reason-done"><input type="checkbox" checked={done} onChange={e => setDone(e.target.checked)}/>처리 완료</label>}
      <button type="button" className="primary-button" disabled={blocked} onClick={() => onSave(r, n, done)}>사유 저장</button>
      {onClear && reason && <button type="button" className="secondary-button" disabled={busy} onClick={onClear}>사유 지우기</button>}
    </div>
  </div>;
}

/** 청구 밑작업(마감 9단계): 수급자별 달력에 RFID 판정·수정 전송·일정 변경·관리자 방문을 모아 확인하고 사유를 남긴 뒤 한 번에 인쇄한다. */
export default function ClaimPrep({ navigate }: { navigate: (view: ViewId) => void }) {
  const [month, setMonth] = useServiceMonth();
  const [data, setData] = useState<ClaimData | null>(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [markedOnly, setMarkedOnly] = useState(true);
  const [selected, setSelected] = useState(''), [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (live: () => boolean = () => true) => {
    try { const d = await requestJson<ClaimData>('/api/work/claim-prep?month=' + month, { cache: 'no-store' }); if (live()) setData(d); }
    catch (e) { if (live()) setError(e instanceof Error ? e.message : '불러오지 못했습니다.'); }
  }, [month]);
  useEffect(() => { let live = true; setData(null); setError(''); setNotice(''); setDate(''); load(() => live); return () => { live = false; }; }, [load]);

  const claimRules = claimRulesFor(month);
  const people = useMemo(() => (data?.recipients ?? []).filter(r => !markedOnly || needsLook(r)), [data, markedOnly]);
  const person = people.find(r => r.key === selected) ?? people[0];
  const open = data?.recipients.reduce((s, r) => s + r.open, 0) ?? 0;
  const reasoned = data?.recipients.reduce((s, r) => s + reasonedCount(r), 0) ?? 0;
  const corrected = data?.recipients.reduce((s, r) => s + (r.corrected ?? 0), 0) ?? 0;
  const changes = data?.recipients.reduce((s, r) => s + (r.changes?.length ?? 0), 0) ?? 0;
  const managerOpen = data?.manager?.counts.open ?? 0;
  const finished = data?.recipients.filter(r => !pendingCount(r)).length ?? 0;
  const calendarCount = data?.recipients.filter(r => r.hasCalendar).length ?? 0;

  const run = async (work: () => Promise<ClaimData | unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try { const result = await work(); if (result && typeof result === 'object' && 'recipients' in result) setData(result as ClaimData); else await load(); setNotice(done); }
    catch (e) { setError(failure(e)); } finally { setBusy(false); }
  };
  const saveNote = (key: string, reason: string, note: string) => run(() => requestJson<ClaimData>('/api/work/claim-prep-notes?month=' + month, { method: 'PUT', body: JSON.stringify({ key, reason, note }) }), reason ? '사유를 저장했습니다.' : '사유를 지웠습니다.');
  const saveCheck = (key: string, done: boolean, doneOn: string, note: string) => run(() => requestJson<ClaimData>('/api/work/claim-prep-checks?month=' + month, { method: 'PUT', body: JSON.stringify({ key, done, doneOn, note }) }), done ? '처리 기록을 저장했습니다.' : '처리 기록을 지웠습니다.');
  const saveReview = (d: ClaimDay, reason: string, note: string, done: boolean) => run(() => requestJson('/api/work/calendar-reviews?month=' + month, { method: 'PUT', body: JSON.stringify({ version: data?.rfidVersion ?? 0, previous: d.review!.previous, signature: d.review!.signature, orphan: d.review!.orphan, reason, note, done }) }), '사유를 저장했습니다.');

  const build = async () => {
    if (!data) throw Error('자료를 불러오는 중입니다.');
    const sections = [...(data.longterm ? [longtermSection(data.longterm, month)] : []), ...claimSections(data.recipients, month, markedOnly)];
    if (!sections.length) throw Error('인쇄할 수급자가 없습니다.');
    const warnings = [open ? `RFID 미해결 ${open}건이 남아 있습니다.` : '', managerOpen ? `관리자 방문 확인 필요 ${managerOpen}건이 남아 있습니다.` : '', data.missingManager?.length ? `이번 달 관리자 방문 없음: ${data.missingManager.map(m => m.name).join(', ')}` : ''].filter(Boolean);
    return { title: `청구 밑작업 ${monthLabel(month)}`, css: claimCss, markup: bundleMarkup({ title: '청구 밑작업', month, createdAt: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), sections, warnings }) };
  };

  return <div className="claim-prep">
    <PageHeading guide="claimPrep" title="청구 밑작업">
      <div className="claim-prep-month" role="group" aria-label="청구 월">
        <button type="button" className="secondary-button" aria-label="이전 달" onClick={() => setMonth(shift(month, -1))}>‹</button>
        <strong>{monthLabel(month)}</strong>
        <button type="button" className="secondary-button" aria-label="다음 달" onClick={() => setMonth(shift(month, 1))}>›</button>
      </div>
    </PageHeading>
    {error && <p role="alert" className="claim-alert">{error}</p>}
    {notice && <p role="status" className="claim-notice">{notice}</p>}
    {!data && !error && <StatusChip tone="pending" label="불러오는 중" />}
    {data && <>
      {data.longterm && <ClaimPrepLongterm data={data.longterm} month={month} busy={busy} save={saveCheck} navigate={navigate} />}
      <h2 className="lt-title">수급자 달력 확인</h2>
      <div className="claim-materials">
        {data.rfidVersion
          ? <div className="claim-material" data-done><b>✓ RFID 전송내역</b><span>{data.rfidVersion}판{data.through ? ` · ${data.through.replace('T', ' ')}까지` : ''}</span><button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인</button></div>
          : <MaterialLine missing="RFID 전송 자료" enables="RFID 판정" action={{ label: 'RFID 확인', onClick: () => navigate('rfid') }} />}
        {/* 올리기는 RFID 확인에서 한다. 여기서는 상태만 보인다. */}
        <div className="claim-material" data-done={calendarCount && calendarCount === data.recipients.length ? '' : undefined}>
          <b>{calendarCount === data.recipients.length && calendarCount ? '✓ ' : ''}급여제공 달력</b><span>{data.recipients.length}명 중 {calendarCount}명 등록</span>
          <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인</button>
        </div>
        <div className="claim-material" data-done={data.manager ? '' : undefined}>
          <b>{data.manager ? '✓ ' : ''}서비스관리자 RFID</b>
          <span>{data.manager ? `${data.manager.version}판 · ${data.manager.counts.total}건${data.manager.fileName ? ' · ' + data.manager.fileName : ''}` : '등록 전 · RFID 확인에서 올립니다'}</span>
          <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인</button>
        </div>
      </div>
      <div className="claim-prep-summary">
        <StatusChip tone="todo" label={`수급자 ${data.recipients.length}명 · 확인 끝 ${finished}명`} />
        {claimRules ? <CountLine className="claim-sum" label="이번 달 요약" counts={claimCounts(data.recipients)} /> : <>
          <StatusChip tone={open ? 'late' : 'done'} label={open ? `RFID 미해결 ${open}` : 'RFID 미해결 없음'} />
          {data.manager && <StatusChip tone={managerOpen ? 'late' : 'done'} label={managerOpen ? `관리자 방문 확인 필요 ${managerOpen}` : '관리자 방문 이상 없음'} />}
        </>}
        {!!data.missingManager?.length && <StatusChip tone="warn" label={`관리자 방문 없음 ${data.missingManager.length}명`} />}
        {!claimRules && corrected > 0 && <StatusChip tone="todo" label={`수정 전송 ${corrected}`} />}
        {changes > 0 && <StatusChip tone="todo" label={`일정 변경 ${changes}`} />}
        {!claimRules && <StatusChip tone={reasoned ? 'warn' : 'done'} label={`사유 ${reasoned}`} />}
      </div>
      <div className="claim-prep-tools">
        <label><input type="checkbox" checked={markedOnly} onChange={e => { setMarkedOnly(e.target.checked); setDate(''); }} />확인할 것 있는 수급자만</label>
        <PrintBundleButton label="인쇄 묶음 만들기" build={build} />
      </div>
      {!people.length ? <p className="claim-empty">{markedOnly ? '✓ 확인할 것이 남은 수급자가 없습니다.' : '이 달 수급자가 없습니다.'}</p> :
        <div className="claim-layout" data-panel={date ? 'open' : undefined}>
          <ul className="claim-roster" aria-label="수급자">
            {people.map(r => <li key={r.key}><button type="button" aria-current={r.key === person?.key || undefined} onClick={() => { setSelected(r.key); setDate(''); }}>
              <span className="claim-prep-name">{r.name}</span>
              {pendingCount(r) > 0 ? <span className="claim-badge" data-tone="open">● {pendingCount(r)}</span>
                : reasonedCount(r) > 0 ? <span className="claim-badge" data-tone="reason">○ {reasonedCount(r)}</span>
                : r.managerMissing ? <span className="claim-badge" data-tone="reason">관리자 방문 없음</span>
                : <span className="claim-badge" data-tone="ok">✓</span>}
            </button></li>)}
          </ul>
          {person && <RecipientCalendar month={month} r={person} date={date} onDate={setDate} claimRules={claimRules} />}
          {person && date && <DayPanel r={person} date={date} busy={busy} claimRules={claimRules} onClose={() => setDate('')} saveNote={saveNote} saveReview={saveReview} navigate={navigate} />}
        </div>}
    </>}
  </div>;
}

function RecipientCalendar({ month, r, date, onDate, claimRules }: { month: string; r: ClaimRecipient; date: string; onDate: (d: string) => void; claimRules: boolean }) {
  const manager = r.manager ?? [], direct = (r.claims ?? []).filter(c => c.direct);
  return <section className="claim-cal" aria-label={`${r.name} 달력`}>
    <header className="claim-cal-head">
      <h2>{r.name}</h2><small>{r.careNumber || '인정번호 없음'}</small>
      {!r.hasCalendar && <StatusChip tone="warn" label="달력 미등록" />}
      {claimRules ? <CountLine className="claim-counts" label={`${r.name} 요약`} counts={claimCounts([r])} /> : <>
        {pendingCount(r) > 0 && <StatusChip tone="late" label={`확인 필요 ${pendingCount(r)}`} />}
        {reasonedCount(r) > 0 && <StatusChip tone="warn" label={`사유 ${reasonedCount(r)}`} />}
        {!!r.corrected && <StatusChip tone="todo" label={`수정 전송 ${r.corrected}`} />}
      </>}
      {!!r.changes?.length && <StatusChip tone="todo" label={`일정 변경 ${r.changes.length}`} />}
      {r.managerMissing && <StatusChip tone="warn" label="관리자 방문 없음" />}
    </header>
    {claimRules ? <ClaimRuleCalendar month={month} r={r} date={date} onDate={onDate}/> : <>
    <p className="claim-legend"><span data-k="plan">계획</span><span data-k="sent">RFID 전송</span><span data-k="mgr">관 관리자 방문</span><span>● 확인 필요 · ○ 사유 있음 · ✎ 수정 전송 · ⇄ 일정 변경</span></p>
    <div className="claim-week">{WEEKDAYS.map((w, i) => <div key={w} className="claim-wd" data-day={i === 6 ? 'sun' : i === 5 ? 'sat' : undefined}>{w}</div>)}</div>
    {monthWeeks(month).map((week, w) => <div className="claim-week" key={w}>{week.map((d, i) => {
      if (!d) return <div key={i} className="claim-day is-blank" aria-hidden="true" />;
      const days = r.days.filter(x => x.date === d), mv = manager.filter(x => x.date === d), dc = direct.filter(x => x.date === d);
      const changed = (r.changes ?? []).some(c => c.date === d);
      const tone = dayTone(days, mv, dc.length);
      return <button type="button" key={d} className="claim-day" data-date={d} data-tone={tone} aria-pressed={date === d} aria-label={dayLabel(d)} onClick={() => onDate(date === d ? '' : d)}>
        <span className="claim-n">{Number(d.slice(-2))}{changed && <i className="claim-chg" title="일정 변경">⇄</i>}</span>
        {days.slice(0, 2).map((x, k) => <span key={k} className="claim-line">
          {x.plan?.original && (x.plan.original.start !== x.plan.start || x.plan.cancelled) && <s className="claim-old">{span(x.plan.original)}</s>}
          <span className="claim-plan">{x.plan ? x.plan.cancelled ? '취소' : span(x.plan) : '계획 없음'}</span>
          <span className="claim-sent">{x.actual ? span(x.actual) : '태그 없음'}</span>
          {rfidChip(x) && <span className="claim-chip" data-tone={x.mark ?? (x.corrected ? 'fixed' : 'ok')} data-short={rfidChip(x).slice(0, 1)}>{rfidChip(x)}</span>}
        </span>)}
        {days.length > 2 && <small className="claim-extra">외 {days.length - 2}건</small>}
        {dc.map((c, k) => <span key={'d' + k} className="claim-chip" data-tone="direct" data-short="직">직접 입력 {c.start}</span>)}
        {mv.map(v => <span key={v.key} className="claim-chip" data-tone={v.mark ?? 'mgr'} data-short={`관${v.mark === 'open' ? '●' : v.mark === 'reason' ? '○' : '✓'}`}>관 {v.start} {v.mark === 'open' ? '●' : v.mark === 'reason' ? '○' : '✓'}</span>)}
      </button>;
    })}</div>)}
    </>}
  </section>;
}

// 2026-12~: RFID 확인 달력과 같은 칸(rfid-compare.css). 색·칩 글자·스티커·입력 시간은 서버(claim-prep.mjs)가 RFID 확인과 같은 규칙으로 준다.
const RANK = { red: 3, orange: 2, purple: 1 } as const;
const TONE = { red: 'miss', orange: 'orange', purple: 'purple' } as const;
const WEEK_MON = ['월', '화', '수', '목', '금', '토', '일'];
function ClaimRuleCalendar({ month, r, date, onDate }: { month: string; r: ClaimRecipient; date: string; onDate: (d: string) => void }) {
  const manager = r.manager ?? [], direct = (r.claims ?? []).filter(c => c.direct);
  return <div className="rfid-cmp-cal claim-rfid-cal" data-claim>
    <div className="rfid-cmp-legend"><span data-k="plan">계획</span><span data-k="sent">전송</span>
      <i className="rfid-cmp-lg-c" data-c="red">미전송·계획 외</i><i className="rfid-cmp-lg-c" data-c="orange">종료미전송·전송수정</i><i className="rfid-cmp-lg-c" data-c="blue">관리자</i><i className="rfid-cmp-lg-c" data-c="purple">그 밖의 사유</i>
      <i className="rfid-cmp-lg-c rfid-cmp-lg-s"><b className="rfid-cmp-stk" data-k="need">!</b>롱텀 수정 필요</i><i className="rfid-cmp-lg-c rfid-cmp-lg-s"><b className="rfid-cmp-stk" data-k="done">✓</b>수정됨</i></div>
    <div className="rfid-cmp-week">{WEEK_MON.map((w, i) => <div key={w} className="rfid-cmp-wd" data-day={i === 5 ? 'sat' : i === 6 ? 'sun' : undefined}>{w}</div>)}</div>
    {monthWeeks(month).map((week, w) => <div className="rfid-cmp-week" key={w}>{week.map((d, i) => {
      if (!d) return <div key={i} className="rfid-cmp-cell is-blank" aria-hidden="true"/>;
      const days = r.days.filter(x => x.date === d && !x.excluded), mv = manager.filter(x => x.date === d), dc = direct.filter(x => x.date === d);
      const changed = (r.changes ?? []).some(c => c.date === d);
      const colored = days.filter(x => x.color);
      const top = (list: ClaimDay[]) => list.reduce<ClaimDay | undefined>((a, b) => !a || RANK[b.color!] > RANK[a.color!] ? b : a, undefined);
      const open = top(colored.filter(x => x.mark === 'open')), chosen = open ?? top(colored);
      const mgOpen = mv.some(v => v.mark === 'open');
      const tone = chosen ? TONE[chosen.color!] : dc.length ? 'miss' : mgOpen ? 'mgr' : days.some(x => x.actual) ? 'ok' : days.length ? 'wait' : undefined;
      const done = (!!chosen && !open) || (!chosen && !!dc.length);
      const first = chosen ?? days[0];
      const sticker = days.some(x => x.sticker === 'need') ? 'need' : days.some(x => x.sticker === 'done') ? 'done' : null;
      const mgLine = mv.map(v => <span key={v.key} className="rfid-cmp-mg">관<span className="rfid-cmp-mgt"> {v.start}–{v.end}</span></span>);
      return <button type="button" key={d} className={`rfid-cmp-cell${days.length || dc.length || mv.length ? '' : ' is-none'}`} data-date={d} data-tone={tone} data-done={done || undefined} aria-pressed={date === d} aria-label={dayLabel(d)} onClick={() => onDate(date === d ? '' : d)}>
        <span className="rfid-cmp-n">{Number(d.slice(-2))}</span>
        {sticker && <b className="rfid-cmp-stk" data-k={sticker} role="img" aria-label={sticker === 'need' ? '롱텀에서 전송수정 필요' : '롱텀에서 전송수정됨'}>{sticker === 'need' ? '!' : '✓'}</b>}
        {changed && <span className="rfid-cmp-tag">변경</span>}
        {first && <>
          {first.plan?.original && (first.plan.original.start !== first.plan.start || first.plan.cancelled) && <span className="rfid-cmp-plan rfid-cmp-old">{span(first.plan.original)}</span>}
          <span className="rfid-cmp-plan">{first.plan ? first.plan.cancelled ? '취소' : span(first.plan) : '계획 없음'}</span>
          {first.input ? <span className="rfid-cmp-input">{first.input.start}–{first.input.end} <small>입력</small></span> : <span className="rfid-cmp-sent">{first.actual ? span(first.actual) : '태그 없음'}</span>}
        </>}
        {mgLine}
        {first && (first.color
          ? <><span className="rfid-cmp-chip" data-tone={TONE[first.color]}>{first.label}</span>{first.mark === 'reason' && first.reason && <small className="rfid-cmp-why">사유 · {first.reason.split(' · ')[0]}</small>}</>
          : first.actual && !first.plan?.cancelled && <span className="rfid-cmp-chip" data-tone="ok"><i>✓</i>정상</span>)}
        {dc.map((c, k) => <span key={'d' + k} className="rfid-cmp-chip" data-tone="miss">직접 입력 {c.start}–{c.end}</span>)}
        {mv.filter(v => v.mark === 'open').map(v => <span key={'o' + v.key} className="rfid-cmp-chip" data-tone="mgr">관리자 {MANAGER_RESULT_LABEL[v.result]}</span>)}
        {days.length > 1 && <small className="rfid-cmp-extra">외 {days.length - 1}건</small>}
      </button>;
    })}</div>)}
  </div>;
}

const claimText = (c: ClaimEntryRow) => `${c.kind}${c.direct ? ' (일정 없음)' : ''} · ${c.start}–${c.end} · ${c.worker}`;

function DayPanel({ r, date, busy, claimRules, onClose, saveNote, saveReview, navigate }: {
  r: ClaimRecipient; date: string; busy: boolean; claimRules: boolean; onClose: () => void;
  saveNote: (key: string, reason: string, note: string) => void;
  saveReview: (d: ClaimDay, reason: string, note: string, done: boolean) => void;
  navigate: (view: ViewId) => void;
}) {
  const days = r.days.filter(x => x.date === date), mv = (r.manager ?? []).filter(x => x.date === date);
  const changes = (r.changes ?? []).filter(c => c.date === date);
  const claims = (r.claims ?? []).filter(c => c.date === date);
  return <aside className="claim-panel" aria-label={`${dayLabel(date)} 확인`}>
    <header><h3>{dayLabel(date)} · {r.name}</h3><button type="button" className="secondary-button" aria-label="닫기" onClick={onClose}>✕</button></header>
    <section className="claim-sec">
      <h4>계획 · RFID 전송</h4>
      {!days.length && !claims.length && <p className="claim-muted">이 날 계획과 전송이 없습니다.</p>}
      {claims.map((c, k) => <div key={'c' + k} className="claim-item claim-direct">
        <p><b>급여청구 직접 입력</b> · {claimText(c)}</p>
        <p className="claim-saved">사유: {c.reason || '—'}{c.note ? ' · ' + c.note : ''}</p>
      </div>)}
      {!!claims.length && <p className="claim-muted">급여청구 직접 입력은 RFID 확인에서 남기고 고칩니다.</p>}
      {days.map((d, k) => <div key={k} className="claim-item">
        <p>계획 {d.plan ? d.plan.cancelled ? '취소됨' : `${span(d.plan)}${d.plan.worker ? ' · ' + d.plan.worker : ''}` : '없음'}
          {d.plan?.original && <small className="claim-muted"> (원래 {span(d.plan.original)}{d.plan.original.worker ? ' ' + d.plan.original.worker : ''})</small>}</p>
        <p>전송 {d.actual ? `${span(d.actual)} · ${d.actual.worker}${d.actual.minutes ? ` · ${d.actual.minutes}분` : ''}` : '태그 없음'}</p>
        <p>{d.mark === 'open' ? <StatusChip tone="late" label={d.flags.join(' · ') || '확인 필요'} />
          : d.mark === 'reason' ? <StatusChip tone="warn" label={`사유 있음 · ${d.flags.join(' · ')}`} />
          : <StatusChip tone="done" label={d.flags.length ? d.flags.join(' · ') : '정상'} />}</p>
        {d.reason && <p className="claim-saved">사유: {d.reason}</p>}
        {claimRules && d.noteOnly ? <p className="claim-muted">전송한 방문의 참고 사유는 RFID 확인에서 남기고 고칩니다. <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인</button></p>
          : claimRules && d.review && (d.review.open || d.mark === 'reason') && (d.flags.includes('전송기록 없음') || d.flags.includes(CLAIM_FLAGS.twice))
          ? <p className="claim-muted">{d.flags.includes('전송기록 없음') ? '미전송 방문은 청구 시간과 함께 RFID 확인에서 남깁니다.' : '1일 2회는 RFID 확인에서 그날 방문에 한 번에 남깁니다.'} <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인에서 기입</button></p>
          : d.review && (d.review.open || d.mark === 'reason') && <>
          <ReasonForm options={RFID_REASONS} reason="" note="" busy={busy} withDone onSave={(reason, note, done) => saveReview(d, reason, note, done)} />
          {d.mark === 'open' && <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인에서 수기 기록지·롱텀 수정 처리</button>}
        </>}
        {d.corrected && <div className="claim-sub">
          <h5>✎ 수정 전송 · {d.corrected.at}</h5>
          {d.corrected.reason && <p className="claim-saved">사유: {d.corrected.reason}{d.corrected.note ? ' · ' + d.corrected.note : ''}</p>}
          {claimRules ? <p className="claim-muted">전송수정 사유는 RFID 확인에서 남깁니다. 사유를 남겨야 청구 전 점검이 끝납니다.</p>
            : <ReasonForm options={MANAGER_REASONS} reason={d.corrected.reason} note={d.corrected.note} busy={busy}
              onSave={(reason, note) => saveNote(d.corrected!.key, reason, note)} onClear={() => saveNote(d.corrected!.key, '', '')} />}
        </div>}
      </div>)}
    </section>
    <section className="claim-sec">
      <h4>관리자 방문</h4>
      {!mv.length && <p className="claim-muted">이 날 관리자 방문이 없습니다.</p>}
      {mv.some(v => v.result !== 'ok') && <p className="claim-muted">관리자 방문 사유는 RFID 확인에서 남깁니다. <button type="button" className="secondary-button" onClick={() => navigate('rfid')}>RFID 확인</button></p>}
      {mv.map(v => <div key={v.key} className="claim-item">
        <p>{span(v)} · {v.manager} · 요양요원 {v.worker}</p>
        <p>그날 달력: {v.plans.length ? v.plans.map(p => `${span(p)} ${p.worker}`).join(', ') : '없음'}</p>
        <p><StatusChip tone={v.result === 'ok' ? 'done' : v.mark === 'reason' ? 'warn' : 'late'} label={`${MANAGER_RESULT_LABEL[v.result]}${v.mark === 'reason' ? ' · 사유 있음' : ''}`} /></p>
        {v.result !== 'ok' && v.reason && <p className="claim-saved">사유: {v.reason}{v.note ? ' · ' + v.note : ''}</p>}
      </div>)}
    </section>
    <section className="claim-sec">
      <h4>일정 변경</h4>
      {!changes.length && <p className="claim-muted">이 날 일정 변경 기록이 없습니다.</p>}
      {changes.map(c => <div key={c.id} className="claim-item">
        <p>⇄ {changeText(c)}</p>
        <p className="claim-saved">사유: {c.reason || '—'}{c.actorName ? ` · ${c.actorName}` : ''}</p>
      </div>)}
      {!!changes.length && <p className="claim-muted">일정 변경 사유는 RFID 확인의 일정 변경 창에서 기록합니다.</p>}
    </section>
  </aside>;
}
