import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBoard, insuranceChanges, calendarHours, formatHours, laborCost, checkKeys, previousMonth } from '../shared/claim-longterm.mjs';

const row = (date, kind, hours = 8, leaveDays = 1) => ({ date, kind, hours, leaveDays });

test('previousMonth crosses the year', () => {
  assert.equal(previousMonth('2027-01'), '2026-12');
  assert.equal(previousMonth('2026-12'), '2026-11');
});

test('attendanceBoard marks hours, leave, half day and pending, and lists staff without a document', () => {
  const board = attendanceBoard('2026-12', [
    { staffId: 's1', name: '가상센터장', title: '센터장', doc: { status: 'confirmed', confirmedAt: '2026-12-31T01:00:00Z', payload: { submittedAt: '2026-12-31T02:00:00Z', rows: [row('2026-12-01', 'work'), row('2026-12-02', 'leave', 0, 1), row('2026-12-03', 'leave', 4, 0.5), row('2026-12-06', 'off', 0)] } } },
    { staffId: 's2', name: '가상복지', title: '사회복지사', doc: { status: 'draft', confirmedAt: null, payload: { rows: [row('2026-12-01', 'pending', 0)] } } },
    { staffId: 's3', name: '가상사무', title: '사무원', doc: null },
  ]);
  const [a, b, c] = board.people;
  assert.equal(a.status, 'confirmed');
  assert.equal(a.submittedAt, '2026-12-31T02:00:00Z');
  assert.deepEqual(a.days.slice(0, 3).map(d => d.mark), ['8', '연', '½']);
  assert.equal(a.days.length, 31);
  assert.equal(a.workDays, 2); // 근무 1일 + 반차 근무 1일
  assert.equal(a.leaveDays, 1.5);
  assert.equal(a.hours, 12);
  assert.equal(b.status, 'draft');
  assert.equal(b.pending, 1);
  assert.equal(b.days[0].mark, '?');
  assert.equal(c.status, 'none');
  assert.deepEqual(board.counts, { total: 3, confirmed: 1, submitted: 1 });
});

test('insuranceChanges compares 방문요양 workers month to month by person', () => {
  const w = (name, serviceType, recipient = '가상수급자') => ({ name, birth: '1970-01-01', serviceType, recipient });
  const result = insuranceChanges('2026-12',
    [w('가상유지', '방문'), w('가상전환', '가족'), w('가상퇴사', '방문'), w('가상만료', '방문')],
    [w('가상유지', '방문'), w('가상유지', '방문', '다른수급자'), w('가상전환', '방문'), w('가상신규', '방문'), w('가상만료', '방문'), w('가상가족', '가족')],
    [{ name: '가상만료', birth: '1970-01-01', date: '2026-12-15' }]);
  assert.deepEqual(result.join.map(p => p.name), ['가상신규', '가상전환']);
  assert.match(result.join.find(p => p.name === '가상전환').reason, /가족요양 → 방문요양/);
  assert.deepEqual(result.leave.map(p => p.name), ['가상만료', '가상퇴사']);
  assert.match(result.leave[0].reason, /12\/15 근로계약 종료/);
  assert.deepEqual(result.keep.map(p => p.name), ['가상유지']);
  assert.deepEqual(result.counts, { previous: 3, current: 4, join: 2, leave: 2, keep: 1 });
  assert.ok(result.join[0].key.includes('가상신규'));
});

