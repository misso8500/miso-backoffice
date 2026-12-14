import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, FileSpreadsheet, FileText, ListChecks, Printer, RefreshCw, TriangleAlert } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { printSheet } from './lib/print-sheet';
import { defaultPaperTheme, jobCounts, paperCss, paperMarkup, periodText, rosterWorkbook, type PaperTheme, type RosterData } from './lib/staff-year-roster';
import './StaffYearRoster.css';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

// The printed sheet uses the system's own purple, read from :root so it follows theme changes.
function liveTheme(): PaperTheme {
  const style = getComputedStyle(document.documentElement), read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    accent: read('--accent-strong', defaultPaperTheme.accent), accentSoft: read('--surface-tint-strong', defaultPaperTheme.accentSoft),
    text: read('--text-strong', defaultPaperTheme.text), line: read('--line-strong', defaultPaperTheme.line), muted: read('--text-tertiary', defaultPaperTheme.muted),
  };
}

export default function StaffYearRoster({ onOpenStaffDirectory }: { onOpenStaffDirectory: () => void }) {
  // Evaluations usually cover the previous year.
  const [year, setYear] = useState(() => Number(today().slice(0, 4)) - 1);
  const [data, setData] = useState<RosterData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [job, setJob] = useState(''), [tab, setTab] = useState<'roster' | 'review' | 'paper'>('roster'), [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    requestJson<RosterData>(`/api/work/staff-year-roster/${year}`)
      .then(value => { if (live) setData(value); })
      .catch(cause => { if (live) { setData(null); setError(failure(cause, '근무자 명단을 불러오지 못했습니다.')); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [year, reload]);

  const jobs = useMemo(() => [...new Set((data?.rows ?? []).map(row => row.job || '직종 미기재'))], [data]);
  useEffect(() => { if (job && !jobs.includes(job)) setJob(''); }, [jobs, job]);
  const rows = useMemo(() => (data?.rows ?? []).filter(row => !job || (row.job || '직종 미기재') === job), [data, job]);
  const counts = jobCounts(rows);
  const paper = useMemo(() => data ? { css: paperCss(liveTheme()), markup: paperMarkup(data, rows, today(), job) } : null, [data, rows, job]);
  const ready = Boolean(data) && !loading && rows.length > 0;

  const print = () => { if (paper) printSheet(`${year}년도 근무자 명단`, paper.css, paper.markup); };
  const reviewCount = data?.needsReview.length ?? 0, excludedCount = data?.needsReview.filter(item => !item.inRoster).length ?? 0;

  async function downloadExcel() {
    if (!data) return;
    setBusy(true); setError('');
    try {
      const buffer = await rosterWorkbook(data, rows);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url; link.download = `근무자명단_${data.year}${job ? `_${job}` : ''}.xlsx`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (cause) { setError(failure(cause, '엑셀 파일을 만들지 못했습니다.')); }
    finally { setBusy(false); }
  }

  return <section className="year-roster" aria-label="연도별 근무자 명단">
    <PageHeading guide="staffYearRoster" title="연도별 근무자 명단" description="그해 하루라도 재직한 직원을 입사일·퇴사일로 모읍니다. 기관 평가 제출용으로 인쇄하거나 엑셀로 받습니다.">
      <button type="button" className="secondary-button" disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={16} />새로고침</button>
      {/* A blank form in the same layout, for filling in by hand or in 한글 when the system is down: in the heading so it shows even when the roster fails to load. Made by scripts/generate-staff-year-roster-hwpx.py. */}
      <a className="secondary-button" href="/templates/staff-year-roster-form.hwpx" download="연도별_근무자_명단_빈서식.hwpx" title="시스템을 쓸 수 없을 때 한글(2014 이상)에서 채우는 빈 서식입니다."><FileText size={16} />빈 서식(한글)</a>
      <button type="button" className="primary-button" disabled={!ready} onClick={print}><Printer size={16} />명단 인쇄</button>
    </PageHeading>

    <div className="year-roster-toolbar">
      <div className="year-roster-year">
        <button type="button" className="secondary-button" aria-label="이전 연도" disabled={loading} onClick={() => setYear(value => value - 1)}><ChevronLeft size={18} /></button>
        <strong aria-live="polite">{year}년</strong>
        <button type="button" className="secondary-button" aria-label="다음 연도" disabled={loading} onClick={() => setYear(value => value + 1)}><ChevronRight size={18} /></button>
      </div>
      <label>직종<select value={job} onChange={event => setJob(event.target.value)}>
        <option value="">전체 직종</option>
        {jobs.map(item => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <div className="year-roster-summary" aria-label="인원 요약">
        <span>총 <strong>{rows.length}</strong>명</span>
        {counts.map(item => <span key={item.job}>{item.job} <strong>{item.count}</strong>명</span>)}
      </div>
    </div>
    <p className="year-roster-basis">기준 기간 {year}-01-01 ~ {year}-12-31 · 입사일이 기간 끝 이전이고, 퇴사일이 없거나 기간 시작 이후인 직원</p>

    {error && <p role="alert" className="work-day-error">{error}</p>}
    <nav className="app-navigation-tabs year-roster-tabs" aria-label="근무자 명단 보기">
      <button type="button" aria-current={tab === 'roster' ? 'page' : undefined} onClick={() => setTab('roster')}><ListChecks size={15} />명단<small>{rows.length}명</small></button>
      <button type="button" className={reviewCount ? 'has-issue' : 'is-quiet'} aria-current={tab === 'review' ? 'page' : undefined} onClick={() => setTab('review')}><TriangleAlert size={15} />날짜 확인 필요{reviewCount > 0 && <small>{reviewCount}명</small>}</button>
      <button type="button" aria-current={tab === 'paper' ? 'page' : undefined} onClick={() => setTab('paper')}><Eye size={15} />공문 미리보기</button>
    </nav>

    {loading && !data ? <p role="status">근무자 명단을 불러오는 중입니다.</p> : data && <>
      {tab === 'roster' && (rows.length === 0
        ? <p className="year-roster-empty">{year}년에 재직한 직원이 없습니다. 직원 기초정보의 입사일·퇴사일을 확인해 주세요.</p>
        : <>
          {excludedCount > 0 && <p className="year-roster-hint is-warning">날짜를 확인해야 하는 직원 {excludedCount}명은 이 명단에 들어 있지 않습니다. <button type="button" className="year-roster-link" onClick={() => setTab('review')}>확인하러 가기</button></p>}
          <div className="year-roster-scroll wide-table-scroll">
            <table className="year-roster-table">
              <caption className="sr-only">{year}년 근무자 명단</caption>
              <thead><tr>
                <th scope="col" className="is-number">연번</th><th scope="col">성명</th><th scope="col">생년월일</th><th scope="col">직종</th>
                <th scope="col">입사일</th><th scope="col">퇴사일</th><th scope="col">{year}년 근무 기간</th><th scope="col" className="is-number">개월</th><th scope="col">비고</th>
              </tr></thead>
              <tbody>{rows.map((row, index) => <tr key={row.key}>
                <td className="is-number">{index + 1}</td><th scope="row">{row.name}</th><td>{row.birthDate}</td><td>{row.job}</td>
                <td>{row.start}</td><td>{row.end || <span className="year-roster-current">재직 중</span>}</td><td>{periodText(row)}</td>
                <td className="is-number">{row.months}</td>
                <td>{row.notes.map(note => <span key={note} className="year-roster-note">{note}</span>)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className="year-roster-hint">정렬 규칙: 시설장 → 사회복지사 → 사무원 → 요양보호사 → 그 밖의 직종. 같은 직종 안에서는 입사일이 빠른 순입니다.</p>
        </>)}

      {tab === 'review' && (reviewCount === 0
        ? <p className="year-roster-empty">{year}년 명단에서 날짜를 확인할 직원이 없습니다.</p>
        : <section className="year-roster-review" aria-labelledby="year-roster-review-title">
          <div className="year-roster-review-head">
            <h2 id="year-roster-review-title">날짜 확인 필요 {reviewCount}명</h2>
            <p>날짜가 비었거나 맞지 않은 직원은 명단·인쇄·엑셀에서 빠집니다. ‘명단에 포함됨’ 표시가 있는 직원은 명단에 들어갔지만 내용을 확인해야 합니다. 직원 기초정보에서 고친 뒤 새로고침해 주세요.</p>
            <button type="button" className="secondary-button" onClick={onOpenStaffDirectory}>직원 기초정보 열기</button>
          </div>
          <ul>{data.needsReview.map(item => <li key={item.key + item.reason}>
            <strong>{item.name}</strong>{item.inRoster && <span className="year-roster-included">명단에 포함됨</span>}<span>{[item.birthDate, item.job].filter(Boolean).join(' · ')}{!item.profileId ? ' · 근로계약만 있음' : ''}</span>
            <em>{item.reason}</em>
          </li>)}</ul>
        </section>)}

      {tab === 'paper' && <>
        <div className="year-roster-paper-actions">
          <p>{data.institution.name
            ? '기관명·주소·대표자는 본인부담금 화면의 ‘기관 공통정보’에서 가져옵니다.'
            : '본인부담금 화면의 ‘기관 공통정보’에 기관 정보가 없어 머리에 ‘기관명’이 찍힙니다.'}</p>
          <button type="button" className="secondary-button" disabled={!ready || busy} onClick={() => void downloadExcel()}><FileSpreadsheet size={16} />{busy ? '만드는 중…' : '엑셀 내려받기'}</button>
          <button type="button" className="primary-button" disabled={!ready} onClick={print}><Printer size={16} />이대로 인쇄</button>
        </div>
        {ready && paper ? <div className="year-roster-preview">
          <iframe title={`${year}년도 근무자 명단 미리보기`} srcDoc={`<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${paper.css}
html{background:#e9e5ee}body{width:210mm;min-height:297mm;margin:16px auto;padding:16mm 14mm 14mm;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.15)}</style></head><body>${paper.markup}</body></html>`} />
        </div> : <p className="year-roster-empty">명단에 직원이 없어 미리볼 공문이 없습니다.</p>}
      </>}
    </>}
  </section>;
}
