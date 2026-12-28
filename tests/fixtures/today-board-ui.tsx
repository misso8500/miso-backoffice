import { createRoot } from 'react-dom/client';
import TodayBoard from '../../src/TodayBoard';
import '../../src/styles.css';

const w = window as unknown as { navigated: string[] };
w.navigated = [];
createRoot(document.getElementById('root')!).render(<TodayBoard navigate={view => { w.navigated.push(view); }}/>);
