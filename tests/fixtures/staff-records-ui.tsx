import {createRoot} from 'react-dom/client';
import StaffRecords from '../../src/StaffRecords';
import WorkOperationStatus from '../../src/WorkOperationStatus';
import '../../src/design/tokens.css';
import '../../src/styles.css';
import '../../src/dev-workspace.css';
createRoot(document.getElementById('root')!).render(<div className="sidebar-preview" style={{padding:20}}><WorkOperationStatus/><StaffRecords/></div>);
