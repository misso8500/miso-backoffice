import DirectorySearch from './DirectorySearch';
import { useDirectoryDialog, useDirectoryReturn } from './lib/use-directory-dialog';
import { recipientLabels } from '../shared/recipient-labels.mjs';
import { useEffect, useLayoutEffect, useState, type FormEvent, type RefObject } from 'react';
import { ChevronDown, ChevronRight, FileText, Plus, Upload } from 'lucide-react';
import StaffDriveDocuments from './StaffDriveDocuments';
import StaffImport from './StaffImport';
import PageHeading from './PageHeading';
import type { EmploymentContract } from './types';
import { discardStaffDirectoryEntry, deleteStaffProfile, loadStaffProfiles, newStaffProfile, saveStaffProfile, staffDirectoryEntries, staffDocumentTypes, type StaffDocument, type StaffProfile } from './lib/staff-directory';
import { workToday } from './lib/work-tasks';
import './StaffDirectory.css';
import './design/person-card.css';
import { requestJson } from './storage';
import { StatusChip } from './design/StatusChip';
import { EmptyForm } from './design/EmptyForm';
import { staffChips, type StaffArea, type StaffCardData } from './lib/staff-card';
type Related = { memos: { id: string; title: string }[]; tasks: { id: string; title: string; due: string | null }[]; requests?: { id: string; month: string; item: string; amount: number | null }[] };
const STAFF_AREAS: [StaffArea, string][] = [['qual', '자격·기한'], ['work', '근무·교육·상담'], ['pay', '급여·보험'], ['docs', '계약·서류']];
const won = (n: number | null) => n === null ? '—' : n.toLocaleString('ko-KR');

const staffStatuses = ['전체','재직','휴직','퇴사','입사 예정','미입력'] as const;
const staffNumberOrder = new Intl.Collator('ko', { numeric: true });
type StaffSort = 'name' | 'number' | 'start';

function compareRecorded(first: string | undefined, second: string | undefined, compare: (a: string, b: string) => number) {
  if (!first || !second) return Number(!first) - Number(!second);
  return compare(first, second);
}

const sections = ['기초정보', '서류', '근로계약'] as const;
const expectedPages = { contract: '3쪽', health: '1~2쪽', criminal: '3쪽', certificate: '1쪽' };
const options = (values: string[]) => <><option value="">미입력</option>{values.map(value => <option key={value}>{value}</option>)}</>;

type LeaveGuard = RefObject<(() => boolean) | null>;

