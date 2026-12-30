import { Fragment, type ReactNode } from 'react';
import { visitResult } from '../shared/rfid-compare-view.mjs';
import { evidence, type ReviewCase } from '../shared/calendar-exceptions.mjs';
import { ResultChip, matchesFilter, planText, sentText, type CompareFilter } from './RfidCompareCalendar';
import './design/rfid-compare.css';

export const caseKey = (entry: ReviewCase) => evidence(entry.item);
const DAY_START = 7 * 60, SPAN = 14 * 60;
const minutes = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const pos = (hm: string) => `${Math.max(0, Math.min(100, (minutes(hm) - DAY_START) / SPAN * 100))}%`;
const width = (a: string, b: string) => `${Math.max(1, Math.min(100, (minutes(b) - minutes(a)) / SPAN * 100))}%`;

function Bar({ entry }: { entry: ReviewCase }) {
  const { plan, actual } = entry.item, r = visitResult(entry);
  const from = actual ? actual.start.slice(11, 16) : '', to = actual?.end ? actual.end.slice(11, 16) : '';
  return <div className="rfid-cmp-bar" aria-hidden="true">
    {plan && <i style={{ left: pos(plan.start), width: width(plan.start, plan.end) }}/>}
    {actual && <em data-tone={r.kind === 'miss' ? 'open' : r.kind} style={{ left: pos(from), width: width(from, to || plan?.end || from) }}/>}
  </div>;
}

export default function RfidCompareList({ cases, openKey, onToggle, filter, claim = false, renderActions }: {
  cases: ReviewCase[];
  openKey: string;
  onToggle: (key: string) => void;
  filter: CompareFilter;
  claim?: boolean;
  renderActions?: (entry: ReviewCase) => ReactNode;
}) {
  const rows = cases.filter(c => matchesFilter(c, filter, claim) && !(filter !== 'all' && visitResult(c).kind === 'wait'))
    .sort((a, b) => a.item.date.localeCompare(b.item.date) || (a.item.plan?.start ?? '').localeCompare(b.item.plan?.start ?? ''));
  return <div className="rfid-cmp-listview">
    <div className="rfid-cmp-legend"><span data-k="plan">계획</span><span data-k="ok">전송</span></div>
    <table className="rfid-cmp-table">
      <thead><tr><th>날짜</th><th>계획</th><th>전송</th><th>비교</th><th>결과</th></tr></thead>
      <tbody>{rows.map(entry => {
        const key = caseKey(entry), open = key === openKey, r = visitResult(entry);
        return <Fragment key={key}>
          <tr className="rfid-cmp-row" aria-expanded={open} tabIndex={0} onClick={() => onToggle(open ? '' : key)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(open ? '' : key); } }}>
            <td>{entry.item.date.slice(5).replace('-', '/')}</td>
            <td className="rfid-cmp-time">{planText(entry)}</td>
            <td className="rfid-cmp-time" data-tone={r.resolved ? undefined : r.kind}>{sentText(entry)}</td>
            <td className="rfid-cmp-barcell"><Bar entry={entry}/></td>
            <td><ResultChip entry={entry} claim={claim}/></td>
          </tr>
          {open && <tr className="rfid-cmp-act"><td colSpan={5}>{renderActions?.(entry)}</td></tr>}
        </Fragment>;
      })}</tbody>
    </table>
  </div>;
}
