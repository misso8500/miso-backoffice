import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, FolderInput, ListChecks, Plus, RefreshCw, Search, Wand2, X } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { canonicalName, dateFormats, destinationFolder, linkKinds, normalizeRule, pageModes, parsePersonToken, personToken, rulePreview, splitExtension, squash, subModes, targetTypes,
  type CheckStep, type FileRule, type FileRuleInput, type TargetType } from '../shared/file-naming.mjs';
import './NavigationTabs.css';
import './FileOrganizer.css';

type Status = 'ready' | 'needsPerson' | 'invalid' | 'unsupported';
type PersonType = 'recipient' | 'staff';
type Person = { id: string; type: PersonType; name: string; birth: string; info: string };
type RuleRef = { id: string; targetType: TargetType; topic1: string; topic2: string };
type InboxFile = {
  id: string; name: string; mimeType: string; status: Status; reason?: string; field?: string;
  steps?: Record<CheckStep, 'ok' | 'error' | 'skip'>; rule?: RuleRef; suggestion?: RuleRef; candidates?: RuleRef[];
  canonicalName?: string; destination?: string; renamed?: boolean; duplicate?: boolean;
  person?: { id: string; type: PersonType; name: string; birth: string };
};
type Inbox = { configured: boolean; files: InboxFile[]; counts: Record<Status, number>; people: Record<PersonType, Person[]> };
type Editor = { id: string | null; version: number; value: FileRuleInput; initial: FileRuleInput; text: { sub: string; keywords: string; formerNames: string } };

const statusLabels: Record<Status, string> = { ready: '바로 옮길 수 있음', needsPerson: '사람 확인 필요', invalid: '이름 형식 오류', unsupported: '지원 안 함' };
const stepLabels: Record<CheckStep, string> = { name: '이름', topic1: '주제', topic2: '소주제', detail: '날짜·쪽' };
const stepMarks = { ok: '맞음', error: '틀림', skip: '확인 전' };
const message = (cause: unknown) => cause instanceof Error ? cause.message : '파일 정리 요청을 처리하지 못했습니다.';
const splitList = (text: string) => text.split(',').map(item => item.trim()).filter(Boolean);
const blankRule = (): FileRuleInput => ({ targetType: 'staff', topic1: '', topic2: '', formerNames: [], sub: { mode: 'none', values: [] }, dateFormat: 'issued',
  pages: 'none', folder: '', link: { kind: 'none', target: '' }, keywords: [], active: true });

