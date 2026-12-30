import {compareCalendar} from '../shared/calendar-comparison.mjs';
import {evidence} from '../shared/calendar-exceptions.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqliteWorkStore, createPostgresWorkStore } from '../server/work-task-stores.mjs';
import { emptyRfidSettings, rfidMonthDates, rfidScheduled } from '../shared/work-rfid.mjs';

test('RFID schedule handles leap months, weekdays, Saturdays, designated dates and service bounds', () => {
  assert.equal(rfidMonthDates('2024-02').length, 29);
  assert.equal(rfidMonthDates('2026-02').length, 28);
  const recipient = { serviceStartDate: '2026-10-03', serviceEndDate: '2026-10-30' }, settings = emptyRfidSettings();
  assert.equal(rfidScheduled('2026-10-02', settings, recipient), false);
  assert.equal(rfidScheduled('2026-10-03', settings, recipient), false);
  assert.equal(rfidScheduled('2026-10-03', { ...settings, pattern: 'monSat' }, recipient), true);
  assert.equal(rfidScheduled('2026-10-04', { ...settings, pattern: 'monSat' }, recipient), false);
  assert.equal(rfidScheduled('2026-10-05', settings, recipient), true);
  assert.equal(rfidScheduled('2026-10-31', { ...settings, pattern: 'monSat' }, recipient), false);
  assert.equal(rfidScheduled('2026-10-04', { ...settings, pattern: 'custom', dates: ['2026-10-04'] }, recipient), true);
});

