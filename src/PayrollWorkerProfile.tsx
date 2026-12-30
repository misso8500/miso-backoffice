import { useState } from 'react';
import { defaultWorkerProfile, type WorkerProfile } from '../shared/payroll-rules.mjs';
import { savePayrollProfile, type PayrollProfileEntry } from './lib/payroll';
import { LONGTERM_POSITIONS } from '../shared/claim-longterm.mjs';

const insuranceFields: [keyof WorkerProfile['insured'], string][] = [['pension', '국민연금 가입'], ['health', '건강보험 가입'], ['employment', '고용보험 가입']];
const fixedFields: [keyof WorkerProfile['fixedDeductions'], string][] = [['pension', '국민연금'], ['health', '건강보험'], ['care', '장기요양'], ['employment', '고용보험']];
const whole = (text: string) => text.trim() === '' ? null : Number.isSafeInteger(Number(text)) && Number(text) >= 0 ? Number(text) : NaN;

type Props = {
  workerKey: string; workerName: string; entry?: PayrollProfileEntry;
  /** 이 근로자 행의 수급자(중증 회당 금액을 수급자별로 적는다) */
  recipients: { id: string; name: string }[];
  /** 근로계약의 4대보험 문구(참고) */
  insuranceNotes: string[];
  onSaved: (entry: PayrollProfileEntry) => void; onClose: () => void;
  /** 확정·가져온 달: 그때 쓴 값(있으면)을 읽기 전용으로 보여 준다. */
  readOnly?: boolean; snapshotProfile?: WorkerProfile;
  /** 근로자 급여 정보를 불러오지 못한 때의 안내: 있으면 저장을 막는다(기본값으로 덮어쓰지 않게). */
  blocked?: string;
};

