import { useEffect, useState } from 'react';
import type { Change, CarryField } from '../shared/copay-carryover.mjs';
import { requestJson } from './storage';
import { MaterialLine } from './design/MaterialLine';
import { StatusChip } from './design/StatusChip';
import { SidePanel } from './design/SidePanel';

type Carry = { previousMonth: string; hasPrevious: boolean; changes: Change[] };
const LABEL: Record<CarryField['field'], string> = { copay: '본인부담금', grade: '등급', rate: '부담율', usage: '사용액', extra: '비급여' };
const won = (v: unknown) => typeof v === 'number' ? v.toLocaleString('ko-KR') : v === null ? '—' : String(v);

export function fieldText(f: CarryField) {
  const money = typeof f.before === 'number' && typeof f.after === 'number';
  const gap = money ? ` (${(f.after as number) - (f.before as number) < 0 ? '−' : '+'}${Math.abs((f.after as number) - (f.before as number)).toLocaleString('ko-KR')})` : '';
  return `${won(f.before)} → ${won(f.after)}${f.field === 'grade' || f.field === 'rate' ? '' : gap}`;
}

// One line above the copay screen: what changed against last month's longterm table (§7.5 step 8).
export default function CopayCarryover({ month, revision }: { month: string; revision: number }) {
  const [data, setData] = useState<Carry | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    requestJson<Carry>('/api/work/copay/carryover?month=' + month, { cache: 'no-store' }).then(d => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [month, revision]);
  useEffect(() => { setData(null); }, [month]);
  if (!data) return null;
  if (!data.hasPrevious) return <MaterialLine missing="지난달 종합현황" enables="이월 변동 비교" />;
  if (!data.changes.length) return <div className="copay-carry"><StatusChip tone="done" label="이월 변동 없음" /></div>;
  return <div className="copay-carry">
    <StatusChip tone="warn" label={`이월 변동 ${data.changes.length}명`} />
    <button type="button" className="ds-material-action" aria-label="이월 변동 보기" onClick={() => setOpen(true)}>보기</button>
    <SidePanel open={open} title="이월 변동" onClose={() => setOpen(false)}>
      <ul className="copay-carry-list">
        {data.changes.map(c => <li key={c.key}>
          <strong>{c.name}</strong>
          {c.kind === 'new' && <span>신규</span>}
          {c.kind === 'gone' && <span>지난달에 있었음</span>}
          {c.fields.map(f => <span key={f.field}>{LABEL[f.field]} {fieldText(f)}</span>)}
        </li>)}
      </ul>
    </SidePanel>
  </div>;
}
