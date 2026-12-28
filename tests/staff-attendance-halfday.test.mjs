import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createSqliteWorkStore, createPostgresWorkStore } from '../server/work-task-stores.mjs';
import { appendExecutionCandidates, documentDraft } from '../shared/staff-records.mjs';
import { fiscalLeaveGrant } from '../server/staff-leave-accrual.mjs';
import { recurrenceToday } from '../shared/work-recurrence.mjs';


// Ruling K: a half day is stored as kind 'leave', leaveDays 0.5, with the worked times and hours kept.
test('sqlite: a half-day leave row with times and hours saves, confirms and counts 0.5 leave', async t => {
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,contract_start_date TEXT,contract_end_date TEXT,is_draft INTEGER,enabled INTEGER);`);
 const store=createSqliteWorkStore(db,()=>true);
 const a=await store.members({id:'a',email:'a@example.com',name:'직원 A'},['a@example.com','b@example.com']),b=await store.members({id:'b',email:'b@example.com',name:'직원 B'},['a@example.com','b@example.com']);
 const profile={staffId:a.assignees[0].id,name:'직원 A',organization:'기존 기관',jobTitle:'사회복지사',startTime:'09:00',endTime:'18:00',hours:8,version:0};
 await store.saveRecordProfile(profile,a);
 await store.saveLeaveAccount('2026',{version:0,granted:15,openingUsed:0},a);
 const month=await store.recordMonth('attendance','2026-08',a);
 const payload=structuredClone(month.document.payload);payload.rows.forEach(row=>Object.assign(row,{kind:'off',start:'',end:'',hours:0,leaveDays:1,reviewed:true}));
 Object.assign(payload.rows[2],{kind:'leave',start:'13:30',end:'18:00',hours:4,leaveDays:0.5});
 const saved=await store.saveRecordMonth('attendance','2026-08',{action:'save',version:0,payload,sourceHash:month.sourceHash},a);
 assert.deepEqual((({kind,start,end,hours,leaveDays})=>({kind,start,end,hours,leaveDays}))(saved.payload.rows[2]),{kind:'leave',start:'13:30',end:'18:00',hours:4,leaveDays:0.5});
 const confirmed=await store.saveRecordMonth('attendance','2026-08',{action:'confirm',version:saved.version,payload,sourceHash:month.sourceHash},a);
 assert.equal(confirmed.status,'confirmed');
 assert.equal((await store.leaveLedger('2026',a)).totals.used,0.5);
});