/** 근로자 급여 정보 창: 한 사람에 한 번 적고 다음 달로 이어진다. */
export default function PayrollWorkerProfile({ workerKey, workerName, entry, recipients, insuranceNotes, onSaved, onClose, readOnly = false, snapshotProfile, blocked = '' }: Props) {
  const initial = (readOnly ? snapshotProfile : undefined) ?? entry?.profile ?? defaultWorkerProfile();
  const [profile, setProfile] = useState<WorkerProfile>(initial);
  const [dependents, setDependents] = useState(String(initial.dependents));
  const [severe, setSevere] = useState<Record<string, string>>(() => Object.fromEntries(recipients.map(item => [item.id, initial.severe[item.id] ? String(initial.severe[item.id]) : ''])));
  const [fixed, setFixed] = useState<Record<string, string>>(() => Object.fromEntries(fixedFields.map(([key]) => [key, initial.fixedDeductions[key] == null ? '' : String(initial.fixedDeductions[key])])));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const title = `${workerName} 급여 정보`;

  async function save() {
    const count = Number(dependents);
    if (!Number.isSafeInteger(count) || count < 1 || count > 20) { setError('공제대상가족 수는 1~20명으로 입력해 주세요.'); return; }
    const severeValues = Object.entries(severe).map(([id, text]) => [id, whole(text)] as const);
    const fixedValues = Object.entries(fixed).map(([key, text]) => [key, whole(text)] as const);
    if ([...severeValues, ...fixedValues].some(([, value]) => Number.isNaN(value))) { setError('금액은 0 이상 정수로 입력해 주세요.'); return; }
    // 이 달 행에 없는 수급자의 중증 금액은 그대로 둔다.
    const next: WorkerProfile = {
      ...profile, dependents: count,
      severe: Object.fromEntries([...Object.entries(profile.severe).filter(([id]) => !(id in severe)),
        ...severeValues.filter(([, value]) => value).map(([id, value]) => [id, value as number])]),
      fixedDeductions: Object.fromEntries(fixedValues.filter(([, value]) => value != null).map(([key, value]) => [key, value as number])),
      position: profile.position.trim()
    };
    setSaving(true); setError('');
    try { onSaved(await savePayrollProfile(workerKey, entry?.version ?? 0, next)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '근로자 급여 정보를 저장하지 못했습니다.'); }
    finally { setSaving(false); }
  }

  return <dialog className="payroll-detail-dialog" ref={node => { if (node && !node.open) node.showModal(); }} aria-labelledby="payroll-profile-title" onCancel={onClose}>
    <div className="payroll-stage-heading"><h3 id="payroll-profile-title">{title}</h3>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button></div>
    {readOnly && <p className="payroll-help">{snapshotProfile ? '확정할 때 쓴 값입니다.' : '지금 저장된 값입니다.'} 확정·가져온 달에서는 고칠 수 없습니다.</p>}
    {blocked && !readOnly && <p role="alert">{blocked}</p>}
    {!entry && !readOnly && !blocked && <p className="is-warning">아직 저장한 급여 정보가 없습니다. 확정하려면 한 번 저장해야 합니다. 기본값(4대보험 미가입, 공제가족 1명)이 맞으면 [이대로 저장]을 누르세요.</p>}
    <p className="payroll-help">근로계약 4대보험: {insuranceNotes.length ? insuranceNotes.join(', ') : '적힌 내용 없음'} (참고)</p>
    <fieldset className="payroll-plain" disabled={readOnly}>
    <div className="payroll-grid">
      <label>공제대상가족 수<input type="number" min={1} max={20} step={1} value={dependents} onChange={event => setDependents(event.target.value)} /></label>
      <label>직위<select value={profile.position} onChange={event => setProfile({ ...profile, position: event.target.value })}>
        <option value="">요양보호사 (수급자 매칭으로 정해짐)</option>
        {LONGTERM_POSITIONS.map(value => <option key={value} value={value}>{value}</option>)}
        {profile.position && !(LONGTERM_POSITIONS as readonly string[]).includes(profile.position) && <option value={profile.position}>{profile.position} (인건비 구분에 쓰이지 않음)</option>}
      </select><small>수급자 매칭이 없는 사람은 인건비 비율에서 이 직위로 셉니다.</small></label>
      <label>퇴직금 대상<select value={profile.severance == null ? '' : String(profile.severance)}
        onChange={event => setProfile({ ...profile, severance: event.target.value === '' ? null : event.target.value === 'true' })}>
        <option value="">자동 (월급제 또는 월 60시간 이상)</option><option value="true">예</option><option value="false">아니요</option>
      </select></label>
    </div>
    <fieldset className="payroll-checks"><legend>가입·대상</legend>
      {insuranceFields.map(([key, name]) => <label key={key} className="payroll-inline"><input type="checkbox" checked={profile.insured[key]}
        onChange={event => setProfile({ ...profile, insured: { ...profile.insured, [key]: event.target.checked } })} />{name}</label>)}
      <label className="payroll-inline"><input type="checkbox" checked={profile.longevity}
        onChange={event => setProfile({ ...profile, longevity: event.target.checked })} />장기근속 대상</label>
    </fieldset>
    {!!recipients.length && <fieldset className="payroll-grid"><legend>중증 수급자 회당 금액 (대상이 아니면 비움)</legend>
      {recipients.map(item => <label key={item.id}>{item.name}<input type="number" min={0} step={1} value={severe[item.id] ?? ''}
        aria-label={`${item.name} 중증 회당 금액`} onChange={event => setSevere({ ...severe, [item.id]: event.target.value })} /></label>)}
    </fieldset>}
    <fieldset className="payroll-grid"><legend>고정 공제액 (공단 고지액을 쓰는 사람만, 비우면 요율로 계산)</legend>
      {fixedFields.map(([key, name]) => <label key={key}>{name}<input type="number" min={0} step={1} value={fixed[key]}
        aria-label={`고정 공제액 ${name}`} onChange={event => setFixed({ ...fixed, [key]: event.target.value })} /></label>)}
    </fieldset>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {!readOnly && <footer className="payroll-actions">
      <button type="button" className="primary-button" disabled={saving || Boolean(blocked)} onClick={() => void save()}>{entry ? '저장' : '이대로 저장'}</button>
    </footer>}
  </dialog>;
}
