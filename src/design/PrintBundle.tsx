import { useState } from 'react';
import tokensCss from './tokens.css?raw';
import bundleCss from './print-bundle.css?raw';
import { printSheet } from '../lib/print-sheet';
import './design.css';

export const printBundleCss = tokensCss + '\n' + bundleCss;

// One button that builds a bundle (cover, contents, ordered sections) and prints it from a hidden frame.
export function PrintBundleButton({ label, disabled, build }: {
  label: string;
  disabled?: boolean;
  build(): Promise<{ title: string; css: string; markup: string }>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    setError(''); setBusy(true);
    try { const { title, css, markup } = await build(); printSheet(title, printBundleCss + '\n' + css, markup); }
    catch (e) { setError(e instanceof Error ? e.message : '인쇄 묶음을 만들지 못했습니다.'); }
    finally { setBusy(false); }
  }
  return <span className="ds-print-bundle">
    <button type="button" className="primary-button" disabled={disabled || busy} onClick={run}>{busy ? '만드는 중' : label}</button>
    {error && <span role="alert" className="ds-print-bundle-error">{error}</span>}
  </span>;
}
