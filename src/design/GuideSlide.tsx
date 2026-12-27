import { useState } from 'react';
import { screenGuides } from '../lib/screen-guides';
import type { ViewId } from '../lib/navigation';
import { dismissGuide, guideKey, isGuideDismissed } from './guide-dismiss';
import './design.css';

function browserStorage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}

export function GuideSlide({ view, item, userId, anchor, onOpenManual }: { view: ViewId; item?: string; userId: string; anchor?: string; onOpenManual?: () => void }) {
  const key = guideKey(userId, view, item);
  const [dismissed, setDismissed] = useState(() => { const s = browserStorage(); return s ? isGuideDismissed(s, key) : false; });
  const guide = screenGuides[view];
  if (dismissed || !guide) return null;
  const close = () => {
    const s = browserStorage();
    if (s) dismissGuide(s, key);
    setDismissed(true);
  };
  return (
    <aside className="ds-guide" role="complementary" aria-label="안내" data-anchor={anchor}>
      <ol className="ds-guide-steps">
        {guide.steps.slice(0, 3).map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      {guide.notHere && <p className="ds-guide-nothere">{guide.notHere}</p>}
      <div className="ds-guide-actions">
        {onOpenManual && <button type="button" className="ds-guide-link" onClick={onOpenManual}>사용설명서에서 보기</button>}
        <button type="button" className="ds-guide-close" onClick={close}>닫기</button>
      </div>
    </aside>
  );
}
