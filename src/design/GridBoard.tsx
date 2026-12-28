import { useRef, useState, type KeyboardEvent } from 'react';
import './design.css';
import { StatusChip } from './StatusChip';
import { statusMeta, type StatusTone } from './status';

/** title shows a tooltip (e.g. why a cell is done); disabled cells stay focusable (aria-disabled) but ignore clicks. */
export interface GridCell { tone: StatusTone; text?: string; title?: string; disabled?: boolean }
interface Axis { id: string; label: string }

export function GridBoard({ rows, columns, cell, onCellClick, selected = null }: {
  rows: Axis[];
  columns: Axis[];
  cell: (rowId: string, colId: string) => GridCell | null;
  onCellClick?: (rowId: string, colId: string) => void;
  selected?: { rowId: string; colId: string } | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<[number, number]>([0, 0]);
  const ar = Math.min(active[0], rows.length - 1), ac = Math.min(active[1], columns.length - 1);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const d = delta[e.key];
    const t = e.target as HTMLElement;
    if (t.dataset.r === undefined) return;
    const r0 = Number(t.dataset.r), c0 = Number(t.dataset.c);
    let r: number, c: number;
    if (d) { r = Math.min(rows.length - 1, Math.max(0, r0 + d[0])); c = Math.min(columns.length - 1, Math.max(0, c0 + d[1])); }
    else if (e.key === 'Home') { r = r0; c = 0; }
    else if (e.key === 'End') { r = r0; c = columns.length - 1; }
    else return;
    e.preventDefault();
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
                const isSelected = selected?.rowId === row.id && selected?.colId === col.id;
                return (
                  <td key={col.id} role="gridcell" className="ds-grid-td" aria-selected={selected ? isSelected : undefined}>
                    <button
                      type="button"
                      className="ds-grid-cell"
                      data-r={r}
                      data-c={c}
                      data-empty={v ? undefined : 'true'}
                      data-selected={isSelected ? 'true' : undefined}
                      aria-disabled={v?.disabled || undefined}
                      title={v?.title}
                      tabIndex={r === ar && c === ac ? 0 : -1}
                      onFocus={() => setActive([r, c])}
                      aria-label={`${row.label} ${col.label}${v ? ` ${v.text ?? statusMeta(v.tone).defaultLabel}` : ' 비어 있음'}`.trim()}
                      onClick={() => { if (!v?.disabled) onCellClick?.(row.id, col.id); }}
                    >
                      {v && <StatusChip tone={v.tone} label={v.text} title={v.title} />}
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