test('급여일정 방문·가족을 분 단위로 합산하고 취소·미사용·관리자 전용은 제외한다', () => {
  const visit=(worker,end='12:00',kind='방문')=>({worker,start:'09:00',end,kind});
  const unused=visit('가상A');
  const people=[{id:'a',name:'가',schedule:[...Array.from({length:19},()=>visit('가상A,관리자')),
    {...visit('가상A'),cancelled:true},unused,visit(',관리자'),visit('가상B','11:59')]},
    {id:'b',name:'나',schedule:[visit('가상A','12:00','가족'),...Array.from({length:19},()=>visit('가상B'))]}];
  const result=calendarHours(people,[],new Set([unused]));
  assert.deepEqual(result.list.map(p=>[p.name,p.hours,p.visit,p.family]),[['가상A',60,57,3]]);
  assert.deepEqual(result.list[0].details.map(d=>[d.name,d.care,d.count,d.minutes]),[['가','방문',19,3420],['나','가족',1,180]]);
  assert.equal(formatHours(result.near[0].hours),'59시간 59분');
  assert.equal(calendarHours([],[]).status,'none');
});

test('laborCost groups the paid month by position and adds the employer share', () => {
  const line = (workerKey, gross, recipients = [], position = '') => ({ workerKey, workerName: workerKey, position, recipients, gross,
    deductions: { pension: 100, health: 50, care: 10, employment: 9, incomeTax: 1, localTax: 1 }, employer: { employment: 20, accident: 5 } });
  const payroll = { status: 'confirmed', snapshot: { lines: [line('가상장', 3000), line('가상복', 2000), line('가상요', 1000, ['수급자']), line('가상무', 500), line('가상사', 700, [], '사무원'), line('가상옛', 600, [], '요양보호사')] } };
  const profiles = new Map([['가상장', { position: '센터장' }], ['가상복', { position: '사회복지사' }]]);
  const result = laborCost('2026-11', payroll, profiles);
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.groups.센터장, { count: 1, gross: 3000, employer: 185 });
  assert.deepEqual(result.groups.요양보호사, { count: 1, gross: 1000, employer: 185 });
  assert.equal(result.groups.사무원.count, 1);
  assert.deepEqual(result.unset, ['가상무', '가상옛']); // 직접 적은 "요양보호사"는 매칭이 없으면 미설정
  assert.equal(result.accidentZero, false);
  assert.equal(laborCost('2026-11', { status: 'draft', snapshot: null }, profiles).status, 'pending');
  assert.equal(laborCost('2026-11', null, profiles).status, 'none');
  const zero = laborCost('2026-11', { status: 'imported', snapshot: { lines: [{ ...line('가상요', 1000, ['수급자']), employer: { employment: 20, accident: 0 } }] } }, profiles);
  assert.equal(zero.accidentZero, true);
});

test('checkKeys lists only items that exist now', () => {
  const keys = checkKeys({ insurance: { join: [{ key: 'j1' }], leave: [{ key: 'l1' }], keep: [{ key: 'k' }] }, over60: { status: 'draft' }, laborCost: { status: 'ready' } });
  assert.deepEqual([...keys].sort(), ['insurance|join|j1', 'insurance|keep', 'insurance|leave|l1', 'laborCost', 'over60']);
  const unset = checkKeys({ insurance: { join: [], leave: [], keep: [] }, over60: { status: 'none' }, laborCost: { status: 'ready', unset: ['가상무'] } });
  assert.equal(unset.has('laborCost'), false);
  const none = checkKeys({ insurance: { join: [], leave: [], keep: [] }, over60: { status: 'none' }, laborCost: { status: 'pending' } });
  assert.deepEqual([...none], []);
});

test('달력 동명이인은 수급자별 배정과 대체 요원 ID로 구분하고 모호한 방문은 표시한다',()=>{
  const visit={worker:'요원',kind:'방문',start:'09:00',end:'10:00'};
  const people=[{id:'a',name:'가',schedule:[visit]},{id:'b',name:'나',schedule:[visit,{...visit,workerId:'one'}]},{id:'c',name:'다',schedule:[visit]}];
  const result=calendarHours(people,[{recipientId:'a',name:'요원',workerId:'one'},{recipientId:'b',name:'요원',workerId:'two'}]);
  assert.deepEqual(result.below.map(p=>[p.workerKey,p.hours]),[['id:one',2],['id:two',1]]);
  assert.equal(result.ambiguous,1);
});
