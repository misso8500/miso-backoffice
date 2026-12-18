import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, FileText, KeyRound, Plus, Printer, RefreshCw, Settings, Trash2, Users } from 'lucide-react';
import PageHeading from './PageHeading';
import DocumentImageContent from './DocumentImageContent';
import { requestJson } from './storage';
import { requestDocument } from './RecipientDocuments';
import { isDialogBackdropClick } from './lib/modal';
import { completionCell, completionProgress } from './lib/staff-training-print';
import './StaffTraining.css';

type Required = boolean | 'birthYear';
type Item = { id: string; name: string; basis: string; cycle: string; required: Required; centerAllowed: boolean; keywords: string[] };
type Method = 'online' | 'center' | 'other';
type Entry = { date: string; method: Method; note?: string; sessionId?: string };
type Worker = {
  key: string; profileId: string | null; name: string; birthDate: string; jobTitle: string; office: boolean; months: string[]; december: boolean;
  required: Record<string, boolean | null>; record: { version: number; items: Record<string, Entry> };
  credential: { saved: boolean; sites: string[]; updatedAt?: string };
};
type Session = { id: string; date: string; title: string; instructor: string; itemIds: string[]; workerKeys: string[] };
type YearData = { year: number; items: Item[]; version: number; customized: boolean; workers: Worker[]; sessions: Session[]; credentialsEnabled: boolean; credentialSites: string[] };
type CertificateFile = { id: string; name: string; path: string; mimeType: string };
type Certificates = { workers: Record<string, { profileId: string; folderName: string; items: Record<string, CertificateFile[]> }>; errors: { workerKey: string; name: string; message: string }[] };

const methodLabels: Record<Method, string> = { online: '온라인', center: '센터 대면', other: '기타' };
const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
// The unlock token lives only in memory: the viewing password is asked once per page session.
let unlock: { token: string; expiresAt: number } | null = null;

function Modal({ label, open, onClose, children, wide }: { label: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);
  return <dialog ref={ref} className={`training-dialog${wide ? ' is-wide' : ''}`} aria-label={label}
    onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (isDialogBackdropClick(event)) onClose(); }}>
    {open && children}
  </dialog>;
}

