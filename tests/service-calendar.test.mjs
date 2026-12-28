import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarFile,calendarBundle} from './fixtures/service-calendar.mjs';
import {parseCalendars} from '../src/lib/service-calendar.ts';
import {calendarPerson,normalizeSchedule} from '../shared/service-calendar.mjs';

const one=async(file,month='2026-11')=>{
  const {calendars,errors}=await parseCalendars(file.buffer,month);
  assert.deepEqual(errors,[]);
  assert.equal(calendars.length,1);
  return calendars[0];
};

test('달력 병합 셀은 한 번 읽고 같은 날 여러 일정과 서비스 구분을 보존한다',async()=>{
  const file=await calendarFile();
  const plan=await one(file);
  assert.deepEqual(plan.entries.map(v=>[v.date,v.start,v.kind]),[['2026-11-01','08:00','가족'],['2026-11-01','16:00','방문']]);
  assert.deepEqual(plan.notes,[]);
  await assert.rejects(parseCalendars(file.buffer,'2026-10'),/조회 월/);
  assert.throws(()=>calendarPerson([plan,plan],plan),/일치/);
  assert.throws(()=>normalizeSchedule([{...plan.entries[0],date:'2026-11-31'}],'2026-11'),/예정일/);
  assert.throws(()=>normalizeSchedule([...plan.entries,...plan.entries],'2026-11'),/중복/);
});

test('합계 횟수는 청구 기준이라 일정 수와 달라도 막지 않고 확인 메모로 남긴다',async()=>{
  const plan=await one(await calendarFile({total:3}));
  assert.equal(plan.entries.length,2);
  assert.match(plan.notes[0],/청구 횟수 3회 · 읽은 일정 2건/);
});

test('공휴일 이름이 붙은 날짜 칸도 날짜로 읽는다',async()=>{
  const plan=await one(await calendarFile({day1:'1  성탄절 (일반)'}));
  assert.equal(plan.entries[0].date,'2026-11-01');
});

test('급여 구분 없이 요양요원만 적힌 칸은 방문으로 읽는다',async()=>{
  const plan=await one(await calendarFile({total:1,schedule:'[담당자]\n12:00~14:30'}));
  assert.deepEqual(plan.entries.map(v=>[v.kind,v.worker,v.start,v.end]),[['방문','담당자','12:00','14:30']]);
});

test('묶음 일정표는 시트마다 읽고 같은 수급자의 나뉜 장을 합친다',async()=>{
  const file=await calendarBundle([
    {number:'L0000000001',name:'가',total:1,schedule:'[요원]\n10:00~13:00'},
    {number:'L0000000002',name:'나'},
    {number:'L0000000001',name:'가',total:1,schedule:'',schedule2:'[요원]\n10:00~12:30'},
  ]);
  const {calendars,errors}=await parseCalendars(file.buffer,'2026-11');
  assert.deepEqual(errors,[]);
  assert.deepEqual(calendars.map(c=>[c.number,c.entries.map(e=>e.date+' '+e.start)]),[
    ['L0000000001',['2026-11-01 10:00','2026-11-02 10:00']],
    ['L0000000002',['2026-11-01 08:00','2026-11-01 16:00']],
  ]);
});

test('묶음에서 못 읽은 장은 그 수급자만 통째로 빼고 시트 이름과 함께 알린다',async()=>{
  const file=await calendarBundle([
    {number:'L0000000001',name:'가',total:1,schedule:'[요원]\n10:00~13:00'},
    {number:'L0000000002',name:'나'},
    {number:'L0000000001',name:'가',total:1,schedule:'[요원]\n12:00~14:00'},
    {number:'L0000000003',name:'다',schedule:'메모만 있음'},
  ]);
  const {calendars,errors}=await parseCalendars(file.buffer,'2026-11');
  assert.deepEqual(calendars.map(c=>c.number),['L0000000002']);
  assert.equal(errors.length,2);
  assert.match(errors[0],/^Page 3 — 2026-11-01 일정이 같은 수급자의 앞 장과 겹칩니다/);
  assert.match(errors[1],/^Page 4 — .*일정을 읽을 수 없습니다/);
});
