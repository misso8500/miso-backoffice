import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FolderInput, ListChecks, Plus, RefreshCw, Search, X } from 'lucide-react';
import PageHeading from './PageHeading';
import { requestJson } from './storage';
import { dateFormats, linkKinds, normalizeRule, pageModes, rulePreview, squash, subModes, targetTypes,
  type FileRule, type FileRuleInput, type TargetType } from '../shared/file-naming.mjs';
import './NavigationTabs.css';
import './FileOrganizer.css';

type Status = 'ready' | 'needsPerson' | 'invalid' | 'unsupported';
type PersonType = 'recipient' | 'staff';
type Person = { id: string; type: PersonType; name: string; birth: string; info: string };
type InboxFile = {
  id: string; name: string; mimeType: string; status: Status; reason?: string; field?: string;
  rule?: { id: string; targetType: TargetType; topic1: string; topic2: string };
  canonicalName?: string; destination?: string; renamed?: boolean; duplicate?: boolean;
  person?: { id: string; type: PersonType; name: string }; personSource?: 'name' | 'mapped'; targetVersion?: number;
  candidates?: { id: string; targetType: TargetType; topic1: string; topic2: string }[];
};
type Inbox = { configured: boolean; files: InboxFile[]; counts: Record<Status, number>; people: Record<PersonType, Person[]> };
type Editor = { id: string | null; version: number; value: FileRuleInput; initial: FileRuleInput; text: { sub: string; keywords: string; formerNames: string } };

