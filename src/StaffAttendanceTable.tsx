import { useRef, useState, type KeyboardEvent } from 'react';
import type { StaffMonth, StaffProfile, StaffRow } from './lib/staff-records';
import { attendanceLabels } from './lib/staff-records';
import { attendanceKindPatch, attendanceTimePatch, visitTagIssues } from '../shared/staff-records.mjs';
import { recurrenceToday } from '../shared/work-recurrence.mjs';
import StaffAttendanceBulkBar from './StaffAttendanceBulkBar';
import StaffClockInput from './StaffClockInput';

export default function StaffAttendanceTable({ data, profile, editable, busy, dirty, onChange, onSave, visibleDate }: {
  data: StaffMonth; profile: StaffProfile; visibleDate?:(date:string)=>boolean; editable: boolean; busy: boolean; dirty: boolean;
  onChange: (dates: string[], update: (row: StaffRow) => Partial<StaffRow>) => void; onSave: () => void;
}) {
  const shown = data.document.payload.rows.filter(row=>!visibleDate||visibleDate(row.date));
  const [picked,setPicked]=useState<Set<string>>(new Set()),lastPicked=useRef('');
  const disabled = busy||!editable, today = recurrenceToday();
  const selected = new Set(shown.filter(row=>picked.has(row.date)).map(row=>row.date));
  // Shift+click extends the choice from the last clicked day.
  function pick(date:string,on:boolean,range:boolean){
    const dates=shown.map(row=>row.date),from=range?dates.indexOf(lastPicked.current):-1,to=dates.indexOf(date);
    const next=new Set(selected);
    for(const day of from<0?[date]:dates.slice(Math.min(from,to),Math.max(from,to)+1))if(on)next.add(day);else next.delete(day);
    lastPicked.current=date;setPicked(next);
  }
  // Enter and the arrow keys move up and down a column, as in a spreadsheet.
  function moveInColumn(event:KeyboardEvent<HTMLTableElement>){
    const input=event.target;
    if(!(input instanceof HTMLInputElement)||!input.dataset.column||event.nativeEvent.isComposing)return;
    const step=event.key==='Enter'?(event.shiftKey?-1:1):event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;
    if(!step)return;
    event.preventDefault();
    const cells=[...event.currentTarget.querySelectorAll<HTMLInputElement>(`input[data-column="${input.dataset.column}"]`)];
    const next=cells[cells.indexOf(input)+step];
    if(next){next.focus();next.select();}else input.blur();
  }
  const change=(date:string,patch:Partial<StaffRow>)=>onChange([date],()=>patch);
  const kinds = (['work','leave','off','other','absent','pending'] as const).map(kind=>[kind,shown.filter(row=>row.kind===kind).length] as const).filter(([kind,count])=>count||kind==='work'||kind==='leave'||kind==='off');
  return <><ul className="staff-kind-legend" aria-label="근태별 일수">{kinds.map(([kind,count])=><li key={kind}><span className="staff-kind-sample" data-kind={kind}>{attendanceLabels[kind]}</span><strong>{count}일</strong></li>)}</ul>
  {editable&&<StaffAttendanceBulkBar rows={shown} selected={selected} profile={profile} disabled={busy} dirty={dirty} onSelect={setPicked} onApply={update=>{onChange([...selected],update);setPicked(new Set());}} onSave={onSave}/>}
  <div className="staff-table-scroll"><table className="staff-month-table staff-attendance-table" onKeyDown={moveInColumn}><thead><tr><th>일자</th><th>근태</th><th>출근</th><th>퇴근</th><th>인정시간</th><th>비고 / 수행 근거</th><th>검토 상태</th></tr></thead><tbody>{shown.map(row => {
    const sources = data.executions.filter(item => item.date === row.date);
    const leave = data.leaveDates?.find(item => item.date === row.date);
    const visits = (data.visits ?? []).filter(item => item.date === row.date), issues = visitTagIssues(row, visits);
    if (leave && !['leave','pending'].includes(row.kind)) issues.push(`연차 계획이 있는데 근태가 ${attendanceLabels[row.kind]}입니다.`);
    const reviewLabel = row.reviewed ? '검토 완료' : row.kind === 'pending' ? '작성 필요' : row.date > today ? '예정' : '검토 대기';
    const day = new Date(row.date+'T12:00:00Z').getUTCDay();
    return <tr key={row.date} data-kind={row.kind}><td><label className="staff-day-pick">{editable&&<input type="checkbox" aria-label={`${row.date} 선택`} disabled={disabled} checked={selected.has(row.date)} onChange={event=>pick(row.date,event.target.checked,Boolean((event.nativeEvent as MouseEvent).shiftKey))}/>}<strong className={day===0?'is-sunday':day===6?'is-saturday':undefined}>{Number(row.date.slice(8))}일 ({['일','월','화','수','목','금','토'][day]})</strong></label></td><td><select className="staff-kind-select" aria-label={`${row.date} 근태`} disabled={disabled} value={row.kind} onChange={event=>{const kind=event.target.value as StaffRow['kind'];onChange([row.date],value=>attendanceKindPatch(value,kind,profile));}}>{Object.entries(attendanceLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>{row.kind==='leave'&&<select aria-label={`${row.date} 연차 일수`} disabled={disabled} value={row.leaveDays} onChange={event=>change(row.date,{leaveDays:Number(event.target.value)})}><option value={1}>1일</option><option value={0.5}>0.5일</option></select>}</td><td><StaffClockInput label={`${row.date} 출근`} column="start" disabled={disabled} value={row.start} onCommit={start=>onChange([row.date],value=>attendanceTimePatch(value,{start},profile))}/></td><td><StaffClockInput label={`${row.date} 퇴근`} column="end" disabled={disabled} value={row.end} after={row.start||profile.startTime} onCommit={end=>onChange([row.date],value=>attendanceTimePatch(value,{end},profile))}/></td><td><input aria-label={`${row.date} 인정시간`} data-column="hours" disabled={disabled} type="number" min={0} max={24} step={0.5} value={row.hours} onChange={event=>change(row.date,{hours:Number(event.target.value)})}/></td><td><input aria-label={`${row.date} 비고`} data-column="note" disabled={disabled} maxLength={5000} value={row.note} onChange={event=>change(row.date,{note:event.target.value})}/>{leave&&<p className="staff-help">연차 계획 {leave.days}일</p>}{sources.map(source=><p className="staff-inline-source" key={source.id}>{source.content}</p>)}{visits.map((visit,index)=><p className="staff-inline-source" key={`visit-${index}`}>방문 · {visit.recipient}{visit.start?` ${visit.start}–${visit.end}`:' · 태그 시각 없음'}</p>)}{issues.map(issue=><p className="staff-tag-issue" role="alert" key={issue}>{issue}</p>)}{!sources.length&&!visits.length&&row.kind==='work'&&row.date<=today&&<span className="staff-help">수행 근거 없음 · 실제 출근 확인</span>}</td><td><span className={`staff-review-status ${row.reviewed ? 'is-reviewed' : row.kind === 'pending' ? 'is-pending' : 'is-awaiting'}`} aria-label={`${row.date} ${reviewLabel}`}><span aria-hidden="true">{row.reviewed ? '✓' : '●'}</span>{reviewLabel}</span></td></tr>;
  })}</tbody></table></div></>;
}