export default function StaffTraining({ onDirty, onBusy }: { onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void }) {
  const [year, setYear] = useState(() => Number(today().slice(0, 4)));
  const [data, setData] = useState<YearData | null>(null);
  const [certificates, setCertificates] = useState<Certificates | null>(null), [certificateError, setCertificateError] = useState(''), [certificateLoading, setCertificateLoading] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [scope, setScope] = useState<'december' | 'all'>('december'), [query, setQuery] = useState('');
  // Completion edits wait here (worker key → item id → entry, null = remove) and are saved together.
  const [pending, setPending] = useState<Record<string, Record<string, Entry | null>>>({});
  const [editing, setEditing] = useState<{ worker: Worker; item: Item } | null>(null);
  const [preview, setPreview] = useState<{ title: string; profileId: string; files: CertificateFile[]; index: number; url: string } | null>(null), [previewError, setPreviewError] = useState('');
  const [dialog, setDialog] = useState<'session' | 'items' | 'print' | null>(null);
  const [account, setAccount] = useState<{ worker: Worker; mode: 'view' | 'edit' } | null>(null);
  const urls = useRef<string[]>([]);
  const pendingCount = Object.values(pending).reduce((sum, items) => sum + Object.keys(items).length, 0);
  useEffect(() => { onDirty(pendingCount > 0); return () => onDirty(false); }, [pendingCount, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  useEffect(() => () => urls.current.forEach(url => URL.revokeObjectURL(url)), []);

  async function load(target = year) {
    setLoading(true); setError('');
    try { setData(await requestJson<YearData>(`/api/work/training/${target}`)); setPending({}); }
    catch (cause) { setError(failure(cause, '법정의무교육 현황을 불러오지 못했습니다.')); }
    finally { setLoading(false); }
  }
  // Drive folders are read after the table is on screen, so the list never waits for Drive.
  async function loadCertificates(target = year) {
    setCertificateLoading(true); setCertificateError('');
    try { setCertificates(await requestJson<Certificates>(`/api/work/training/${target}/certificates`, undefined, true)); }
    catch (cause) { setCertificateError(failure(cause, 'Drive 수료증을 확인하지 못했습니다.')); }
    finally { setCertificateLoading(false); }
  }
  useEffect(() => { setData(null); setCertificates(null); void load(year); void loadCertificates(year); }, [year]); // eslint-disable-line react-hooks/exhaustive-deps

  function moveYear(step: number) {
    if (busy || (pendingCount && !window.confirm('저장하지 않은 수료 내역을 버리고 이동할까요?'))) return;
    setYear(value => value + step); setNotice('');
  }
  const entryOf = (worker: Worker, itemId: string) => {
    const change = pending[worker.key];
    return change && itemId in change ? change[itemId] : worker.record.items[itemId] ?? null;
  };
  function stage(worker: Worker, itemId: string, entry: Entry | null) {
    setNotice('');
    setPending(old => {
      const saved = worker.record.items[itemId] ?? null, next = { ...(old[worker.key] ?? {}) };
      const same = JSON.stringify(saved && { date: saved.date, method: saved.method, note: saved.note ?? '' }) === JSON.stringify(entry && { date: entry.date, method: entry.method, note: entry.note ?? '' });
      if (same) delete next[itemId]; else next[itemId] = entry;
      const copy = { ...old };
      if (Object.keys(next).length) copy[worker.key] = next; else delete copy[worker.key];
      return copy;
    });
  }
  async function saveAll() {
    if (!data || !pendingCount || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const changes = Object.entries(pending).map(([workerKey, items]) => ({ workerKey, version: data.workers.find(w => w.key === workerKey)?.record.version ?? 0, items }));
      const result = await requestJson<{ saved: { workerKey: string; record: Worker['record'] }[] }>(`/api/work/training/${year}/records`, { method: 'PUT', body: JSON.stringify({ changes }) });
      const byKey = new Map(result.saved.map(item => [item.workerKey, item.record]));
      setData(old => old && { ...old, workers: old.workers.map(w => byKey.has(w.key) ? { ...w, record: byKey.get(w.key)! } : w) });
      setPending({}); setNotice(`${changes.length}명의 수료 내역 ${pendingCount}건을 한 번에 저장했습니다.`);
    } catch (cause) { setError(failure(cause, '수료 내역을 저장하지 못했습니다. 입력은 유지됩니다.')); }
    finally { setBusy(false); }
  }
  async function openCertificate(title: string, profileId: string, files: CertificateFile[], index: number) {
    setPreviewError('');
    try {
      const blob = await (await requestDocument(`/api/work/staff-directory/${encodeURIComponent(profileId)}/documents/${encodeURIComponent(files[index].id)}`)).blob();
      const url = URL.createObjectURL(blob); urls.current.push(url);
      setPreview({ title, profileId, files, index, url });
    } catch (cause) { setPreviewError(failure(cause, '수료증을 열지 못했습니다.')); }
  }

  const items = data?.items ?? [];
  const workers = useMemo(() => (data?.workers ?? []).filter(w => (scope === 'all' || w.december) && w.name.includes(query.trim())), [data, scope, query]);
  const status = (worker: Worker) => completionProgress(items.map(item => item.id), worker.required, id => entryOf(worker, id));
  const printable = workers.filter(w => w.credential.saved);
  const targets = (data?.workers ?? []).filter(w => w.december);
  const completeCount = targets.filter(w => { const s = status(w); return s.due === s.done; }).length;

  return <section className="staff-training" aria-label="법정의무교육">
    <PageHeading guide="training" title="법정의무교육" description="12월에 서비스를 제공한 요양보호사는 그해 법정의무교육을 수료해야 합니다. 수료 내역과 Drive 수료증을 함께 확인합니다.">
      <button type="button" className="secondary-button" disabled={certificateLoading} onClick={() => void loadCertificates()}><RefreshCw size={16} />{certificateLoading ? 'Drive 확인 중…' : 'Drive 수료증 다시 확인'}</button>
      <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => setDialog('session')}><Users size={16} />센터 대면 교육 기록</button>
      <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => setDialog('items')}><Settings size={16} />교육 항목</button>
      <button type="button" className="secondary-button" disabled={busy || loading || !workers.length || pendingCount > 0} title={pendingCount ? '저장 후 인쇄해 주세요.' : undefined}
        onClick={() => void printCompletions(year, scope === 'december' ? '12월 근무자' : '올해 서비스 제공 전체', query.trim(), items, workers.map(worker => ({ worker, progress: status(worker), entryOf: (id: string) => entryOf(worker, id) })))}><Printer size={16} />수료 현황 인쇄</button>
      {data?.credentialsEnabled && <button type="button" className="secondary-button" disabled={busy || loading || !printable.length} title={printable.length ? undefined : '표에 계정이 저장된 요양보호사가 없습니다.'} onClick={() => setDialog('print')}><Printer size={16} />계정 일괄 인쇄</button>}
    </PageHeading>
    <div className="training-toolbar">
      <div className="training-year">
        <button type="button" className="secondary-button" aria-label="이전 연도" disabled={busy || loading} onClick={() => moveYear(-1)}><ChevronLeft size={18} /></button>
        <strong aria-live="polite">{year}년</strong>
        <button type="button" className="secondary-button" aria-label="다음 연도" disabled={busy || loading} onClick={() => moveYear(1)}><ChevronRight size={18} /></button>
      </div>
      <label>대상<select value={scope} onChange={event => setScope(event.target.value as typeof scope)}><option value="december">12월 근무자 (수료 대상)</option><option value="all">올해 서비스 제공 전체</option></select></label>
      <label>이름 검색<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="요양보호사 이름" /></label>
      <div className="training-summary" aria-label="수료 현황 요약">
        <span>수료 대상 <strong>{targets.length}</strong>명</span>
        <span className="is-done">모두 수료 <strong>{completeCount}</strong>명</span>
        <span className="is-missing">미수료 <strong>{targets.length - completeCount}</strong>명</span>
      </div>
    </div>
    {data && !data.customized && <p className="training-guidance">기본 교육 항목을 사용 중입니다. 항목과 근거는 매년 바뀔 수 있으니 보건복지부·공단 공지와 대조한 뒤 ‘교육 항목’에서 확정해 주세요.</p>}
    {error && <p role="alert" className="work-day-error">{error}</p>}
    {notice && <p role="status" className="work-notice">{notice}</p>}
    {certificateError && <p role="alert" className="training-warning">{certificateError}</p>}
    {certificates?.errors.length ? <p className="training-warning">Drive 폴더를 확인하지 못한 직원: {certificates.errors.map(e => e.name).join(', ')}</p> : null}
    {previewError && <p role="alert" className="work-day-error">{previewError}</p>}
    {pendingCount > 0 && <div className="training-batch-bar" role="region" aria-label="저장하지 않은 수료 내역">
      <span>저장하지 않은 수료 내역 {pendingCount}건</span>
      <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => { if (window.confirm('저장하지 않은 수료 내역을 모두 취소할까요?')) setPending({}); }}>모두 취소</button>
      <button type="button" className="primary-button" disabled={busy || loading} onClick={() => void saveAll()}>{busy ? '저장 중…' : `${pendingCount}건 한 번에 저장`}</button>
    </div>}
    {loading && !data ? <p role="status">법정의무교육 현황을 불러오는 중입니다.</p> : data && <div className="training-table-scroll wide-table-scroll">
      <table className="training-table">
        <caption className="sr-only">{year}년 요양보호사 법정의무교육 이수 현황</caption>
        <thead><tr>
          <th scope="col" className="training-name-col">요양보호사</th>
          <th scope="col">교육 계정</th>
          {items.map(item => <th scope="col" key={item.id} className={item.required === false ? 'is-optional' : ''} title={`${item.basis} · ${item.cycle}`}>
            <span>{item.name}</span><small>{item.required === true ? '필수' : item.required === 'birthYear' ? '출생연도 대상' : '선택'}{item.centerAllowed ? ' · 센터 인정' : ''}</small>
          </th>)}
        </tr></thead>
        <tbody>{workers.map(worker => {
          const progress = status(worker), found = certificates?.workers[worker.key];
          return <tr key={worker.key}>
            <th scope="row" className="training-name-col"><div className="training-name"><strong>{worker.name}</strong><span className={`training-progress${progress.due && progress.done === progress.due ? ' is-done' : ''}`} title="필수 수료 / 대상">{progress.done}/{progress.due}</span></div><small>{worker.office && worker.jobTitle ? `${worker.jobTitle} · ` : ''}{worker.birthDate ? `${worker.birthDate.slice(0, 4)}년생 · ` : ''}{worker.december ? '12월 근무' : `${worker.months.length}개월 근무`}{!worker.profileId ? ' · 직원 기초정보 미연결' : ''}</small></th>
            <td className="training-account">
              {!data.credentialsEnabled ? <small>보관 설정 필요</small> : <div className="training-account-row">
                <ul className="training-site-marks" aria-label={`${worker.name} 교육 사이트별 계정`}>
                  {data.credentialSites.map(site => { const saved = worker.credential.sites.includes(site); return <li key={site} className={saved ? 'is-saved' : ''}>{saved && <Check size={12} aria-hidden="true" />}{site}<span className="sr-only">{saved ? ' 저장됨' : ' 없음'}</span></li>; })}
                  {worker.credential.sites.filter(site => !data.credentialSites.includes(site)).map(site => <li key={site} className="is-saved is-other" title="이전에 저장한 사이트">{site}</li>)}
                </ul>
                {worker.credential.saved
                  ? <button type="button" className="secondary-button" aria-label={`${worker.name} 교육 계정 보기`} onClick={() => setAccount({ worker, mode: 'view' })}><KeyRound size={14} />보기</button>
                  : <button type="button" className="secondary-button" aria-label={`${worker.name} 교육 계정 등록`} onClick={() => setAccount({ worker, mode: 'edit' })}>등록</button>}
              </div>}
            </td>
            {items.map(item => {
              const entry = entryOf(worker, item.id), required = worker.required[item.id], unsaved = Boolean(pending[worker.key] && item.id in pending[worker.key]);
              const files = found?.items[item.id] ?? [];
              const label = entry ? `수료 ${entry.date} ${methodLabels[entry.method]}` : required === true ? '미수료' : required === null ? '생년 확인 필요' : required === false && item.required === 'birthYear' ? '올해 대상 아님' : '선택';
              return <td key={item.id} className={`training-cell${entry ? ' is-done' : required === true ? ' is-missing' : ' is-optional'}${unsaved ? ' is-pending' : ''}`}>
                <button type="button" className="training-cell-button" disabled={busy || loading} aria-label={`${worker.name} ${item.name}: ${label}${unsaved ? ' 저장 전' : ''}. 수료 내역 입력`} onClick={() => setEditing({ worker, item })}>
                  {entry ? <><Check size={14} aria-hidden="true" /><span>{entry.date.slice(5).replace('-', '.')}</span><small>{methodLabels[entry.method]}</small></> : <span aria-hidden={label === '선택' ? true : undefined}>{label === '선택' ? '—' : label}</span>}
                  {unsaved && <small className="training-pending-label">저장 전</small>}
                </button>
                {files.length > 0 && <button type="button" className="training-certificate" aria-label={`${worker.name} ${item.name} 수료증 미리보기 (${files.length}개)`} onClick={() => void openCertificate(`${worker.name} · ${item.name}`, found!.profileId, files, 0)}><FileText size={14} aria-hidden="true" />수료증</button>}
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
      {!workers.length && <p className="training-empty">{scope === 'december' ? `${year}년 12월에 서비스를 제공한 요양보호사가 없습니다. 서비스 매칭에서 12월 배정을 확인해 주세요.` : '올해 서비스를 제공한 요양보호사가 없습니다.'}</p>}
    </div>}

    <Modal label="수료 내역 입력" open={Boolean(editing)} onClose={() => setEditing(null)}>
      {editing && <EntryEditor key={`${editing.worker.key}:${editing.item.id}`} year={year} worker={editing.worker} item={editing.item} entry={entryOf(editing.worker, editing.item.id)}
        files={certificates?.workers[editing.worker.key]?.items[editing.item.id] ?? []}
        onPreview={(files, index) => { const found = certificates?.workers[editing.worker.key]; if (found) void openCertificate(`${editing.worker.name} · ${editing.item.name}`, found.profileId, files, index); }}
        onApply={entry => { stage(editing.worker, editing.item.id, entry); setEditing(null); }} onClose={() => setEditing(null)} />}
    </Modal>
    <Modal label="수료증 미리보기" open={Boolean(preview)} onClose={() => setPreview(null)} wide>
      {preview && <div className="training-preview">
        <header><strong>{preview.title}</strong><span>{preview.files[preview.index].name}</span><button type="button" className="secondary-button" autoFocus onClick={() => setPreview(null)}>닫기</button></header>
        {preview.files[preview.index].mimeType === 'application/pdf'
          ? <object data={preview.url} type="application/pdf" aria-label={preview.files[preview.index].name} className="training-pdf"><a href={preview.url} target="_blank" rel="noreferrer">PDF 열기</a></object>
          : <DocumentImageContent key={preview.url} src={preview.url} alt={preview.files[preview.index].name} />}
        {preview.files.length > 1 && <footer>
          <button type="button" className="secondary-button" disabled={preview.index === 0} onClick={() => void openCertificate(preview.title, preview.profileId, preview.files, preview.index - 1)}>이전 파일</button>
          <span>{preview.index + 1} / {preview.files.length}</span>
          <button type="button" className="secondary-button" disabled={preview.index === preview.files.length - 1} onClick={() => void openCertificate(preview.title, preview.profileId, preview.files, preview.index + 1)}>다음 파일</button>
        </footer>}
      </div>}
    </Modal>
    <Modal label="센터 대면 교육 기록" open={dialog === 'session'} onClose={() => setDialog(null)} wide>
      {data && <SessionEditor year={year} data={data} pendingKeys={Object.keys(pending)} onClose={() => setDialog(null)}
        onSaved={message => { setDialog(null); setNotice(message); void load(); }} />}
    </Modal>
    <Modal label="교육 항목" open={dialog === 'items'} onClose={() => setDialog(null)} wide>
      {data && <ItemsEditor year={year} data={data} onClose={() => setDialog(null)} onSaved={message => { setDialog(null); setNotice(message); void load(); void loadCertificates(); }} />}
    </Modal>
    <Modal label="교육 계정 일괄 인쇄" open={dialog === 'print'} onClose={() => setDialog(null)}>
      {data && <PrintAccountsDialog year={year} sites={data.credentialSites} workers={printable} onClose={() => setDialog(null)} onPrinted={count => { setDialog(null); setNotice(`${count}명의 교육 계정을 인쇄로 보냈습니다.`); }} />}
    </Modal>
    <Modal label="교육 계정" open={Boolean(account)} onClose={() => setAccount(null)}>
      {account && data && <AccountDialog worker={account.worker} sites={data.credentialSites} initialMode={account.mode} onClose={() => setAccount(null)}
        onSaved={(credential, message) => { setData(old => old && { ...old, workers: old.workers.map(w => w.key === account.worker.key ? { ...w, credential } : w) }); setNotice(`${account.worker.name} ${message}`); }} />}
    </Modal>
  </section>;
}

function EntryEditor({ year, worker, item, entry, files, onPreview, onApply, onClose }: { year: number; worker: Worker; item: Item; entry: Entry | null; files: CertificateFile[]; onPreview: (files: CertificateFile[], index: number) => void; onApply: (entry: Entry | null) => void; onClose: () => void }) {
  const [date, setDate] = useState(entry?.date ?? ''), [method, setMethod] = useState<Method>(entry?.method ?? 'online'), [note, setNote] = useState(entry?.note ?? ''), [error, setError] = useState('');
  function apply() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(String(year))) { setError(`${year}년 안의 수료일을 입력해 주세요.`); return; }
    if (method === 'center' && !item.centerAllowed) { setError('이 항목은 센터 대면 교육으로 인정하지 않습니다. 교육 항목 설정을 확인해 주세요.'); return; }
    onApply({ date, method, note: note.trim(), ...(entry?.sessionId && method === 'center' ? { sessionId: entry.sessionId } : {}) });
  }
  return <form className="training-form" onSubmit={event => { event.preventDefault(); apply(); }}>
    <header><h2>{worker.name} · {item.name}</h2><small>{item.basis}{item.cycle ? ` · ${item.cycle}` : ''}</small></header>
    {entry?.sessionId && <p className="training-guidance">센터 대면 교육 기록으로 입력된 수료입니다. 교육 기록을 삭제하면 함께 지워집니다.</p>}
    <label>수료일<input type="date" required min={`${year}-01-01`} max={`${year}-12-31`} value={date} onChange={event => { setDate(event.target.value); setError(''); }} /></label>
    <label>이수 방법<select value={method} onChange={event => setMethod(event.target.value as Method)}>
      <option value="online">온라인</option>{item.centerAllowed && <option value="center">센터 대면</option>}<option value="other">기타 (외부 집합교육 등)</option>
    </select></label>
    <label>비고<input value={note} maxLength={500} onChange={event => setNote(event.target.value)} placeholder="교육기관, 수료번호 등" /></label>
    <section className="training-files" aria-label="Drive 수료증">
      <strong>Drive 수료증</strong>
      {files.length ? <ul>{files.map((file, index) => <li key={file.id}><button type="button" className="secondary-button" onClick={() => onPreview(files, index)}><FileText size={14} />{file.path}{file.name}</button></li>)}</ul>
        : <small>{worker.profileId ? `직원 Drive 폴더에서 찾지 못했습니다. 파일 이름에 ‘${year}’, 교육명, ‘수료’를 넣어 두면 자동으로 연결됩니다.` : '직원 기초정보에 연결되지 않아 Drive 폴더를 찾을 수 없습니다.'}</small>}
    </section>
    {error && <p role="alert" className="work-day-error">{error}</p>}
    <small className="training-save-hint">적용한 내용은 상단의 ‘한 번에 저장’으로 저장됩니다.</small>
    <div className="training-actions">
      {entry && <button type="button" className="danger-button" onClick={() => onApply(null)}>수료 취소</button>}
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button>
      <button type="submit" className="primary-button">수료 처리</button>
    </div>
  </form>;
}

function SessionEditor({ year, data, pendingKeys, onClose, onSaved }: { year: number; data: YearData; pendingKeys: string[]; onClose: () => void; onSaved: (message: string) => void }) {
  const allowed = data.items.filter(item => item.centerAllowed);
  const [date, setDate] = useState(() => { const now = today(); return now.startsWith(String(year)) ? now : `${year}-12-01`; });
  const [title, setTitle] = useState(''), [instructor, setInstructor] = useState('');
  const [itemIds, setItemIds] = useState<string[]>([]), [attendees, setAttendees] = useState<string[]>(() => data.workers.filter(w => w.december).map(w => w.key));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];
  async function save() {
    if (!itemIds.length || !attendees.length) { setError('교육 항목과 참석자를 한 명 이상 선택해 주세요.'); return; }
    if (attendees.some(key => pendingKeys.includes(key)) && !window.confirm('저장하지 않은 수료 내역이 있는 참석자가 있습니다. 센터 교육을 저장하면 화면을 새로 불러와 그 입력은 사라집니다. 계속할까요?')) return;
    setBusy(true); setError('');
    try {
      await requestJson(`/api/work/training/${year}/sessions`, { method: 'POST', body: JSON.stringify({ date, title, instructor, itemIds, attendees: attendees.map(key => ({ workerKey: key, version: data.workers.find(w => w.key === key)?.record.version ?? 0 })) }) });
      onSaved(`센터 대면 교육을 기록하고 참석자 ${attendees.length}명의 ${itemIds.length}개 항목을 수료 처리했습니다.`);
    } catch (cause) { setError(failure(cause, '센터 교육을 저장하지 못했습니다.')); }
    finally { setBusy(false); }
  }
  async function remove(session: Session) {
    if (!window.confirm(`${session.date} ${session.title || '센터 교육'} 기록을 삭제할까요? 이 교육으로 입력된 수료도 함께 지워집니다.`)) return;
    setBusy(true); setError('');
    try { await requestJson(`/api/work/training/${year}/sessions/${session.id}`, { method: 'DELETE' }); onSaved('센터 교육 기록과 그 수료 내역을 삭제했습니다.'); }
    catch (cause) { setError(failure(cause, '센터 교육 기록을 삭제하지 못했습니다.')); }
    finally { setBusy(false); }
  }
  return <form className="training-form" onSubmit={event => { event.preventDefault(); void save(); }}>
    <header><h2>센터 대면 교육 기록</h2><small>센터가 직접 진행한 교육으로 선택한 항목을 참석자 모두 수료 처리합니다. 요청 1건으로 함께 저장됩니다.</small></header>
    <div className="training-form-row">
      <label>교육일<input type="date" required min={`${year}-01-01`} max={`${year}-12-31`} value={date} onChange={event => setDate(event.target.value)} /></label>
      <label>교육명<input value={title} maxLength={100} onChange={event => setTitle(event.target.value)} placeholder="예: 하반기 법정의무교육" /></label>
      <label>강사<input value={instructor} maxLength={60} onChange={event => setInstructor(event.target.value)} /></label>
    </div>
    <fieldset><legend>인정 항목 <small>센터 대면 교육으로 인정하는 항목만 표시</small></legend>
      {allowed.length ? allowed.map(item => <label key={item.id} className="training-check"><input type="checkbox" checked={itemIds.includes(item.id)} onChange={() => setItemIds(old => toggle(old, item.id))} />{item.name}</label>)
        : <small>센터 대면 교육으로 인정하는 항목이 없습니다. ‘교육 항목’에서 지정해 주세요.</small>}
    </fieldset>
    <fieldset><legend>참석자 <small>{attendees.length}명 선택</small></legend>
      <div className="training-check-grid">{data.workers.map(worker => <label key={worker.key} className="training-check"><input type="checkbox" checked={attendees.includes(worker.key)} onChange={() => setAttendees(old => toggle(old, worker.key))} />{worker.name}{!worker.december && <small> (12월 미근무)</small>}</label>)}</div>
    </fieldset>
    {error && <p role="alert" className="work-day-error">{error}</p>}
    <div className="training-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>닫기</button><button type="submit" className="primary-button" disabled={busy}>{busy ? '저장 중…' : '교육 기록 저장'}</button></div>
    {data.sessions.length > 0 && <section className="training-sessions" aria-label="기록된 센터 교육">
      <h3>{year}년 센터 교육 기록</h3>
      <ul>{data.sessions.map(session => <li key={session.id}>
        <span><strong>{session.date}</strong> {session.title || '센터 교육'}{session.instructor ? ` · ${session.instructor}` : ''}<small>{session.itemIds.map(id => data.items.find(item => item.id === id)?.name ?? id).join(', ')} · 참석 {session.workerKeys.length}명</small></span>
        <button type="button" className="danger-button" disabled={busy} onClick={() => void remove(session)}>삭제</button>
      </li>)}</ul>
    </section>}
  </form>;
}

function ItemsEditor({ year, data, onClose, onSaved }: { year: number; data: YearData; onClose: () => void; onSaved: (message: string) => void }) {
  const [items, setItems] = useState<Item[]>(data.items), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const update = (index: number, change: Partial<Item>) => setItems(old => old.map((item, i) => i === index ? { ...item, ...change } : item));
  async function save() {
    setBusy(true); setError('');
    try {
      await requestJson(`/api/work/training/${year}/items`, { method: 'PUT', body: JSON.stringify({ version: data.version, items: items.map(item => ({ ...item, keywords: item.keywords.length ? item.keywords : [item.name] })) }) });
      onSaved(`${year}년 교육 항목을 저장했습니다.`);
    } catch (cause) { setError(failure(cause, '교육 항목을 저장하지 못했습니다.')); }
    finally { setBusy(false); }
  }
  return <form className="training-form" onSubmit={event => { event.preventDefault(); void save(); }}>
    <header><h2>{year}년 교육 항목</h2><small>연도별로 저장됩니다. ‘Drive 키워드’는 수료증 파일 이름에서 찾을 단어입니다(쉼표로 구분).</small></header>
    <div className="training-items-scroll"><table className="training-items">
      <colgroup><col className="col-name" /><col className="col-basis" /><col className="col-target" /><col className="col-center" /><col className="col-keywords" /><col className="col-remove" /></colgroup>
      <thead><tr><th scope="col">교육명</th><th scope="col">근거 · 주기</th><th scope="col">대상</th><th scope="col">센터 인정</th><th scope="col">Drive 키워드</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
      <tbody>{items.map((item, index) => <tr key={item.id}>
        <td><input aria-label="교육명" value={item.name} maxLength={60} required onChange={event => update(index, { name: event.target.value })} /></td>
        <td><input aria-label={`${item.name} 근거`} value={item.basis} maxLength={120} onChange={event => update(index, { basis: event.target.value })} /><input className="training-items-cycle" aria-label={`${item.name} 주기`} value={item.cycle} maxLength={40} onChange={event => update(index, { cycle: event.target.value })} /></td>
        <td><select aria-label={`${item.name} 대상`} value={String(item.required)} onChange={event => update(index, { required: event.target.value === 'birthYear' ? 'birthYear' : event.target.value === 'true' })}><option value="true">필수</option><option value="false">선택</option><option value="birthYear">출생연도 짝·홀 대상</option></select></td>
        <td className="training-items-center"><input type="checkbox" aria-label={`${item.name} 센터 대면 인정`} checked={item.centerAllowed} onChange={event => update(index, { centerAllowed: event.target.checked })} /></td>
        <td><input aria-label={`${item.name} Drive 키워드`} value={item.keywords.join(', ')} onChange={event => update(index, { keywords: event.target.value.split(',').map(v => v.trim()).filter(Boolean) })} /></td>
        <td><button type="button" className="training-remove" aria-label={`${item.name} 삭제`} disabled={items.length === 1} onClick={() => setItems(old => old.filter((_, i) => i !== index))}><Trash2 size={16} aria-hidden="true" /></button></td>
      </tr>)}</tbody>
    </table></div>
    <button type="button" className="secondary-button training-add" onClick={() => setItems(old => [...old, { id: `custom-${Date.now().toString(36)}`, name: '', basis: '', cycle: '연 1회', required: false, centerAllowed: true, keywords: [] }])}><Plus size={16} />항목 추가</button>
    {error && <p role="alert" className="work-day-error">{error}</p>}
    <div className="training-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>닫기</button><button type="submit" className="primary-button" disabled={busy}>{busy ? '저장 중…' : '항목 저장'}</button></div>
  </form>;
}

type Account = { id: string; site: string; loginId: string; password: string };
// Training-site logins per caregiver, one for each listed site. Adding needs no viewing password;
// seeing, editing or deleting the saved ones does (asked once, then remembered for this page).
function AccountDialog({ worker, sites, initialMode, onClose, onSaved }: { worker: Worker; sites: string[]; initialMode: 'view' | 'edit'; onClose: () => void; onSaved: (credential: Worker['credential'], message: string) => void }) {
  const unlocked = () => Boolean(unlock && unlock.expiresAt > Date.now());
  const [mode, setMode] = useState<'list' | 'unlock' | 'form'>(initialMode === 'edit' ? 'form' : unlocked() ? 'list' : 'unlock');
  const [password, setPassword] = useState(''), [accounts, setAccounts] = useState<Account[] | null>(null);
  const [savedSites, setSavedSites] = useState(worker.credential.sites);
  const free = sites.filter(site => !savedSites.includes(site));
  const [form, setForm] = useState<{ id: string | null; site: string; loginId: string; password: string }>({ id: null, site: free[0] ?? '', loginId: '', password: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const others = accounts?.filter(account => !sites.includes(account.site)) ?? [];
  // A site can be chosen unless another account already uses it; an older site name stays selectable for its own account.
  const siteOptions = form.id ? [...sites.filter(site => site === form.site || !savedSites.includes(site)), ...(sites.includes(form.site) ? [] : [form.site])] : free;
  async function reveal() {
    setBusy(true); setError('');
    try { setAccounts((await requestJson<{ accounts: Account[] }>(`/api/work/training/credentials/${worker.key}`, { headers: { 'X-Training-Unlock': unlock?.token ?? '' } })).accounts); setMode('list'); }
    catch (cause) { if (/다시 입력/.test(failure(cause, ''))) { unlock = null; setMode('unlock'); } setError(failure(cause, '교육 계정을 불러오지 못했습니다.')); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (mode === 'list' && !accounts && savedSites.length) void reveal(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function submitUnlock() {
    setBusy(true); setError('');
    try {
      const result = await requestJson<{ token: string; expiresAt: string }>('/api/work/training/unlock', { method: 'POST', body: JSON.stringify({ password }) });
      unlock = { token: result.token, expiresAt: Date.parse(result.expiresAt) }; setPassword('');
      setBusy(false); await reveal();
    } catch (cause) { setError(failure(cause, '비밀번호를 확인하지 못했습니다.')); setBusy(false); }
  }
  async function change(body: object, message: string) {
    setBusy(true); setError('');
    try {
      const result = await requestJson<{ credential: Worker['credential'] }>(`/api/work/training/credentials/${worker.key}`, { method: 'PUT', body: JSON.stringify(body) });
      onSaved(result.credential, message); setSavedSites(result.credential.sites);
      setBusy(false);
      if (!result.credential.saved) onClose();
      else if (unlocked()) await reveal();
      else onClose();
    } catch (cause) { setError(failure(cause, '교육 계정을 저장하지 못했습니다.')); setBusy(false); }
  }
  const openForm = (account?: Account, site?: string) => { setForm(account ? { id: account.id, site: account.site, loginId: account.loginId, password: '' } : { id: null, site: site ?? free[0] ?? '', loginId: '', password: '' }); setError(''); setMode('form'); };
  const accountItem = (account: Account) => <li key={account.id}>
    <dl className="training-credential">
      <dt>교육 사이트</dt><dd>{account.site || '—'}</dd>
      <dt>아이디</dt><dd><code>{account.loginId}</code></dd>
      <dt>비밀번호</dt><dd><code>{account.password}</code></dd>
    </dl>
    <div className="training-account-actions">
      <button type="button" className="secondary-button" disabled={busy} aria-label={`${account.site} 계정 수정`} onClick={() => openForm(account)}>수정</button>
      <button type="button" className="training-remove" disabled={busy} aria-label={`${account.site} 계정 삭제`} onClick={() => { if (window.confirm(`${account.site} 계정을 삭제할까요?`)) void change({ remove: account.id }, `${account.site} 교육 계정을 삭제했습니다.`); }}><Trash2 size={16} aria-hidden="true" /></button>
    </div>
  </li>;
  return <div className="training-form">
    <header><h2>{worker.name} 교육 계정</h2><small>근로자가 법정의무교육 수강을 위해 제공한 계정입니다. {sites.join(' · ')} 사이트별로 하나씩 보관하며, 암호화해 보관하고 열람 기록이 남습니다.</small></header>
    {mode === 'unlock' && <form onSubmit={event => { event.preventDefault(); void submitUnlock(); }} className="training-unlock">
      <ul className="training-site-marks is-large" aria-label="교육 사이트별 계정">
        {sites.map(site => <li key={site} className={savedSites.includes(site) ? 'is-saved' : ''}>{savedSites.includes(site) && <Check size={12} aria-hidden="true" />}{site}<span className="sr-only">{savedSites.includes(site) ? ' 저장됨' : ' 없음'}</span></li>)}
      </ul>
      <label>열람 비밀번호<input type="password" autoFocus autoComplete="off" value={password} onChange={event => { setPassword(event.target.value); setError(''); }} /></label>
      <small>처음 한 번만 입력합니다. 이 화면을 새로 열기 전까지(최대 8시간) 다시 묻지 않습니다. 계정 추가는 비밀번호 없이 할 수 있습니다.</small>
      <div className="training-actions">{free.length > 0 && <button type="button" className="secondary-button training-add-account" onClick={() => openForm()}><Plus size={16} />계정 추가</button>}<button type="button" className="secondary-button" onClick={onClose}>닫기</button><button type="submit" className="primary-button" disabled={busy || !password}>{busy ? '확인 중…' : '확인'}</button></div>
    </form>}
    {mode === 'list' && <>
      {accounts ? <ul className="training-accounts" aria-label="교육 계정 목록">
        {sites.map(site => { const account = accounts.find(a => a.site === site); return account ? accountItem(account) : <li key={site} className="is-empty">
          <dl className="training-credential"><dt>교육 사이트</dt><dd>{site}</dd><dt>계정</dt><dd>저장된 계정 없음</dd></dl>
          <div className="training-account-actions"><button type="button" className="secondary-button" disabled={busy} aria-label={`${site} 계정 등록`} onClick={() => openForm(undefined, site)}>등록</button></div>
        </li>; })}
        {others.map(accountItem)}
      </ul> : busy && <p role="status">불러오는 중…</p>}
      <div className="training-actions"><button type="button" className="primary-button" onClick={onClose}>닫기</button></div>
    </>}
    {mode === 'form' && <form onSubmit={event => { event.preventDefault(); const { id, ...values } = form; void change(id ? { update: { id, ...values } } : { add: values }, `${form.site} 교육 계정을 ${id ? '수정' : '저장'}했습니다.`); }}>
      <h3 className="training-form-title">{form.id ? '계정 수정' : '계정 등록'}</h3>
      {siteOptions.length ? <>
        <label>교육 사이트<select required value={form.site} onChange={event => setForm(old => ({ ...old, site: event.target.value }))}>{siteOptions.map(site => <option key={site} value={site}>{site}</option>)}</select></label>
        <label>아이디<input required autoComplete="off" value={form.loginId} maxLength={100} onChange={event => setForm(old => ({ ...old, loginId: event.target.value }))} /></label>
        <label>비밀번호<input required={!form.id} type="password" autoComplete="new-password" value={form.password} maxLength={200} placeholder={form.id ? '바꾸지 않으려면 비워 두세요' : undefined} onChange={event => setForm(old => ({ ...old, password: event.target.value }))} /></label>
      </> : <p className="training-account-count">{sites.join(', ')} 계정이 모두 저장되어 있습니다. 바꾸려면 목록에서 수정해 주세요.</p>}
      <div className="training-actions">
        {(accounts || savedSites.length > 0) && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setError(''); setMode(accounts ? 'list' : 'unlock'); }}>목록으로</button>}
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>닫기</button>
        {siteOptions.length > 0 && <button type="submit" className="primary-button" disabled={busy}>{busy ? '저장 중…' : '암호화해 저장'}</button>}
      </div>
    </form>}
    {error && <p role="alert" className="work-day-error">{error}</p>}
  </div>;
}

// Prints the saved logins of the caregivers now in the table (filters apply) on one A4 sheet set.
// Needs the viewing password like 보기; the server logs a 'print' event per caregiver.
function PrintAccountsDialog({ year, sites, workers, onClose, onPrinted }: { year: number; sites: string[]; workers: Worker[]; onClose: () => void; onPrinted: (count: number) => void }) {
  const [password, setPassword] = useState(''), [locked, setLocked] = useState(() => !(unlock && unlock.expiresAt > Date.now()));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function submit() {
    setBusy(true); setError('');
    try {
      if (locked) {
        const result = await requestJson<{ token: string; expiresAt: string }>('/api/work/training/unlock', { method: 'POST', body: JSON.stringify({ password }) });
        unlock = { token: result.token, expiresAt: Date.parse(result.expiresAt) }; setPassword(''); setLocked(false);
      }
      const result = await requestJson<{ workers: { workerKey: string; accounts: Account[] }[] }>('/api/work/training/credentials/print', { method: 'POST', headers: { 'X-Training-Unlock': unlock?.token ?? '' }, body: JSON.stringify({ workerKeys: workers.map(w => w.key) }) });
      const byKey = new Map(result.workers.map(w => [w.workerKey, w.accounts]));
      const rows = workers.filter(w => byKey.get(w.key)?.length).map(w => ({ worker: w, accounts: byKey.get(w.key)! }));
      if (!rows.length) { setError('인쇄할 교육 계정이 없습니다.'); setBusy(false); return; }
      await printAccounts(year, sites, rows);
      onPrinted(rows.length);
    } catch (cause) {
      if (/다시 입력/.test(failure(cause, ''))) { unlock = null; setLocked(true); }
      setError(failure(cause, '교육 계정을 인쇄하지 못했습니다.')); setBusy(false);
    }
  }
  return <form className="training-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <header><h2>교육 계정 일괄 인쇄</h2><small>지금 표에 보이는 요양보호사 중 계정이 저장된 {workers.length}명의 {sites.join(' · ')} 아이디와 비밀번호를 한 번에 인쇄합니다. 인쇄 기록이 남으며, 출력물은 사용 후 파기해 주세요.</small></header>
    <p className="training-account-count">{workers.map(w => w.name).join(', ')}</p>
    {locked && <label>열람 비밀번호<input type="password" autoFocus autoComplete="off" value={password} onChange={event => { setPassword(event.target.value); setError(''); }} /></label>}
    <div className="training-actions">
      <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>닫기</button>
      <button type="submit" className="primary-button" disabled={busy || (locked && !password)}><Printer size={16} />{busy ? '준비 중…' : '인쇄'}</button>
    </div>
    {error && <p role="alert" className="work-day-error">{error}</p>}
  </form>;
}

const accountPaperCss = `@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:12px}h1{margin:0 0 4px;font-size:20px;color:#1f2d4d}p{margin:0 0 8px;font-size:11px;color:#444}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #555;padding:8px 6px;text-align:left;vertical-align:middle;word-break:break-all}thead th{background:#e8ecf4;color:#1f2d4d;text-align:center}thead tr:first-child th{font-size:13px}tbody th{font-size:13px}td{font-family:Consolas,"Malgun Gothic",monospace;font-size:14px}td.none{color:#999;text-align:center;font-family:inherit}tr{break-inside:avoid}.no{width:5%;text-align:center}.name{width:10%}.birth{width:7%;text-align:center}`;

async function printAccounts(year: number, sites: string[], rows: { worker: Worker; accounts: Account[] }[]) {
  const columns = [...sites, ...[...new Set(rows.flatMap(row => row.accounts.map(a => a.site)))].filter(site => !sites.includes(site))];
  const { renderToStaticMarkup } = await import('react-dom/server');
  const markup = renderToStaticMarkup(<>
    <h1>{year}년 법정의무교육 사이트 계정</h1>
    <p>출력일 {today()} · {rows.length}명 · 개인정보가 포함된 문서입니다. 사용 후 파기해 주세요.</p>
    <table>
      <thead>
        <tr><th rowSpan={2} className="no">No</th><th rowSpan={2} className="name">요양보호사</th><th rowSpan={2} className="birth">생년</th>{columns.map(site => <th key={site} colSpan={2}>{site}</th>)}</tr>
        <tr>{columns.map(site => <Fragment key={site}><th>아이디</th><th>비밀번호</th></Fragment>)}</tr>
      </thead>
      <tbody>{rows.map(({ worker, accounts }, index) => <tr key={worker.key}>
        <td className="no">{index + 1}</td><th className="name">{worker.name}</th><td className="birth">{worker.birthDate.slice(0, 4)}</td>
        {columns.map(site => { const account = accounts.find(a => a.site === site); return account
          ? <Fragment key={site}><td>{account.loginId}</td><td>{account.password}</td></Fragment>
          : <td key={site} colSpan={2} className="none">—</td>; })}
      </tr>)}</tbody>
    </table>
  </>);
  // The sheet holds passwords, so the frame goes as soon as printing ends.
  printSheet(`${year}년 법정의무교육 사이트 계정`, accountPaperCss, markup);
}

// Prints a sheet from a hidden frame and removes the frame when printing ends (or after 5 minutes at most).
function printSheet(title: string, css: string, markup: string) {
  const frame = document.createElement('iframe'); frame.title = title; frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;top:0;border:0';
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  frame.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}</style></head><body>${markup}</body></html>`;
  const cleanup = () => frame.remove();
  frame.onload = () => { frame.contentWindow?.addEventListener('afterprint', cleanup, { once: true }); frame.contentWindow?.focus(); frame.contentWindow?.print(); };
  document.body.appendChild(frame); setTimeout(cleanup, 300000);
}

const completionPaperCss = `@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11px}h1{margin:0 0 4px;font-size:18px;color:#1f2d4d}p{margin:0 0 6px;font-size:10px;color:#444}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th,td{border:1px solid #555;padding:4px 2px;text-align:center;vertical-align:middle;font-size:10px;word-break:keep-all;overflow-wrap:anywhere}thead th{background:#e8ecf4;color:#1f2d4d;font-weight:700}tbody th{font-size:11px;text-align:left;padding-left:4px}tr{break-inside:avoid}.no{width:4%}.name{width:8%}.birth{width:5%}.progress{width:5%;font-weight:700}.progress.all{color:#1f5d2e}.missing{color:#a3261b;font-weight:700;background:#fbe1de}.unknown{color:#7a5200;background:#fff3d1}.none{color:#999}`;

// Each caregiver now in the table, with every item of the year: completion date and method, or why it is blank.
async function printCompletions(year: number, scopeLabel: string, query: string, items: Item[], rows: { worker: Worker; progress: { done: number; due: number }; entryOf: (itemId: string) => Entry | null }[]) {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const title = `${year}년 법정의무교육 수료 현황`;
  const markup = renderToStaticMarkup(<>
    <h1>{title}</h1>
    <p>출력일 {today()} · {scopeLabel} {rows.length}명{query ? ` · 검색 ‘${query}’` : ''} · 수료 칸은 수료일(월.일)과 이수 방법, 수료 열은 필수 수료/대상입니다.</p>
    <table>
      <thead><tr><th className="no">No</th><th className="name">이름</th><th className="birth">생년</th>{items.map(item => <th key={item.id}>{item.name}</th>)}<th className="progress">수료</th></tr></thead>
      <tbody>{rows.map(({ worker, progress, entryOf }, index) => <tr key={worker.key}>
        <td className="no">{index + 1}</td><th className="name">{worker.name}</th><td className="birth">{worker.birthDate.slice(0, 4)}</td>
        {items.map(item => { const cell = completionCell(entryOf(item.id), worker.required[item.id]); return <td key={item.id} className={cell.kind}>{cell.text}</td>; })}
        <td className={`progress${progress.due && progress.done === progress.due ? ' all' : ''}`}>{progress.done}/{progress.due}</td>
      </tr>)}</tbody>
    </table>
  </>);
  printSheet(title, completionPaperCss, markup);
}
