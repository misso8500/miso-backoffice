import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import WorkOperationStatus from '../../src/WorkOperationStatus';
import '../../src/WorkHub.css';
import StaffRecordCalendar from '../../src/StaffRecordCalendar';
import {recurrenceToday} from '../../shared/work-recurrence.mjs';
import '../../src/styles.css';
import '../../src/StaffRecords.css';
const noop=()=>{};
// StaffRecords owns the month and role; this fixture stands in for it.
function Fixture(){
  const [month,setMonth]=useState(recurrenceToday().slice(0,7));
  return <StaffRecordCalendar profile={{staffId:'staff-test',name:'테스트 직원',organization:'테스트 기관',jobTitle:'사회복지사',startTime:'09:00',endTime:'18:00',hours:8,version:1}} role={null} month={month} onMonthChange={setMonth} onJournal={noop} onDirty={noop} onBusy={noop}/>;
}
createRoot(document.getElementById('root')!).render(<section className="staff-records"><WorkOperationStatus/><Fixture/></section>);
