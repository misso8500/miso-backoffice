import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

export const backupRoot=join(homedir(),'Library/Application Support/MisoBackoffice/drive-backups');
export const backupKey=join(homedir(),'.config/miso-backoffice/drive-backup.key');

function publicReport(value){
  if(!value||!['complete','partial','failed','running'].includes(value.state)||
    !Number.isFinite(Date.parse(value.at)))return null;
  const report={state:value.state,at:new Date(value.at).toISOString()};
  for(const field of ['files','folders','bytes','issues','removed']){
    if(Number.isSafeInteger(value[field])&&value[field]>=0)report[field]=value[field];
  }
  return report;
}
export function backupStatus(root=backupRoot){
  try{
    const status=JSON.parse(readFileSync(join(root,'status.json'),'utf8'));
    return {last:publicReport(status.last),success:publicReport(status.success)};
  }catch(e){
    if(e.code==='ENOENT')return {last:null,success:null};
    throw Error('backup-status');
  }
}
export function reportBackup(root,state,result={}){
  const last=publicReport({...result,state,at:new Date().toISOString()});
  const success=state==='complete'?last:backupStatus(root).success;
  const temp=join(root,randomUUID()+'.partial');
  writeFileSync(temp,JSON.stringify({last,success}),{flag:'wx',mode:0o600,flush:true});
  renameSync(temp,join(root,'status.json'));
}
