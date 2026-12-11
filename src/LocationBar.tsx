import type { ReactNode } from 'react';
import './NavigationTabs.css';
import { locationLabel, type ViewId } from './lib/navigation';

/** "그룹 › 화면" bar shown at the top of every screen; sub-tabs and date controls go in as children. */
export default function LocationBar({ view, className, children }: { view: ViewId; className?: string; children?: ReactNode }) {
  const { group, screen } = locationLabel(view);
  return <div className={`${className ? `${className} ` : ''}app-navigation-bar`} role="region" aria-label="현재 화면">
    <p className="location-label">{group && <><span>{group}</span> › </>}<strong>{screen}</strong></p>
    {children}
  </div>;
}
