import { execFileSync } from 'node:child_process';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, statfsSync, lstatSync, readdirSync, existsSync } from 'node:fs';
import pg from 'pg';
import { loadEnv } from '../load-env.mjs';

process.umask(0o077);
const root = join(homedir(), 'Library/Application Support/MisoBackoffice');
const backups = join(root,'backups');
const keyFile = join(homedir(),'.config/miso-backoffice/backup.key');
const ca = fileURLToPath(new URL('./supabase-ca.crt',import.meta.url));
const bin = '/opt/homebrew/opt/postgresql@17/bin';
const base = { HOME: homedir(), PATH:'/usr/bin:/bin', LC_ALL:'C' };
const archiveName = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.miso$/;
const magic = Buffer.from('MISO-PG1');
let stage = 'preflight';
function check(value) { if (!value) throw Error(stage); }
function run(name,args,env=base,input) {
  return execFileSync(join(bin,name), args, { env, input, stdio:['pipe','pipe','pipe'], maxBuffer:128*1024**2, timeout:180000 });
}
function ensureSpace() {
  const {bavail,bsize}=statfsSync(root);
  check(bavail*bsize > 300*1024**2);
}
function protect(path) {
  const st=lstatSync(path);
  check(!st.isSymbolicLink() && st.uid===process.getuid() && !(st.mode & 0o077));
}
function save(path,data) {
  const temp=path+'.partial';
  writeFileSync(temp,data,{flag:'wx',flush:true});
  renameSync(temp,path);
}
async function counts(client) {
  const {rows}=await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\"");
  check(rows.length>0);
  const sql=rows.map(({tablename},i)=>`SELECT ${i} AS i,count(*) AS n FROM public.${pg.escapeIdentifier(tablename)}`).join(' UNION ALL ');
  const result=await client.query(sql+' ORDER BY i');
  return rows.map(({tablename},i)=>[tablename,result.rows[i].n]);
}
async function capture(key) {
  stage='source connection';
  loadEnv(process.env.MISO_SOURCE_ROOT || fileURLToPath(new URL('../../',import.meta.url)));
  const u=new URL(process.env.DATABASE_URL);
  check(u.hostname.endsWith('.pooler.supabase.com') && u.port==='5432' &&
    u.username.endsWith('.'+new URL(process.env.SUPABASE_URL).hostname.split('.')[0]));
  const opts={host:u.hostname,port:5432,database:u.pathname.slice(1),user:decodeURIComponent(u.username),password:decodeURIComponent(u.password)};
  const client=new pg.Client({...opts,ssl:{ca:readFileSync(ca),rejectUnauthorized:true},connectionTimeoutMillis:12000});
  let dump,manifest;
  try {
    await client.connect();
    stage='snapshot';
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='30s'");
    const {rows:[{snapshot}]}=await client.query('SELECT pg_export_snapshot() AS snapshot');
    manifest=Buffer.from(JSON.stringify(await counts(client)));
    stage='pg_dump';
    dump=run('pg_dump',['--format=custom','--schema=public','--no-owner','--no-acl','--no-password','--lock-wait-timeout=5s','--snapshot='+snapshot],
      {...base,PGHOST:opts.host,PGUSER:opts.user,PGDATABASE:opts.database,PGPASSWORD:opts.password,PGPORT:'5432',PGSSLMODE:'verify-full',PGSSLROOTCERT:ca,PGCONNECT_TIMEOUT:'12'});
    await client.query('ROLLBACK');
  } finally { await client.end(); }
  stage='encrypt';
  const nonce=randomBytes(12);
  const enc=createCipheriv('aes-256-gcm',key,nonce);
  enc.setAAD(magic);
  const body=Buffer.concat([enc.update(manifest),enc.update(Buffer.from('\n')),enc.update(dump),enc.final()]);
  const name=new Date().toISOString().replaceAll(':','-')+'.miso';
  save(join(backups,name),Buffer.concat([magic,nonce,enc.getAuthTag(),body]));
  console.log('Encrypted',name);
  return name;
}
async function verify(key,name) {
  stage='authenticate archive';
  check(archiveName.test(name));
  const bytes=readFileSync(join(backups,name));
  check(bytes.subarray(0,8).equals(magic));
  const dec=createDecipheriv('aes-256-gcm',key,bytes.subarray(8,20));
  dec.setAAD(magic);
  dec.setAuthTag(bytes.subarray(20,36));
  const data=Buffer.concat([dec.update(bytes.subarray(36)),dec.final()]);
  const end=data.indexOf(10);
  check(end>0);
  const expected=JSON.parse(data.subarray(0,end));
  stage='isolated cluster';
  ensureSpace();
  const dir=mkdtempSync('/private/tmp/miso-restore-');
  const cluster=join(dir,'db');
  const ctl=['-D',cluster,'-w'];
  const env={...base,PGHOST:dir,PGPORT:'5432',PGUSER:'restore_test',PGDATABASE:'postgres'};
  try {
    run('initdb',['-D',cluster,'-U','restore_test','--encoding=UTF8','--locale=C','--auth-local=trust','--auth-host=reject']);
    run('pg_ctl',[...ctl,'-l',join(dir,'server.log'),'-o',`-c listen_addresses='' -k ${dir} -c shared_buffers=16MB`,'start']);
    stage='pg_restore';
    run('pg_restore',['--exit-on-error','--schema=public','--no-owner','--no-acl','--dbname=postgres','--single-transaction'],env,data.subarray(end+1));
    stage='row comparison';
    const local=new pg.Client({host:dir,port:5432,user:'restore_test',database:'postgres',ssl:false});
    try {
      await local.connect();
      check(JSON.stringify(await counts(local))===JSON.stringify(expected));
      console.log('Verified tables',expected.length,'rows',expected.reduce((n,[,v])=>n+Number(v),0));
    } finally { await local.end(); }
  } finally {
    if (existsSync(join(cluster,'postmaster.pid'))) run('pg_ctl',[...ctl,'-m','fast','stop']);
    rmSync(dir,{recursive:true,force:true});
  }
}
try {
  mkdirSync(backups,{recursive:true});
  protect(root); protect(backups);
  const keyDir=join(keyFile,'..');
  mkdirSync(keyDir,{recursive:true});
  protect(keyDir);
  const existing=readdirSync(backups).filter(x=>archiveName.test(x)).sort();
  if (!existsSync(keyFile)) {
    check(!existing.length && !process.argv[2]);
    writeFileSync(keyFile,randomBytes(32),{flag:'wx',flush:true});
  }
  protect(keyFile);
  const key=readFileSync(keyFile);
  check(key.length===32);
  ensureSpace();
  const name=process.argv[2] || await capture(key);
  await verify(key,name);
  if (!existsSync(join(backups,name+'.ok'))) writeFileSync(join(backups,name+'.ok'),'verified\n',{flag:'wx'});
  if (!process.argv[2]) {
    // Keep the latest 30 verified daily copies and one copy per month for 12 months.
    const verified=existing.filter(x=>existsSync(join(backups,x+'.ok'))).concat(name);
    const months=new Set();
    for(const file of verified.reverse()) {
      const monthly=months.size<12 && !months.has(file.slice(0,7));
      months.add(file.slice(0,7));
      if (monthly || verified.indexOf(file)<30) continue;
      rmSync(join(backups,file));
      rmSync(join(backups,file+'.ok'));
    }
    writeFileSync(join(root,'last-success'),name+'\n',{flush:true});
  }
} catch(e) {
  console.error('Backup failed',stage,e.code || e.status || e.name);
  if (e.stderr) console.error('Tool diagnosis',e.stderr.toString().match(/(?:permission denied|does not exist|could not connect|certificate verify failed|already exists|invalid snapshot|No space left on device|unrecognized configuration parameter|unsupported version|not supported|syntax error|authentication failed)/ig)?.slice(0,2));
  if(process.env.MISO_NOTIFY==='1') {
    try {
      execFileSync('/usr/bin/osascript',['-e','display notification "백업 또는 복구 검사에 실패했습니다. 저장 공간과 백업 로그를 확인하세요." with title "미소 백오피스"']);
    } catch { console.error('Notification unavailable'); }
  }
  process.exitCode=1;
}
