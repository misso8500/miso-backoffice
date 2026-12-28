import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageHeading from './PageHeading';
import { StatusChip } from './design/StatusChip';
import { requestJson } from './storage';
import './design/care-settings.css';

const minutes = [30, 60, 90, 120, 150, 180, 210, 240] as const;
const grades = ['1등급', '2등급', '3등급', '4등급', '5등급', '인지지원등급'] as const;
type Settings = {
  year: number; verified: boolean; overridden: boolean; version: number;
  rates: { visit: Record<string, number | null>; limits: Record<string, number | null>; verified: boolean; source: string; overriddenKeys?: string[] };
  holidays: { dates: string[]; added: string[]; removed: string[]; defaults: string[]; verified: boolean; source: string };
};
const years = ['2026', '2027', '2028', '2029', '2030'];
const maxMoney = 100000000;
const digits = (text: string) => text.replace(/\D/g, '').slice(0, 9);
const withCommas = (text: string) => (text ? Number(text).toLocaleString('ko-KR') : '');
const asText = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));

/** 연도별 방문요양 수가·월 한도액·공휴일. 값이 확인되지 않은 칸은 "확인 필요"로 보이고, 직접 입력해 저장하면 확인한 값이 된다. */
export default function CareSettings({ onDirty, onBusy }: { onDirty: (value: boolean) => void; onBusy: (value: boolean) => void }) {
  const [year, setYear] = useState(String(Math.max(2026, new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0))));
  const [data, setData] = useState<Settings | null>(null), [visit, setVisit] = useState<Record<string, string>>({}), [limits, setLimits] = useState<Record<string, string>>({});
  const [dates, setDates] = useState<string[]>([]), [touched, setTouched] = useState<string[]>([]), [newDate, setNewDate] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');

  const apply = useCallback((next: Settings) => {
    setData(next);
    setVisit(Object.fromEntries(minutes.map(m => [m, asText(next.rates.visit[m])])));
    setLimits(Object.fromEntries(grades.map(g => [g, asText(next.rates.limits[g])])));
    setDates(next.holidays.dates);
    setTouched(next.rates.overriddenKeys ?? []);
    setNewDate('');
  }, []);
  const [stale, setStale] = useState(false);
  const loadRef = useRef<AbortController | null>(null);
  const load = useCallback(async (target: string) => {
    loadRef.current?.abort();
    const controller = new AbortController(); loadRef.current = controller;
    setLoading(true); setError(''); setNotice(''); setStale(false);
    try { apply(await requestJson<Settings>(`/api/work/care-settings/${target}`, { cache: 'no-store', signal: controller.signal })); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '설정을 불러오지 못했습니다.'); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [apply]);
  useEffect(() => { void load(year); return () => loadRef.current?.abort(); }, [year, load]);

  const dirty = useMemo(() => {
    if (!data) return false;
    const same = (a: Record<string, string>, b: Record<string, number | null>) => Object.keys(a).every(k => a[k] === asText(b[k]));
    const saved = [...(data.rates.overriddenKeys ?? [])].sort().join(), now = [...touched].sort().join();
    return !same(visit, data.rates.visit) || !same(limits, data.rates.limits) || dates.join() !== data.holidays.dates.join() || saved !== now;
  }, [data, visit, limits, dates, touched]);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => () => { onDirty(false); onBusy(false); }, [onDirty, onBusy]);

  function edit(kind: 'visit' | 'limit', key: string, text: string) {
    const value = digits(text);
    if (Number(value) > maxMoney) return;
    (kind === 'visit' ? setVisit : setLimits)(previous => ({ ...previous, [key]: value }));
    setTouched(previous => (previous.includes(`${kind}:${key}`) ? previous : [...previous, `${kind}:${key}`]));
    setNotice('');
  }
  function confirmBlock(kind: 'visit' | 'limit') {
    const keys = kind === 'visit' ? minutes.filter(m => visit[m]).map(String) : grades.filter(g => limits[g]);
    setTouched(previous => [...new Set([...previous, ...keys.map(k => `${kind}:${k}`)])]);
    setNotice('');
  }
  function addHoliday() {
    if (!newDate.startsWith(`${year}-`)) { setError(`${year}년 날짜를 입력해 주세요.`); return; }
    setError(''); setNotice('');
    setDates(previous => (previous.includes(newDate) ? previous : [...previous, newDate].sort()));
    setNewDate('');
  }
  function changeYear(next: string) {
    if (dirty && !window.confirm('저장하지 않은 설정을 버리고 연도를 바꿀까요?')) return;
    setYear(next);
  }
  async function save() {
    if (!data || busy) return;
    const defaults = data.holidays.defaults;
    const body = {
      version: data.version,
      rates: {
        visit: Object.fromEntries(minutes.filter(m => touched.includes(`visit:${m}`) && visit[m]).map(m => [m, Number(visit[m])])),
        limits: Object.fromEntries(grades.filter(g => touched.includes(`limit:${g}`) && limits[g]).map(g => [g, Number(limits[g])])),
      },
      holidays: { added: dates.filter(d => !defaults.includes(d)), removed: defaults.filter(d => !dates.includes(d)) },
    };
    setBusy(true); setError(''); setNotice('');
    try {
      apply(await requestJson<Settings>(`/api/work/care-settings/${year}`, { method: 'PUT', body: JSON.stringify(body) }));
      setNotice(`${year}년 설정을 저장했습니다.`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '설정을 저장하지 못했습니다.';
      setError(message);
      if (message.includes('다른 곳에서 먼저 저장')) setStale(true);
    } finally { setBusy(false); }
  }

  const needsCheck = (kind: 'visit' | 'limit', key: string, value: string) =>
    !!data && !data.rates.verified && (!touched.includes(`${kind}:${key}`) || !value);
  const unconfirmed = (kind: 'visit' | 'limit') => (kind === 'visit' ? minutes.map(String).filter(m => visit[m]) : grades.filter(g => limits[g])).some(k => !touched.includes(`${kind}:${k}`));
  const cell = (kind: 'visit' | 'limit', key: string, label: string, value: string) => (
    <div className="care-settings-row" key={key}>
      <label htmlFor={`care-${kind}-${key}`}>{label}</label>
      <input id={`care-${kind}-${key}`} inputMode="numeric" autoComplete="off" disabled={busy} value={withCommas(value)}
        placeholder="미입력" onChange={event => edit(kind, key, event.target.value)} />
      <span className="care-settings-unit">원</span>
      {needsCheck(kind, key, value) && <StatusChip tone="warn" label="확인 필요" />}
    </div>
  );

  return (
    <section className="care-settings">
      <PageHeading title="수가·공휴일 설정" guide="careSettings" />
      <div className="care-settings-year">
        <label htmlFor="care-year">설정 연도</label>
        <select id="care-year" value={year} disabled={busy} onChange={event => changeYear(event.target.value)}>
          {years.map(y => <option key={y} value={y}>{y}년</option>)}
        </select>
        {data && !data.rates.verified && <StatusChip tone="warn" label="확인 필요" />}
        {data?.overridden && <span className="care-settings-source">저장한 값이 있습니다.</span>}
      </div>
      {error && <p className="care-settings-error" role="alert">{error}</p>}
      {stale && <button type="button" className="secondary-button" disabled={busy} onClick={() => void load(year)}>최신 값 불러오기</button>}
      {notice && <p className="care-settings-notice" role="status">{notice}</p>}
      {loading || !data ? <p role="status" className="care-settings-loading">{error ? '' : '설정을 불러오고 있습니다.'}</p> : <>
        <section aria-labelledby="care-rates-title" className="care-settings-block">
          <h2 id="care-rates-title">방문요양 수가</h2>
          {data.rates.source && <p className="care-settings-source">출처: {data.rates.source}</p>}
          {!data.rates.verified && <button type="button" className="secondary-button" disabled={busy || !unconfirmed('visit')} aria-label="방문요양 수가 이 값 확인함" onClick={() => confirmBlock('visit')}>이 값 확인함</button>}
          <div className="care-settings-grid">{minutes.map(m => cell('visit', String(m), `${m}분 수가`, visit[m] ?? ''))}</div>
        </section>
        <section aria-labelledby="care-limits-title" className="care-settings-block">
          <h2 id="care-limits-title">월 한도액</h2>
          {!data.rates.verified && <button type="button" className="secondary-button" disabled={busy || !unconfirmed('limit')} aria-label="월 한도액 이 값 확인함" onClick={() => confirmBlock('limit')}>이 값 확인함</button>}
          <div className="care-settings-grid">{grades.map(g => cell('limit', g, `${g} 월 한도액`, limits[g] ?? ''))}</div>
        </section>
        <section aria-labelledby="care-holidays-title" className="care-settings-block">
          <h2 id="care-holidays-title">공휴일 <small>{dates.length}일</small> {!data.holidays.verified && <StatusChip tone="warn" label="확인 필요" />}</h2>
          {data.holidays.source && <p className="care-settings-source">출처: {data.holidays.source}</p>}
          <div className="care-settings-add">
            <label htmlFor="care-new-holiday">추가할 공휴일</label>
            <input id="care-new-holiday" type="date" value={newDate} min={`${year}-01-01`} max={`${year}-12-31`} disabled={busy} onChange={event => setNewDate(event.target.value)} />
            <button type="button" className="secondary-button" disabled={busy || !newDate} onClick={addHoliday}>공휴일 추가</button>
          </div>
          <ul className="care-settings-dates">
            {dates.map(d => <li key={d}><span>{d}</span>
              <button type="button" className="secondary-button" disabled={busy} aria-label={`${d} 삭제`} onClick={() => setDates(previous => previous.filter(x => x !== d))}>삭제</button></li>)}
            {!dates.length && <li className="care-settings-empty">등록한 공휴일이 없습니다.</li>}
          </ul>
        </section>
        <div className="care-settings-actions">
          <button type="button" className="primary-button" disabled={busy || !dirty} onClick={() => void save()}>{busy ? '저장 중…' : '저장'}</button>
          {dirty && <span className="care-settings-source">저장하지 않은 변경이 있습니다.</span>}
        </div>
      </>}
    </section>
  );
}