export default function FileOrganizer({ onDirty, onBusy }: { onDirty: (value: boolean) => void; onBusy: (value: boolean) => void }) {
  const [tab, setTab] = useState<'inbox' | 'rules'>('inbox');
  const [inbox, setInbox] = useState<Inbox | null>(null), [rules, setRules] = useState<FileRule[]>([]), [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<Status | null>(null), [showInactive, setShowInactive] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null), [editorError, setEditorError] = useState('');
  const [naming, setNaming] = useState<InboxFile | null>(null);
  const generation = useRef(0);
  const dirty = Boolean(editor && (JSON.stringify(editor.value) !== JSON.stringify(editor.initial)));
  const working = busy || loading;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);

  async function load(target: typeof tab) {
    const run = ++generation.current; setLoading(true); setError('');
    // The naming wizard on the inbox tab needs the rules too.
    const [ruleResult, inboxResult] = await Promise.allSettled([
      requestJson<{ rules: FileRule[]; canEdit: boolean }>('/api/work/file-rules'),
      target === 'inbox' ? requestJson<Inbox>('/api/work/file-inbox') : Promise.resolve(null)
    ]);
    if (run !== generation.current) return;
    if (ruleResult.status === 'fulfilled') { setRules(ruleResult.value.rules); setCanEdit(ruleResult.value.canEdit); } else setError(message(ruleResult.reason));
    if (inboxResult.status === 'fulfilled') { if (inboxResult.value) setInbox(inboxResult.value); } else setError(message(inboxResult.reason));
    setLoading(false);
  }
  useEffect(() => { void load('inbox'); return () => { generation.current++; }; }, []);

  function move(next: typeof tab) {
    if (next === tab || busy) return;
    if (dirty && !window.confirm('저장하지 않은 규칙 입력을 버리고 이동할까요?')) return;
    setEditor(null); setTab(next); setNotice(''); setError('');
    void load(next);
  }

  function openEditor(rule?: FileRule) {
    const value: FileRuleInput = rule ? { targetType: rule.targetType, topic1: rule.topic1, topic2: rule.topic2, formerNames: rule.formerNames, sub: rule.sub,
      dateFormat: rule.dateFormat, pages: rule.pages, folder: rule.folder, link: rule.link, keywords: rule.keywords, active: rule.active } : blankRule();
    setEditor({ id: rule?.id ?? null, version: rule?.version ?? 0, value, initial: value,
      text: { sub: value.sub.values.join(', '), keywords: value.keywords.join(', '), formerNames: value.formerNames.join(', ') } });
    setEditorError(''); setNotice('');
  }
  function closeEditor() {
    if (busy) return;
    if (dirty && !window.confirm('저장하지 않은 규칙 입력을 닫을까요?')) return;
    setEditor(null);
  }
  async function saveRule(event: FormEvent) {
    event.preventDefault();
    if (!editor || busy) return;
    const { errors } = normalizeRule(editor.value);
    if (errors.length) { setEditorError(errors[0]); return; }
    setBusy(true); setEditorError('');
    try {
      const saved = await requestJson<FileRule>('/api/work/file-rules' + (editor.id ? '/' + encodeURIComponent(editor.id) : ''),
        { method: editor.id ? 'PUT' : 'POST', body: JSON.stringify({ ...editor.value, version: editor.version }) });
      setRules(previous => editor.id ? previous.map(rule => rule.id === saved.id ? saved : rule) : [...previous, saved]);
      setEditor(null); setNotice(`${saved.topic1}_${saved.topic2} 규칙을 저장했습니다.`);
    } catch (cause) { setEditorError(message(cause)); }
    finally { setBusy(false); }
  }

  const visibleRules = rules.filter(rule => showInactive || rule.active);
  const files = inbox?.files.filter(file => !filter || file.status === filter) ?? [];

  return <section className="file-organizer">
    <PageHeading guide="fileRules" title="파일 정리" description="미분류 폴더의 파일 이름을 이름 → 주제 → 소주제 순서로 검사하고, 틀린 이름은 단계별로 골라 정확한 이름을 만듭니다.">
      {tab === 'rules' && canEdit && <button type="button" className="primary-button" disabled={working} onClick={() => openEditor()}><Plus size={17} />규칙 추가</button>}
    </PageHeading>
    <nav className="app-navigation-tabs file-organizer-tabs" aria-label="파일 정리">
      <button type="button" aria-current={tab === 'inbox' ? 'page' : undefined} disabled={busy} onClick={() => move('inbox')}><FolderInput size={15} />미분류 검사</button>
      <button type="button" aria-current={tab === 'rules' ? 'page' : undefined} disabled={busy} onClick={() => move('rules')}><ListChecks size={15} />이름 규칙</button>
    </nav>
    {error && <p className="file-organizer-error" role="alert">{error}</p>}
    {notice && <p className="file-organizer-notice" role="status">{notice}</p>}

    {tab === 'inbox' ? <>
      <p className="file-organizer-hint">정식 이름: <code>이름(생년월일 6자리)_주제_소주제_날짜</code> 예: <code>홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf</code><br />아직 파일을 옮기거나 이름을 바꾸지 않습니다. 틀린 파일은 [이름 짓기]로 만든 이름을 드라이브에서 붙여 넣습니다.</p>
      {inbox && !inbox.configured && <p className="file-organizer-error" role="alert">미분류 폴더 설정이 필요합니다. 서버의 DRIVE_INBOX_FOLDER_ID를 확인해 주세요.</p>}
      <div className="file-organizer-summary" role="group" aria-label="검사 결과">
        {(Object.keys(statusLabels) as Status[]).map(status => <button key={status} type="button" className={`file-status-${status}`} aria-pressed={filter === status}
          onClick={() => setFilter(filter === status ? null : status)}><span>{statusLabels[status]}</span><strong>{inbox?.counts[status] ?? 0}<small>개</small></strong></button>)}
      </div>
      <div className="file-organizer-toolbar">
        <span>{filter ? `${statusLabels[filter]}만 보기` : `전체 ${inbox?.files.length ?? 0}개`}</span>
        <button type="button" className="secondary-button" disabled={working} onClick={() => void load('inbox')}><RefreshCw size={15} />다시 검사</button>
      </div>
      {loading && !inbox ? <div className="file-organizer-loading" role="status"><RefreshCw size={22} />미분류 폴더를 확인하고 있습니다.</div> :
        <div className="file-organizer-table-wrap"><table className="file-organizer-table">
          <thead><tr><th scope="col" className="file-name-col">올린 이름</th><th scope="col">단계 검사</th><th scope="col">상태</th><th scope="col">정식 이름 → 옮길 위치</th></tr></thead>
          <tbody>{files.map(file => <tr key={file.id} aria-label={file.name}>
            <th scope="row" className="file-name-col">{file.name}</th>
            <td className="file-steps-cell">{file.steps ? <ol className="file-steps" aria-label="단계 검사">{(Object.keys(stepLabels) as CheckStep[]).map((step, index) =>
              <li key={step} className={`file-step-${file.steps![step]}`}>{index + 1} {stepLabels[step]} <span>{stepMarks[file.steps![step]]}</span></li>)}</ol> : <span className="file-target-empty">—</span>}</td>
            <td><span className={`file-status file-status-${file.status}`}>{statusLabels[file.status]}</span>{file.duplicate && <span className="file-status file-status-duplicate">같은 이름 중복</span>}</td>
            <td className="file-result-cell">
              {file.canonicalName && <><strong>{file.canonicalName}</strong>{file.renamed && <small>이름이 정리됩니다</small>}</>}
              {file.destination && <code>{file.destination}</code>}
              {file.reason && <p>{file.reason}</p>}
              {file.status === 'invalid' && !file.suggestion && !!file.candidates?.length && <p className="file-candidates">후보 규칙: {file.candidates.map(item => `${item.topic1}_${item.topic2}`).join(', ')}</p>}
              {file.status === 'invalid' && <button type="button" className="secondary-button" disabled={working || !rules.length} onClick={() => setNaming(file)}><Wand2 size={15} />이름 짓기</button>}
            </td>
          </tr>)}
          {!files.length && <tr><td colSpan={4} className="file-organizer-empty">{inbox?.configured === false ? '미분류 폴더가 설정되지 않았습니다.' : filter ? '이 상태의 파일이 없습니다.' : '미분류 폴더가 비어 있습니다.'}</td></tr>}</tbody>
        </table></div>}
    </> : <>
      <div className="file-organizer-toolbar">
        <span>{canEdit ? `규칙 ${rules.filter(rule => rule.active).length}개 사용 중` : '보기만 가능 (규칙 수정은 관리자만)'}</span>
        <label className="file-organizer-check"><input type="checkbox" checked={showInactive} onChange={event => setShowInactive(event.target.checked)} />중지된 규칙 보기</label>
      </div>
      {loading && !rules.length ? <div className="file-organizer-loading" role="status"><RefreshCw size={22} />이름 규칙을 불러오고 있습니다.</div> :
        <div className="file-organizer-table-wrap"><table className="file-organizer-table file-rule-table">
          <thead><tr><th scope="col" className="file-name-col">주제_소주제</th><th scope="col">대상</th><th scope="col">날짜</th><th scope="col">넣을 폴더</th><th scope="col">앱 연결</th><th scope="col">사용</th>{canEdit && <th scope="col"><span className="sr-only">수정</span></th>}</tr></thead>
          <tbody>{visibleRules.map(rule => <tr key={rule.id} className={rule.active ? undefined : 'file-rule-inactive'} aria-label={`${rule.topic1}_${rule.topic2}`}>
            <th scope="row" className="file-name-col">{rule.topic1}_{rule.topic2}{!!rule.formerNames.length && <small>틀린 표기로 알려 줌: {rule.formerNames.join(', ')}</small>}</th>
            <td>{targetTypes[rule.targetType]}</td><td>{dateFormats[rule.dateFormat]}{rule.pages === 'multi' ? ' · 쪽' : ''}</td><td><code>{rule.folder}</code></td>
            <td>{linkKinds[rule.link.kind]}</td><td>{rule.active ? '사용' : '중지'}</td>
            {canEdit && <td><button type="button" className="secondary-button" disabled={working} onClick={() => openEditor(rule)}>수정</button></td>}
          </tr>)}</tbody>
        </table></div>}
    </>}

    {editor && <RuleDialog editor={editor} busy={busy} error={editorError} onChange={setEditor} onClose={closeEditor} onSubmit={saveRule} />}
    {naming && inbox && <NamingWizard file={naming} rules={rules.filter(rule => rule.active)} people={inbox.people} onClose={() => setNaming(null)} />}
  </section>;
}

