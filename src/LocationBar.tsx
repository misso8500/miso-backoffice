import { useLayoutEffect, useRef, type ReactNode } from 'react';
import './NavigationTabs.css';
import { locationLabel, type ViewId } from './lib/navigation';

/** "그룹 › 화면" bar shown at the top of every screen; sub-tabs and date controls go in as children. */
export default function LocationBar({ view, className, children }: { view: ViewId; className?: string; children?: ReactNode }) {
  const { group, screen } = locationLabel(view);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = bar.current!;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--location-height', element.offsetHeight + 'px');
    });
    observer.observe(element, { box: 'border-box' });
    return () => {
      observer.disconnect();
      root.style.removeProperty('--location-height');
    };
  }, []);
  return <div ref={bar} className={`${className ? `${className} ` : ''}app-navigation-bar`} role="region" aria-label="현재 화면">
    <p className="location-label">{group && <><span>{group}</span> › </>}<strong>{screen}</strong></p>
    {children}
  </div>;
}