for (const mode of ['sqlite', 'postgres-adapter']) test(`${mode}: RFID monthly settings and checks persist independently with conflict protection`, async t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,reduction_type TEXT DEFAULT '일반'); INSERT INTO recipients(id,name,operational_name,service_start_date,service_end_date,enabled) VALUES('a','A','','2000-01-01','2999-12-31',1),('b','B','','','',1);");
  db.exec("ALTER TABLE recipients ADD COLUMN long_term_care_number TEXT DEFAULT 'L1'; ALTER TABLE recipients ADD COLUMN is_draft INTEGER DEFAULT 0; ALTER TABLE recipients ADD COLUMN care_grade TEXT DEFAULT ''; CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);")
  const bridge = { async connect() { return { async query(sql, params = []) {
    if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) { db.exec(sql); return { rows: [] }; }
    const values = [], converted = sql.replace(/ FOR UPDATE$/, '').replace(/\$(\d+)/g, (_, n) => { values.push(params[Number(n) - 1]); return '?'; });
    const rows = db.prepare(converted).all(...values); return { rows, rowCount: rows.length };
  }, release() {} }; } };
  if (mode === 'postgres-adapter') db.exec(readFileSync(new URL('../server/work-task-schema.sql', import.meta.url), 'utf8') + readFileSync(new URL('../server/work-journal-schema.sql', import.meta.url), 'utf8')+readFileSync(new URL('../server/care-settings-schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../server/schedule-changes-schema.sql',import.meta.url),'utf8'));
  if(mode==='postgres-adapter')db.exec('CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);');
  const store = mode === 'sqlite' ? createSqliteWorkStore(db, () => true) : createPostgresWorkStore(bridge, () => true);
  const current = { me: { id: 'tester' } };
  const visit={number:'L1234567890',name:'테스트',worker:'직원',kind:'자동전송',service:'방문요양',minutes:60,start:'2000-02-01 09:00:00',end:'2000-02-01 10:00:00',active:true};
  const later={...visit,start:'2000-02-01 14:00:00',end:'2000-02-01 15:00:00'};
  const saveBatch=(version,rows,confirmChanges=false)=>store.saveTransfers('2000-02',{version,rows,confirmChanges},current);
  assert.equal((await saveBatch(0,[visit,later])).rows.length,2);
  const coverage={version:1,previous:'',through:'2000-02-29T23:59'};
  await store.confirmTransferCoverage('2000-02',coverage,current);
  assert.equal((await store.transferMonth('2000-02')).through,coverage.through);
  await assert.rejects(store.confirmTransferCoverage('2000-02',coverage,current),{status:409});
  assert.throws(()=>store.confirmTransferCoverage('2000-02',{...coverage,through:'2000-02-30T12:00'},current),{status:400});
  assert.equal((await saveBatch(1,[later,visit])).version,1);
  await assert.rejects(saveBatch(0,[visit]),/변경/);
  const correctedRows=[{...visit,end:'2000-02-01 10:01:00'},later];
  await assert.rejects(saveBatch(1,correctedRows),/정정/);
  assert.equal((await saveBatch(1,correctedRows,true)).version,2);
  assert.equal((await store.transferMonth('2000-02')).through,'');
  assert.equal((await store.transferMonth('2000-02',1)).through,coverage.through);
  assert.equal((await store.transferMonth('2000-02',1)).rows[0].end,visit.end);
  assert.equal((await store.transferMonth('2000-03')).rows.length,0);
  await assert.rejects(saveBatch(2,[visit,later],true),/이미/);
  await assert.rejects(store.saveServiceMonthChanges('2000-02',{version:0,recipientIds:[],rfidVersion:1},current),{status:409});
  assert.equal((await store.transferMonth('2000-02')).rows[0].end,correctedRows[0].end);
  const [caseItem]=compareCalendar([],correctedRows,'2000-03-01T12:00','');
  const reviewInput={version:2,previous:0,signature:evidence(caseItem),orphan:false,reason:'전산 정정',note:'테스트',done:false};
  const history=await store.saveCalendarReview('2000-02',reviewInput,current);
  assert.equal(history[0].item.flags[0],'수급자 확인');
  assert.equal((await store.calendarReviews('2000-03')).length,0);
  await assert.rejects(store.saveCalendarReview('2000-02',reviewInput,current),{status:409});
  await store.saveCalendarReview('2000-02',{...reviewInput,previous:1,done:true},current);
  assert.equal((await store.calendarReviews('2000-02')).length,2);
  assert.equal((await store.rfidMonth('2000-02')).rows[0].document.version, 0);
  db.prepare("INSERT INTO recipient_service_months VALUES(?, ?, 1, ?, ?)").run('2000-02', '["a"]', 'tester', 'now');
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'a').selected, true);
  const input = { recipientId: 'a', version: 0, kind: 'settings', settings: { ...emptyRfidSettings(), totalDays: 20, totalHours: 60, pattern: 'custom', dates: ['2000-02-01'], notes: '서비스 내용' } };
  const settings = await store.saveRfid('2000-02', input, current);
  const checked = await store.saveRfid('2000-02', { recipientId: 'a', version: 1, kind: 'day', date: '2000-02-01', checked: true, note: '시간 확인' }, current);
  assert.deepEqual(checked.document.settings, settings.document.settings);
  assert.equal(checked.document.records['2000-02-01'].checked, true);
  assert.equal(checked.document.records['2000-02-01'].updatedBy, 'tester');
  await assert.rejects(async () => store.saveRfid('2000-02', { ...input, version: 1 }, current), { status: 409 });
  const revised = await store.saveRfid('2000-02', { ...input, version: 2, settings: { ...input.settings, totalHours: 65 } }, current);
  assert.equal(revised.document.records['2000-02-01'].note, '시간 확인');
  const reopened = await store.saveRfid('2000-02', { recipientId: 'a', version: 3, kind: 'day', date: '2000-02-01', checked: false, note: '재확인 필요' }, current);
  assert.equal(reopened.document.records['2000-02-01'].checked, false);
  assert.equal((await store.rfidMonth('2000-03')).rows[0].document.version, 0);
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'b').document.version, 0);
  // Several days entered on screen save together in one transaction and one version step.
  const batch = await store.saveRfid('2000-02', { recipientId: 'b', version: 0, kind: 'days', days: [{ date: '2000-02-02', checked: true, note: '' }, { date: '2000-02-03', checked: false, note: ' 누락 확인 ' }] }, current);
  assert.equal(batch.document.version, 1);
  assert.deepEqual([batch.document.records['2000-02-02'].checked, batch.document.records['2000-02-03'].note], [true, '누락 확인']);
  await assert.rejects(async () => store.saveRfid('2000-02', { recipientId: 'b', version: 0, kind: 'days', days: [{ date: '2000-02-04', checked: true, note: '' }] }, current), { status: 409 });
  for (const days of [[], [{ date: '2000-02-02', checked: true, note: '' }, { date: '2000-02-02', checked: false, note: '' }], [{ date: '2000-02-30', checked: true, note: '' }], [{ date: '2000-02-05', checked: 'yes', note: '' }], 'x']) {
    await assert.rejects(async () => store.saveRfid('2000-02', { recipientId: 'b', version: 1, kind: 'days', days }, current), { status: 400 });
  }
  await assert.rejects(async () => store.saveRfid('2999-02', { recipientId: 'b', version: 0, kind: 'days', days: [{ date: '2999-02-01', checked: true, note: '' }] }, current), { status: 400 });
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'b').document.version, 1, 'rejected batches change nothing');
  db.prepare("UPDATE recipients SET enabled=0 WHERE id='a'").run();
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'a').document.records['2000-02-01'].note, '재확인 필요');
  for (const invalid of [{ ...input, settings: { ...input.settings, totalDays: 30 } }, { ...input, settings: { ...input.settings, dates: ['2000-02-30'] } }, { recipientId: 'a', version: 4, kind: 'day', date: '2000-02-30', checked: true, note: '' }, { recipientId: 'a', version: 4, kind: 'day', date: '2999-02-01', checked: true, note: '' }]) {
    await assert.rejects(async () => store.saveRfid(invalid.date?.startsWith('2999') ? '2999-02' : '2000-02', invalid, current), { status: 400 });
  }
  await assert.rejects(async () => store.saveRfid('2000-02', { ...input, recipientId: 'missing' }, current), { status: 404 });
  const from=Date.parse('2000-02-01T10:00:00Z')/1000
  const entry={number:'L1',from,to:from+3600,start:from,end:null,kind:'시작전송',worker:'W',line:3,file:'before.xlsx'}
  const review={recipientId:'b',kind:'review',version:1,entry,note:'방문기록 대조'}
  const save=body=>store.saveRfid('2000-02',body,current)
  await assert.rejects(async()=>save({...review,note:' '}),{status:400})
  await save(review)
  await assert.rejects(async()=>save(review),{status:409})
  const check={recipientId:'b',kind:'day',version:2,date:'2000-02-01',checked:true,note:'기존 확인',tags:[entry]}
  await assert.rejects(async()=>save({...check,date:'2000-02-02'}),{status:400})
  await save(check)
  const resolve={...review,kind:'resolve',index:0,version:3,note:'종료 전송 보완'}
  await assert.rejects(async()=>save(resolve),{status:400})
  const after={...entry,file:'after.xlsx',end:entry.to,kind:'전송수정'}
  await assert.rejects(async()=>save({...resolve,entry:{...after,end:entry.to+1801}}),{status:400})
  await save({...resolve,entry:after})
  const saved=(await store.rfidMonth('2000-02')).rows.find(r=>r.id==='b').document
  assert.equal(saved.reviews[0].reason,review.note)
  assert.equal(saved.reviews[0].completion.note,resolve.note)
  assert.equal(saved.reviews[0].completion.after.end,entry.to)
  assert.equal(saved.records['2000-02-01'].note,'기존 확인')
  assert.equal(saved.records['2000-02-01'].tags[0].kind,'시작전송')
  await assert.rejects(async()=>save({...resolve,entry:after,version:4}),{status:400})
  // A verified one-day worker can be added. A manual removal survives subsequent imports.
  db.prepare("UPDATE recipients SET enabled=1,long_term_care_number=? WHERE id='a'").run(visit.number);
  const month='2000-03';
  const condition={recipientId:'a',matchingStatus:'active',documentStatus:'confirmed',
    serviceType:'방문요양',familyCare:false,effectiveStartDate:month+'-01',effectiveEndDate:month+'-31'};
  for(const id of ['직원','주말','추가']){
    db.prepare('INSERT INTO employment_contracts VALUES(?,?,?,?,1,0,?,?,?)').run(id,id,'1970-01-01','요양보호사',
      month+'-01',month+'-31',JSON.stringify({conditions:[condition]}));
  }
  const record=(day,worker)=>({...visit,worker,name:'A',start:month+'-'+day+' 09:00:00',end:month+'-'+day+' 10:00:00'});
  const upload=(version,rows)=>store.saveTransfers(month,{version,rows,confirmChanges:true},current);
  const get=async()=> (await store.recipientServiceMonth(month)).rows.find(p=>p.id==='a');
  const info=async()=> (await store.transferMonth(month,null,true)).matching;
  const incoming=[record('01','직원'),record('02','직원'),record('03','주말')];
  assert.equal((await upload(0,incoming)).addedAssignments,2);
  assert.equal((await get()).checked,true);
  assert.equal((await get()).workers.length,2);
  assert.equal((await info()).decisions.filter(d=>d.classification==='대체 후보').length,1);
  assert.equal((await upload(1,incoming)).version,1);
  assert.equal((await info()).history.length,1);
  assert.ok((await info()).decisions.every(d=>d.source==='RFID 자동 1회차'));
  const mainWorker={workerId:'직원',serviceType:'가족'};
  await store.saveServiceMonthChanges(month,{version:1,recipientIds:['a'],workerAssignments:[{recipientId:'a',workers:[mainWorker]}]},current);
  const expanded=[...incoming,record('04','추가')];
  assert.equal((await upload(1,expanded)).addedAssignments,1);
  assert.deepEqual((await get()).workers.map(w=>[w.workerId,w.serviceType]),[['직원','가족'],['추가','방문']]);
  assert.ok((await info()).decisions.some(d=>d.reason==='직접 해제한 배정'));
  assert.ok((await info()).decisions.some(d=>d.reason==='배정 구분 확인'));
  const corrected=[...incoming,{...expanded[3],active:false}];
  await upload(2,corrected);
  assert.equal((await upload(3,corrected)).version,3);
  const manual=(await info()).history[1];
  assert.equal(manual.recipientId,'a');
  assert.deepEqual(manual.changes.find(c=>c.workerId==='주말'),{workerId:'주말',before:'방문',after:'미배정'});
  assert.equal((await get()).workers.length,2);
  assert.deepEqual((await info()).stale,[{name:'A',worker:'추가'}]);
  assert.deepEqual((await info()).history.map(h=>h.source),['RFID 자동 2회차','직접 변경','RFID 자동 1회차']);
  await store.saveServiceMonthChanges(month,{version:3,recipientIds:[]},current);
  assert.equal((await upload(3,[...expanded,record('05','직원')])).addedAssignments,0);
  assert.equal((await get()).checked,false);
  db.exec("CREATE TRIGGER reject_link BEFORE INSERT ON service_assignment_events BEGIN SELECT RAISE(ABORT,'rollback'); END");
  db.prepare('UPDATE employment_contracts SET contract_end_date=?,work_conditions=?').run('2000-04-30',JSON.stringify({conditions:[{...condition,effectiveEndDate:'2000-04-30'}]}));
  await assert.rejects(store.saveTransfers('2000-04',{version:0,rows:[{...record('01','직원'),start:'2000-04-01 09:00:00',end:'2000-04-01 10:00:00'}]},current),/rollback/);
  assert.equal((await store.transferMonth('2000-04')).version,0);
  assert.equal((await store.recipientServiceMonth('2000-04')).version,0);
  db.exec("CREATE TRIGGER reject_rfid BEFORE UPDATE ON work_rfid_months BEGIN SELECT RAISE(ABORT,'rollback'); END");
  await assert.rejects(async () => store.saveRfid('2000-02', { ...input, version: 4 }, current), /rollback/);
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'a').document.version, 4);
  assert.match(readFileSync(new URL('../server/postgres/schema.sql', import.meta.url), 'utf8'), /ALTER TABLE work_rfid_months ENABLE ROW LEVEL SECURITY/);
});

