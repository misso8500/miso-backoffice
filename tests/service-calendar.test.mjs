import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarFile} from './fixtures/service-calendar.mjs';
import {parseCalendar} from '../src/lib/service-calendar.ts';
import {calendarPerson,normalizeSchedule} from '../shared/service-calendar.mjs';

test('달력 병합 셀은 한 번 읽고 같은 날 여러 일정과 서비스 구분을 보존한다',async()=>{
  const {buffer}=await calendarFile();
  const plan=await parseCalendar(buffer,'2026-11');
  assert.deepEqual(plan.entries.map(v=>[v.date,v.start,v.kind]),[['2026-11-01','08:00','가족'],['2026-11-01','16:00','방문']]);
  await assert.rejects(parseCalendar(buffer,'2026-10'),/조회 월/);
  await assert.rejects(parseCalendar((await calendarFile({total:3})).buffer,'2026-11'),/합계/);
  assert.throws(()=>calendarPerson([plan,plan],plan),/일치/);
  assert.throws(()=>normalizeSchedule([{...plan.entries[0],date:'2026-11-31'}],'2026-11'),/예정일/);
  assert.throws(()=>normalizeSchedule([...plan.entries,...plan.entries],'2026-11'),/중복/);
});

test('공휴일 이름이 붙은 날짜 칸도 날짜로 읽는다',async()=>{
  const plan=await parseCalendar((await calendarFile({day1:'1  성탄절 (일반)'})).buffer,'2026-11');
  assert.equal(plan.entries[0].date,'2026-11-01');
});

test('급여 구분 없이 요양요원만 적힌 칸은 방문으로 읽는다',async()=>{
  const {buffer}=await calendarFile({total:1,schedule:'[담당자]\n12:00~14:30'});
  const plan=await parseCalendar(buffer,'2026-11');
  assert.deepEqual(plan.entries.map(v=>[v.kind,v.worker,v.start,v.end]),[['방문','담당자','12:00','14:30']]);
});
