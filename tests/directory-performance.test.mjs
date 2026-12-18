import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractRows, recipientRows } from '../server/postgres/directory.mjs';
import { createPostgresWorkStore } from '../server/work-task-stores.mjs';
import { fixedWorkAssignees } from '../shared/work-assignees.mjs';
import { handleWorkTasks } from '../server/work-tasks.mjs';

test('directory requests use a single parameterized statement each', async () => {
  const calls=[];
  const pool={query:async (sql,args)=>{calls.push({sql,args});return {rows:[]}}};
  await contractRows(pool);
  await contractRows(pool,['c1','c2']);
  await recipientRows(pool,row=>row);
  await recipientRows(pool,row=>row,'r1');
  assert.deepEqual(calls.map(c=>c.args),[[],[['c1','c2']],[],['r1']]);
  assert.match(calls[1].sql,/ANY\(\$1/);
  assert.match(calls[3].sql,/r.id=\$1/);
});

test('known work member checks identity with one read and no write transaction', async () => {
  const user={id:'auth',email:'member@example.org',name:'담당자'};
  const calls=[];
  let released=0;
  const store=createPostgresWorkStore({connect:async()=>({
    async query(sql) {
      calls.push(sql);
      return {rows:[{id:'m',auth_id:user.id,email:user.email,name:user.name},
        {email:'other@example.org',id:'other'},...fixedWorkAssignees.map(a=>({...a,sort_order:a.order}))]};
    },release(){released++;}
  })},()=>true);
  const [current, simultaneous]=await Promise.all([store.members(user,[user.email]),store.members(user,[user.email])]);
  assert.deepEqual(current,simultaneous);
  assert.deepEqual(current.members,[current.me]);
  assert.equal(current.me.id,'m');
  assert.equal(calls.length,1);
  assert.match(calls[0],/^\s*SELECT/);
  assert.equal(released,1);
  await store.members(user,[user.email]);
  assert.equal(calls.length,2,'subsequent requests verify membership again');
});

test('simultaneous context and task requests share recurring generation, retry on failure', async t=>{
  const user={email:'one@example.org',id:'1'};
  const old=process.env.AUTH_ALLOWED_EMAILS;
  process.env.AUTH_ALLOWED_EMAILS=user.email;
  t.after(()=>{if(old===undefined)delete process.env.AUTH_ALLOWED_EMAILS;else process.env.AUTH_ALLOWED_EMAILS=old;});
  let calls=0;
  const store={members:async()=>({me:user}),categories:async()=>[],references:async()=>[],list:async()=>[],
    async ensureRecurring(){calls++;await new Promise(resolve=>setImmediate(resolve));if(calls===1)throw Error('failed')}};
  async function request(route){
    let status;
    await handleWorkTasks({method:'GET',url:'/api/work/'+route},{},(_,code)=>{status=code},store,user);
    return status;
  }
  assert.deepEqual(await Promise.all([request('tasks'),request('context')]),[500,500]);
  assert.equal(calls,1);
  assert.deepEqual(await Promise.all([request('tasks'),request('context')]),[200,200]);
  assert.equal(calls,2);
});

test('each PostgreSQL monthly read issues one statement, keeping business endpoints separate',async()=>{
  const statements=[];
  const store=createPostgresWorkStore({query:async(sql,params)=>{
    statements.push({sql,params});
    return {rows:sql.includes('json_agg(items)')?[{}]:[]};
  }},()=>true);
  const month='2026-10';
  for (const operation of ['payrollMonth','payrollPreviousHours','payrollCopays','rfidMonth','recipientServiceMonth']) {
    const before=statements.length;
    await store[operation](month);
    assert.equal(statements.length,before+1,operation);
    const {sql,params}=statements.at(-1);
    assert.match(sql,/^SELECT /);
    assert.deepEqual(params,[month]);
    assert.ok(!sql.includes(month));
  }
});