for (const mode of ['sqlite', 'postgres-adapter']) test(`${mode}: RFID bulkCheck checks every recipient on clean weekdays and skips days with open issues`, async t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT DEFAULT 'L1',is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',reduction_type TEXT DEFAULT '일반'); INSERT INTO recipients(id,name,operational_name,enabled) VALUES('a','A','',1),('b','B','',1),('c','C','',1); CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  const bridge = { async connect() { return { async query(sql, params = []) {
    if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) { db.exec(sql); return { rows: [] }; }
    const values = [], converted = sql.replace(/ FOR UPDATE$/, '').replace(/\$(\d+)/g, (_, n) => { values.push(params[Number(n) - 1]); return '?'; });
    const rows = db.prepare(converted).all(...values); return { rows, rowCount: rows.length };
  }, release() {} }; } };
  if (mode === 'postgres-adapter') db.exec(readFileSync(new URL('../server/work-task-schema.sql', import.meta.url), 'utf8') + readFileSync(new URL('../server/work-journal-schema.sql', import.meta.url), 'utf8')+readFileSync(new URL('../server/care-settings-schema.sql',import.meta.url),'utf8')+'CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);');
  const store = mode === 'sqlite' ? createSqliteWorkStore(db, () => true) : createPostgresWorkStore(bridge, () => true);
  const current = { me: { id: 'tester' } };
  const save = body => store.saveRfid('2000-02', body, current);
  const at = (d, h) => Date.parse(`2000-02-${d}T${h}:00:00Z`) / 1000;
  const ok = d => ({ from: at(d, '09'), to: at(d, '10'), start: at(d, '09'), end: at(d, '10'), worker: 'W', kind: '자동전송', line: 3 });
  // a: 1일 정상, 2일 종료미전송(이상) / b: 1일 기록만 / c: 기록 없음
  await save({ recipientId: 'a', version: 0, kind: 'days', days: [{ date: '2000-02-01', checked: false, note: '메모', tags: [ok('01')] }, { date: '2000-02-02', checked: false, note: '', tags: [{ ...ok('02'), end: null, kind: '시작전송' }] }] });
  await save({ recipientId: 'b', version: 0, kind: 'day', date: '2000-02-01', checked: false, note: '' });
  const versions = async () => Object.fromEntries((await store.rfidMonth('2000-02')).rows.map(r => [r.id, r.document.version]));
  const before = await versions();
  // 3일: 파일에서 올라온 c의 정상 태그로 기록이 생긴다. 4일: 아무 기록도 없는 날.
  const body = { kind: 'bulkCheck', dates: ['2000-02-01', '2000-02-02', '2000-02-03', '2000-02-04'], versions: before, tags: { c: { '2000-02-03': [ok('03')] } } };
  await assert.rejects(save({ ...body, versions: { ...before, a: 0 } }), { status: 409 });
  assert.deepEqual(await versions(), before, 'conflict changes nothing');
  for (const dates of [[], ['2000-02-05'], ['2000-02-30'], 'x']) await assert.rejects(save({ ...body, dates }), { status: 400 });
  await assert.rejects(store.saveRfid('2999-02', { ...body, dates: ['2999-02-01'], tags: {} }, current), { status: 400 });
  const result = await save(body);
  assert.deepEqual(result.checked, ['2000-02-01', '2000-02-03']);
  assert.deepEqual(result.skipped, { issue: ['2000-02-02'], holiday: [] });
  assert.deepEqual(result.checkedEmpty, ['2000-02-04']);
  assert.deepEqual(db.prepare('SELECT month,date,checked_by FROM work_rfid_checked_days').all().map(r => ({ ...r })), [{ month: '2000-02', date: '2000-02-04', checked_by: 'tester' }]);
  const after = Object.fromEntries((await store.rfidMonth('2000-02')).rows.map(r => [r.id, r.document]));
  assert.equal(after.a.records['2000-02-01'].checked, true);
  assert.equal(after.a.records['2000-02-01'].note, '메모');
  assert.equal(after.a.records['2000-02-02'].checked, false);
  assert.equal(after.b.records['2000-02-01'].checked, true);
  assert.equal(after.c.records['2000-02-03'].checked, true);
  assert.equal(after.c.records['2000-02-03'].tags.length, 1);
  assert.deepEqual([after.a.version, after.b.version, after.c.version], [before.a + 1, before.b + 1, 1]);
  assert.equal(result.documents.a.version, after.a.version);
  // 수정 근거가 대기 중인 날은 태그가 정상으로 바뀌어 있어도 건너뛴다.
  const entry = { ...ok('07'), end: null, kind: '시작전송', number: 'L1', file: 'f.xlsx' };
  await save({ recipientId: 'b', version: after.b.version, kind: 'review', entry, note: '근거' });
  const again = await save({ kind: 'bulkCheck', dates: ['2000-02-07'], versions: await versions(), tags: { b: { '2000-02-07': [ok('07')] } } });
  assert.deepEqual(again.skipped.issue, ['2000-02-07']);
  // 설정에서 더한 공휴일은 기록이 있어도 점검 대상에서 뺀다.
  await store.saveCareSettings('2000', { version: 0, holidays: { added: ['2000-02-08'] } }, current);
  const holiday = await save({ kind: 'bulkCheck', dates: ['2000-02-08'], versions: await versions(), tags: { a: { '2000-02-08': [ok('08')] } } });
  assert.deepEqual([holiday.checked, holiday.checkedEmpty, holiday.skipped.holiday], [[], [], ['2000-02-08']]);
  assert.equal((await store.rfidMonth('2000-02')).rows.find(r => r.id === 'a').document.records['2000-02-08'], undefined);
});

