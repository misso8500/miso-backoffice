import { useEffect, useMemo, useState } from 'react';
import { FileDown, FileText, Plus, Printer, Trash2, Users } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { printSheet } from './lib/print-sheet';
import { liveTheme, previewDocument } from './lib/official-paper';
import { ledgerPaperCss, ledgerPaperMarkup, type Institution } from './lib/sign-ledger';
import { ledgerHwpx } from './lib/sign-ledger-hwpx';
import { emptyLedger, emptyLedgerRow, LEDGER_MAX_ROWS, LEDGER_RELATIONS, type LedgerBody, type LedgerRow } from '../shared/sign-ledger.mjs';
import './SignLedger.css';

type Summary = { id: string; title: string; rows: number; named: number; version: number; updatedAt: string };
type Saved = LedgerBody & { id: string; version: number; updatedAt: string };
type Open = { id: string | null; version: number; requestId: string; base: string };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const thisMonth = () => today().slice(0, 7);
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const stamp = (iso: string) => { const t = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString(); return `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))} ${t.slice(11, 16)}`; };
const fresh = (): Open => ({ id: null, version: 0, requestId: crypto.randomUUID(), base: '' });
const snapshot = (ledger: LedgerBody) => JSON.stringify(ledger);
// 미리보기 칸 너비에 A4(210mm ≈ 794px + 여백)를 맞춘다. 미리보기 안의 media query는 칸 너비를 따른다.
const PREVIEW_ZOOM = 'html{zoom:.44}@media (max-width:360px){html{zoom:.4}}@media (min-width:700px){html{zoom:.8}}';
const blankInstitution: Institution = { name: '', address: '', representative: '' };

function download(bytes: Uint8Array | Blob, name: string) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileName = (title: string) => `확인대장_${(title || '제목없음').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40)}.hwpx`;

