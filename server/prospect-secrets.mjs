import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {workError} from './work-tasks.mjs';

// 잠재고객의 주민번호와 질환 여부는 AES-256-GCM 암호문(payload.secure)으로만 저장한다.
// 고객 id를 함께 인증해서 다른 고객의 암호문을 옮겨 붙여도 풀리지 않는다.
const personKeys=['residentRegistrationNumber','contactResidentRegistrationNumber'],applicationKeys=['agentResidentNumber','infectious','mental'];
function secretKey(env){
 const raw=env.PROSPECT_IDENTITY_KEY?.trim();if(!raw)return null;
 const key=Buffer.from(raw,'base64');
 if(key.length!==32)throw workError(500,'주민번호 암호화 키 설정(PROSPECT_IDENTITY_KEY)을 확인해 주세요.');
 return key;
}
export const secretsOf=value=>({person:personKeys.map(key=>value?.[key]||''),application:applicationKeys.map(key=>value?.application?.[key]||'')});
const hasSecrets=secrets=>[...secrets.person,...secrets.application].some(Boolean);
export const sameSecrets=(a,b)=>JSON.stringify(secretsOf(a))===JSON.stringify(secretsOf(b));
function withSecrets(value,secrets){
 const result={...value};personKeys.forEach((key,i)=>{result[key]=secrets.person[i];});
 if(value.application)result.application={...value.application,...Object.fromEntries(applicationKeys.map((key,i)=>[key,secrets.application[i]]))};
 return result;
}
const empty={person:['',''],application:['','','']};
/** 비밀 값을 뺀 사본. 명단처럼 주민번호가 필요 없는 곳에 쓴다. */
export const withoutSecrets=value=>{const {secure,...rest}=value;return withSecrets(rest,empty);};
/** 수정 이력에 남길 사본. 주민번호는 앞 6자리만, 질환 여부는 남기지 않는다. */
export function maskedSecrets(value){
 const mask=number=>number?number.slice(0,6)+'-*******':'',{person,application}=secretsOf(value),{secure,...rest}=value;
 return withSecrets(rest,{person:person.map(mask),application:[mask(application[0]),'','']});
}
export function sealSecrets(value,id,{env=process.env,stored=null}={}){
 const secrets=secretsOf(value);if(!hasSecrets(secrets))return withoutSecrets(value);
 const key=secretKey(env);
 if(!key){
  // 키를 설정하기 전에 저장된 값은 그대로 두고 다른 정보만 고칠 수 있게 한다. 새 비밀 값은 평문으로 저장하지 않는다.
  if(stored&&!stored.secure&&sameSecrets(stored,value))return value;
  throw workError(503,'주민번호와 질환 여부를 암호화할 키가 없어 저장하지 않았습니다. 관리자에게 PROSPECT_IDENTITY_KEY 설정을 요청해 주세요.');
 }
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv).setAAD(Buffer.from('prospect:'+id));
 const data=Buffer.concat([cipher.update(JSON.stringify(secrets),'utf8'),cipher.final()]);
 return {...withoutSecrets(value),secure:['v1',...[iv,cipher.getAuthTag(),data].map(part=>part.toString('base64'))].join(':')};
}
export function openSecrets(stored,id,env=process.env){
 if(!stored.secure)return stored;
 // 풀지 못한 값을 빈칸으로 보여주면 다음 저장 때 원본을 덮어쓰므로 반드시 멈춘다.
 const key=secretKey(env);if(!key)throw workError(503,'저장된 주민번호를 열 키가 없습니다. 관리자에게 PROSPECT_IDENTITY_KEY 설정을 요청해 주세요.');
 const {secure,...rest}=stored,[version,iv,tag,data]=String(secure).split(':');let secrets;
 try{
  if(version!=='v1')throw Error('version');
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64'),{authTagLength:16}).setAAD(Buffer.from('prospect:'+id));decipher.setAuthTag(Buffer.from(tag,'base64'));
  secrets=JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'base64')),decipher.final()]).toString('utf8'));
 }catch{throw workError(500,'저장된 주민번호를 열지 못했습니다. 암호화 키가 바뀌었는지 확인해 주세요. 저장된 값은 그대로 있습니다.');}
 return withSecrets(rest,secrets);
}
/** 예전에 평문으로 저장한 값을 바꾼다. 여러 번 실행해도 결과가 같다. apply가 아니면 건수만 센다. */
export async function migrateProspectSecrets(q,{env=process.env,apply=false}={}){
 if(apply&&!secretKey(env))throw workError(503,'PROSPECT_IDENTITY_KEY를 먼저 설정해 주세요.');
 const lock=q.forUpdate??'',count={prospects:0,events:0};
 for(const row of (await q(`SELECT id,payload FROM work_prospects ORDER BY id${lock}`,[])).rows){
  const stored=JSON.parse(row.payload);if(stored.secure||!hasSecrets(secretsOf(stored)))continue;count.prospects++;
  if(!apply)continue;
  const sealed=sealSecrets(stored,row.id,{env});if(!sameSecrets(openSecrets(sealed,row.id,env),stored))throw Error('암호화 확인에 실패했습니다.');
  await q('UPDATE work_prospects SET payload=$1 WHERE id=$2 RETURNING id',[JSON.stringify(sealed),row.id]);
 }
 for(const row of (await q(`SELECT id,payload FROM work_prospect_events ORDER BY id${lock}`,[])).rows){
  const payload=JSON.parse(row.payload);if(!payload.value)continue;
  const value=maskedSecrets(payload.value);if(sameSecrets(value,payload.value))continue;count.events++;
  if(apply)await q('UPDATE work_prospect_events SET payload=$1 WHERE id=$2 RETURNING id',[JSON.stringify({...payload,value}),row.id]);
 }
 return count;
}
