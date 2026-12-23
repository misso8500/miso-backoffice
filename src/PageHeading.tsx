import type { ReactNode } from 'react';
import type { ViewId } from './lib/navigation';
import ScreenGuide from './ScreenGuide';
import './PageHeading.css';

/** Main screen heading. Use h2/h3 for sections within the screen.
 *  `guide` adds the "이 화면에서 하는 일" box: right under the title on phones, under title and buttons on PC. */
export default function PageHeading({ title, description, guide, titleExtra, children }: { title: string; description?: string; guide?: ViewId; titleExtra?: ReactNode; children?: ReactNode }) {
  return <header className="page-heading workspace-page-heading">
    <div className="workspace-page-heading-copy">{titleExtra ? <div className="page-heading-title-row"><h1>{title}</h1>{titleExtra}</div> : <h1>{title}</h1>}{description && <p>{description}</p>}</div>
    {/* Keyed so two screens drawn in the same spot (수급자 기초정보 / 근로계약서) keep their own fold state. */}
    {guide && <ScreenGuide key={guide} view={guide}/>}
    {children && <div className="workspace-page-heading-actions">{children}</div>}
  </header>;
}
