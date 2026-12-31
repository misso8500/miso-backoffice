import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createSqliteWorkStore} from '../server/work-task-stores.mjs';
import {checkLedger,paperRowCount,LEDGER_ROWS_PER_PAGE} from '../shared/sign-ledger.mjs';

// 확인대장. 지어낸 이름만 쓴다.
function setup(t){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec('CREATE TABLE recipients(id TEXT PRIMARY KEY,name TEXT,operational_name TEXT,is_draft INTEGER,enabled INTEGER);CREATE TABLE employment_contracts(id TEXT PRIMARY KEY,worker_name TEXT,worker_birth_date TEXT,resident_registration_number TEXT,job_title TEXT,contract_start_date TEXT,contract_end_date TEXT,enabled INTEGER,is_draft INTEGER);');
  return {store:createSqliteWorkStore(db,()=>true),current:{me:{id:'u1',name:'가상담당'}},other:{me:{id:'u2',name:'다른담당'}}};
}
const ledger=(o={})=>({title:'2027년 급여제공계획 설명 확인',content:'설명 듣고 확인하였습니다.',period:'2027. 1. 2. ~ 1. 15.',manager:'사회복지사 가상담당',issuedOn:'2027-01-15',
  rows:[{date:'1/2',item:'급여제공계획 설명',recipient:'가상하나',signer:'가상하나',relation:'본인'},{date:'',item:'급여제공계획 설명',recipient:'가상둘',signer:'',relation:''}],...o});

test('확인대장을 만들고 고치고 지운다(버전 확인)',async t=>{
  const {store,current,other}=setup(t);
  const requestId=randomUUID();
  const made=await store.saveSignLedger(null,{...ledger(),requestId},current);
  assert.equal(made.id,requestId);assert.equal(made.version,1);assert.equal(made.rows.length,2);
  // 같은 요청을 다시 보내면 그대로 돌려주고, 다른 내용이면 409.
  assert.equal((await store.saveSignLedger(null,{...ledger(),requestId},current)).version,1);
  await assert.rejects(store.saveSignLedger(null,{...ledger({title:'다른 제목'}),requestId},current),{status:409});
  await assert.rejects(store.saveSignLedger(null,{...ledger(),requestId},other),{status:409});
  const list=await store.signLedgerList();
  assert.deepEqual(list.ledgers.map(l=>[l.title,l.rows,l.named,l.version]),[['2027년 급여제공계획 설명 확인',2,2,1]]);
  const edited=await store.saveSignLedger(made.id,{...ledger({title:'고친 제목'}),version:1},current);
  assert.equal(edited.version,2);assert.equal(edited.title,'고친 제목');
  await assert.rejects(store.saveSignLedger(made.id,{...ledger(),version:1},current),{status:409});
  assert.equal((await store.signLedgerDetail(made.id)).title,'고친 제목');
  await assert.rejects(store.deleteSignLedger(made.id,{version:1}),{status:409});
  await store.deleteSignLedger(made.id,{version:2});
  await assert.rejects(store.signLedgerDetail(made.id),{status:404});
  assert.equal((await store.signLedgerList()).ledgers.length,0);
});

test('입력 검사: 제목 필수, 길이, 관계 목록, 날짜, 줄 수',async t=>{
  const {store,current}=setup(t);
  await assert.rejects(store.saveSignLedger(null,{...ledger({title:'  '}),requestId:randomUUID()},current),{status:400,message:'제목을 써 주세요.'});
  await assert.rejects(store.saveSignLedger(null,{...ledger({rows:[{relation:'친구'}]}),requestId:randomUUID()},current),{status:400,message:'관계를 확인해 주세요.'});
  await assert.rejects(store.saveSignLedger(null,{...ledger({issuedOn:'1/15'}),requestId:randomUUID()},current),{status:400});
  await assert.rejects(store.saveSignLedger(null,{...ledger({rows:Array(301).fill({})}),requestId:randomUUID()},current),{status:400});
  await assert.rejects(store.saveSignLedger(null,{...ledger({title:'가'.repeat(81)}),requestId:randomUUID()},current),{status:400});
  await assert.rejects(store.saveSignLedger(null,ledger(),current),{status:400});
  // 앞뒤 공백은 지우고 빠진 칸은 빈 글자로 채운다.
  assert.deepEqual(checkLedger({title:' 제목 ',rows:[{recipient:' 가상셋 '}]}),{title:'제목',content:'',period:'',manager:'',issuedOn:'',rows:[{date:'',item:'',recipient:'가상셋',signer:'',relation:''}]});
});

test('종이 줄 수는 한 쪽(18줄) 단위',()=>{
  assert.equal(LEDGER_ROWS_PER_PAGE,18);
  assert.deepEqual([0,1,18,19,36,37].map(paperRowCount),[18,18,18,36,36,54]);
});

test('PostgreSQL 스키마에 확인대장 표와 RLS가 있다',()=>{
  const schema=readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8');
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS work_sign_ledgers'));
  assert.ok(schema.includes('ALTER TABLE work_sign_ledgers ENABLE ROW LEVEL SECURITY'));
  assert.ok(schema.includes('REVOKE ALL ON TABLE work_sign_ledgers FROM anon, authenticated'));
});
