import './design.css';

export function MaterialLine({ missing, enables, action }: {
  missing: string;
  enables: string;
  action?: { label: string; onClick(): void };
}) {
  return (
    <div className="ds-material-line" role="status">
      <span className="ds-material-text">{missing} 없음 → {enables}</span>
      {action && <button type="button" className="ds-material-action" onClick={action.onClick}>{action.label}</button>}
    </div>
  );
}
