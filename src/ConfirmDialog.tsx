import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

// Confirmation dialog shared by delete, terminate and restore actions.
// Clicking the backdrop or the cancel button closes it unless an action is running.
export default function ConfirmDialog({
  id, title, description, icon, iconClassName = '', className = '', error, busy,
  cancelLabel = '취소', confirmLabel, busyLabel, confirmClassName, confirmIcon, onCancel, onConfirm, children
}: {
  id: string;
  title: string;
  description: ReactNode;
  icon: ReactNode;
  iconClassName?: string;
  className?: string;
  error: string | null;
  busy: boolean;
  cancelLabel?: string;
  confirmLabel: string;
  busyLabel: string;
  confirmClassName: string;
  confirmIcon: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return <div className="alert-backdrop" role="presentation" onClick={event => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <section className={`alert-dialog${className ? ` ${className}` : ''}`} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}>
      <div className={`alert-icon${iconClassName ? ` ${iconClassName}` : ''}`}>{icon}</div>
      <div>
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-description`}>{description}</p>
      </div>
      {children}
      {error && <div className="form-error" role="alert"><AlertTriangle size={18} />{error}</div>}
      <div className="alert-actions">
        <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
        <button type="button" className={confirmClassName} onClick={onConfirm} disabled={busy}>{confirmIcon}{busy ? busyLabel : confirmLabel}</button>
      </div>
    </section>
  </div>;
}
