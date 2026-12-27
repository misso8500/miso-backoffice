import { useEffect, useState } from 'react';
import { parseClock } from '../shared/staff-records.mjs';

// A time cell typed as plain digits (9, 930, 1830). The value is applied on leaving the cell or pressing Enter.
export default function StaffClockInput({ label, value, after, disabled, column, onCommit }: {
  label: string; value: string; after?: string; disabled?: boolean; column?: string; onCommit: (value: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { if (value) setTyped(null); }, [value]);
  const invalid = typed !== null && parseClock(typed, after) === null;
  function commit() {
    if (typed === null) return;
    const next = parseClock(typed, after);
    if (next !== null) setTyped(null);
    if ((next ?? '') !== value) onCommit(next ?? '');
  }
  return <><input className="staff-clock-input" aria-label={label} aria-invalid={invalid || undefined} data-column={column} disabled={disabled}
    type="text" inputMode="numeric" autoComplete="off" maxLength={8} placeholder="--:--" value={typed ?? value}
    onFocus={event => event.target.select()} onChange={event => setTyped(event.target.value)} onBlur={commit}
    onKeyDown={event => { if (event.key === 'Enter') commit(); }}/>
    {invalid && <span className="staff-tag-issue" role="alert">예: 900, 18:30</span>}</>;
}
