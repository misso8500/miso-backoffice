import { useRef, type KeyboardEvent } from 'react';
import './design.css';
import { StatusChip } from './StatusChip';
import { statusMeta, type StatusTone } from './status';

export interface GridCell { tone: StatusTone; text?: string }
interface Axis { id: string; label: string }

export function GridBoard({ rows, columns, cell, onCellClick }: {
  rows: Axis[];
  columns: Axis[];
  cell: (rowId: string, colId: string) => GridCell | null;
  onCellClick?: (rowId: string, colId: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const d = delta[e.key];
    const t = e.target as HTMLElement;
    if (!d || t.dataset.r === undefined) return;
    e.preventDefault();
    const r = Math.min(rows.length - 1, Math.max(0, Number(t.dataset.r) + d[0]));
    const c = Math.min(columns.length - 1, Math.max(0, Number(t.dataset.c) + d[1]));
    root.current?.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`)?.focus();
  };

  return (
    <div className="ds-grid-scroll" ref={root} onKeyDown={onKeyDown}>
      <table className="ds-grid" role="grid">
        <thead>
          <tr>
            <th className="ds-grid-corner" scope="col"><span className="ds-visually-hidden">구분</span></th>
            {columns.map(c => <th key={c.id} scope="col" className="ds-grid-colhead">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={row.id}>
              <th scope="row" className="ds-grid-rowhead">{row.label}</th>
              {columns.map((col, c) => {
                const v = cell(row.id, col.id);
                return (
                  <td key={col.id} role="gridcell" className="ds-grid-td">
                    <button
                      type="button"
                      className="ds-grid-cell"
                      data-r={r}
                      data-c={c}
                      data-empty={v ? undefined : 'true'}
                      tabIndex={r === 0 && c === 0 ? 0 : -1}
                      aria-label={`${row.label} ${col.label}${v ? ` ${v.text ?? statusMeta(v.tone).defaultLabel}` : ' 비어 있음'}`.trim()}
                      onClick={() => onCellClick?.(row.id, col.id)}
                    >
                      {v && <StatusChip tone={v.tone} label={v.text} />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