// 확인대장: 수급자·보호자에게 서명 받는 센터 공용 대장. 하나씩 만들어 저장하고, 인쇄하거나 한글 파일로 받는다.
export default function SignLedger({ onDirty, onBusy }: { onDirty?: (dirty: boolean) => void; onBusy?: (busy: boolean) => void }) {
  const [list, setList] = useState<Summary[] | null>(null);
  const [open, setOpen] = useState<Open>(fresh);
  const [draft, setDraft] = useState<LedgerBody>(() => emptyLedger(today()));
  const [institution, setInstitution] = useState<Institution>(blankInstitution);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [savedAt, setSavedAt] = useState('');

  const dirty = snapshot(draft) !== (open.base || snapshot(emptyLedger(today())));
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  useEffect(() => () => { onDirty?.(false); onBusy?.(false); }, [onDirty, onBusy]);

  useEffect(() => {
    requestJson<{ ledgers: Summary[] }>('/api/work/sign-ledgers').then(v => setList(v.ledgers)).catch(cause => { setList([]); setError(failure(cause, '확인대장 목록을 불러오지 못했습니다.')); });
    // 종이 머리의 기관명·주소·대표자는 수급자 현황과 같은 곳에서 읽는다.
    requestJson<{ institution: Institution }>(`/api/work/recipient-month-status/${thisMonth()}`).then(v => setInstitution(v.institution ?? blankInstitution)).catch(() => {});
  }, []);

  const leave = () => !dirty || window.confirm('저장하지 않은 확인대장을 닫고 이동할까요?');
  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await task(); } catch (cause) { setError(failure(cause, '처리하지 못했습니다.')); } finally { setBusy(false); }
  }
  function startNew() {
    if (busy || !leave()) return;
    setOpen(fresh()); setDraft(emptyLedger(today())); setSavedAt(''); setError(''); setNotice('');
  }
  function select(id: string) {
    if (busy || id === open.id || !leave()) return;
    void run(async () => {
      const saved = await requestJson<Saved>(`/api/work/sign-ledgers/${encodeURIComponent(id)}`);
      const body = pick(saved);
      setOpen({ id: saved.id, version: saved.version, requestId: '', base: snapshot(body) }); setDraft(body); setSavedAt(saved.updatedAt);
    });
  }
  const pick = (s: Saved): LedgerBody => ({ title: s.title, content: s.content, period: s.period, manager: s.manager, issuedOn: s.issuedOn, rows: s.rows });
  function save() {
    void run(async () => {
      const saved = open.id
        ? await requestJson<Saved>(`/api/work/sign-ledgers/${encodeURIComponent(open.id)}`, { method: 'PUT', body: JSON.stringify({ ...draft, version: open.version }) })
        : await requestJson<Saved>('/api/work/sign-ledgers', { method: 'POST', body: JSON.stringify({ ...draft, requestId: open.requestId }) });
      const body = pick(saved);
      setOpen({ id: saved.id, version: saved.version, requestId: '', base: snapshot(body) }); setDraft(body); setSavedAt(saved.updatedAt);
      setList(old => [{ id: saved.id, title: saved.title, rows: saved.rows.length, named: saved.rows.filter(r => r.recipient).length, version: saved.version, updatedAt: saved.updatedAt },
        ...(old ?? []).filter(l => l.id !== saved.id)]);
      setNotice('저장했습니다.');
    });
  }
  function remove() {
    if (!open.id || !window.confirm(`"${draft.title || '제목 없음'}" 확인대장을 지울까요? 지우면 되돌릴 수 없습니다.`)) return;
    const id = open.id;
    void run(async () => {
      await requestJson(`/api/work/sign-ledgers/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ version: open.version }) });
      setList(old => (old ?? []).filter(l => l.id !== id));
      setOpen(fresh()); setDraft(emptyLedger(today())); setSavedAt(''); setNotice('지웠습니다.');
    });
  }
  // 이 달의 수급자(서비스 관리에서 고른 수급자)를 줄로 더한다. 이미 있는 이름은 건너뛴다.
  function importRecipients() {
    void run(async () => {
      const month = await requestJson<{ rows: { name: string }[] }>(`/api/work/recipient-month-status/${thisMonth()}`);
      const have = new Set(draft.rows.map(r => r.recipient).filter(Boolean));
      const names = [...new Set(month.rows.map(r => r.name).filter(n => n && !have.has(n)))];
      if (!names.length) { setNotice(month.rows.length ? '이 달의 수급자는 이미 모두 들어 있습니다.' : '이 달의 수급자가 없습니다. 서비스 관리에서 먼저 골라 주세요.'); return; }
      const room = LEDGER_MAX_ROWS - draft.rows.length;
      setDraft(d => ({ ...d, rows: [...d.rows, ...names.slice(0, room).map(name => ({ ...emptyLedgerRow(d.title), recipient: name }))] }));
      setNotice(`이 달의 수급자 ${Math.min(names.length, room)}명을 더했습니다.`);
    });
  }
  const setField = (key: keyof Omit<LedgerBody, 'rows'>, value: string) => setDraft(d => ({ ...d, [key]: value }));
  const setRow = (i: number, key: keyof LedgerRow, value: string) => setDraft(d => ({ ...d, rows: d.rows.map((r, k) => k === i ? { ...r, [key]: value } : r) }));
  const addRow = () => setDraft(d => d.rows.length >= LEDGER_MAX_ROWS ? d : { ...d, rows: [...d.rows, emptyLedgerRow(d.title)] });
  const dropRow = (i: number) => setDraft(d => ({ ...d, rows: d.rows.filter((_, k) => k !== i) }));

  const paper = useMemo(() => ({ css: ledgerPaperCss(liveTheme()), markup: ledgerPaperMarkup(draft, institution, today()) }), [draft, institution]);
  const print = () => printSheet(draft.title || '확인대장', paper.css, paper.markup);
  function hwpx() {
    void run(async () => {
      const template = await fetch('/templates/sign-ledger-fill.hwpx').then(r => { if (!r.ok) throw new Error('한글 서식 파일을 불러오지 못했습니다.'); return r.arrayBuffer(); });
      download(await ledgerHwpx(template, draft, institution), fileName(draft.title));
    });
  }
  const canSave = !busy && !!draft.title.trim() && dirty;

  return <section className="sign-ledger">
    <PageHeading title="확인대장" description="수급자·보호자에게 서명 받는 센터 공용 대장입니다. 하나씩 만들어 저장하고, 인쇄하거나 한글 파일로 받습니다.">
      <a className="secondary-button" href="/templates/sign-ledger-form.hwpx" download="확인대장_빈서식.hwpx" title="손으로 쓰는 빈 서식(한글 2014 이상)"><FileText size={16}/>빈 서식 받기 (한글)</a>
    </PageHeading>
    {error && <p className="sign-ledger-error" role="alert">{error}</p>}
    <div className="sign-ledger-shell">
      <nav className="sign-ledger-list" aria-label="저장한 확인대장">
        <button type="button" className="primary-button" disabled={busy} onClick={startNew}><Plus size={16}/>새 확인대장</button>
        {list === null ? <p className="sign-ledger-muted">불러오는 중…</p>
          : !list.length ? <p className="sign-ledger-muted">저장한 확인대장이 없습니다. 오른쪽에 써서 저장하세요.</p>
          : list.map(l => <button type="button" key={l.id} className="sign-ledger-item" aria-current={l.id === open.id || undefined} disabled={busy} onClick={() => select(l.id)}>
            <b>{l.title}</b><small>{stamp(l.updatedAt)} 저장 · {l.rows}줄</small>
          </button>)}
      </nav>

      <form className="sign-ledger-edit" aria-label="확인대장 입력" onSubmit={e => { e.preventDefault(); if (canSave) save(); }}>
        <label className="sign-ledger-f">제목<input value={draft.title} maxLength={80} placeholder="예: 2027년 급여제공계획 설명 확인" onChange={e => setField('title', e.target.value)}/></label>
        <label className="sign-ledger-f">확인 내용 <small>종이 위쪽 표에 들어갑니다</small><textarea value={draft.content} maxLength={600} placeholder="무엇을 설명하거나 전달했고, 무엇을 확인받는지 씁니다." onChange={e => setField('content', e.target.value)}/></label>
        <div className="sign-ledger-row3">
          <label className="sign-ledger-f">확인 기간<input value={draft.period} maxLength={60} placeholder="2027. 1. 2. ~ 1. 15." onChange={e => setField('period', e.target.value)}/></label>
          <label className="sign-ledger-f">담당자<input value={draft.manager} maxLength={60} onChange={e => setField('manager', e.target.value)}/></label>
          <label className="sign-ledger-f">맺음 날짜<input type="date" value={draft.issuedOn} onChange={e => setField('issuedOn', e.target.value)}/></label>
        </div>
        <div className="sign-ledger-acts">
          <button type="button" className="secondary-button" disabled={busy} onClick={importRecipients}><Users size={16}/>이 달의 수급자 불러오기</button>
          <button type="button" className="secondary-button" disabled={busy || draft.rows.length >= LEDGER_MAX_ROWS} onClick={addRow}><Plus size={16}/>줄 추가</button>
          <span className="sign-ledger-muted">이름은 직접 써도 됩니다. 비워 두면 종이에 손으로 씁니다.</span>
        </div>
        <div className="sign-ledger-table-wrap">
          <table className="sign-ledger-rows">
            <thead><tr><th className="no">연번</th><th className="date">일자</th><th>항목</th><th className="who">수급자</th><th className="who">확인자</th><th className="rel">관계</th><th className="x"><span className="sr-only">줄 지우기</span></th></tr></thead>
            <tbody>
              {!draft.rows.length && <tr><td colSpan={7} className="sign-ledger-muted">서명 줄이 없습니다. 종이에는 빈 줄 18개가 나옵니다.</td></tr>}
              {draft.rows.map((r, i) => <tr key={i}>
                <td className="no">{i + 1}</td>
                <td><input aria-label={`${i + 1}번 일자`} value={r.date} maxLength={10} placeholder="월/일" onChange={e => setRow(i, 'date', e.target.value)}/></td>
                <td><input aria-label={`${i + 1}번 항목`} value={r.item} maxLength={60} onChange={e => setRow(i, 'item', e.target.value)}/></td>
                <td><input aria-label={`${i + 1}번 수급자`} value={r.recipient} maxLength={40} onChange={e => setRow(i, 'recipient', e.target.value)}/></td>
                <td><input aria-label={`${i + 1}번 확인자`} value={r.signer} maxLength={40} placeholder="확인자" onChange={e => setRow(i, 'signer', e.target.value)}/></td>
                <td><select aria-label={`${i + 1}번 관계`} value={r.relation} onChange={e => setRow(i, 'relation', e.target.value)}>
                  <option value="">—</option>{LEDGER_RELATIONS.map(v => <option key={v}>{v}</option>)}
                </select></td>
                <td className="x"><button type="button" className="sign-ledger-drop" aria-label={`${i + 1}번 줄 지우기`} onClick={() => dropRow(i)}><Trash2 size={14}/></button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <p className="sign-ledger-muted">새 줄의 항목 칸에는 제목이 먼저 들어갑니다. 서명은 종이에 받습니다.</p>
        <div className="sign-ledger-acts">
          <button type="submit" className="primary-button" disabled={!canSave}>{open.id ? '저장' : '새로 저장'}</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={print}><Printer size={16}/>인쇄</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={hwpx}><FileDown size={16}/>한글 파일 받기</button>
          {open.id && <button type="button" className="secondary-button sign-ledger-delete" disabled={busy} onClick={remove}><Trash2 size={16}/>지우기</button>}
          <span className="sign-ledger-saved" role="status">{notice || (dirty ? '저장하지 않은 변경이 있습니다.' : savedAt ? `${stamp(savedAt)} 저장됨` : '')}</span>
        </div>
      </form>

      <div className="sign-ledger-preview">
        <iframe title="확인대장 종이 미리보기" srcDoc={previewDocument(paper.css + PREVIEW_ZOOM, paper.markup, { width: '210mm', height: '297mm', padding: '12mm 12mm 10mm' })}/>
      </div>
    </div>
  </section>;
}