const statusLabels: Record<Status, string> = { ready: '바로 옮길 수 있음', needsPerson: '사람 확인 필요', invalid: '이름 형식 오류', unsupported: '지원 안 함' };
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
  const [picking, setPicking] = useState<InboxFile | null>(null), [pickError, setPickError] = useState('');
  const generation = useRef(0);
  const dirty = Boolean(editor && (JSON.stringify(editor.value) !== JSON.stringify(editor.initial)));
  const working = busy || loading;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);

  async function loadInbox() {
    const run = ++generation.current; setLoading(true); setError('');
    try { const value = await requestJson<Inbox>('/api/work/file-inbox'); if (run === generation.current) setInbox(value); }
    catch (cause) { if (run === generation.current) setError(message(cause)); }
    finally { if (run === generation.current) setLoading(false); }
  }
  async function loadRules() {
    const run = ++generation.current; setLoading(true); setError('');
    try { const value = await requestJson<{ rules: FileRule[]; canEdit: boolean }>('/api/work/file-rules'); if (run === generation.current) { setRules(value.rules); setCanEdit(value.canEdit); } }
    catch (cause) { if (run === generation.current) setError(message(cause)); }
    finally { if (run === generation.current) setLoading(false); }
  }
  useEffect(() => { void loadInbox(); return () => { generation.current++; }; }, []);

  function move(next: typeof tab) {
    if (next === tab || busy) return;
    if (dirty && !window.confirm('저장하지 않은 규칙 입력을 버리고 이동할까요?')) return;
    setEditor(null); setTab(next); setNotice(''); setError('');
    if (next === 'inbox') void loadInbox(); else void loadRules();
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

  async function assign(file: InboxFile, person: Person | null) {
    if (busy) return;
    setBusy(true); setPickError('');
    try {
      const path = `/api/work/file-inbox/${encodeURIComponent(file.id)}/target`;
      if (person) await requestJson(path, { method: 'PUT', body: JSON.stringify({ targetType: person.type, personId: person.id, version: file.targetVersion ?? 0 }) });
      else await requestJson(path, { method: 'DELETE', body: JSON.stringify({ version: file.targetVersion }) });
      setPicking(null); setNotice(person ? `${file.name} → ${person.name}(으)로 대상을 지정했습니다.` : `${file.name}의 대상 지정을 해제했습니다.`);
      setBusy(false); await loadInbox();
    } catch (cause) {
      setPickError(message(cause)); setBusy(false);
      if (message(cause).includes('먼저')) await loadInbox();
    }
  }
  // Keep the open picker pointed at the freshest row after a reload (its version may have changed).
  const pickingFile = picking && inbox ? inbox.files.find(file => file.id === picking.id) ?? picking : picking;

  const visibleRules = rules.filter(rule => showInactive || rule.active);
  const files = inbox?.files.filter(file => !filter || file.status === filter) ?? [];

  return <section className="file-organizer">
    <PageHeading guide="fileRules" title="파일 정리" description="미분류 폴더에 넣은 파일이 이름 규칙에 맞는지, 누구의 어느 폴더로 갈지 미리 봅니다.">
      {tab === 'rules' && canEdit && <button type="button" className="primary-button" disabled={working} onClick={() => openEditor()}><Plus size={17} />규칙 추가</button>}
    </PageHeading>
    <nav className="app-navigation-tabs file-organizer-tabs" aria-label="파일 정리">
      <button type="button" aria-current={tab === 'inbox' ? 'page' : undefined} disabled={busy} onClick={() => move('inbox')}><FolderInput size={15} />미분류 검사</button>
      <button type="button" aria-current={tab === 'rules' ? 'page' : undefined} disabled={busy} onClick={() => move('rules')}><ListChecks size={15} />이름 규칙</button>
    </nav>
    {error && <p className="file-organizer-error" role="alert">{error}</p>}
    {notice && <p className="file-organizer-notice" role="status">{notice}</p>}

    {tab === 'inbox' ? <>
      <p className="file-organizer-hint">아직 파일을 옮기지 않습니다. 옮기기는 다음 단계에서 추가됩니다. 정식 이름: <code>이름_주제1_주제2_날짜</code></p>
      {inbox && !inbox.configured && <p className="file-organizer-error" role="alert">미분류 폴더 설정이 필요합니다. 서버의 DRIVE_INBOX_FOLDER_ID를 확인해 주세요.</p>}
      <div className="file-organizer-summary" role="group" aria-label="검사 결과">
        {(Object.keys(statusLabels) as Status[]).map(status => <button key={status} type="button" className={`file-status-${status}`} aria-pressed={filter === status}
          onClick={() => setFilter(filter === status ? null : status)}><span>{statusLabels[status]}</span><strong>{inbox?.counts[status] ?? 0}<small>개</small></strong></button>)}
      </div>
      <div className="file-organizer-toolbar">
        <span>{filter ? `${statusLabels[filter]}만 보기` : `전체 ${inbox?.files.length ?? 0}개`}</span>
        <button type="button" className="secondary-button" disabled={working} onClick={() => void loadInbox()}><RefreshCw size={15} />다시 검사</button>
      </div>
      {loading && !inbox ? <div className="file-organizer-loading" role="status"><RefreshCw size={22} />미분류 폴더를 확인하고 있습니다.</div> :
        <div className="file-organizer-table-wrap"><table className="file-organizer-table">
          <thead><tr><th scope="col" className="file-name-col">올린 이름</th><th scope="col">대상</th><th scope="col">상태</th><th scope="col">정식 이름 → 옮길 위치</th></tr></thead>
          <tbody>{files.map(file => <tr key={file.id} aria-label={file.name}>
            <th scope="row" className="file-name-col">{file.name}</th>
            <td className="file-target-cell">
              {file.person ? <span className="file-target"><strong>{file.person.name}</strong><small>{file.person.type === 'recipient' ? '수급자' : '근로자'}{file.personSource === 'name' ? ' · 이름에서' : ''}</small></span> : <span className="file-target-empty">지정 안 됨</span>}
              {file.status !== 'unsupported' && <button type="button" className="secondary-button" disabled={working} onClick={() => { setPicking(file); setPickError(''); }}>{file.person ? '바꾸기' : '대상 지정'}</button>}
            </td>
            <td><span className={`file-status file-status-${file.status}`}>{statusLabels[file.status]}</span>{file.duplicate && <span className="file-status file-status-duplicate">같은 이름 중복</span>}</td>
            <td className="file-result-cell">
              {file.canonicalName && <><strong>{file.canonicalName}</strong>{file.renamed && <small>이름이 정리됩니다</small>}</>}
              {file.destination && <code>{file.destination}</code>}
              {file.reason && <p>{file.reason}</p>}
              {!!file.candidates?.length && <p className="file-candidates">후보 규칙: {file.candidates.map(item => `${item.topic1}_${item.topic2}`).join(', ')}</p>}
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
          <thead><tr><th scope="col" className="file-name-col">주제1_주제2</th><th scope="col">대상</th><th scope="col">날짜</th><th scope="col">넣을 폴더</th><th scope="col">앱 연결</th><th scope="col">사용</th>{canEdit && <th scope="col"><span className="sr-only">수정</span></th>}</tr></thead>
          <tbody>{visibleRules.map(rule => <tr key={rule.id} className={rule.active ? undefined : 'file-rule-inactive'} aria-label={`${rule.topic1}_${rule.topic2}`}>
            <th scope="row" className="file-name-col">{rule.topic1}_{rule.topic2}{!!rule.formerNames.length && <small>예전 이름: {rule.formerNames.join(', ')}</small>}</th>
            <td>{targetTypes[rule.targetType]}</td><td>{dateFormats[rule.dateFormat]}{rule.pages === 'multi' ? ' · 쪽' : ''}</td><td><code>{rule.folder}</code></td>
            <td>{linkKinds[rule.link.kind]}</td><td>{rule.active ? '사용' : '중지'}</td>
            {canEdit && <td><button type="button" className="secondary-button" disabled={working} onClick={() => openEditor(rule)}>수정</button></td>}
          </tr>)}</tbody>
        </table></div>}
    </>}

    {editor && <RuleDialog editor={editor} busy={busy} error={editorError} onChange={setEditor} onClose={closeEditor} onSubmit={saveRule} />}
    {pickingFile && inbox && <PersonPicker file={pickingFile} people={inbox.people} busy={busy} error={pickError} onPick={person => void assign(pickingFile, person)} onClose={() => { if (!busy) setPicking(null); }} />}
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
        <label>주제1 (큰 분류)<input required maxLength={30} value={value.topic1} onChange={event => set({ topic1: event.target.value })} placeholder="법정의무교육" /></label>
        <label>주제2 (서류 종류)<input required maxLength={30} value={value.topic2} onChange={event => set({ topic2: event.target.value })} placeholder="성희롱예방교육" /></label>
        <label>날짜 형식<select value={value.dateFormat} onChange={event => set({ dateFormat: event.target.value as FileRuleInput['dateFormat'] })}>{Object.entries(dateFormats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>주제3 (세부 구분)<select value={value.sub.mode} onChange={event => set({ sub: { ...value.sub, mode: event.target.value as FileRuleInput['sub']['mode'] } })}>{Object.entries(subModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {value.sub.mode !== 'none' && <label>세부 구분 값 (쉼표로 구분)<input value={editor.text.sub} onChange={event => setText('sub', event.target.value, { sub: { ...value.sub, values: splitList(event.target.value) } })} placeholder="정정본" /></label>}
        <label>쪽 번호<select value={value.pages} onChange={event => set({ pages: event.target.value as FileRuleInput['pages'] })}>{Object.entries(pageModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="file-rule-wide">넣을 폴더 (사람 폴더 기준, {'{연도}'} {'{인정기간}'} {'{주제3}'} 사용 가능)<input required value={value.folder} onChange={event => set({ folder: event.target.value })} placeholder="법정의무교육/{연도}" /></label>
        <label>앱 연결<select value={value.link.kind} onChange={event => set({ link: { ...value.link, kind: event.target.value as FileRuleInput['link']['kind'] } })}>{Object.entries(linkKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {value.link.kind !== 'none' && <label>연결 항목<input maxLength={80} value={value.link.target} onChange={event => set({ link: { ...value.link, target: event.target.value } })} /></label>}
        <label className="file-rule-wide">찾는 단어 (규칙 밖 파일에서 후보로 제안, 쉼표로 구분)<input value={editor.text.keywords} onChange={event => setText('keywords', event.target.value, { keywords: splitList(event.target.value) })} placeholder="성희롱" /></label>
        <label className="file-rule-wide">예전 이름 (이 이름으로 올린 파일도 인정, 쉼표로 구분)<input value={editor.text.formerNames} onChange={event => setText('formerNames', event.target.value, { formerNames: splitList(event.target.value) })} /></label>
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

function PersonPicker({ file, people, busy, error, onPick, onClose }: { file: InboxFile; people: Record<PersonType, Person[]>; busy: boolean; error: string; onPick: (person: Person | null) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
  const guess = file.person?.type ?? (file.rule?.targetType === 'staff' || file.candidates?.[0]?.targetType === 'staff' ? 'staff' : 'recipient');
  const [type, setType] = useState<PersonType>(guess);
  const [query, setQuery] = useState(() => file.person ? '' : file.name.split(/[_.\s]/)[0] ?? '');
  const needle = squash(query);
  const list = useMemo(() => people[type].filter(person => !needle || squash(person.name).includes(needle)), [people, type, needle]);
  return <dialog ref={dialog} className="file-person-picker" aria-label="대상 고르기" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><div><h2>대상 고르기</h2><p>{file.name}</p></div><button type="button" className="icon-button" disabled={busy} aria-label="대상 고르기 닫기" onClick={onClose}><X size={20} /></button></header>
    <nav className="app-navigation-tabs file-person-tabs" aria-label="대상 종류">
      {(['recipient', 'staff'] as PersonType[]).map(key => <button key={key} type="button" aria-current={type === key ? 'page' : undefined} disabled={busy} onClick={() => setType(key)}>{key === 'recipient' ? '수급자' : '근로자'}</button>)}
    </nav>
    <label className="file-person-search"><Search size={16} /><input type="search" aria-label="이름 검색" placeholder="이름으로 찾기" value={query} autoFocus onChange={event => setQuery(event.target.value)} /></label>
    {error && <p className="file-organizer-error" role="alert">{error}</p>}
    <ul className="file-person-list" aria-label={`${type === 'recipient' ? '수급자' : '근로자'} 목록`}>
      {list.map(person => <li key={person.id}><button type="button" disabled={busy} aria-current={file.person?.id === person.id && file.person.type === person.type ? 'true' : undefined} onClick={() => onPick(person)}>
        <strong>{person.name}</strong><span>{[person.birth, person.info].filter(Boolean).join(' · ')}</span></button></li>)}
      {!list.length && <li className="file-organizer-empty">{needle ? '검색한 이름이 없습니다.' : '명부가 비어 있습니다.'}</li>}
    </ul>
    <footer>{file.personSource === 'mapped' && <button type="button" className="secondary-button" disabled={busy} onClick={() => onPick(null)}>대상 해제</button>}<button type="button" className="secondary-button" disabled={busy} onClick={onClose}>닫기</button></footer>
  </dialog>;
}
