import { useEffect, useId, useRef, useState } from 'react';
import type { ViewId } from './lib/navigation';
import { guideFolded, screenGuides, setGuideFolded } from './lib/screen-guides';
import './ScreenGuide.css';

/** Short "what to do here" box under a screen title. Folding is remembered per screen in this browser. */
export default function ScreenGuide({ view }: { view: ViewId }) {
  const [folded, setFolded] = useState(() => guideFolded(view)), body = useId();
  const guide = screenGuides[view], toggled = useRef(false), button = useRef<HTMLButtonElement>(null);
  // The pressed button is replaced by the other one; keep keyboard focus on it.
  useEffect(() => { if (toggled.current) button.current?.focus(); toggled.current = false; }, [folded]);
  function toggle(next: boolean) { toggled.current = true; setFolded(next); setGuideFolded(view, next); }
  if (folded) return <section className="screen-guide is-folded" aria-label="이 화면에서 하는 일">
    <button ref={button} type="button" className="screen-guide-open" aria-expanded="false" onClick={() => toggle(false)}>이 화면에서 하는 일 보기</button>
  </section>;
  return <section className="screen-guide" aria-label="이 화면에서 하는 일">
    <div className="screen-guide-head">
      <strong className="screen-guide-title">이 화면에서 하는 일</strong>
      <button ref={button} type="button" className="screen-guide-fold" aria-expanded="true" aria-controls={body} onClick={() => toggle(true)}>접기</button>
    </div>
    <div id={body}>
      <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
      {guide.notHere && <p className="screen-guide-not-here">이 화면에서 하지 않는 일: {guide.notHere}</p>}
    </div>
  </section>;
}
