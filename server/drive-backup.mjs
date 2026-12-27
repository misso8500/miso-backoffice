import {backupRoot as root,backupKey as key,reportBackup} from './drive-backup-status.mjs';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {driveStore} from './drive-backup-store.mjs';
import {loadEnv} from './load-env.mjs';

process.umask(0o077);
const [command,name,...extra]=process.argv.slice(2);
let reporting=false;
let stage='명령 확인';
try{
  if(!['backup','verify','restore'].includes(command)||extra.length||(command==='backup'&&name))throw Error();
  stage='보관 폴더 및 키 확인';
  const store=driveStore(root,key,command==='backup');
  let result;
  if(command==='backup'){
    reporting=true;
    reportBackup(root,'running');
    stage='백업 대상 조회';
    loadEnv(fileURLToPath(new URL('../',import.meta.url)));
    const {readSources}=await import('./drive-backup-sources.mjs');
    const sources=await readSources(process.env);
    stage='원본 백업 및 검증';
    result=await store.capture(sources);
    reportBackup(root,result.issues?'partial':'complete',result);
    reporting=false;
  }else{
    stage=command==='restore'?'새 폴더 복원':'오프라인 검증';
    result=command==='restore'?store.restore(name):store.verify(name);
  }
  console.log(new Date().toISOString(),result.name,'폴더',result.folders,'파일',result.files,
    '바이트',result.bytes,'실패',result.issues,'이전 목록에서 사라짐',result.removed);
  if(result.out)console.log('복원 폴더',result.out);
  if(result.issues){stage='일부 자료 미보관 · 저장한 파일만 검증됨';throw Error();}
  console.log('파일 검증 완료');
}catch(e){
  if(reporting)try{reportBackup(root,'failed');}catch{}
  const reason=({'key-missing':'키 없음','low-space':'공간 부족','no-files':'대상 파일 없음',
    'unsafe-permissions':'경로 권한 확인','source-config':'DB 연결 설정 확인'})[e.message];
  console.error(new Date().toISOString(),'Drive 작업 실패',stage,reason??'');
  if(process.env.MISO_NOTIFY==='1'&&process.platform==='darwin'){
    try{execFileSync('/usr/bin/osascript',['-e','display notification "Drive 백업 로그를 확인하세요." with title "미소 백오피스"']);}catch{}
  }
  process.exitCode=1;
}
