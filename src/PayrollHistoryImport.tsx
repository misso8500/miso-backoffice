import { useState } from 'react';
import { importPayrollHistory, type HistoryImportMonth, type HistoryImportResult } from './lib/payroll';

/** 서버의 업로드 제한과 같다(base64로 보내므로 본문은 더 커진다). */
const maxBytes = 2 * 1024 * 1024;
const won = (value: number | null | undefined) => value == null ? '-' : value.toLocaleString('ko-KR');
const signed = (value: number | null) => value == null ? '대조 못 함' : value === 0 ? '0' : (value > 0 ? '+' : '') + won(value);
/** 경고에 주민번호 같은 13자리가 섞여 오더라도 화면에는 앞 6자리만 보인다. */
const masked = (text: string) => text.replace(/(\d{6})-?\d{7}/g, '$1-*******');
const monthName = (month: string) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월`;
function shiftMonth(month: string, delta: number) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
const thisMonth = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(new Date());

/** 원본 '계' 행이 없거나 가져온 줄 합과 다르면 그 달은 따로 확인해야 가져온다. */
export const needsCheck = (m: HistoryImportMonth) => !m.sourceTotals || !m.difference || m.difference.gross !== 0 || m.difference.net !== 0;

function stateOf(m: HistoryImportMonth, upTo: string) {
  if (!m.skip) return '가져올 예정';
  if (m.month > upTo) {
    const from = shiftMonth(upTo, 1);
    return `${from.slice(0, 4) === m.month.slice(0, 4) ? `${Number(from.slice(5))}월` : monthName(from)} 이후라 제외`;
  }
  if (m.status === 'confirmed') return '이미 확정이라 건너뜀';
  if (m.status === 'imported') return '이미 가져와 건너뜀';
  return '작성 중이라 건너뜀';
}

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
  reader.readAsDataURL(file);
});

/** 지난 급여 가져오기 창: 센터 급여대장 모음 xlsx를 미리보고 확인한 달만 "가져옴"으로 기록한다. 파일은 보내기만 하고 브라우저에 남기지 않는다. */
export default function PayrollHistoryImport({ onImported, onClose }: { onImported: () => void; onClose: () => void }) {
  const [upTo, setUpTo] = useState(() => shiftMonth(thisMonth(), -2));
  const [source, setSource] = useState<{ file: string; filename: string } | null>(null);
  const [preview, setPreview] = useState<HistoryImportResult | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [result, setResult] = useState<HistoryImportResult | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function load(next: { file: string; filename: string }, month: string) {
    setWorking(true); setError(''); setPreview(null); setChecked([]); setAcknowledged(false); setResult(null);
    try { setPreview(await importPayrollHistory({ ...next, upTo: month })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '미리보기를 만들지 못했습니다.'); }
    finally { setWorking(false); }
  }
  async function choose(file: File | undefined) {
    setSource(null); setPreview(null); setResult(null); setError('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) { setError('.xlsx 파일을 선택해 주세요.'); return; }
    if (file.size > maxBytes) { setError('2MB 이하의 엑셀 파일을 선택해 주세요.'); return; }
    try {
      const next = { file: await readFile(file), filename: file.name };
      setSource(next); await load(next, upTo);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '파일을 읽지 못했습니다.'); }
  }
  async function apply() {
    if (!source) return;
    setWorking(true); setError('');
    try {
      const done = await importPayrollHistory({ ...source, upTo, apply: true, acknowledged: true });
      setResult(done); setPreview(null); setSource(null); onImported();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '가져오지 못했습니다.'); }
    finally { setWorking(false); }
  }

  const targets = preview?.months.filter(m => !m.skip) ?? [];
  const flagged = targets.filter(needsCheck);
  const ready = Boolean(source && preview && targets.length && acknowledged && flagged.every(m => checked.includes(m.month)));
  const targetMonths = new Set(targets.map(m => m.month));
  const corrections = (preview?.corrections ?? []) as { month?: string }[];
  const attached = corrections.filter(c => c.month && targetMonths.has(c.month)).length;

  return <dialog className="payroll-detail-dialog payroll-history-dialog" ref={node => { if (node && !node.open) node.showModal(); }}
    aria-labelledby="payroll-history-title" onCancel={event => { if (working) event.preventDefault(); else onClose(); }}>
    <div className="payroll-stage-heading"><h3 id="payroll-history-title">지난 급여 가져오기</h3>
      <button type="button" className="secondary-button" disabled={working} onClick={onClose}>닫기</button></div>
    <p className="payroll-help">센터 급여대장 모음(.xlsx, 2MB 이하)의 `YYYY년 M월` 시트를 실제 지급한 금액 그대로 기록합니다. 다시 계산하지 않습니다.
      파일은 이 브라우저에서 읽어 서버로 보내기만 하고 따로 저장하지 않습니다.</p>
    <div className="payroll-grid">
      <label>가져올 마지막 달<input type="month" value={upTo} disabled={working} onChange={event => {
        const value = event.target.value; if (!value) return;
        setUpTo(value); if (source) void load(source, value);
      }} /></label>
      <label>급여대장 모음 파일<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={working}
        onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} /></label>
    </div>
    {working && <p role="status">{preview ? '가져오는 중입니다.' : '파일을 읽는 중입니다.'}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <div className="payroll-table payroll-compact"><table>
        <caption className="payroll-visually-hidden">지난 급여 미리보기</caption>
        <thead><tr>{['월', '인원', '지급총액', '실지급액', '원본 합계', '차이', '상태'].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
        <tbody>{preview.months.map(m => {
          const different = needsCheck(m), state = stateOf(m, upTo);
          return <tr key={m.month} data-month={m.month} className={different ? 'is-different' : undefined}>
            <th scope="row">{monthName(m.month)}</th>
            <td className="is-number">{m.totals.count}명</td>
            <td className="is-number">{won(m.totals.gross)}</td>
            <td className="is-number">{won(m.totals.net)}</td>
            <td className="is-number">{m.sourceTotals ? <>지급 {won(m.sourceTotals.gross)}<br />실지급 {won(m.sourceTotals.net)}</> : '계 행 없음'}</td>
            <td className="is-number">{m.difference ? <>지급 {signed(m.difference.gross)}<br />실지급 {signed(m.difference.net)}</> : '대조 못 함'}</td>
            <td title={m.skip || undefined}>{state}
              {different && !m.skip && <label className="payroll-inline"><input type="checkbox" checked={checked.includes(m.month)}
                onChange={event => setChecked(event.target.checked ? [...checked, m.month] : checked.filter(item => item !== m.month))} />원본 합계와 다른 걸 확인했습니다</label>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      <div className="payroll-basis">
        <p>착오분 정정 {attached}건{corrections.length > attached ? ` · 가져오지 않는 달의 ${corrections.length - attached}건은 붙이지 않습니다` : ''}</p>
        <p>{preview.taxTable?.length ? `간이세액표 ${preview.taxTable.length}행 — 그 해 연도 설정의 간이세액표가 비어 있을 때만 채웁니다.` : '간이세액표(갑근세) 시트가 없습니다.'}</p>
        {!!preview.ignoredSheets.length && <p>읽지 않은 시트: {preview.ignoredSheets.map(String).join(', ')}</p>}
        {!!preview.warnings.length && <><strong>확인할 점 {preview.warnings.length}건</strong>
          <ul>{preview.warnings.map(warning => <li key={warning}>{masked(warning)}</li>)}</ul></>}
      </div>
      {!targets.length && <p className="is-warning">가져올 달이 없습니다.</p>}
      {!!flagged.length && <p className="is-warning">원본 '계' 행과 다르거나 대조하지 못한 달이 {flagged.length}개 있습니다. 원본을 확인하고 그 달에 체크해 주세요.</p>}
      <label className="payroll-inline"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />월별 합계와 건너뛰는 달을 확인했습니다</label>
      <footer className="payroll-actions">
        <button type="button" className="primary-button" disabled={!ready || working} onClick={() => void apply()}>가져오기</button>
      </footer>
    </>}
    {result && <div className="payroll-basis" role="status">
      <strong>{result.imported?.length ?? 0}개월을 가져왔습니다.</strong>
      {!!result.skipped?.length && <ul>{result.skipped.map(item => <li key={item.month}>{monthName(item.month)}: {item.reason}</li>)}</ul>}
      {!!result.correctionsSkipped?.length && <p>붙이지 않은 착오분 정정 {result.correctionsSkipped.length}건</p>}
      {!!result.taxTableFilled?.length && <p>{result.taxTableFilled.join('·')}년 간이세액표를 채웠습니다. 연도 설정에서 확인해 주세요.</p>}
    </div>}
  </dialog>;
}