for (const mode of ['sqlite', 'postgres-adapter']) test(`${mode}: bulkCheck blocks a plan mismatch only when plan data was compared`, async t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec("CREATE TABLE recipients(assigned_backoffice_user_id TEXT,phone TEXT,representative_phone TEXT,id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,birth_date TEXT,service_start_date TEXT,service_end_date TEXT,enabled INTEGER,long_term_care_number TEXT DEFAULT 'L1',is_draft INTEGER DEFAULT 0,care_grade TEXT DEFAULT '',reduction_type TEXT DEFAULT '일반'); INSERT INTO recipients(id,name,operational_name,enabled) VALUES('a','A','',1); CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,job_title TEXT,enabled INTEGER,is_draft INTEGER,contract_start_date TEXT,contract_end_date TEXT,work_conditions TEXT);");
  const bridge = { async connect() { return { async query(sql, params = []) {
    if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) { db.exec(sql); return { rows: [] }; }
    const values = [], converted = sql.replace(/ FOR UPDATE$/, '').replace(/\$(\d+)/g, (_, n) => { values.push(params[Number(n) - 1]); return '?'; });
    const rows = db.prepare(converted).all(...values); return { rows, rowCount: rows.length };
  }, release() {} }; } };
  if (mode === 'postgres-adapter') db.exec(readFileSync(new URL('../server/work-task-schema.sql', import.meta.url), 'utf8') + readFileSync(new URL('../server/work-journal-schema.sql', import.meta.url), 'utf8')+readFileSync(new URL('../server/care-settings-schema.sql',import.meta.url),'utf8')+'CREATE TABLE staff_directory_profiles(id TEXT PRIMARY KEY,anchor_contract_id TEXT,payload TEXT);');
  const store = mode === 'sqlite' ? createSqliteWorkStore(db, () => true) : createPostgresWorkStore(bridge, () => true);
  const current = { me: { id: 'tester' } };
  const at = (d, h, m = '00') => Date.parse(`2000-02-${d}T${h}:${m}:00Z`) / 1000;
  // 시작이 계획보다 45분 늦음 → checkRfid '계획 불일치'
  const late = d => ({ from: at(d, '09'), to: at(d, '10'), start: at(d, '09', '45'), end: at(d, '10'), worker: 'W', kind: '자동전송', line: 3 });
  const versions = async () => Object.fromEntries((await store.rfidMonth('2000-02')).rows.map(r => [r.id, r.document.version]));
  const fileOnly = await store.saveRfid('2000-02', { kind: 'bulkCheck', dates: ['2000-02-01'], versions: await versions(), tags: { a: { '2000-02-01': [late('01')] } } }, current);
  assert.deepEqual(fileOnly.checked, ['2000-02-01']);
  const withPlan = await store.saveRfid('2000-02', { kind: 'bulkCheck', dates: ['2000-02-02'], versions: await versions(), tags: { a: { '2000-02-02': [{ ...late('02'), planned: true }] } } }, current);
  assert.deepEqual(withPlan.skipped.issue, ['2000-02-02']);
  assert.equal(withPlan.documents.a, undefined);
});
