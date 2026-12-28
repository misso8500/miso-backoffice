import { useEffect, useRef, useState } from 'react';
import './design.css';

// 공통 복사 버튼(§7.1). 누르면 클립보드에 쓰고 onCopied로 이력을 남긴다. 실패하면 글을 선택해 둔다.
export async function copyText(text: string): Promise<boolean> {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall back to selection */ }
  const area = document.createElement('textarea');
  area.value = text; area.setAttribute('readonly', ''); area.style.cssText = 'position:fixed;left:-9999px;top:0;';
  (document.querySelector('dialog[open]') ?? document.body).append(area);
  try { area.select(); return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}

export function CopyButton({ text, label, onCopied, className = 'secondary-button' }: { text: string; label: string; onCopied?: () => void; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function run() {
    const ok = await copyText(text);
    setState(ok ? 'copied' : 'error');
    if (ok) onCopied?.();
    clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 2000);
  }
  return <span className="ds-copy">
    <button type="button" className={className} aria-label={label} disabled={!text.trim()} onClick={() => void run()}>{state === 'copied' ? '✓ 복사됨' : '복사'}</button>
    <span role="status" aria-live="polite" className={state === 'error' ? 'ds-copy-error' : 'sr-only'}>{state === 'copied' ? '복사했습니다.' : state === 'error' ? '복사하지 못했습니다. 글을 선택해 복사해 주세요.' : ''}</span>
  </span>;
}
