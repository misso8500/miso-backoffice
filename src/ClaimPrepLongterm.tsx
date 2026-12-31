import { useEffect, useState } from 'react';
import { StatusChip } from './design/StatusChip';
import { formatHours, type Longterm, type LongtermCheck, type Over60Person } from '../shared/claim-longterm.mjs';
import type { ViewId } from './lib/navigation';

type Box = 'attendance' | 'insurance' | 'over60' | 'laborCost';
type Save = (key: string, done: boolean, doneOn: string, note: string) => void;
type Tone = 'done' | 'todo' | 'warn' | 'late' | 'pending';

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const won = (n: number) => n.toLocaleString('ko-KR');
const monthName = (m: string) => `${Number(m.slice(5))}월`;
const short = (iso: string | null) => iso ? iso.slice(5, 10).replace('-', '/') : '';

/** 롱텀에서 처리했는지 · 날짜 · 메모. 숫자는 받지 않는다. */
function CheckLine({ id, label, check, busy, save }: { id: string; label: string; check?: LongtermCheck; busy: boolean; save: Save }) {
  const [note, setNote] = useState(check?.note ?? '');
  useEffect(() => setNote(check?.note ?? ''), [id, check?.note, check?.doneOn]);
  return <span className="lt-check">
    <label><input type="checkbox" checked={!!check} disabled={busy} onChange={e => save(id, e.target.checked, check?.doneOn ?? today(), note)} />{label}</label>
    {check && <>
      <input type="date" aria-label={`${label} 날짜`} value={check.doneOn} disabled={busy} onChange={e => e.target.value && save(id, true, e.target.value, note)} />
      <input type="text" aria-label={`${label} 메모`} placeholder="메모" maxLength={200} value={note} disabled={busy} onChange={e => setNote(e.target.value)} onBlur={() => note !== check.note && save(id, true, check.doneOn, note)} />
    </>}
  </span>;
}

