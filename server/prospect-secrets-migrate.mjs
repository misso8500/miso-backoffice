// 평문으로 저장된 잠재고객 주민번호를 암호화한다.
//   node server/prospect-secrets-migrate.mjs            건수만 확인
//   node server/prospect-secrets-migrate.mjs --apply    실제 변경 (DB 백업 후 실행)
// 대상은 DATABASE_URL(PostgreSQL)이며, --sqlite <파일>을 주면 그 SQLite 파일이다.
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import pg from 'pg';
import {loadEnv} from './load-env.mjs';
import {migrateProspectSecrets} from './prospect-secrets.mjs';

loadEnv(join(dirname(fileURLToPath(import.meta.url)),'..'));
const args=process.argv.slice(2),apply=args.includes('--apply'),at=args.indexOf('--sqlite'),file=at>=0?args[at+1]:null;
if(at>=0&&(!file||!existsSync(file)))throw Error('--sqlite 뒤에 실제 DB 파일 경로를 적어 주세요.');
if(!file&&!process.env.DATABASE_URL)throw Error('DATABASE_URL이 없습니다.');
let count;
if(file){
 const db=new DatabaseSync(file);const q=async(sql,values=[])=>{const list=[],text=sql.replace(/\$(\d+)/g,(_,n)=>{list.push(values[n-1]);return '?';});return {rows:db.prepare(text).all(...list)};};
 db.exec('BEGIN IMMEDIATE');try{count=await migrateProspectSecrets(q,{apply});db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}finally{db.close();}
}else{
 const client=new pg.Client({connectionString:process.env.DATABASE_URL});await client.connect();
 const q=(sql,values)=>client.query(sql,values);q.forUpdate=' FOR UPDATE';
 try{await client.query('BEGIN');count=await migrateProspectSecrets(q,{apply});await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{await client.end();}
}
console.log(`${apply?'암호화함':'암호화할 대상'}: 잠재고객 ${count.prospects}명, 수정 이력 ${count.events}건`);
