import {recipientReader} from './recipient-documents.mjs';
import {prospectReader} from './prospect-documents.mjs';
import {staffDriveReader} from './staff-drive-documents.mjs';
import {resolveDrivePersonFolder,uniqueDrivePersonName} from './drive-person-folders.mjs';
import {institutionTemplateReader,institutionGuidelineReader} from './institution-resources.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {readFileSync} from 'node:fs';
import pg from 'pg';

const unpack=value=>typeof value==='string'?JSON.parse(value):value;
export async function backupSources(query,env=process.env){
  const sources=[];
  const recipients=await query(`SELECT recipient_id,payload FROM recipient_documents d JOIN recipients r ON r.id=d.recipient_id
    WHERE ${recipientNotDeleted('r')} ORDER BY recipient_id`);
  for(const row of recipients){
    const {folderId,pages}=unpack(row.payload);
    sources.push({scope:'recipient',owner:row.recipient_id,expected:pages.map(p=>p.fileId),
      reader:()=>recipientReader(folderId,env)});
  }
  const profiles=(await query('SELECT id,payload FROM staff_directory_profiles ORDER BY id')).map(row=>({...unpack(row.payload),id:row.id}));
  for(const p of profiles){
    if(!p.driveFolderId&&!env.DRIVE_STAFF_ROOT_IDS?.trim())continue;
    sources.push({scope:'staff',owner:p.id,reader:async()=>{
      const folder=p.driveFolderId||await resolveDrivePersonFolder(p.id,uniqueDrivePersonName(profiles,p.id),'STAFF',env);
      return folder?staffDriveReader(folder,env):null;
    }});
  }
  for(const row of await query('SELECT id,payload FROM work_prospects ORDER BY id')){
    const {driveFolderId,documents=[]}=unpack(row.payload);
    if(driveFolderId)sources.push({scope:'prospect',owner:row.id,expected:documents.map(d=>d.fileId),
      reader:()=>prospectReader(driveFolderId,env)});
  }
  const settings=new Map((await query('SELECT id,payload FROM work_institution_template_settings')).map(row=>[row.id,unpack(row.payload)]));
  for(const [scope,createReader] of [['official',institutionTemplateReader],['guidelines',institutionGuidelineReader]]){
    const id=settings.get(scope)?.folderId??(scope==='official'?env.DRIVE_OFFICIAL_TEMPLATE_FOLDER_ID?.trim():'');
    if(id)sources.push({scope,owner:scope,reader:()=>createReader(id,env)});
  }
  return sources;
}

export async function readSources(env){
  if(env.MISO_DRIVE_BACKUP_SQLITE){
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(env.MISO_DRIVE_BACKUP_SQLITE,{readOnly:true});
    try{
      db.exec('BEGIN');
      return await backupSources(sql=>db.prepare(sql).all(),env);
    }finally{db.close();}
  }
  const url=new URL(env.DATABASE_URL);
  if(!url.hostname.endsWith('.pooler.supabase.com')||url.port!=='5432'||
    !url.username.endsWith('.'+new URL(env.SUPABASE_URL).hostname.split('.')[0]))throw Error('source-config');
  const client=new pg.Client({host:url.hostname,port:5432,database:url.pathname.slice(1),
    user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),
    ssl:{rejectUnauthorized:true,ca:readFileSync(new URL('./postgres/supabase-ca.crt',import.meta.url))},
    connectionTimeoutMillis:12000,query_timeout:30000});
  try{
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return await backupSources(async sql=>(await client.query(sql)).rows,env);
  }finally{await client.end();}
}
