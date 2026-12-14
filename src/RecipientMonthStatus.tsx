import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, FileSpreadsheet, FileText, Printer, RefreshCw, Table2 } from 'lucide-react';
import { requestJson } from './storage';
import { printSheet } from './lib/print-sheet';
import { liveTheme, previewDocument } from './lib/official-paper';
import { cellMark, contractText, monthCounts, monthPaperCss, monthPaperMarkup, monthTitle, monthWorkbook, type MonthData } from './lib/recipient-year-status';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
export function shiftMonth(month: string, by: number) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + by;
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
}

// 월별 수급자 현황: the recipients of one month (이 달의 수급자) with 인정번호·감경구분·서비스 구분·
// 계약 기간, whether a caregiver is matched (○/△, never who) and the month's 라운딩.
export default function RecipientMonthStatus({ month, onMonthChange, onOpenServices }: { month: string; onMonthChange: (month: string) => void; onOpenServices: () => void }) {
  const [data, setData] = useState<MonthData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'table' | 'paper'>('table'), [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    requestJson<MonthData>(`/api/work/recipient-month-status/${month}`)
      .then(value => { if (live) setData(value); })
      .catch(cause => { if (live) { setData(null); setError(failure(cause, '월별 수급자 현황을 불러오지 못했습니다.')); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [month, reload]);

  const rows = data?.rows ?? [], counts = monthCounts(rows), title = monthTitle(month);
  const ready = Boolean(data) && !loading && rows.length > 0;
  const paper = useMemo(() => data ? { css: monthPaperCss(liveTheme()), markup: monthPaperMarkup(data, today()) } : null, [data]);
  const print = () => { if (paper) printSheet(`${title} 수급자 현황`, paper.css, paper.markup); };

  async function downloadExcel() {
    if (!data) return;
    setBusy(true); setError('');
    try {
      const buffer = await monthWorkbook(data);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url; link.download = `수급자현황_${month}.xlsx`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (cause) { setError(failure(cause, '엑셀 파일을 만들지 못했습니다.')); }
    finally { setBusy(false); }
  }

  return <>
    <div className="year-roster-toolbar">
      <div className="year-roster-year">
        <button type="button" className="secondary-button" aria-label="이전 달" disabled={loading} onClick={() => onMonthChange(shiftMonth(month, -1))}><ChevronLeft size={18} /></button>
        <strong aria-live="polite">{title}</strong>
        <button type="button" className="secondary-button" aria-label="다음 달" disabled={loading} onClick={() => onMonthChange(shiftMonth(month, 1))}><ChevronRight size={18} /></button>
      </div>
      <div className="year-roster-summary" aria-label="월별 요약">
        <span>수급자 <strong>{counts.total}</strong>명</span>
        <span>매칭 <strong>{counts.matched}</strong></span>
        <span className={counts.unmatched ? 'is-alert' : ''}>미매칭 <strong>{counts.unmatched}</strong></span>
        <span>방문완료 <strong>{counts.visited}</strong></span>
      </div>
      <div className="year-status-actions">
        <button type="button" className="secondary-button" disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={16} />새로고침</button>
        {/* Blank form for when the system is down; outside the loaded data so it always shows. Made by scripts/generate-recipient-month-status-hwpx.py. */}
        <a className="secondary-button" href="/templates/recipient-month-status-form.hwpx" download="월별_수급자_현황_빈서식.hwpx" title="시스템을 쓸 수 없을 때 한글(2014 이상)에서 채우는 빈 서식입니다."><FileText size={16} />빈 서식(한글)</a>
        <button type="button" className="secondary-button" disabled={!ready || busy} onClick={() => void downloadExcel()}><FileSpreadsheet size={16} />{busy ? '만드는 중…' : '엑셀 내려받기'}</button>
        <button type="button" className="primary-button" disabled={!ready} onClick={print}><Printer size={16} />월별 현황 인쇄</button>
      </div>
    </div>
    <p className="year-roster-basis">서비스 관리에서 ‘이 달의 수급자’로 선정한 수급자입니다. 매칭은 {cellMark.matched} 연결 · {cellMark.unmatched} 미연결로만 표시하고 요양보호사 이름은 적지 않습니다. 계약 기간은 이용계약 시작~만료입니다.</p>
    {data && !data.saved && <p className="year-roster-hint is-warning">{title}은 이 달의 수급자를 아직 저장하지 않았습니다. <button type="button" className="year-roster-link" onClick={onOpenServices}>서비스 관리에서 선정하기</button></p>}
    {error && <p role="alert" className="work-day-error">{error}</p>}

    <nav className="app-navigation-tabs year-roster-tabs" aria-label="월별 현황 보기">
      <button type="button" aria-current={tab === 'table' ? 'page' : undefined} onClick={() => setTab('table')}><Table2 size={15} />월별 현황표<small>{rows.length}명</small></button>
      <button type="button" aria-current={tab === 'paper' ? 'page' : undefined} onClick={() => setTab('paper')}><Eye size={15} />공문 미리보기</button>
    </nav>

    {loading && !data ? <p role="status">월별 수급자 현황을 불러오는 중입니다.</p> : data && <>
      {tab === 'table' && (rows.length === 0
        ? <p className="year-roster-empty">{title}에 선정된 수급자가 없습니다.</p>
        : <div className="year-roster-scroll wide-table-scroll">
          <table className="year-status-table year-status-month-table">
            <caption className="sr-only">{title} 수급자 현황</caption>
            <thead><tr>
              <th scope="col" className="is-number">연번</th><th scope="col" className="year-status-name">성명</th><th scope="col">생년월일</th><th scope="col">등급</th>
              <th scope="col">인정번호</th><th scope="col">감경구분</th><th scope="col">서비스 구분</th><th scope="col">계약 기간</th>
              <th scope="col">매칭</th><th scope="col">라운딩</th><th scope="col">방문일</th><th scope="col">담당자</th>
            </tr></thead>
            <tbody>{rows.map((row, index) => <tr key={row.id}>
              <td className="is-number">{index + 1}</td><th scope="row" className="year-status-name">{row.name}</th><td>{row.birthDate}</td><td>{row.careGrade}</td>
              <td>{row.careNumber}</td><td>{row.reductionType}</td><td>{row.serviceType}</td><td>{contractText(row)}</td>
              <td className={`year-status-cell is-${row.matched ? 'matched' : 'unmatched'}`} aria-label={row.matched ? '매칭' : '미매칭'}>{row.matched ? cellMark.matched : cellMark.unmatched}</td>
              <td><span className={`year-status-rounding is-${row.rounding.status}`}>{row.rounding.label}</span></td><td>{row.rounding.date}</td><td>{row.rounding.assignee}</td>
            </tr>)}</tbody>
          </table>
        </div>)}

      {tab === 'paper' && (ready && paper
        ? <div className="year-roster-preview year-status-preview">
          <iframe title={`${title} 수급자 현황 미리보기`} srcDoc={previewDocument(paper.css, paper.markup, { width: '297mm', height: '210mm', padding: '12mm 12mm 10mm' })} />
        </div>
        : <p className="year-roster-empty">{title}에 선정된 수급자가 없어 미리볼 공문이 없습니다.</p>)}
    </>}
  </>;
}
