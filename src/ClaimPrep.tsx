import { useEffect, useState } from 'react';
import PageHeading from './PageHeading';
import { StatusChip } from './design/StatusChip';
import { MaterialLine } from './design/MaterialLine';
import { PrintBundleButton } from './design/PrintBundle';
import { bundleMarkup, monthLabel } from './lib/print-bundle';
import { claimSections, type ClaimPrep as ClaimData } from './lib/claim-prep-print';
import { useServiceMonth } from './lib/service-month';
import { requestJson } from './storage';
import type { ViewId } from './lib/navigation';
import claimCss from './design/claim-prep.css?raw';
import './design/claim-prep.css';

const shift = (month: string, n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

/** 청구 밑작업(마감 9단계): 수급자별 달력에 이상 건을 표시하고 사유를 붙여 한 번에 인쇄한다. */
export default function ClaimPrep({ navigate }: { navigate: (view: ViewId) => void }) {
  const [month, setMonth] = useServiceMonth();
  const [data, setData] = useState<ClaimData | null>(null);
  const [error, setError] = useState('');
  const [markedOnly, setMarkedOnly] = useState(true);
  useEffect(() => {
    let live = true; setData(null); setError('');
    requestJson<ClaimData>('/api/work/claim-prep?month=' + month, { cache: 'no-store' })
      .then(d => { if (live) setData(d); }).catch(e => { if (live) setError(e instanceof Error ? e.message : '불러오지 못했습니다.'); });
    return () => { live = false; };
  }, [month]);
  const open = data?.recipients.reduce((s, r) => s + r.open, 0) ?? 0;
  const reasoned = data?.recipients.reduce((s, r) => s + r.reasoned, 0) ?? 0;
  const empty = data && !data.rfidVersion;
  const build = async () => {
    if (!data) throw Error('자료를 불러오는 중입니다.');
    const sections = claimSections(data.recipients, month, markedOnly);
    if (!sections.length) throw Error('인쇄할 수급자가 없습니다.');
    const warnings = open ? [`미해결 ${open}건이 남아 있습니다.`] : [];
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
    {error && <p role="alert">{error}</p>}
    {!data && !error && <StatusChip tone="pending" label="불러오는 중" />}
    {empty && <MaterialLine missing="RFID 전송 자료" enables="청구 밑작업 인쇄" action={{ label: 'RFID 확인', onClick: () => navigate('rfid') }} />}
    {data && !empty && <>
      <div className="claim-prep-summary">
        <StatusChip tone="todo" label={`수급자 ${data.recipients.length}명`} />
        <StatusChip tone={open ? 'late' : 'done'} label={open ? `미해결 ${open}건` : '미해결 없음'} />
        <StatusChip tone={reasoned ? 'warn' : 'done'} label={`사유 있음 ${reasoned}건`} />
      </div>
      {open > 0 && <div className="ds-material-line" role="status">
        <span className="ds-material-text">미해결 {open}건 남음 → 청구 전 RFID 확인에서 처리</span>
        <button type="button" className="ds-material-action" onClick={() => navigate('rfid')}>RFID 확인</button>
      </div>}
      <div className="claim-prep-tools">
        <label><input type="checkbox" checked={markedOnly} onChange={e => setMarkedOnly(e.target.checked)} />이상 있는 수급자만</label>
        <PrintBundleButton label="인쇄 묶음 만들기" build={build} />
      </div>
      <ul className="claim-prep-list" aria-label="수급자">
        {data.recipients.filter(r => !markedOnly || r.open || r.reasoned).map(r => <li key={r.key}>
          <span className="claim-prep-name">{r.name}</span>
          {r.open > 0 && <StatusChip tone="late" label={`미해결 ${r.open}건`} />}
          {r.reasoned > 0 && <StatusChip tone="warn" label={`사유 ${r.reasoned}건`} />}
          {!r.open && !r.reasoned && <StatusChip tone="done" label="이상 없음" />}
          {!r.hasCalendar && <StatusChip tone="warn" label="달력 미등록" />}
        </li>)}
      </ul>
    </>}
  </div>;
}
