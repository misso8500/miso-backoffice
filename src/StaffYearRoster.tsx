import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Eye, FileSpreadsheet, FileText, ListChecks, Printer, RefreshCw, TriangleAlert } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { printSheet } from './lib/print-sheet';
import { documentsBlankForm, documentsFileName, documentsPaperCss, orientationLabels, type PaperOrientation, documentsPaperMarkup, documentsSummary, documentsTitle, documentsWorkbook, jobCounts, loadYearDocuments, paperCss, paperMarkup, rosterWorkbook, type DocColumn, type PersonDocs, type RosterData, type RosterRow, type YearDocuments } from './lib/staff-year-roster';
import RosterDocumentDialog, { docColumns } from './RosterDocumentDialog';
import { liveTheme, previewDocument } from './lib/official-paper';
import './StaffYearRoster.css';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const clock = (iso: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

// 드라이브 정리 규칙 (docs/superpowers/specs/2026-12-16-roster-documents-design.md).
function DriveGuide() {
  return <details className="year-roster-drive-guide">
    <summary>드라이브 정리 규칙</summary>
    <p>직원 폴더 안에 <strong>공통</strong> 폴더와 <strong>연도</strong> 폴더를 만듭니다. 건강검진·근로계약서·범죄조회는 해마다 새로 받아 그해 폴더에 넣고, 자격증은 공통 폴더에 한 번 넣습니다. 종류는 파일 이름으로 알아봅니다.</p>
    <pre>{`{직원 폴더}/
  공통/      요양보호사자격증.jpg
  2025/      건강검진_1.jpg, 근로계약서_1.jpg, 범죄경력회보서.jpg, 장애인학대회신서.jpg, 노인학대회신서.jpg
  2026/      …`}</pre>
    <p>파일 이름 예: <code>근로계약서_1.jpg</code> <code>범죄경력회보서.jpg</code> <code>장애인학대회신서.jpg</code> <code>노인학대회신서.jpg</code> <code>건강검진_1.jpg</code> <code>요양보호사자격증.jpg</code></p>
    <p>기준: 자격증 1장 이상 · 건강검진 1~4장 · 범죄조회 세 가지 각 1장 · 근로계약서 3장. 연도 폴더 밖의 파일은 ‘연도 미지정’으로 따로 셉니다.</p>
  </details>;
}

export default function StaffYearRoster({ onOpenStaffDirectory }: { onOpenStaffDirectory: () => void }) {
  // Evaluations usually cover the previous year.
  const [year, setYear] = useState(() => Number(today().slice(0, 4)) - 1);
  const [data, setData] = useState<RosterData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [job, setJob] = useState(''), [tab, setTab] = useState<'roster' | 'review' | 'paper'>('roster'), [reload, setReload] = useState(0);
  // 서류 확인 for the shown year. A newer request (year change, 새로 확인) aborts the older one.
  const [docs, setDocs] = useState<YearDocuments | null>(null), [docsError, setDocsError] = useState('');
  // [새로 확인] bumps docsTick and sets refreshNext; the next request consumes it, so later year changes use the cache.
  const [docsTick, setDocsTick] = useState(0);
  const refreshNext = useRef(false);
  // The request the screen is waiting on, so printing before it answers reuses it instead of asking again.
  const docsRequest = useRef<{ year: number; promise: Promise<YearDocuments> } | null>(null);
  const [output, setOutput] = useState<'' | 'print' | 'excel'>('');
  const [opened, setOpened] = useState<{ row: RosterRow; column: DocColumn } | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    requestJson<RosterData>(`/api/work/staff-year-roster/${year}`)
      .then(value => { if (live) setData(value); })
      .catch(cause => { if (live) { setData(null); setError(failure(cause, '근무자 명단을 불러오지 못했습니다.')); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [year, reload]);

  useEffect(() => {
    const controller = new AbortController();
    setDocs(null); setDocsError(''); setOpened(null);
    const refresh = refreshNext.current;
    refreshNext.current = false;
    const promise = loadYearDocuments(year, refresh, controller.signal);
    docsRequest.current = { year, promise };
    promise
      .then(value => { if (!controller.signal.aborted) setDocs(value); })
      .catch(cause => { if (!controller.signal.aborted) setDocsError(failure(cause, '서류를 확인하지 못했습니다.')); });
    return () => controller.abort();
  }, [year, reload, docsTick]);

  const jobs = useMemo(() => [...new Set((data?.rows ?? []).map(row => row.job || '직종 미기재'))], [data]);
  useEffect(() => { if (job && !jobs.includes(job)) setJob(''); }, [jobs, job]);
  const rows = useMemo(() => (data?.rows ?? []).filter(row => !job || (row.job || '직종 미기재') === job), [data, job]);
  const counts = jobCounts(rows);
  const paper = useMemo(() => data ? { css: paperCss(liveTheme()), markup: paperMarkup(data, rows, today(), job) } : null, [data, rows, job]);
  const ready = Boolean(data) && !loading && rows.length > 0;

  const docsOf = (row: RosterRow): PersonDocs | undefined => docs?.year === year ? docs.people[row.key] : undefined;
  const docSummary = useMemo(() => documentsSummary(docs?.year === year ? docs : null, rows), [rows, docs, year]);

  function docCells(row: RosterRow) {
    const person = docsOf(row);
    if (!person) return docColumns.map(column => <td key={column.id} className="year-roster-doc is-pending">{docsError ? '—' : '확인 중…'}</td>);
    if (person.status === 'no-folder') return <td colSpan={4} className="year-roster-doc is-none">폴더 없음</td>;
    if (person.status === 'error') return <td colSpan={4} className="year-roster-doc is-error" title={person.message}>읽기 실패 · [새로 확인]으로 다시 시도</td>;
    return docColumns.map(column => {
      const cell = person[column.id];
      return <td key={column.id} className="year-roster-doc">
        <button type="button" className={cell.ok ? 'is-ok' : 'is-missing'} aria-label={`${row.name} ${column.label}: ${cell.ok ? '✓' : cell.label}`}
          onClick={() => setOpened({ row, column: column.id })}>{cell.ok ? '✓' : cell.label}</button>
      </td>;
    });
  }

  const print = () => { if (paper) printSheet(`${year}년도 근무자 명단`, paper.css, paper.markup); };
  const reviewCount = data?.needsReview.length ?? 0, excludedCount = data?.needsReview.filter(item => !item.inRoster).length ?? 0;

  function saveWorkbook(buffer: ArrayBuffer, fileName: string) {
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url; link.download = fileName;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // 공문 미리보기 tab: the evaluation letter as Excel.
  async function downloadExcel() {
    if (!data) return;
    setBusy(true); setError('');
    try { saveWorkbook(await rosterWorkbook(data, rows), `근무자명단_${data.year}${job ? `_${job}` : ''}.xlsx`); }
    catch (cause) { setError(failure(cause, '엑셀 파일을 만들지 못했습니다.')); }
    finally { setBusy(false); }
  }

  const [orientation, setOrientation] = useState<PaperOrientation>('landscape');
  const blankForm = documentsBlankForm(orientation);

  // 서류 결과 shown on screen; if they have not arrived, wait for the screen's own request (no forced refresh).
  async function documentsFor(shownYear: number): Promise<YearDocuments> {
    if (docs?.year === shownYear) return docs;
    const pending = docsRequest.current;
    if (pending?.year === shownYear && !docsError) {
      try { return await pending.promise; } catch { /* aborted or failed: ask once more below (the server cache answers fast) */ }
    }
    return await loadYearDocuments(shownYear);
  }

  // Top [명단 인쇄]·[엑셀 내려받기]: the 서류 확인 표 for the shown year and 직종.
  async function outputDocuments(kind: 'print' | 'excel') {
    if (!data || output) return;
    const shown = { data, rows, year, job, orientation };
    setOutput(kind); setError('');
    try {
      const result = await documentsFor(shown.year);
      if (kind === 'print') printSheet(documentsTitle(shown.year, shown.job), documentsPaperCss(liveTheme(), shown.orientation), documentsPaperMarkup(shown.data, result, shown.rows, today(), shown.job));
      else saveWorkbook(await documentsWorkbook(shown.data, result, shown.rows, today(), shown.job, shown.orientation), documentsFileName(shown.year, shown.job));
    } catch (cause) { setError(failure(cause, kind === 'print' ? '서류를 확인하지 못해 인쇄하지 못했습니다.' : '엑셀 파일을 만들지 못했습니다.')); }
    finally { setOutput(''); }
  }

  return <section className="year-roster" aria-label="연도별 근무자 명단">
    <PageHeading guide="staffYearRoster" title="연도별 근무자 명단" description="그해 근무한 직원의 자격증·건강검진·범죄조회·근로계약서 제출 여부를 드라이브 폴더에서 확인합니다. 기관 평가용 공문은 공문 미리보기 탭에서 뽑습니다.">
      <button type="button" className="secondary-button" disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={16} />새로고침</button>
      {/* A blank form in the same layout, for filling in by hand or in 한글 when the system is down: in the heading so it shows even when the roster fails to load. Made by scripts/generate-staff-year-roster-hwpx.py. */}
      {/* 용지 방향: one choice for [명단 인쇄], the Excel page setup and the blank 한글 form. */}
      <div className="year-roster-orientation" role="group" aria-label="용지 방향">
        {(['landscape', 'portrait'] as const).map(value => <button key={value} type="button" className="secondary-button" aria-pressed={orientation === value} onClick={() => setOrientation(value)}>{orientation === value && <Check size={15} aria-hidden="true" />}{orientationLabels[value]}</button>)}
      </div>
      <a className="secondary-button" href={blankForm.href} download={blankForm.download} title={`시스템을 쓸 수 없을 때 한글(2014 이상)에서 채우는 서류 확인 빈 서식입니다(A4 ${orientationLabels[orientation]}).`}><FileText size={16} />빈 서식(한글)<span className="year-roster-orientation-tag">{orientationLabels[orientation]}</span></a>
      <button type="button" className="secondary-button" disabled={!ready || Boolean(output)} aria-busy={output === 'excel'} onClick={() => void outputDocuments('excel')}><FileSpreadsheet size={16} />{output === 'excel' ? '서류 확인 중…' : <>엑셀 내려받기<span className="year-roster-orientation-tag">{orientationLabels[orientation]}</span></>}</button>
      <button type="button" className="primary-button" disabled={!ready || Boolean(output)} aria-busy={output === 'print'} onClick={() => void outputDocuments('print')}><Printer size={16} />{output === 'print' ? '서류 확인 중…' : <>명단 인쇄<span className="year-roster-orientation-tag">{orientationLabels[orientation]}</span></>}</button>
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
          <div className="year-roster-doc-summary" aria-label="서류 확인 요약">
            <span>재직중 <strong>{docSummary.working}</strong> · 입사 <strong>{docSummary.joined}</strong></span>
            <span>서류 완비 <strong>{docs ? docSummary.complete : '–'}</strong> / {rows.length}</span>
            <span>폴더 없음 <strong>{docs ? docSummary.noFolder : '–'}</strong></span>
            {docSummary.unclassified > 0 && <span className="is-warning">분류 안 됨 {docSummary.unclassified}개</span>}
            <span role="status">{docs ? `서류 확인 ${clock(docs.checkedAt)}` : docsError ? '서류 확인 실패' : '서류 확인 중…'}</span>
            <button type="button" className="secondary-button" disabled={!docs && !docsError} onClick={() => { refreshNext.current = true; setDocsTick(value => value + 1); }}><RefreshCw size={15} />새로 확인</button>
          </div>
          {docsError && <p role="alert" className="work-day-error">서류를 확인하지 못했습니다: {docsError}</p>}
          <DriveGuide />
          <div className="year-roster-scroll wide-table-scroll">
            <table className="year-roster-table">
              <caption className="sr-only">{year}년 근무자 서류 확인</caption>
              <thead><tr>
                <th scope="col" className="is-number">연번</th><th scope="col">성명</th><th scope="col">직종</th><th scope="col">재직여부</th>
                {docColumns.map(column => <th key={column.id} scope="col" className="year-roster-doc">{column.label}</th>)}
              </tr></thead>
              <tbody>{rows.map((row, index) => <tr key={row.key}>
                <td className="is-number">{index + 1}</td><th scope="row">{row.name}</th><td>{row.jobLabel}</td>
                <td>{row.status === '입사' ? <span className="year-roster-current">입사</span> : '재직중'}</td>
                {docCells(row)}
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
          <a className="secondary-button" href="/templates/staff-year-roster-form.hwpx" download="연도별_근무자_명단_공문_빈서식.hwpx" title="평가 제출용 공문 모양의 빈 서식입니다(한글 2014 이상)."><FileText size={16} />공문 빈 서식(한글)</a>
          <button type="button" className="primary-button" disabled={!ready} onClick={print}><Printer size={16} />이대로 인쇄</button>
        </div>
        {ready && paper ? <div className="year-roster-preview">
          <iframe title={`${year}년도 근무자 명단 미리보기`} srcDoc={previewDocument(paper.css, paper.markup, { width: '210mm', height: '297mm', padding: '16mm 14mm 14mm' })} />
        </div> : <p className="year-roster-empty">명단에 직원이 없어 미리볼 공문이 없습니다.</p>}
      </>}
    </>}
    {opened && (() => {
      const person = docsOf(opened.row);
      return person && <RosterDocumentDialog person={{ name: opened.row.name, profileId: opened.row.profileId }} year={year} column={opened.column} docs={person} onClose={() => setOpened(null)} />;
    })()}
  </section>;
}
