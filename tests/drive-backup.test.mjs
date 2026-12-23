import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync,chmodSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {driveStore} from '../server/drive-backup-store.mjs';
import {readSources} from '../server/drive-backup-sources.mjs';
import {reportBackup,backupStatus} from '../server/drive-backup-status.mjs';

function setup(t){
  const home=mkdtempSync(join(tmpdir(),'miso-backup-test-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const root=join(home,'Library/Application Support/MisoBackoffice/drive-backups');
  const key=join(home,'.config/miso-backoffice/drive-backup.key');
  return {root,key,home,store:driveStore(root,key,true)};
}
const source=(values,expected=[])=>({scope:'recipient',owner:'private-person',expected,reader:async()=>({
  tree:async()=>({folderId:'folder',files:Object.keys(values).map(id=>({id,path:'../../',name:'../secret.pdf',mimeType:'application/pdf'}))}),
  file:async id=>({bytes:Buffer.from(values[id]),mimeType:'application/pdf'})
})});

test('증분 보관, 원본 삭제 후 오프라인 복원, 경로 격리 및 중복 이름',async t=>{
  const {store,home,root}=setup(t);
  const first=await store.capture([source({a:'private-text',b:'private-text'})]);
  assert.equal(first.files,2);
  assert.equal(readdirSync(join(root,'objects')).length,1);
  const next=await store.capture([source({a:'changed'})]);
  assert.equal(next.removed,1);
  assert.equal(store.latest(),next.name);
  for(const dir of ['objects','snapshots'])for(const file of readdirSync(join(root,dir))){
    const bytes=readFileSync(join(root,dir,file));
    for(const value of ['private-text','private-person','secret.pdf'])assert(!bytes.includes(value));
  }
  const restored=store.restore(first.name);
  assert.equal(readFileSync(join(restored.out,'000002.pdf'),'utf8'),'private-text');
  assert(!existsSync(join(root,'secret.pdf')));
  const rerun=store.restore();
  assert.notEqual(restored.out,rerun.out);
  assert.equal(readFileSync(join(rerun.out,'000001.pdf'),'utf8'),'changed');
  const result=spawnSync(process.execPath,['server/drive-backup.mjs','verify',first.name],{env:{HOME:home},encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/검증 완료/);
  assert(!result.stdout.includes('private-person'));
});

test('부분 실패는 성공본을 밀어내지 않고 검사·복원 가능하다',async t=>{
  const {store,root}=setup(t);
  const first=await store.capture([source({a:'a',b:'b'})]);
  const partial=await store.capture([source({a:'a',c:null},['b']),{scope:'staff',owner:'staff',reader:()=>{throw Error('forbidden');}}]);
  assert.equal(partial.issues,3);
  assert.equal(store.latest(),first.name);
  assert.equal(store.verify(partial.name).files,1);
  await assert.rejects(store.capture([source({})]),/no-files/);
  reportBackup(root,'complete',first);
  reportBackup(root,'partial',{...partial,person:'private-person'});
  const result=backupStatus(root);
  assert.equal(result.last.issues,3);
  assert.equal(result.success.files,2);
  assert(!JSON.stringify(result).includes('private-person'));
});

test('변조·유실·키 교체·경로 이탈을 차단하고 실패한 복원 파일을 남기지 않는다',async t=>{
  const {store,root,key}=setup(t);
  const first=await store.capture([source({a:'hello',b:'second'})]);
  assert.throws(()=>store.restore('../../bad'),/invalid-snapshot/);
  const original=readFileSync(key);
  writeFileSync(key,Buffer.alloc(32));
  assert.throws(()=>driveStore(root,key).verify());
  writeFileSync(key,original);
  const objects=join(root,'objects');
  const path=join(objects,readdirSync(objects)[0]);
  const bytes=readFileSync(path);
  bytes[bytes.length-1]^=1;writeFileSync(path,bytes);
  assert.throws(()=>store.verify(first.name));
  assert.throws(()=>store.restore());
  assert.deepEqual(readdirSync(join(root,'..','drive-restores')),[]);
  rmSync(path);
  assert.throws(()=>store.verify());
  chmodSync(key,0o644);
  assert.throws(()=>driveStore(root,key),/unsafe-permissions/);
  rmSync(key);
  assert.throws(()=>driveStore(root,key,true),/key-missing/);
});

test('읽기 전용 SQLite에서 삭제된 수급자를 제외하고 연결된 업무 폴더만 조회한다',async t=>{
  const {home}=setup(t);
  const path=join(home,'source.sqlite');
  const db=new DatabaseSync(path);
  db.exec(`CREATE TABLE recipients(id TEXT);
    CREATE TABLE recipient_deletions(recipient_id TEXT);
    CREATE TABLE recipient_documents(recipient_id TEXT,payload TEXT);
    CREATE TABLE staff_directory_profiles(id TEXT,payload TEXT);
    CREATE TABLE work_prospects(id TEXT,payload TEXT);
    CREATE TABLE work_institution_template_settings(id TEXT,payload TEXT);
    INSERT INTO recipients VALUES('active'),('removed');
    INSERT INTO recipient_deletions VALUES('removed');
    INSERT INTO recipient_documents VALUES ('active','{"folderId":"f","pages":[{"fileId":"one"}]}'),('removed','{}');
    INSERT INTO staff_directory_profiles VALUES ('s','{"driveFolderId":"staff"}');
    INSERT INTO work_prospects VALUES('p','{"driveFolderId":"prospect"}');
    INSERT INTO work_institution_template_settings VALUES('official','{"folderId":"templates"}'),('guidelines','{"folderId":"guide"}');`);
  db.close();
  const sources=await readSources({MISO_DRIVE_BACKUP_SQLITE:path});
  assert.deepEqual(sources.map(s=>s.scope),['recipient','staff','prospect','official','guidelines']);
  assert.deepEqual(sources[0].expected,['one']);
});