export default function StaffDirectory({ leaveGuard, contracts, loading, error, onReload, onOpenContract, onCreateContract }: {
  leaveGuard: LeaveGuard; contracts: EmploymentContract[]; loading: boolean; error: string | null; onReload: () => void;
  onOpenContract: (contract: EmploymentContract) => void;
  onCreateContract: (profile: StaffProfile, contract?: EmploymentContract) => void;
}) {
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [discardedContractIds, setDiscardedContractIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof staffStatuses[number]>('재직');
  const [sort, setSort] = useState<StaffSort>('name');
  const [profileError, setProfileError] = useState('');
  const [busy, setBusy] = useState(true);
  const [savedNotice, setSavedNotice] = useState('');
  const [importing, setImporting] = useState(false);
  const [fullList, setFullList] = useState(false);
  const {list,returnToRow,editedId,retainContact} = useDirectoryReturn(query,filter+fullList);
  const [editor, setEditor] = useState<{ rowKey?: string; profile: StaffProfile; contracts: EmploymentContract[] } | null>(null);
  async function load() {
    setBusy(true); setProfileError('');
    try {
      const directory = await loadStaffProfiles();
      setProfiles(directory.profiles);
      setDiscardedContractIds(directory.discardedContractIds ?? []);
    }
    catch (cause) { setProfileError(cause instanceof Error ? cause.message : '직원 기초정보를 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  const entries = staffDirectoryEntries(profiles, contracts, discardedContractIds);
  const labels = recipientLabels(entries.map(({key,name,profile,contracts}) => ({
    id:key, name, birthDate:profile?.birth || contracts[0]?.workerBirthDate
  })));
  function canLeave() { return leaveGuard.current?.() ?? true; }
  function choose({key,profile,contracts}: typeof entries[number]) {
    if (editor?.rowKey === key || !canLeave()) return;
    setSavedNotice('');
    setEditor({rowKey:key,profile:profile ?? newStaffProfile(contracts[0]),contracts});
  }
  const shown = entries.filter(item => (filter === '전체' || (item.profile?.status || '미입력') === filter) &&
    (item.key===editedId || [item.name, labels.get(item.key), item.profile?.hopeStaffNumber, item.profile?.phone ?? item.contracts[0]?.workerPhone, item.profile?.job ?? item.contracts[0]?.jobTitle].some(value =>
      value?.toLowerCase().includes(query.trim().toLowerCase())))).sort((first, second) => {
    const primary = sort === 'number'
      ? compareRecorded(first.profile?.hopeStaffNumber, second.profile?.hopeStaffNumber, staffNumberOrder.compare)
      : sort === 'start'
        ? compareRecorded(first.profile?.start, second.profile?.start, (a, b) => a.localeCompare(b))
        : 0;
    return primary || first.name.localeCompare(second.name, 'ko') || first.key.localeCompare(second.key);
  });
  return <section className="recipient-directory-workspace">
    <PageHeading guide="staffDirectory" title="직원 기초정보">
      <button type="button" className="secondary-button" disabled={busy || !!profileError}
        onClick={() => { if(canLeave()){setEditor(null);setImporting(true);} }}><Upload size={17} aria-hidden="true" /> 희망이음 가져오기</button>
      <button type="button" className="primary-button" disabled={busy || !!profileError} onClick={() => { if(canLeave())setEditor({ profile: newStaffProfile(), contracts: [] }); }}><Plus size={17} /> 직원 추가</button>
    </PageHeading>
    {(error || profileError) && <div className="error-banner" role="alert">{profileError || error}
      <button type="button" className="secondary-button" onClick={() => { onReload(); void load(); }}>다시 불러오기</button></div>}
    {savedNotice && <p role="status">{savedNotice}</p>}
    <div className="list-toolbar">
      <div><h2>직원 목록</h2><span>{shown.length}명</span>
        <button type="button" className="secondary-button" onClick={()=>{
          if(canLeave()){setEditor(null);setFullList(!fullList);}
        }}>{fullList?'분할 보기':'명단 전체 보기'}</button>
      </div>
      <div className="toolbar-controls">
        <select className="filter-select" aria-label="직원 목록 정렬" value={sort} onChange={e => setSort(e.target.value as StaffSort)}>
          <option value="number">직원번호순</option>
          <option value="name">이름순</option>
          <option value="start">입사일순</option>
        </select>
        <DirectorySearch label="직원 검색" placeholder="이름·연락처·직종" value={query} onChange={setQuery} clearFilters={() => setFilter('전체')}/>
      </div>
    </div>
    <nav className="app-navigation-tabs recipient-directory-tabs" aria-label="재직 상태 필터">
      {staffStatuses.map(status => <button type="button" key={status} aria-pressed={filter === status}
        onClick={() => setFilter(status)}>{status}</button>)}
    </nav>
    {(loading || busy) && <p role="status">직원 명부를 불러오는 중입니다.</p>}
    {fullList && shown.length > 0 && <div className="recipient-directory-list">
      <div className="recipient-directory-columns" aria-hidden="true"><span>직원</span><span>입사 · 퇴사</span><span>희망이음 · 서류</span><span>재직 상태</span><span /></div>
      {shown.map(({ key, name, profile, contracts }) => <div className="recipient-directory-row" key={key}>
        <button type="button" className="recipient-directory-open" aria-label={[name,labels.get(key)].filter(Boolean).join(' ')} disabled={busy || !!profileError}
          onClick={() => choose({key,name,profile,contracts})} />
        <span className="recipient-directory-identity"><strong>{name} {labels.get(key)}</strong><small>{profile?.job || contracts[0]?.jobTitle || '직종 미입력'}{profile?.hopeStaffNumber && ` · 직원번호 ${profile.hopeStaffNumber}`}</small></span>
        <span><strong>입사 {profile?.start || '미입력'}</strong><small>퇴사 {profile?.end || '미입력'}</small></span>
        <span><strong>입사보고 {profile?.reporting || '미입력'}</strong><small>서류 {profile?.documents.filter(document => document.url).length ?? 0}건</small></span>
        <span><em className={`recipient-directory-status${profile?.status ? '' : ' is-draft'}`}>{profile?.status || '미입력'}</em></span>
        <ChevronRight size={16} />
      </div>)}
    </div>}
    {!shown.length && !busy && !loading && <div className="empty-state"><p>{query || filter !== '전체' ? '검색 조건에 맞는 직원이 없습니다.' : '직원 추가로 명부를 시작하세요.'}</p></div>}
    {importing && <StaffImport onClose={() => setImporting(false)} onSaved={message => {
      setImporting(false);
      setSavedNotice(message);
      void load();
    }} />}
    <div className={fullList ? undefined : 'recipient-split directory-master-detail'}>
      {!fullList && <aside aria-label="직원 선택" ref={list}>
        <strong>직원 {shown.length}명</strong>
        {shown.map(item=>{
          const {key,name,profile,contracts}=item;
          const label=labels.get(key);
          return <button key={key} data-directory-id={key} type="button"
            aria-label={[name,label].filter(Boolean).join(' ')} aria-pressed={editor?.rowKey===key}
            disabled={busy||!!profileError} onClick={()=>choose(item)}>
            <strong>{name}</strong><span>{profile?.status||'미입력'}</span>
            <small>{[label,profile?.job||contracts[0]?.jobTitle,profile?.hopeStaffNumber&&'직원번호 '+profile.hopeStaffNumber].filter(Boolean).join(' · ')}</small>
            <small>{(profile?.phone??contracts[0]?.workerPhone)||'연락처 미등록'}</small>
            {editedId===key&&<small>연락처 수정됨 · 이전 번호로 검색</small>}
          </button>;
        })}
      </aside>}
      {!fullList&&!editor&&<div className="recipient-prompt"><strong>직원을 선택하세요</strong>연락처와 재직 정보, 서류를 확인할 수 있습니다.</div>}
      {editor && <StaffEditor key={editor.profile.id} initial={editor.profile} leaveGuard={leaveGuard}
      embedded={!fullList} identity={editor.rowKey?labels.get(editor.rowKey):undefined}
      contracts={entries.find(item => item.profile?.id === editor.profile.id)?.contracts ?? editor.contracts}
      eligible={entries.filter(item => !item.profile).flatMap(item => item.contracts.slice(0, 1))}
      onDiscarded={ids => {
        setDiscardedContractIds(current => [...current, ...ids]);
        setSavedNotice(editor.profile.name + ' 미입력 항목을 폐기했습니다.');
        setEditor(null);
      }}
      onClose={() => {
        setEditor(null);
        if(!fullList&&editor.rowKey)returnToRow(editor.rowKey);
      }} onSaved={saved => {
        if(!fullList)retainContact(saved.id,editor.profile.phone,saved.phone);
        setEditor({...editor,rowKey:saved.id,profile:saved});
        setProfiles(current => [...current.filter(profile => profile.id !== saved.id), saved]);
        setSavedNotice(saved.name + ' 직원 정보를 저장했습니다.');
      }} onDeleted={deleted => {
        setProfiles(current => current.filter(profile => profile.id !== deleted.id));
        setSavedNotice(deleted.name + ' 직원 기초정보를 삭제했습니다.');
        setEditor(null);
      }} onOpenContract={contract => { setEditor(null); onOpenContract(contract); }}
      onCreateContract={(profile, contract) => { setEditor(null); onCreateContract(profile, contract); }} />}
    </div>
  </section>;
}

function StaffEditor({ embedded, identity, leaveGuard, initial, contracts, eligible, onClose, onSaved, onDeleted, onDiscarded, onOpenContract, onCreateContract }: {
  embedded:boolean; identity?:string; leaveGuard:LeaveGuard;
  initial: StaffProfile; contracts: EmploymentContract[]; eligible: EmploymentContract[];
  onClose: () => void; onSaved: (profile: StaffProfile) => void; onDeleted: (profile: StaffProfile) => void; onOpenContract: (contract: EmploymentContract) => void;
  onDiscarded: (ids: string[]) => void;
  onCreateContract: (profile: StaffProfile, contract?: EmploymentContract) => void;
}) {
  const dialog = useDirectoryDialog(embedded);
  const [editing,setEditing]=useState<'phone'|'all'|null>(initial.version?null:'all');
  const [profile, setProfile] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [section, setSection] = useState<typeof sections[number]>('기초정보');
  const [area, setArea] = useState<StaffArea>('docs');
  const [card, setCard] = useState<StaffCardData | null>(null);
  const [related, setRelated] = useState<Related>({ memos: [], tasks: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dirty = JSON.stringify(profile) !== JSON.stringify(baseline);
  const set = <K extends keyof StaffProfile>(key: K, value: StaffProfile[K]) => setProfile(previous => ({ ...previous, [key]: value }));
  const canLeave = () => !busy && (!dirty || window.confirm('저장하지 않은 직원 정보 변경을 닫을까요?'));
  useLayoutEffect(() => {
    leaveGuard.current=canLeave;
    return () => { leaveGuard.current=null; };
  }, [leaveGuard,dirty,busy]);
  const close = () => { if (canLeave()) onClose(); };
  // 직원 카드 자료(읽기 전용)와 카드 아래 관련 항목. 저장한 직원만.
  useEffect(() => {
    if (!baseline.version) return;
    let live = true;
    requestJson<StaffCardData>('/api/work/staff-card?id=' + encodeURIComponent(baseline.id), { cache: 'no-store' }).then(v => { if (live) setCard(v); }).catch(() => {});
    if (baseline.name) requestJson<Related>('/api/work/person-related?name=' + encodeURIComponent(baseline.name), { cache: 'no-store' }).then(v => { if (live) setRelated(v); }).catch(() => {});
    return () => { live = false; };
  }, [baseline.id, baseline.version, baseline.name]);
  function changeArea(next: StaffArea) {
    if (next === area || !canLeave()) return;
    if (dirty) { setProfile(baseline); setEditing(null); }
    setArea(next);
  }
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);
  const displayContracts = profile.anchorContractId
    ? (contracts.length ? contracts : eligible.filter(item => item.id === profile.anchorContractId)) : [];
  const currentYear = workToday().slice(0, 4);
  function editDocument(id: string, value: Partial<StaffDocument>) {
    set('documents', profile.documents.map(document => document.id === id ? { ...document, ...value } : document));
  }
  function addDocument(type: StaffDocument['type']) {
    set('documents', [...profile.documents, { id: crypto.randomUUID(), type, year: type === 'contract' ? currentYear : '', url: '', pages: null }]);
  }
  function field(label: string, key: 'name'|'birth'|'phone'|'job'|'start'|'end'|'reportingDate', type = 'text') {
    return <label>{label}<input type={type} required={key === 'name'} maxLength={100} value={profile[key]} onChange={e => set(key, e.target.value)} /></label>;
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!profile.name.trim()) { setSection('기초정보'); setError('직원 이름을 입력해 주세요.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await saveStaffProfile(profile);
      setBaseline(saved); setProfile(saved); setEditing(null); onSaved(saved); setNotice('저장했습니다.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '직원 정보를 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function discard() {
    if (busy || !window.confirm(`${baseline.name} 미입력 항목을 직원 기초정보 목록에서 폐기할까요? 근로계약서는 근로계약서 화면에서 계속 확인할 수 있습니다.`)) return;
    setBusy(true); setError(''); setNotice('');
    try { onDiscarded((await discardStaffDirectoryEntry(baseline.anchorContractId)).contractIds); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '미입력 항목을 폐기하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (busy || !baseline.version || !window.confirm(`${baseline.name} 직원 기초정보를 삭제할까요? 연결된 근로계약은 별도로 관리됩니다.`)) return;
    setBusy(true); setError(''); setNotice('');
    try { await deleteStaffProfile(baseline); onDeleted(baseline); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '직원 정보를 삭제하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  return <dialog className="recipient-overview-dialog staff-overview-dialog" aria-label={profile.name ? profile.name + ' 직원 상세' : '직원 추가'}
    ref={dialog} onCancel={event => { event.preventDefault(); close(); }}>
    <header className="recipient-overview-header"><div><small>직원 기초정보</small><h2>{baseline.name || '직원 추가'}{identity&&' ('+identity+')'}</h2></div>
      <button type="button" className="secondary-button" disabled={busy} onClick={close}>닫기</button></header>
    {baseline.version > 0 && card && <div className="person-summary" role="region" aria-label="직원 요약">
      {card.summary.phone && <a className="person-summary-item" href={'tel:' + card.summary.phone.replace(/[^\d+]/g, '')}>{card.summary.phone}</a>}
      {staffChips(card.summary).map(c => <StatusChip key={c.label} tone={c.tone} label={c.label} />)}
    </div>}
    <div className="recipient-overview-body staff-card-scroll">
    {STAFF_AREAS.filter(([id]) => baseline.version > 0 || id === 'docs').map(([id, label]) => <section className="person-area" key={id} aria-label={label}>
      <button type="button" className="person-area-toggle" aria-expanded={area === id} disabled={busy && area !== id} onClick={() => changeArea(id)}>{label}<ChevronDown size={16} aria-hidden /></button>
      {area === id && id === 'qual' && <div className="person-area-body">
        <EmptyForm fields={[{ label: '입사보고', value: [profile.reporting, profile.reportingDate].filter(Boolean).join(' · ') }, { label: '채용 건강검진', value: card?.qualifications.healthCheckYear ? card.qualifications.healthCheckYear + '년' : '' }]} />
        <span className="person-pending"><StatusChip tone="pending" label="보수교육 · 준비 중"/></span> <span className="person-pending"><StatusChip tone="pending" label="장기근속 · 준비 중"/></span> <span className="person-pending"><StatusChip tone="pending" label="퇴직금 · 준비 중"/></span>
      </div>}
      {area === id && id === 'work' && <div className="person-area-body">
        <EmptyForm fields={[
          { label: `법정의무교육 미이수(${card?.training.year ?? ''})`, value: card?.training.missing.join(', ') ?? '' },
          { label: '이수', value: (card?.training.done ?? []).map(d => `${d.item} ${d.date.slice(5)}`).join(', ') },
          { label: '올해 상담', value: (card?.counseling.thisYear ?? []).map(c => `${c.quarter}분기 ${c.date.slice(5)} ${c.counselorName}`).join(', ') },
          { label: '이번 달 담당 수급자', value: (card?.recipients ?? []).join(', ') },
        ]} />
      </div>}
      {area === id && id === 'pay' && <div className="person-area-body">
        {card && card.payroll.length > 0 ? <table className="staff-card-pay"><thead><tr><th>귀속월</th><th>실지급액</th><th>정정</th></tr></thead><tbody>
          {card.payroll.map(m => <tr key={m.month}><td>{m.month}</td><td>{won(m.net)}</td><td>{m.corrections ? <StatusChip tone="warn" label={`정정 ${m.corrections}`} /> : '—'}</td></tr>)}</tbody></table>
          : <EmptyForm fields={[{ label: '확정된 급여', value: '' }]} />}
        <EmptyForm fields={[{ label: '사회보험 취득 신고 점검', value: card?.insurance.acq ?? '' }, { label: '사회보험 상실 신고 점검', value: card?.insurance.loss ?? '' }]} />
        <span className="person-pending"><StatusChip tone="pending" label="원천징수 · 준비 중"/></span> <span className="person-pending"><StatusChip tone="pending" label="배상책임보험 변경 이력 · 준비 중"/></span>
      </div>}
      {area === id && id === 'docs' && <div className="person-area-body">
    <nav className="app-navigation-tabs recipient-detail-tabs" aria-label="직원 상세 탭">{sections.map(item => <button type="button" key={item}
      disabled={busy} aria-current={section === item ? 'page' : undefined} onClick={() => setSection(item)}>{item}</button>)}</nav>
    <form className="staff-overview-form" onSubmit={save}>
      <div className="recipient-overview-body">
        <fieldset disabled={busy} className="staff-detail-fields">
          {section === '기초정보' && !editing && <>
            <section className="recipient-overview-card">
              <div className="recipient-overview-card-heading"><h3>연락·재직 정보</h3>
                <button className="secondary-button" type="button" onClick={()=>setEditing('phone')}>연락처 수정</button>
              </div>
              <dl className="recipient-overview-facts">
                {[
                  ['연락처',profile.phone],['생년월일',profile.birth],['직종',profile.job],
                  ['재직 상태',profile.status],['입사일',profile.start],['퇴사일',profile.end],
                  ['희망이음 직원번호',profile.hopeStaffNumber],['입사보고',profile.reporting]
                ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'미입력'}</dd></div>)}
              </dl>
              <button className="secondary-button" type="button" onClick={()=>setEditing('all')}>직원 정보 전체 수정</button>
            </section>
          </>}
          {section === '기초정보' && editing==='phone' && <section className="recipient-overview-card">
            <h3>연락처 수정</h3>
            <label>연락처<input type="tel" autoFocus maxLength={100} value={profile.phone} onChange={e=>set('phone',e.target.value)}/></label>
          </section>}
          {section === '기초정보' && editing==='all' && <>
            <section className="recipient-overview-card"><h3>연락·재직 정보</h3><div className="staff-form-grid">
              {field('이름','name')}{field('생년월일','birth','date')}{field('연락처','phone','tel')}{field('직종','job')}
              <label>재직 상태<select value={profile.status} onChange={e => set('status',e.target.value)}>{options(['입사 예정','재직','휴직','퇴사'])}</select></label>
              {field('입사일','start','date')}{field('퇴사일','end','date')}
            </div></section>
            <section className="recipient-overview-card"><h3>희망이음 처리 현황</h3><div className="staff-form-grid">
              <label>인사카드 등록<select value={profile.personnel} onChange={e => set('personnel',e.target.value)}>{options(['대기','진행 중','완료'])}</select></label>
              <label>입사보고<select aria-label="입사보고" value={profile.reporting} onChange={e => set('reporting',e.target.value)}>{options(['대기','진행 중','완료'])}</select></label>
              {field('입사보고 처리일','reportingDate','date')}
              {profile.hopeStaffNumber && <label>희망이음 직원번호<input value={profile.hopeStaffNumber} readOnly /></label>}
              {profile.hopeReportStatus && <label>희망이음 보고상태<input value={profile.hopeReportStatus} readOnly /></label>}
            </div><label>인사 업무 메모<textarea aria-label="인사 업무 메모" rows={2} maxLength={2000} value={profile.memo} onChange={e => set('memo',e.target.value)} /></label></section>
          </>}
          {section === '서류' && <StaffDriveDocuments key={baseline.driveFolderId || ''} staffId={baseline.version ? baseline.id : ''}
            folder={profile.driveFolderId || ''} savedFolder={baseline.driveFolderId || ''}
            onFolderChange={value => set('driveFolderId', value || undefined)} />}
          {section === '서류' && Object.entries(staffDocumentTypes).map(([type, label]) => {
            const kind = type as StaffDocument['type'];
            const files = profile.documents.filter(document => document.type === kind);
            return <section className="recipient-overview-card staff-document-card" key={type}>
              <div className="recipient-overview-card-heading"><h3><FileText size={16} /> {label} <small>{expectedPages[kind]}</small></h3>
                <button type="button" className="secondary-button" disabled={profile.documents.length >= 100} onClick={() => addDocument(kind)}>링크 추가</button></div>
              {!files.length && <p>등록된 링크가 없습니다.</p>}
              {files.map(document => <div className="staff-document-row" key={document.id}>
                {kind === 'contract' && <label>계약 연도<input required inputMode="numeric" pattern="[1-9][0-9]{3}" maxLength={4} value={document.year}
                  onChange={e => editDocument(document.id,{year:e.target.value})} /></label>}
                <label>Google Drive 링크<input type="url" maxLength={2000} value={document.url} onChange={e => editDocument(document.id,{url:e.target.value})} /></label>
                <label>페이지 수<input type="number" min={1} max={500} value={document.pages ?? ''} onChange={e => editDocument(document.id,{pages:e.target.value ? e.target.valueAsNumber : null})} /></label>
                {baseline.documents.some(item => item.id === document.id && item.url && item.url === document.url) &&
                  <a href={document.url} target="_blank" rel="noreferrer">Drive에서 열기</a>}
                <button type="button" className="secondary-button" onClick={() => set('documents', profile.documents.filter(item => item.id !== document.id))}>링크 제거</button>
              </div>)}
            </section>;
          })}
          {section === '근로계약' && <section className="recipient-overview-card"><div className="recipient-overview-card-heading">
            <h3>연도별 근로계약</h3><button type="button" className="primary-button" disabled={!baseline.version || dirty}
              onClick={() => onCreateContract(baseline, displayContracts[0])}>{displayContracts.length ? '추가·갱신계약' : '근로계약 등록'}</button></div>
            {!baseline.version && <p>직원 기초정보를 먼저 저장하세요.</p>}
            {displayContracts.map(contract => <div className="staff-contract-row" key={contract.id}>
              <span>{contract.contractStartDate || '시작일 미등록'} ~ {contract.contractEndDate || '종료일 미등록'}{contract.isDraft ? ' · 작성 중' : ''}</span>
              <button type="button" className="secondary-button" onClick={() => { if (canLeave()) onOpenContract(contract); }}>계약 정보</button>
            </div>)}
            {!profile.anchorContractId && <label>기존 근로계약 연결<select value="" onChange={e => set('anchorContractId',e.target.value)}>
              <option value="">직원의 기존 계약 선택</option>{eligible.map(contract => <option key={contract.id} value={contract.id}>
                {contract.workerName} · {contract.workerBirthDate || '생년월일 미입력'} · {contract.contractStartDate || '시작일 미입력'}
              </option>)}</select></label>}
          </section>}
        </fieldset>
      </div>
      <footer className="recipient-overview-save-host staff-overview-footer">
        {error && <p role="alert" className="error-banner">{error}</p>}
        {dirty ? <p role="status">저장하지 않은 변경이 있습니다.</p> : notice && <p role="status">{notice}</p>}
        {!baseline.version && baseline.anchorContractId && <button type="button" className="danger-button" disabled={busy} onClick={() => void discard()}>미입력 항목 폐기</button>}
        {baseline.version>0&&editing&&section==='기초정보'&&<button type="button" className="secondary-button" disabled={busy}
          onClick={()=>{
            setProfile({...profile,...(editing==='phone'?{phone:baseline.phone}:{
              name:baseline.name,birth:baseline.birth,phone:baseline.phone,job:baseline.job,status:baseline.status,
              start:baseline.start,end:baseline.end,personnel:baseline.personnel,reporting:baseline.reporting,
              reportingDate:baseline.reportingDate,memo:baseline.memo
            })});
            setEditing(null);setNotice('');setError('');
          }}>수정 취소</button>}
        {baseline.version>0&&editing==='all'&&section==='기초정보'&&<button type="button" className="danger-button" disabled={busy} onClick={()=>void remove()}>직원 기초정보 삭제</button>}
        {(editing||dirty)&&<button type="submit" className="primary-button" disabled={busy || (!dirty && !!baseline.version)}>{busy ? '저장 중…' : '직원 정보 저장'}</button>}
      </footer>
    </form>
      </div>}
    </section>)}
    {(related.memos.length > 0 || related.tasks.length > 0 || (related.requests?.length ?? 0) > 0) && <section className="person-related" role="region" aria-label="관련 포스트잇·할 일"><h3>관련 포스트잇·할 일</h3><ul>
      {related.memos.map(m => <li key={'m' + m.id}><span className="person-related-kind">포스트잇</span>{m.title}</li>)}
      {related.tasks.map(t => <li key={'t' + t.id}><span className="person-related-kind">할 일</span>{t.title}{t.due && <small> · {t.due.slice(5)}까지</small>}</li>)}
      {(related.requests ?? []).map(r => <li key={'r' + r.id}><span className="person-related-kind">급여 적용 요청</span>{r.month} {r.item}{r.amount !== null && <small> · {won(r.amount)}원</small>}</li>)}
    </ul></section>}
    </div>
  </dialog>;
}
