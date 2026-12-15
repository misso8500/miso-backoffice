import { useState } from 'react';
import type { PayrollSettings as Settings, TaxRow } from '../shared/payroll-rules.mjs';
import { savePayrollSettings } from './lib/payroll';

type Entry = { version: number; settings: Settings };
const wholeFields: [keyof Settings, string][] = [['minimumWage', '최저시급(원)'], ['baseHours', '월급제 기준시간'], ['annualLeaveRate', '연차단가(원)'], ['longevityUnit', '장기근속 단가(원)']];
const rateFields: [keyof Settings, string][] = [['pension', '국민연금(%)'], ['health', '건강보험(%)'], ['careRatio', '장기요양(건강보험료의 %)'],
  ['employment', '고용보험 근로자(%)'], ['employerEmployment', '고용보험 회사(%)'], ['accident', '산재 회사(%)']];
const won = (value: number) => value.toLocaleString('ko-KR');
const toPercent = (rate: number) => String(Number((rate * 100).toFixed(6)));
const toRate = (text: string) => Number((Number(text) / 100).toFixed(8));

/** 붙여넣은 간이세액표: 한 줄에 "시작 끝 세액1 세액2 …"(천원 구간, 원 세액). 탭·공백으로 나누고 쉼표는 지운다. */
export function parseTaxTable(text: string): { rows: TaxRow[]; error: string } {
  const rows: TaxRow[] = [];
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (const [index, line] of lines.entries()) {
    const numbers = line.split(/[\t ]+/).map(part => part.replaceAll(',', '')).filter(Boolean).map(Number);
    if (numbers.length < 3 || numbers.some(value => !Number.isSafeInteger(value) || value < 0)) return { rows: [], error: `${index + 1}번째 줄: 시작·끝·세액을 숫자로 적어 주세요.` };
    const [from, to, ...amounts] = numbers;
    if (from >= to || (rows.length && from < rows[rows.length - 1].to)) return { rows: [], error: `${index + 1}번째 줄: 구간은 시작<끝, 오름차순이어야 합니다.` };
    rows.push({ from, to, amounts: amounts.slice(0, 20) });
  }
  return { rows, error: '' };
}

/** 연도 설정 창: 귀속월 연도의 최저시급·요율·간이세액표 */
export default function PayrollSettings({ year, entry, onSaved, onClose, blocked = '' }: {
  year: number; entry: Entry; onSaved: (entry: Entry) => void; onClose: () => void;
  /** 설정을 불러오지 못했을 때의 안내: 기본값으로 덮어쓰지 않게 저장을 막는다. */
  blocked?: string;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries([
    ...wholeFields.map(([key]) => [key, String(entry.settings[key])]),
    ...rateFields.map(([key]) => [key, toPercent(entry.settings[key] as number)])]));
  const [notes, setNotes] = useState(entry.settings.slipNotes);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pasted = paste.trim() ? parseTaxTable(paste) : null;
  const table = pasted?.rows.length ? pasted.rows : entry.settings.taxTable;
  const accident = Number(form.accident);

  async function save() {
    if (wholeFields.some(([key]) => !Number.isSafeInteger(Number(form[key])) || Number(form[key]) < 0)) { setError('금액과 시간은 0 이상 정수로 입력해 주세요.'); return; }
    if (rateFields.some(([key]) => form[key].trim() === '' || !(Number(form[key]) >= 0 && Number(form[key]) <= 100))) { setError('요율은 0~100% 사이로 입력해 주세요.'); return; }
    if (pasted?.error) { setError(pasted.error); return; }
    const settings: Settings = { ...entry.settings, year, slipNotes: notes, taxTable: table,
      ...Object.fromEntries(wholeFields.map(([key]) => [key, Number(form[key])])),
      ...Object.fromEntries(rateFields.map(([key]) => [key, toRate(form[key])])) };
    setSaving(true); setError('');
    try { onSaved(await savePayrollSettings(year, entry.version, settings)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '연도 설정을 저장하지 못했습니다.'); }
    finally { setSaving(false); }
  }

  return <dialog className="payroll-detail-dialog" ref={node => { if (node && !node.open) node.showModal(); }} aria-labelledby="payroll-settings-title" onCancel={onClose}>
    <div className="payroll-stage-heading"><h3 id="payroll-settings-title">{year}년 급여 설정</h3>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button></div>
    <p className="payroll-help">귀속월의 연도 값으로 계산합니다. 요율은 공단 공지로 확인한 뒤 고쳐 주세요. 확정한 달은 그때 쓴 값이 스냅샷에 남습니다.</p>
    <div className="payroll-grid">
      {wholeFields.map(([key, name]) => <label key={key}>{name}<input type="number" min={0} step={1} value={form[key]}
        onChange={event => setForm({ ...form, [key]: event.target.value })} /></label>)}
      {rateFields.map(([key, name]) => <label key={key}>{name}<input type="number" min={0} max={100} step="any" value={form[key]}
        onChange={event => setForm({ ...form, [key]: event.target.value })} /></label>)}
    </div>
    {accident === 0 && <p className="is-warning">산재 요율이 0입니다. 사업장 산재 요율을 넣어 주세요(회사 부담 산재가 0으로 나옵니다).</p>}
    <div className="payroll-basis">
      <strong>간이세액표</strong>
      {table.length ? <p>간이세액표 {table.length}행 · {won(table[0].from)}~{won(table[table.length - 1].to)}천원</p>
        : <p className="is-warning">간이세액표가 비어 있습니다. 지난 급여 가져오기로 채우거나 직접 입력해 주세요.</p>}
      <label>간이세액표 붙여넣기 (한 줄에 시작·끝(천원)·공제가족 1명, 2명 … 세액, 저장하면 지금 표를 바꿉니다)
        <textarea rows={4} value={paste} onChange={event => setPaste(event.target.value)} placeholder={'770\t775\t0\t0\n775\t780\t1060\t0'} /></label>
      {pasted && (pasted.error ? <p role="alert">{pasted.error}</p> : <p>{pasted.rows.length}행을 읽었습니다.</p>)}
    </div>
    <label>명세서 안내문<textarea rows={3} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
    {error && <p role="alert">{error}</p>}
    {blocked && <p role="alert">{blocked}</p>}
    <footer className="payroll-actions">
      <button type="button" className="primary-button" disabled={saving || Boolean(blocked)} onClick={() => void save()}>설정 저장</button>
    </footer>
  </dialog>;
}
