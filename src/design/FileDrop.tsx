import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import './file-drop.css';

// accept 규칙(".xlsx,.xls" 또는 "image/*" 등)에 맞는 파일인지 본다. 끌어 놓기는 input의 accept 검사를 거치지 않으므로 직접 거른다.
export function matchesAccept(file: { name: string; type: string }, accept: string): boolean {
  const rules = accept.split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.some(rule => rule.startsWith('.') ? name.endsWith(rule) : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule);
}

// 공통 파일 칸. 칸 전체가 끌어 놓기 영역이고 버튼으로도 고를 수 있다.
export function FileDrop({ label, status, done = false, accept, multiple = false, disabled = false, actionLabel, onFiles, children }: {
  label: string;
  status: string;
  done?: boolean;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  actionLabel?: string;
  onFiles: (files: File[]) => void;
  /** 칸 아래에 붙는 자세한 내용(파일별 상태 등). */
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  function take(list: FileList | null) {
    const files = Array.from(list ?? []).filter(f => matchesAccept(f, accept));
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  }
  function drag(event: DragEvent, on: boolean) {
    if (disabled) return;
    event.preventDefault();
    setOver(on);
  }
  return (
    <div className="ds-file-drop" data-more={children ? '' : undefined} data-done={done || undefined} data-over={over || undefined} data-disabled={disabled || undefined}
      onDragEnter={e => drag(e, true)} onDragOver={e => drag(e, true)} onDragLeave={e => drag(e, false)}
      onDrop={e => { drag(e, false); if (!disabled) take(e.dataTransfer.files); }}>
      <span className="ds-file-drop-text">
        <b>{label}</b>
        <small>{status}</small>
      </span>
      <button type="button" className="ds-file-drop-pick" disabled={disabled} onClick={() => input.current?.click()}>{actionLabel ?? (done ? '다시 올리기' : '파일 선택')}</button>
      <input ref={input} type="file" className="sr-only" aria-label={label} accept={accept} multiple={multiple} disabled={disabled} tabIndex={-1}
        onChange={e => { take(e.target.files); e.target.value = ''; }} />
      {children && <div className="ds-file-drop-more">{children}</div>}
    </div>
  );
}
