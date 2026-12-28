import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Inbox from '../../src/Inbox';
import '../../src/design/tokens.css';
import '../../src/styles.css';
import '../../src/dev-workspace.css';

function Fixture() {
  const [boardOpens, setBoardOpens] = useState(0);
  const [dirty, setDirty] = useState(false);
  const item = new URLSearchParams(location.search).get('item') || undefined;
  return <div className="sidebar-preview"><main className="main-content">
    <Inbox initialItemId={item} onOpenBoard={() => setBoardOpens(value => value + 1)} onDirty={setDirty}/>
    <output id="board-opens">{boardOpens}</output><output id="inbox-dirty">{dirty ? 'dirty' : 'clean'}</output>
  </main></div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
