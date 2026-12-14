import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, FileSpreadsheet, FileText, Plus, Printer, RefreshCw, Table2, TriangleAlert } from 'lucide-react';
import { requestJson } from './storage';
import { printSheet } from './lib/print-sheet';
import { liveTheme, previewDocument } from './lib/official-paper';
import {
  cellKey, effectiveCell, legend, markOf, paperCss, paperMarkup, saveBody, statusWorkbook,
  type CellChange, type StatusCell, type StatusData, type StatusRow,
} from './lib/recipient-year-status';
import RecipientStatusCellEditor, { type LinkedWorker, type ServiceWorker } from './RecipientStatusCellEditor';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const monthLabel = (month: string) => `${Number(month.slice(5))}월`;
type MonthRows = { rows: { id: string; checked: boolean; workers: LinkedWorker[] }[] };
const sameWorkers = (a: LinkedWorker[] | { workerId: string; serviceType: string }[], b: { workerId: string; serviceType: string }[]) =>
  a.length === b.length && a.every(item => b.some(other => other.workerId === item.workerId && other.serviceType === item.serviceType));

// 연도별 수급자 현황 with editable cells: a cell opens RecipientStatusCellEditor; changes are staged
// (dashed cell, 저장 전) and saved together through PUT /api/work/recipient-year-status/:year, which
// writes the same records as 서비스 관리·서비스 매칭.
export default function RecipientYearStatus({ year, onYearChange, onOpenMonth, onOpenMatching, onDirty }: {
  year: number; onYearChange: (year: number) => void; onOpenMonth: (month: string) => void; onOpenMatching: () => void; onDirty: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<StatusData | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'table' | 'unmatched' | 'paper'>('table'), [reload, setReload] = useState(0);
  const [pending, setPending] = useState<Map<string, CellChange>>(new Map());
  const [added, setAdded] = useState<string[]>([]), [adding, setAdding] = useState('');
  const [editing, setEditing] = useState<{ month: string; row: StatusRow; index: number } | null>(null);
  const [monthRows, setMonthRows] = useState<Record<string, MonthRows>>({});
  const [workers, setWorkers] = useState<ServiceWorker[] | null>(null), [dialogError, setDialogError] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    requestJson<StatusData>(`/api/work/recipient-year-status/${year}`)
      .then(value => { if (live) { setData(value); setPending(new Map()); setAdded([]); setMonthRows({}); } })
      .catch(cause => { if (live) { setData(null); setError(failure(cause, '수급자 현황을 불러오지 못했습니다.')); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [year, reload]);
  useEffect(() => { onDirty(pending.size > 0); return () => onDirty(false); }, [pending, onDirty]);

  // Rows on screen: the saved table plus recipients added here but not saved yet.
  const rows = useMemo(() => {
    if (!data) return [];
    const extra = added.filter(id => !data.rows.some(row => row.id === id)).map(id => data.recipients.find(person => person.id === id))
      .filter(Boolean).map(person => ({ ...person!, serviceType: '', cells: Array<StatusCell>(12).fill(null), servedMonths: 0, unmatchedMonths: 0 }));
    return [...data.rows, ...extra];
  }, [data, added]);
  const shown = (row: StatusRow, index: number) => effectiveCell(row.cells[index] ?? null, data ? pending.get(cellKey(data.months[index].month, row.id)) : undefined);
  const columnCounts = (data?.months ?? []).map((_, index) => {
    const cells = rows.map(row => shown(row, index));
    return { served: cells.filter(Boolean).length, unmatched: cells.filter(cell => cell === 'unmatched').length };
  });
  const savedRows = data?.rows ?? [];
  const ready = Boolean(data) && !loading && savedRows.length > 0 && pending.size === 0;
  const servedTotal = savedRows.reduce((sum, row) => sum + row.servedMonths, 0);
  const unmatchedCount = data?.unmatched.length ?? 0;
  const unsaved = (data?.months ?? []).filter(item => !item.saved && item.month <= today().slice(0, 7));
  const paper = useMemo(() => data ? { css: paperCss(liveTheme()), markup: paperMarkup(data, today()) } : null, [data]);
  const print = () => { if (paper) printSheet(`${year}년도 월별 수급자 현황`, paper.css, paper.markup); };
  const byMonth = useMemo(() => {
    const groups = new Map<string, StatusData['unmatched']>();
    for (const item of data?.unmatched ?? []) groups.set(item.month, [...(groups.get(item.month) ?? []), item]);
    return [...groups];
  }, [data]);
  const candidates = (data?.recipients ?? []).filter(person => !rows.some(row => row.id === person.id));

  async function openCell(row: StatusRow, index: number) {
    if (!data) return;
    const month = data.months[index].month;
    setEditing({ month, row, index }); setDialogError('');
    try {
      const loads: Promise<unknown>[] = [];
      if (!monthRows[month]) loads.push(requestJson<MonthRows>(`/api/work/service-month?month=${month}`).then(value => setMonthRows(current => ({ ...current, [month]: value }))));
      if (!workers) loads.push(requestJson<{ workers: ServiceWorker[] }>('/api/work/service-workers').then(value => setWorkers(value.workers)));
      await Promise.all(loads);
    } catch (cause) { setDialogError(failure(cause, '이 달의 매칭을 불러오지 못했습니다.')); }
  }
  const storedWorkers = (month: string, id: string): LinkedWorker[] => monthRows[month]?.rows.find(item => item.id === id)?.workers ?? [];
  function linkedFor(month: string, id: string): LinkedWorker[] {
    const change = pending.get(cellKey(month, id)), stored = storedWorkers(month, id);
    if (!change?.workers) return stored;
    return change.workers.map(item => {
      const known = stored.find(row => row.workerId === item.workerId), worker = workers?.find(row => row.id === item.workerId);
      return { workerId: item.workerId, serviceType: item.serviceType, workerName: known?.workerName ?? worker?.name ?? '', birthDate: known?.birthDate ?? worker?.birthDate ?? '' };
    });
  }
  function apply(change: CellChange) {
    if (!editing) return;
    const { month, row, index } = editing, key = cellKey(month, row.id);
    const wasSelected = (row.cells[index] ?? null) !== null;
    const unchanged = change.selected === wasSelected && (!change.selected || sameWorkers(storedWorkers(month, row.id), change.workers ?? []));
    setPending(current => { const next = new Map(current); if (unchanged) next.delete(key); else next.set(key, change); return next; });
    setEditing(null); setNotice('');
  }
  async function save() {
    if (!data || !pending.size) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await requestJson<StatusData>(`/api/work/recipient-year-status/${year}`, { method: 'PUT', body: JSON.stringify(saveBody(data, pending)) });
      const count = pending.size;
      setData(result); setPending(new Map()); setAdded([]); setMonthRows({});
      setNotice(`${count}칸을 저장했습니다. 서비스 관리·서비스 매칭에도 반영됐습니다.`);
    } catch (cause) { setError(failure(cause, '수급자 현황을 저장하지 못했습니다. 변경 내용은 그대로 있습니다.')); }
    finally { setBusy(false); }
  }
  function moveYear(by: number) {
    if (pending.size && !window.confirm('저장하지 않은 현황표 변경을 버리고 연도를 바꿀까요?')) return;
    onYearChange(year + by);
  }

  async function downloadExcel() {
    if (!data) return;
    setBusy(true); setError('');
    try {
      const buffer = await statusWorkbook(data);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url; link.download = `수급자현황_${data.year}.xlsx`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (cause) { setError(failure(cause, '엑셀 파일을 만들지 못했습니다.')); }
    finally { setBusy(false); }
  }

  const blocked = pending.size ? '저장하지 않은 변경이 있습니다. 저장한 뒤 인쇄해 주세요.' : undefined;
  return <>
    <div className="year-roster-toolbar">
      <div className="year-roster-year">
        <button type="button" className="secondary-button" aria-label="이전 연도" disabled={loading || busy} onClick={() => moveYear(-1)}><ChevronLeft size={18} /></button>
        <strong aria-live="polite">{year}년</strong>
        <button type="button" className="secondary-button" aria-label="다음 연도" disabled={loading || busy} onClick={() => moveYear(1)}><ChevronRight size={18} /></button>
      </div>
      <div className="year-roster-summary" aria-label="현황 요약">
        <span>이용 수급자 <strong>{savedRows.length}</strong>명</span>
        <span>연인원 <strong>{servedTotal}</strong>명</span>
        <span className={unmatchedCount ? 'is-alert' : ''}>미매칭 <strong>{unmatchedCount}</strong>건</span>
      </div>
      <div className="year-status-actions">
        <button type="button" className="secondary-button" disabled={loading || busy} onClick={() => { if (!pending.size || window.confirm('저장하지 않은 변경을 버리고 다시 불러올까요?')) setReload(value => value + 1); }}><RefreshCw size={16} />새로고침</button>
        {/* Blank form for when the system is down; outside the loaded data so it always shows. Made by scripts/generate-recipient-year-status-hwpx.py. */}
        <a className="secondary-button" href="/templates/recipient-year-status-form.hwpx" download="연도별_수급자_현황_빈서식.hwpx" title="시스템을 쓸 수 없을 때 한글(2014 이상)에서 채우는 빈 서식입니다."><FileText size={16} />빈 서식(한글)</a>
        <button type="button" className="primary-button" disabled={!ready} title={blocked} onClick={print}><Printer size={16} />현황 인쇄</button>
      </div>
    </div>
    <p className="year-roster-basis">표시: {legend}. 칸을 누르면 그달 선정과 요양보호사 연결을 고칠 수 있고, 월 이름을 누르면 그달 월별 현황으로 갑니다.</p>
    {unsaved.length > 0 && <p className="year-roster-hint is-warning">{unsaved.map(item => monthLabel(item.month)).join(', ')}은 이 달의 수급자를 저장하지 않아 비어 있습니다.</p>}
    {error && <p role="alert" className="work-day-error">{error}</p>}
    {notice && <p role="status" className="work-notice">{notice}</p>}

    {pending.size > 0 && <div className="year-status-save-bar" role="region" aria-label="저장하지 않은 현황표 변경">
      <span>저장하지 않은 변경 {pending.size}칸</span>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => { if (window.confirm('저장하지 않은 변경을 모두 취소할까요?')) { setPending(new Map()); setAdded([]); } }}>모두 취소</button>
      <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>{busy ? '저장 중…' : `${pending.size}칸 한 번에 저장`}</button>
    </div>}

    <nav className="app-navigation-tabs year-roster-tabs" aria-label="연도별 현황 보기">
      <button type="button" aria-current={tab === 'table' ? 'page' : undefined} onClick={() => setTab('table')}><Table2 size={15} />현황표<small>{rows.length}명</small></button>
      <button type="button" className={unmatchedCount ? 'has-issue' : 'is-quiet'} aria-current={tab === 'unmatched' ? 'page' : undefined} onClick={() => setTab('unmatched')}><TriangleAlert size={15} />미매칭 확인{unmatchedCount > 0 && <small>{unmatchedCount}건</small>}</button>
      <button type="button" aria-current={tab === 'paper' ? 'page' : undefined} onClick={() => setTab('paper')}><Eye size={15} />공문 미리보기</button>
    </nav>

    {loading && !data ? <p role="status">수급자 현황을 불러오는 중입니다.</p> : data && <>
      {tab === 'table' && <>
        {rows.length === 0 && <p className="year-roster-empty">{year}년에 ‘이 달의 수급자’로 저장한 달이 없습니다. 아래에서 수급자를 추가해 칸을 눌러 선정하거나, 서비스 관리에서 달마다 선택해 주세요.</p>}
        {rows.length > 0 && <div className="year-roster-scroll wide-table-scroll">
          <table className="year-status-table">
            <caption className="sr-only">{year}년 월별 수급자 현황</caption>
            <thead><tr>
              <th scope="col" className="is-number">연번</th><th scope="col" className="year-status-name">성명</th><th scope="col">생년월일</th><th scope="col">등급</th>
              {data.months.map(item => <th scope="col" key={item.month} className="year-status-month">
                <button type="button" className="year-status-month-link" title={`${monthLabel(item.month)} 월별 현황 보기`} onClick={() => onOpenMonth(item.month)}>{monthLabel(item.month)}</button>
                {!item.saved && <small>미등록</small>}
              </th>)}
              <th scope="col" className="is-number">이용</th><th scope="col" className="is-number">미매칭</th>
            </tr></thead>
            <tbody>{rows.map((row, index) => {
              const cells = data.months.map((_, month) => shown(row, month));
              return <tr key={row.id}>
                <td className="is-number">{index + 1}</td><th scope="row" className="year-status-name">{row.name}</th><td>{row.birthDate}</td><td>{row.careGrade}</td>
                {cells.map((cell, month) => {
                  const isPending = pending.has(cellKey(data.months[month].month, row.id));
                  return <td key={month} className={`year-status-cell${cell ? ' is-' + cell : ''}${isPending ? ' is-pending' : ''}`}>
                    <button type="button" className="year-status-cell-button" disabled={busy} onClick={() => void openCell(row, month)}
                      aria-label={`${row.name} ${monthLabel(data.months[month].month)} ${cell === 'matched' ? '매칭' : cell === 'unmatched' ? '미매칭' : '이용 없음'}${isPending ? ' 저장 전' : ''} 고치기`}>{markOf(cell)}</button>
                  </td>;
                })}
                <td className="is-number">{cells.filter(Boolean).length}</td>
                <td className={`is-number${cells.some(cell => cell === 'unmatched') ? ' is-alert' : ''}`}>{cells.filter(cell => cell === 'unmatched').length || ''}</td>
              </tr>;
            })}</tbody>
            <tfoot>
              <tr><th scope="row" colSpan={4}>월별 이용 인원</th>{data.months.map((item, index) => <td key={item.month}>{item.saved || columnCounts[index].served ? columnCounts[index].served : '—'}</td>)}<td className="is-number">{columnCounts.reduce((sum, item) => sum + item.served, 0)}</td><td /></tr>
              <tr><th scope="row" colSpan={4}>월별 미매칭</th>{data.months.map((item, index) => <td key={item.month} className={columnCounts[index].unmatched ? 'is-alert' : ''}>{columnCounts[index].unmatched || ''}</td>)}<td /><td className="is-number is-alert">{columnCounts.reduce((sum, item) => sum + item.unmatched, 0) || ''}</td></tr>
            </tfoot>
          </table>
        </div>}
        <div className="year-status-add">
          <select aria-label="현황표에 추가할 수급자" value={adding} onChange={event => setAdding(event.target.value)}>
            <option value="">현황표에 없는 수급자 선택</option>
            {candidates.map(person => <option key={person.id} value={person.id}>{person.name}{person.birthDate ? ` · ${person.birthDate}` : ''}{person.careGrade ? ` · ${person.careGrade}` : ''}</option>)}
          </select>
          <button type="button" className="secondary-button" disabled={!adding || busy} onClick={() => { setAdded(value => [...value, adding]); setAdding(''); }}><Plus size={15} />수급자 추가</button>
          <small>추가한 줄은 칸을 눌러 선정해야 저장됩니다.</small>
        </div>
      </>}

      {tab === 'unmatched' && (unmatchedCount === 0
        ? <p className="year-roster-empty">{year}년에 요양보호사가 매칭되지 않은 달이 없습니다.</p>
        : <section className="year-roster-review" aria-labelledby="year-status-unmatched-title">
          <div className="year-roster-review-head">
            <h2 id="year-status-unmatched-title">미매칭 {unmatchedCount}건</h2>
            <p>이 달의 수급자로 선정됐지만 요양보호사가 연결되지 않은 달입니다. 현황표에서 그 칸을 눌러 바로 연결하거나 서비스 매칭에서 연결해 주세요.</p>
            <button type="button" className="secondary-button" onClick={onOpenMatching}>서비스 매칭 열기</button>
          </div>
          <ul>{byMonth.map(([month, items]) => <li key={month} className="year-status-unmatched-month">
            <strong>{Number(month.slice(0, 4))}년 {monthLabel(month)}</strong><span>{items.length}명</span>
            <em>{items.map(item => item.name).join(', ')}</em>
          </li>)}</ul>
        </section>)}

      {tab === 'paper' && <>
        <div className="year-roster-paper-actions">
          <p>{pending.size ? '저장하지 않은 변경은 공문에 들어가지 않습니다. 저장한 뒤 인쇄해 주세요.' : data.institution.name
            ? 'A4 가로로 인쇄됩니다. 기관명·주소·대표자는 본인부담금 화면의 ‘기관 공통정보’에서 가져옵니다.'
            : '본인부담금 화면의 ‘기관 공통정보’에 기관 정보가 없어 머리에 ‘기관명’이 찍힙니다.'}</p>
          <button type="button" className="secondary-button" disabled={!ready || busy} title={blocked} onClick={() => void downloadExcel()}><FileSpreadsheet size={16} />{busy ? '만드는 중…' : '엑셀 내려받기'}</button>
          <button type="button" className="primary-button" disabled={!ready} title={blocked} onClick={print}><Printer size={16} />이대로 인쇄</button>
        </div>
        {savedRows.length > 0 && paper ? <div className="year-roster-preview year-status-preview">
          <iframe title={`${year}년도 월별 수급자 현황 미리보기`} srcDoc={previewDocument(paper.css, paper.markup, { width: '297mm', height: '210mm', padding: '12mm 12mm 10mm' })} />
        </div> : <p className="year-roster-empty">현황표에 수급자가 없어 미리볼 공문이 없습니다.</p>}
      </>}
    </>}

    {editing && data && <RecipientStatusCellEditor
      key={`${editing.month}|${editing.row.id}|${monthRows[editing.month] && workers ? 'ready' : 'loading'}`}
      title={`${editing.row.name} · ${Number(editing.month.slice(0, 4))}년 ${monthLabel(editing.month)}`}
      selected={shown(editing.row, editing.index) !== null}
      linked={linkedFor(editing.month, editing.row.id)} workers={workers ?? []}
      loading={!(monthRows[editing.month] && workers) && !dialogError} error={dialogError}
      onApply={apply} onClose={() => setEditing(null)} />}
  </>;
}
