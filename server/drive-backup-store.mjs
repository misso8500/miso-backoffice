import {createHmac,createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,writeFileSync,renameSync,statfsSync,existsSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const snapshotName=/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-[a-f0-9]{16}$/;
const digest=/^[a-f0-9]{64}$/;
const requireValue=(condition,message)=>{if(!condition)throw Error(message);};
function secure(path,directory=false){
  const stat=lstatSync(path);
  requireValue((directory?stat.isDirectory():stat.isFile())&&stat.uid===process.getuid()&&!(stat.mode&0o077),'unsafe-permissions');
}
function ensure(path){
  mkdirSync(path,{recursive:true,mode:0o700});
  secure(path,true);
}
function space(path,bytes){
  const {bavail,bsize}=statfsSync(path);
  requireValue(bavail*bsize>bytes+300*1024**2,'low-space');
}
function write(path,bytes){
  writeFileSync(path,bytes,{flag:'wx',mode:0o600,flush:true});
}
function publish(path,bytes){
  const temp=path+'.'+randomUUID()+'.partial';
  write(temp,bytes);
  renameSync(temp,path);
}
function seal(key,label,data){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from('MISO-DRIVE-1/'+label));
  const body=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
function open(key,label,path){
  secure(path);
  const data=readFileSync(path);
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  decipher.setAAD(Buffer.from('MISO-DRIVE-1/'+label));
  decipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]);
}

export function driveStore(root,keyFile,initialize=false){
  const objects=join(root,'objects'),snapshots=join(root,'snapshots');
  if(initialize){
    for(const dir of [root,objects,snapshots,dirname(keyFile)])ensure(dir);
    if(!existsSync(keyFile)){
      requireValue(!readdirSync(objects).length&&!readdirSync(snapshots).length,'key-missing');
      write(keyFile,randomBytes(32));
    }
  }
  for(const path of [root,objects,snapshots,dirname(keyFile)])secure(path,true);
  secure(keyFile);
  const key=readFileSync(keyFile);
  requireValue(key.length===32,'key-size');
  const objectPath=id=>join(objects,createHmac('sha256',key).update('object/'+id).digest('hex')+'.miso');
  function readObject(file){
    requireValue(digest.test(file.hash),'invalid-object');
    const bytes=open(key,'file/'+file.hash,objectPath(file.hash));
    requireValue(bytes.length===file.size&&hash(bytes)===file.hash,'file-mismatch');
    return bytes;
  }
  function manifest(name){
    requireValue(snapshotName.test(name),'invalid-snapshot');
    const value=JSON.parse(open(key,'snapshot/'+name,join(snapshots,name+'.miso')).toString());
    requireValue(value.name===name&&value.files.length>0,'empty-snapshot');
    return value;
  }
  function latest(){
    const pointer=join(root,'last-success');
    secure(pointer);
    return readFileSync(pointer,'utf8').trim();
  }
  function verify(name=latest()){
    const snapshot=manifest(name);
    for(const file of snapshot.files)readObject(file);
    return summary(snapshot);
  }
  function summary({name,files,folders,issues,createdAt,removed}){
    return {name,createdAt,files:files.length,folders,bytes:files.reduce((n,f)=>n+f.size,0),
      issues:issues.length,removed,verified:true};
  }
  async function capture(sources){
    const createdAt=new Date().toISOString();
    const name=createdAt.replaceAll(':','-')+'-'+randomBytes(8).toString('hex');
    const files=[],issues=[];
    const previous=existsSync(join(root,'last-success'))?manifest(latest()).files:[];
    let folders=0;
    for(const source of sources){
      const {scope,owner}=source;
      let reader,tree;
      try{
        reader=await source.reader();
        if(!reader)continue;
        tree=await reader.tree();
        folders++;
      }catch{issues.push({scope,owner,reason:'folder'});continue;}
      const seen=new Set();
      for(const file of tree.files){
        if(seen.has(file.id))continue;
        seen.add(file.id);
        let result;
        try{
          result=await reader.file(file.id);
          if(!result.bytes.length||result.mimeType!==file.mimeType||
            (file.size!=null&&Number(file.size)!==result.bytes.length))throw Error('changed');
        }catch{issues.push({scope,owner,id:file.id,reason:'file'});continue;}
        const {bytes}=result;
        const id=hash(bytes),path=objectPath(id);
        if(!existsSync(path)){
          space(root,bytes.length);
          publish(path,seal(key,'file/'+id,bytes));
        }
        files.push({scope,owner,folderId:tree.folderId,folderName:tree.folderName,id:file.id,path:file.path,name:file.name,
          mimeType:file.mimeType,hash:id,size:bytes.length});
      }
      for(const id of source.expected??[])if(!seen.has(id))issues.push({scope,owner,id,reason:'missing'});
    }
    requireValue(files.length,'no-files');
    const identity=f=>JSON.stringify([f.scope,f.owner,f.id]);
    const present=new Set(files.map(identity));
    const removed=previous.filter(f=>!present.has(identity(f))).length;
    const snapshot={name,createdAt,files,folders,issues,removed};
    const encoded=Buffer.from(JSON.stringify(snapshot));
    space(root,encoded.length);
    publish(join(snapshots,name+'.miso'),seal(key,'snapshot/'+name,encoded));
    const checked=verify(name);
    if(!issues.length)publish(join(root,'last-success'),name+'\n');
    return checked;
  }
  function restore(name=latest()){
    const data=manifest(name);
    space(root,summary(data).bytes);
    // Drive names are metadata only. Even duplicate names and path separators are safe.
    const restoreDir=join(dirname(root),'drive-restores');
    ensure(restoreDir);
    const out=mkdtempSync(join(restoreDir,'restore-'));
    try{
      const index=data.files.map((file,i)=>{
        const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'})[file.mimeType]
          ??file.name.match(/\.(hwp|hwpx|docx?|xlsx?|pptx?)$/i)?.[1]??'bin';
        const local=String(i+1).padStart(6,'0')+'.'+ext;
        const path=join(out,local);
        write(path,readObject(file));
        requireValue(hash(readFileSync(path))===file.hash,'restore-mismatch');
        return {...file,local};
      });
      write(join(out,'index.json'),JSON.stringify({...data,files:index},null,2));
      return {...summary(data),out};
    }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  }
  return {capture,verify,restore,latest};
}
