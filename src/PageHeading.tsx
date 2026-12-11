import type { ReactNode } from 'react';
import type { ViewId } from './lib/navigation';
import ScreenGuide from './ScreenGuide';
import './PageHeading.css';

/** Main screen heading. Use h2/h3 for sections within the screen. `guide` adds the "이 화면에서 하는 일" box under it. */
export default function PageHeading({ title, description, guide, children }: { title: string; description: string; guide?: ViewId; children?: ReactNode }) {
  return <>
    <header className="page-heading workspace-page-heading">
      <div className="workspace-page-heading-copy"><h1>{title}</h1><p>{description}</p></div>
      {children && <div className="workspace-page-heading-actions">{children}</div>}
    </header>
    {guide && <ScreenGuide view={guide}/>}
  </>;
}