function RuleDialog({ editor, busy, error, onChange, onClose, onSubmit }: { editor: Editor; busy: boolean; error: string; onChange: (value: Editor) => void; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
  const value = editor.value;
  const set = (patch: Partial<FileRuleInput>) => onChange({ ...editor, value: { ...value, ...patch } });
  const setText = (key: keyof Editor['text'], text: string, patch: Partial<FileRuleInput>) => onChange({ ...editor, text: { ...editor.text, [key]: text }, value: { ...value, ...patch } });
  const checked = normalizeRule(value);
  const preview = checked.value.topic1 && checked.value.topic2 && checked.value.folder ? rulePreview(checked.value) : null;
  const title = editor.id ? '이름 규칙 수정' : '이름 규칙 추가';
  return <dialog ref={dialog} className="file-rule-dialog" aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><button type="button" className="icon-button" disabled={busy} aria-label="규칙 창 닫기" onClick={onClose}><X size={20} /></button></header>
    <form onSubmit={onSubmit}><fieldset disabled={busy}>
      <div className="file-rule-grid">
        <label>대상 종류<select value={value.targetType} onChange={event => set({ targetType: event.target.value as TargetType })}>{Object.entries(targetTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>주제1 (큰 주제)<input required maxLength={30} value={value.topic1} onChange={event => set({ topic1: event.target.value })} placeholder="법정의무교육" /></label>
        <label>주제2 (소주제, 표준 이름)<input required maxLength={30} value={value.topic2} onChange={event => set({ topic2: event.target.value })} placeholder="성희롱예방교육" /></label>
        <label>날짜 형식<select value={value.dateFormat} onChange={event => set({ dateFormat: event.target.value as FileRuleInput['dateFormat'] })}>{Object.entries(dateFormats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>주제3 (세부 구분)<select value={value.sub.mode} onChange={event => set({ sub: { ...value.sub, mode: event.target.value as FileRuleInput['sub']['mode'] } })}>{Object.entries(subModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {value.sub.mode !== 'none' && <label>세부 구분 값 (쉼표로 구분)<input value={editor.text.sub} onChange={event => setText('sub', event.target.value, { sub: { ...value.sub, values: splitList(event.target.value) } })} placeholder="정정본" /></label>}
        <label>쪽 번호<select value={value.pages} onChange={event => set({ pages: event.target.value as FileRuleInput['pages'] })}>{Object.entries(pageModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="file-rule-wide">넣을 폴더 (사람 폴더 기준, {'{연도}'} {'{인정기간}'} {'{주제3}'} 사용 가능)<input required value={value.folder} onChange={event => set({ folder: event.target.value })} placeholder="법정의무교육/{연도}" /></label>
        <label>앱 연결<select value={value.link.kind} onChange={event => set({ link: { ...value.link, kind: event.target.value as FileRuleInput['link']['kind'] } })}>{Object.entries(linkKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {value.link.kind !== 'none' && <label>연결 항목<input maxLength={80} value={value.link.target} onChange={event => set({ link: { ...value.link, target: event.target.value } })} /></label>}
        <label className="file-rule-wide">틀린 표기 (이렇게 쓰면 표준 이름으로 고치라고 알려 줌, 쉼표로 구분)<input value={editor.text.formerNames} onChange={event => setText('formerNames', event.target.value, { formerNames: splitList(event.target.value) })} placeholder="직장내성희롱예방교육" /></label>
        <label className="file-rule-wide">찾는 단어 (이 단어가 들어 있으면 이 소주제를 제안, 쉼표로 구분)<input value={editor.text.keywords} onChange={event => setText('keywords', event.target.value, { keywords: splitList(event.target.value) })} placeholder="성희롱" /></label>
        <label className="file-organizer-check file-rule-wide"><input type="checkbox" checked={value.active} onChange={event => set({ active: event.target.checked })} />이 규칙 사용 (끄면 중지, 지우지 않습니다)</label>
      </div>
    </fieldset>
    <section className="file-rule-preview" aria-label="이름 예시" aria-live="polite">
      <h3>예시</h3>
      {preview ? <><p><span>파일 이름</span><code>{preview.name}</code></p><p><span>넣을 폴더</span><code>{preview.folder}/</code></p></> : <p>주제1·주제2·넣을 폴더를 입력하면 예시가 보입니다.</p>}
      {!!checked.errors.length && <p className="file-rule-check">{checked.errors[0]}</p>}
    </section>
    {error && <p className="file-organizer-error" role="alert">{error} 입력 내용은 유지됩니다.</p>}
    <footer><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>취소</button><button type="submit" className="primary-button" disabled={busy}>{busy ? '저장 중…' : '규칙 저장'}</button></footer>
    </form>
  </dialog>;
}

const ymd = (value: string) => value.replaceAll('-', '');
const isoOf = (value: string) => /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : '';

/** Builds the exact file name one step at a time: 1 사람 → 2 주제 → 3 소주제 → 4 날짜·쪽. Nothing is saved; the name is copied. */
function NamingWizard({ file, rules, people, onClose }: { file: InboxFile; rules: FileRule[]; people: Record<PersonType, Person[]>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
  // Prefill from what the uploaded name already says.
  const initial = useMemo(() => {
    const { stem, ext } = splitExtension(file.name);
    const suggested = rules.find(rule => rule.id === (file.suggestion ?? file.candidates?.[0])?.id);
    const token = parsePersonToken(stem.split(/[_\s]/)[0] ?? '');
    const type: PersonType = suggested?.targetType === 'recipient' ? 'recipient' : suggested?.targetType === 'staff' ? 'staff' : 'recipient';
    const byName = (['recipient', 'staff'] as PersonType[]).flatMap(key => people[key]).filter(person => squash(person.name) === token.name && (!token.birth || person.birth === token.birth));
    const period = /(\d{8})~(\d{8})/.exec(stem), single = /(?:^|[^\d~])(\d{8})(?![\d~])/.exec(stem), page = /_(\d{2})$/.exec(stem);
    return { suggested, type: byName.length === 1 ? byName[0].type : type, person: byName.length === 1 ? byName[0] : null, query: token.name,
      date: isoOf(single?.[1] ?? ''), start: isoOf(period?.[1] ?? ''), end: isoOf(period?.[2] ?? ''), page: page ? Number(page[1]) : 1, ext: ext || 'pdf' };
  }, [file, rules, people]);
  const [type, setType] = useState<PersonType>(initial.type);
  const [query, setQuery] = useState(initial.person ? '' : initial.query);
  const [person, setPerson] = useState<Person | null>(initial.person);
  const [topic1, setTopic1] = useState(initial.suggested?.topic1 ?? '');
  const [ruleId, setRuleId] = useState(initial.suggested?.id ?? '');
  const [sub, setSub] = useState(''), [date, setDate] = useState(initial.date), [start, setStart] = useState(initial.start), [end, setEnd] = useState(initial.end), [page, setPage] = useState(initial.page);
  const [copied, setCopied] = useState(false);
  const needle = squash(query);
  const list = people[type].filter(item => !needle || squash(item.name).includes(needle));
  const topics = [...new Set(rules.filter(rule => rule.targetType === type).map(rule => rule.topic1))];
  const subTopics = rules.filter(rule => rule.targetType === type && rule.topic1 === topic1);
  const rule = subTopics.find(item => item.id === ruleId) ?? null;
  const dateOk = !rule || rule.dateFormat === 'none' || (rule.dateFormat === 'issued' ? Boolean(date) : Boolean(start && end && start <= end));
  const subOk = !rule || rule.sub.mode !== 'required' || Boolean(sub);
  const parsed = rule && person && dateOk && subOk ? {
    rule, personName: person.name, birth: person.birth, sub, ext: initial.ext.toLowerCase(),
    date: rule.dateFormat === 'issued' ? ymd(date) : rule.dateFormat === 'period' ? `${ymd(start)}~${ymd(end)}` : '',
    period: rule.dateFormat === 'period' ? { start: ymd(start), end: ymd(end) } : null,
    page: rule.pages === 'multi' ? String(page).padStart(2, '0') : ''
  } : null;
  const name = parsed ? canonicalName(parsed) : '';
  const folder = parsed ? `${squash(parsed.personName)}/${destinationFolder(parsed.rule, { ...parsed, ok: true })}` : '';
  function chooseType(next: PersonType) { setType(next); setPerson(null); setTopic1(''); setRuleId(''); setCopied(false); }
  async function copy() {
    try { await navigator.clipboard.writeText(name); } catch { /* the name stays visible to copy by hand */ }
    setCopied(true);
  }
  return <dialog ref={dialog} className="file-naming-wizard" aria-label="이름 짓기" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><div><h2>이름 짓기</h2><p>{file.name}</p></div><button type="button" className="icon-button" aria-label="이름 짓기 닫기" onClick={onClose}><X size={20} /></button></header>
    <div className="file-naming-body">
      {file.reason && <p className="file-naming-reason">검사 결과: {file.reason}</p>}
      <section aria-label="1단계 이름" className="file-naming-step">
        <h3>1 이름 <small>생년월일로 같은 이름을 구분합니다</small></h3>
        <nav className="app-navigation-tabs file-person-tabs" aria-label="대상 종류">
          {(['recipient', 'staff'] as PersonType[]).map(key => <button key={key} type="button" aria-current={type === key ? 'page' : undefined} onClick={() => chooseType(key)}>{key === 'recipient' ? '수급자' : '근로자'}</button>)}
        </nav>
        {person ? <p className="file-naming-chosen"><Check size={16} /><strong>{personToken(person.name, person.birth)}</strong><span>{person.info}</span><button type="button" className="secondary-button" onClick={() => { setPerson(null); setQuery(''); setCopied(false); }}>다시 고르기</button></p> : <>
          <label className="file-person-search"><Search size={16} /><input type="search" aria-label="이름 검색" placeholder="이름으로 찾기" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <ul className="file-person-list" aria-label={`${type === 'recipient' ? '수급자' : '근로자'} 목록`}>
            {list.map(item => <li key={item.id}><button type="button" disabled={!item.birth} onClick={() => { setPerson(item); setCopied(false); }}>
              <strong>{item.name}</strong><span>{item.birth ? `${item.birth}${item.info ? ` · ${item.info}` : ''}` : '생년월일 없음 — 기초정보에 입력'}</span></button></li>)}
            {!list.length && <li className="file-organizer-empty">{needle ? '검색한 이름이 없습니다.' : '명부가 비어 있습니다.'}</li>}
          </ul></>}
      </section>
      <section aria-label="2단계 주제" className="file-naming-step">
        <h3>2 주제</h3>
        <div className="file-naming-choices" role="group" aria-label="주제 고르기">{topics.map(item => <button key={item} type="button" aria-pressed={topic1 === item} onClick={() => { setTopic1(item); setRuleId(''); setCopied(false); }}>{item}</button>)}</div>
      </section>
      {topic1 && <section aria-label="3단계 소주제" className="file-naming-step">
        <h3>3 소주제 <small>표준 이름 그대로 씁니다</small></h3>
        <div className="file-naming-choices" role="group" aria-label="소주제 고르기">{subTopics.map(item => <button key={item.id} type="button" aria-pressed={ruleId === item.id} onClick={() => { setRuleId(item.id); setSub(''); setCopied(false); }}>{item.topic2}</button>)}</div>
      </section>}
      {rule && <section aria-label="4단계 날짜와 쪽" className="file-naming-step file-naming-detail">
        <h3>4 날짜·쪽</h3>
        {rule.sub.mode !== 'none' && <label>세부 구분<select value={sub} onChange={event => { setSub(event.target.value); setCopied(false); }}>{rule.sub.mode === 'optional' && <option value="">없음</option>}{rule.sub.mode === 'required' && <option value="">고르기</option>}{rule.sub.values.map(value => <option key={value} value={value}>{value}</option>)}</select></label>}
        {rule.dateFormat === 'issued' && <label>발행일 (서류에 적힌 날짜)<input type="date" value={date} onChange={event => { setDate(event.target.value); setCopied(false); }} /></label>}
        {rule.dateFormat === 'period' && <><label>인정기간 시작<input type="date" value={start} onChange={event => { setStart(event.target.value); setCopied(false); }} /></label><label>인정기간 끝<input type="date" value={end} onChange={event => { setEnd(event.target.value); setCopied(false); }} /></label></>}
        {rule.pages === 'multi' && <label>쪽<input type="number" min={1} max={99} value={page} onChange={event => { setPage(Math.min(99, Math.max(1, Number(event.target.value) || 1))); setCopied(false); }} /></label>}
      </section>}
      <section aria-label="만든 이름" className="file-naming-result" aria-live="polite">
        {name ? <><p><span>파일 이름</span><code>{name}</code></p><p><span>넣을 폴더</span><code>{folder}/</code></p>
          <button type="button" className="primary-button" onClick={() => void copy()}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '복사했습니다' : '이름 복사'}</button>
          <small>드라이브에서 이 파일의 이름을 이 이름으로 바꾼 뒤 [다시 검사]를 누릅니다.</small></>
          : <p>{!person ? '1단계에서 사람을 고릅니다.' : !rule ? '주제와 소주제를 고릅니다.' : '날짜를 입력합니다.'}</p>}
      </section>
    </div>
    <footer><button type="button" className="secondary-button" onClick={onClose}>닫기</button></footer>
  </dialog>;
}