export function ClaimPrepLongterm({ data, month, busy, save, navigate }: { data: Longterm; month: string; busy: boolean; save: Save; navigate: (view: ViewId) => void }) {
  const [open, setOpen] = useState<Box | null>(null);
  const { attendance: att, insurance: ins, over60, laborCost: cost, checks } = data;
  const insuranceLeft = [...ins.join.map(p => 'insurance|join|' + p.key), ...ins.leave.map(p => 'insurance|leave|' + p.key), ...(ins.keep.length ? ['insurance|keep'] : [])].filter(k => !checks[k]).length;
  const attLeft = att.counts.total - att.counts.submitted;
  const tiles: { id: Box; title: string; tone: Tone; chip: string; line: string }[] = [
    { id: 'attendance', title: '출근부', tone: !att.counts.total ? 'pending' : attLeft ? 'warn' : 'done', chip: !att.counts.total ? '상근 직원 없음' : attLeft ? `남음 ${attLeft}` : '모두 제출',
      line: `상근 ${att.counts.total}명 · 확정 ${att.counts.confirmed} · 롱텀 제출 ${att.counts.submitted}` },
    { id: 'insurance', title: '배상책임보험', tone: insuranceLeft ? 'late' : 'done', chip: insuranceLeft ? `처리 ${insuranceLeft}` : '처리 끝',
      line: `방문요양 ${ins.counts.current}명 · 가입 필요 ${ins.counts.join} · 해지 확인 ${ins.counts.leave}` },
    { id: 'over60', title: '60시간 이상', tone: over60.status === 'none' ? 'pending' : checks.over60 ? 'done' : 'todo', chip: over60.status === 'none' ? '근무시간 없음' : checks.over60 ? `입력함 ${short(checks.over60.doneOn)}` : '입력 전',
      line: `${monthName(month)} 급여일정 기준 ${over60.list.length}명` },
    { id: 'laborCost', title: '인건비 비율', tone: cost.status !== 'ready' || cost.unset.length ? 'warn' : checks.laborCost ? 'done' : 'todo',
      chip: cost.status === 'none' ? '급여대장 없음' : cost.status === 'pending' ? '확정 전' : cost.unset.length ? `직위 미설정 ${cost.unset.length}` : checks.laborCost ? `입력함 ${short(checks.laborCost.doneOn)}` : '입력 전',
      line: `${monthName(cost.month)} 급여대장${cost.status === 'ready' ? ' · 지급분' : ''}` },
  ];
  return <section className="lt" aria-label="롱텀 청구 전 입력">
    <h2 className="lt-title">롱텀 청구 전 입력</h2>
    <div className="lt-tiles">
      {tiles.map(t => <button type="button" key={t.id} className="lt-tile" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
        <span className="lt-tile-head"><b>{t.title}</b><StatusChip tone={t.tone} label={t.chip} /></span>
        <span className="lt-tile-line">{t.line}</span>
      </button>)}
    </div>
    {open === 'attendance' && <div className="lt-card">
      <h3>출근부 · {monthName(month)} 상근 직원 <small>칸: 인정시간 · 연=연차 · ½=반차 · ?=미입력</small></h3>
      {!att.people.length ? <p className="lt-empty">상근 근로자 등록이 된 직원이 없습니다.</p> : <div className="lt-scroll"><table className="lt-att">
        <thead><tr><th className="lt-name">직원</th>{att.people[0].days.map(d => <th key={d.date} className="lt-c" data-we={[0, 6].includes(new Date(d.date + 'T12:00:00Z').getUTCDay()) || undefined}>{Number(d.date.slice(8))}</th>)}
          <th className="lt-n">근무일</th><th className="lt-n">연차</th><th className="lt-n">총시간</th><th>상태</th></tr></thead>
        <tbody>{att.people.map(p => <tr key={p.staffId}>
          <td className="lt-name">{p.name} <small>{p.title}</small></td>
          {p.days.map(d => <td key={d.date} className="lt-c" data-mark={d.mark === '연' || d.mark === '½' ? 'leave' : d.mark === '?' ? 'pending' : undefined}>{d.mark}</td>)}
          <td className="lt-n">{p.workDays}</td><td className="lt-n">{p.leaveDays}</td><td className="lt-n">{p.hours}</td>
          <td>{p.status === 'none' ? <StatusChip tone="late" label="출근부 없음" />
            : p.status === 'draft' ? <StatusChip tone="late" label={`초안${p.pending ? ` · 미입력 ${p.pending}일` : ''}`} />
            : p.submittedAt ? <StatusChip tone="done" label={`확정 · 롱텀 제출 ${short(p.submittedAt)}`} />
            : <StatusChip tone="warn" label="확정 · 롱텀 제출 전" />}
            {p.status !== 'confirmed' || !p.submittedAt ? <button type="button" className="secondary-button" onClick={() => navigate('records')}>출근부 열기</button> : null}</td>
        </tr>)}</tbody></table></div>}
      <p className="lt-foot">롱텀 제출 체크는 각 직원 출근부 화면의 [롱텀 제출]을 그대로 보여 줍니다. 여기서는 고치지 않습니다.</p>
    </div>}
    {open === 'insurance' && <div className="lt-card">
      <h3>배상책임보험 · 방문요양 요양보호사 <small>{monthName(cost.month)} {ins.counts.previous}명 → {monthName(month)} {ins.counts.current}명</small></h3>
      <table className="lt-table"><thead><tr><th>구분</th><th>요양보호사</th><th>근거</th><th>롱텀 처리</th></tr></thead><tbody>
        {ins.join.map(p => <tr key={'j' + p.key}><td><StatusChip tone="late" label="가입 필요" /></td><td>{p.name}</td><td>{p.reason}</td>
          <td><CheckLine id={'insurance|join|' + p.key} label="처리함" check={checks['insurance|join|' + p.key]} busy={busy} save={save} /></td></tr>)}
        {ins.leave.map(p => <tr key={'l' + p.key}><td><StatusChip tone="warn" label="해지 확인" /></td><td>{p.name}</td><td>{p.reason}</td>
          <td><CheckLine id={'insurance|leave|' + p.key} label="처리함" check={checks['insurance|leave|' + p.key]} busy={busy} save={save} /></td></tr>)}
        {ins.keep.length > 0 && <tr className="lt-group"><td><StatusChip tone="done" label="유지" /></td>
          <td colSpan={2}><details><summary>{ins.keep.length}명</summary>{ins.keep.map(p => p.name).join(', ')}</details></td>
          <td><CheckLine id="insurance|keep" label="유지 인원 확인함" check={checks['insurance|keep']} busy={busy} save={save} /></td></tr>}
        {!ins.join.length && !ins.leave.length && !ins.keep.length && <tr><td colSpan={4} className="lt-empty">이 달 방문요양 매칭이 없습니다.</td></tr>}
      </tbody></table>
      <p className="lt-foot">가족요양만 하는 요양보호사는 빠집니다. 근로계약을 갱신해도 같은 사람(이름·생년월일)으로 셉니다.</p>
    </div>}
    {open === 'over60' && <div className="lt-card">
      <h3>{monthName(month)} 요양보호사 근무시간 <small>급여일정 달력 기준</small></h3>
      <p className="lt-note">변경된 일정을 반영하고 취소·미사용 방문은 제외합니다. 방문과 가족 시간을 분 단위로 합산한 예정 시간입니다. 요양보호사 이름을 누르면 수급자별 내역이 표시됩니다.</p>
      {over60.ambiguous > 0 && <p role="alert">동명이인 {over60.ambiguous}건을 합계에서 제외했습니다. 서비스 매칭을 확인해 주세요.</p>}
      {over60.status === 'none' ? <p className="lt-empty">합산할 급여일정이 없습니다. <button type="button" className="secondary-button" onClick={() => navigate('recipientServices')}>서비스 관리 열기</button></p> : <>
        <table className="lt-table"><thead><tr><th>요양보호사</th><th className="lt-n">합계</th><th>방문</th><th>가족</th></tr></thead><tbody>
          <tr className="lt-group"><td colSpan={4}>60시간 이상 · {over60.list.length}명</td></tr>
          {over60.list.map(hourRow)}
          {over60.near.length > 0 && <tr className="lt-group"><td colSpan={4}>50시간 이상 60시간 미만 · {over60.near.length}명</td></tr>}
          {over60.near.map(hourRow)}
          {!!over60.below?.length && <tr className="lt-group"><td colSpan={4}>50시간 미만 · {over60.below.length}명</td></tr>}
          {over60.below?.map(hourRow)}
        </tbody></table>
        <p className="lt-note">60시간 이상 달 수와 장기근속장려금 대상은 계산하지 않습니다.</p>
        <CheckLine id="over60" label="롱텀에 근무시간 입력함" check={checks.over60} busy={busy} save={save} />
      </>}
    </div>}
    {open === 'laborCost' && <div className="lt-card">
      <h3>종사자 인건비 비율 · {monthName(cost.month)} 급여대장 (지급분)</h3>
      {cost.status === 'none' ? <p className="lt-empty">{monthName(cost.month)} 급여대장이 없습니다.</p>
        : cost.status === 'pending' ? <p className="lt-empty">{monthName(cost.month)} 급여대장 확정 전입니다. 확정하면 숫자가 나옵니다. <button type="button" className="secondary-button" onClick={() => navigate('payroll')}>급여대장 열기</button></p>
        : <>
          <table className="lt-table"><thead><tr><th>직위</th><th className="lt-n">인원</th><th className="lt-n">급여총액</th><th className="lt-n">기관 사회보험부담금</th></tr></thead><tbody>
            {(['센터장', '사회복지사', '요양보호사', '사무원'] as const).filter(g => g !== '사무원' || cost.groups.사무원.count).map(g =>
              <tr key={g}><td>{g}</td><td className="lt-n">{cost.groups[g].count}</td><td className="lt-n">{won(cost.groups[g].gross)}</td><td className="lt-n">{won(cost.groups[g].employer)}</td></tr>)}
          </tbody></table>
          <p className="lt-foot">급여총액 = 지급총액 합 · 기관 부담금 = 국민연금 + 건강보험 + 장기요양(근로자 공제액과 같은 금액) + 고용(회사) + 산재(회사) · 요양보호사 = 그 달 수급자 매칭이 있는 사람, 나머지는 근로자 급여 정보의 직위</p>
          {cost.unset.length > 0 && <p className="lt-note">직위 미설정 {cost.unset.length}명({cost.unset.join(', ')}) — 급여대장에서 이름을 눌러 근로자 급여 정보의 직위를 골라 주세요. 이 사람들은 위 숫자에 빠져 있습니다. <button type="button" className="secondary-button" onClick={() => navigate('payroll')}>급여대장 열기</button></p>}
          {cost.accidentZero && <p className="lt-note">산재(회사) 0원 — 급여 설정의 산재 요율을 확인해 주세요.</p>}
          <CheckLine id="laborCost" label="롱텀에 입력함" check={checks.laborCost} busy={busy} save={save} />
        </>}
    </div>}
  </section>;
}

function hourRow(p: Over60Person) {
  return <WorkerHours key={p.workerKey} person={p}/>;
}

function WorkerHours({person: p}: {person: Over60Person}) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <tr>
      <td>{p.details?.length ? <button type="button" className="lt-worker-toggle" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}><span aria-hidden="true">{expanded ? '▾' : '▸'}</span> {p.name}</button> : p.name}</td>
      <td className="lt-n"><strong>{formatHours(p.hours)}</strong></td>
      <td>{formatHours(p.visit)}</td><td>{formatHours(p.family)}</td>
    </tr>
    {expanded && <tr><td colSpan={4} className="lt-worker-detail">
      <table className="lt-table" aria-label={`${p.name} 수급자별 급여일정`}>
        <thead><tr><th>수급자</th><th>서비스</th><th>방문 횟수</th><th>예정 시간</th></tr></thead>
        <tbody>{p.details.map(d => <tr key={d.recipientId + ':' + d.care}>
          <td>{d.name}{d.identityLabel && <small> · {d.identityLabel}</small>}</td>
          <td>{d.care}요양</td><td>{d.count}회</td><td>{formatHours(d.minutes / 60)}</td>
        </tr>)}</tbody>
      </table>
    </td></tr>}
  </>;
}
