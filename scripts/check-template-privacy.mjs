// 공개 서식(public/templates)에 실제 개인정보가 남아 있는지 검사한다.
// 사용: node scripts/check-template-privacy.mjs <파일 또는 폴더>...
// 금지 이름 목록은 저장소 밖(tmp/template-privacy-denylist.txt, 한 줄에 한 명)에서만 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath,pathToFileURL} from 'node:url';
import JSZip from 'jszip';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const denylistPath=path.join(root,'tmp','template-privacy-denylist.txt');
export const patterns=[
  {name:'휴대전화',re:/01[0-9]-?\d{3,4}-?\d{4}/g},
  {name:'주민번호',re:/\d{6}-[1-4]\d{6}/g},
  {name:'인정번호',re:/L\d{10}/g}
];
export function loadDenylist(){
  try{return fs.readFileSync(denylistPath,'utf8').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);}catch{return null;}
}

// ---- 최소 CFB(OLE) 읽기 ----
export function readCfb(buf){
  if(buf.readUInt32BE(0)!==0xD0CF11E0) throw new Error('OLE 파일이 아님');
  const ss=1<<buf.readUInt16LE(30),mss=1<<buf.readUInt16LE(32);
  const dirStart=buf.readInt32LE(48),cutoff=buf.readUInt32LE(56);
  const miniStart=buf.readInt32LE(60),difStart=buf.readInt32LE(68),difCount=buf.readUInt32LE(72);
  const off=id=>(id+1)*ss;
  const sector=id=>buf.subarray(off(id),off(id)+ss);
  const fatIds=[];
  for(let i=0;i<109;i++){const v=buf.readInt32LE(76+i*4);if(v>=0)fatIds.push(v);}
  let d=difStart;
  for(let n=0;n<difCount&&d>=0;n++){
    const s=sector(d);
    for(let i=0;i<ss/4-1;i++){const v=s.readInt32LE(i*4);if(v>=0)fatIds.push(v);}
    d=s.readInt32LE(ss-4);
  }
  const fat=[];
  for(const id of fatIds){const s=sector(id);for(let i=0;i<ss/4;i++)fat.push(s.readInt32LE(i*4));}
  const chain=(start,table)=>{const out=[];const seen=new Set();let c=start;while(c>=0&&c<table.length&&!seen.has(c)){seen.add(c);out.push(c);c=table[c];}return out;};
  const readFat=start=>Buffer.concat(chain(start,fat).map(sector));
  const dir=readFat(dirStart);
  const entries=[];
  for(let i=0;i+128<=dir.length;i+=128){
    const nl=dir.readUInt16LE(i+64);
    if(!nl||dir[i+66]===0)continue;
    entries.push({name:dir.toString('utf16le',i,i+nl-2),type:dir[i+66],start:dir.readInt32LE(i+116),size:dir.readUInt32LE(i+120)});
  }
  const root0=entries.find(e=>e.type===5);
  const miniStream=root0?readFat(root0.start):Buffer.alloc(0);
  const miniFat=[];
  if(miniStart>=0){const mf=readFat(miniStart);for(let i=0;i+4<=mf.length;i+=4)miniFat.push(mf.readInt32LE(i));}
  const streams=new Map();
  // segments: 스트림 바이트가 파일 어디에 있는지(테스트에서 제자리 수정용)
  const segments=new Map();
  const rootSectors=root0?chain(root0.start,fat):[];
  for(const e of entries){
    if(e.type!==2)continue;
    let data,segs;
    if(e.size<cutoff){
      const ids=chain(e.start,miniFat);
      data=Buffer.concat(ids.map(id=>miniStream.subarray(id*mss,(id+1)*mss)));
      segs=ids.map(id=>({off:off(rootSectors[Math.floor(id*mss/ss)])+(id*mss)%ss,len:mss}));
    }else{
      const ids=chain(e.start,fat);
      data=Buffer.concat(ids.map(sector));
      segs=ids.map(id=>({off:off(id),len:ss}));
    }
    streams.set(e.name,data.subarray(0,e.size));
    segments.set(e.name,segs);
  }
  streams.segments=segments;
  return streams;
}

export function hwpBodyText(streams){
  const header=streams.get('FileHeader');
  const compressed=header&&(header[36]&1)===1;
  const texts=[];
  for(const [name,raw] of streams){
    if(!/^Section\d+$/.test(name))continue;
    const data=compressed?zlib.inflateRawSync(raw):raw;
    let p=0;
    while(p+4<=data.length){
      const h=data.readUInt32LE(p);p+=4;
      const tag=h&0x3ff;let size=h>>>20;
      if(size===0xfff){size=data.readUInt32LE(p);p+=4;}
      if(tag===67)texts.push(data.toString('utf16le',p,p+(size&~1)).replace(/[\u0000-\u001f]/g,' '));
      p+=size;
    }
  }
  return texts.join('\n');
}

function scanText(text,denylist,source,hits){
  for(const {name,re} of patterns){
    for(const m of text.matchAll(re))hits.push({pattern:name,text:`${source}: ${m[0]}`});
  }
  for(const n of denylist||[])if(text.includes(n))hits.push({pattern:'금지 이름',text:`${source}: ${n}`});
}

function scanRaw(buf,denylist,hits){
  const ascii=buf.toString('latin1');
  const u0=buf.toString('utf16le');
  const u1=buf.subarray(1,buf.length-((buf.length-1)&1)).toString('utf16le');
  for(const [src,t] of [['raw-ascii',ascii],['raw-utf16',u0],['raw-utf16+1',u1]]){
    for(const {name,re} of patterns)for(const m of t.matchAll(re))hits.push({pattern:name,text:`${src}: ${m[0]}`});
  }
  for(const n of denylist||[]){
    if(buf.includes(Buffer.from(n,'utf16le'))||buf.includes(Buffer.from(n,'utf8')))hits.push({pattern:'금지 이름',text:`raw: ${n}`});
  }
}

async function pdfText(buf){
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await pdfjs.getDocument({data:new Uint8Array(buf),useSystemFonts:true,verbosity:0}).promise;
  const out=[];
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);
    out.push((await page.getTextContent()).items.map(it=>it.str).join(' '));
  }
  return out.join('\n');
}

export async function checkTemplatePrivacy(file,{denylist=loadDenylist()}={}){
  const buf=fs.readFileSync(file);
  const hits=[];const notes=[];
  const unreadable=()=>hits.push({pattern:'읽기 실패',text:'본문을 읽지 못함'});
  const ext=path.extname(file).toLowerCase();
  if(ext==='.hwp'){
    const streams=readCfb(buf);
    const hasSection=[...streams.keys()].some(n=>/^Section\d+$/.test(n));
    const body=hasSection?hwpBodyText(streams):'';
    if(!body.trim())unreadable();
    scanText(body,denylist,'BodyText',hits);
    const prv=streams.get('PrvText');
    if(prv)scanText(prv.toString('utf16le'),denylist,'PrvText',hits);
    const img=streams.get('PrvImage');
    if(img)notes.push(`PrvImage ${img.length}바이트: 이미지라 검사하지 않음`);
    scanRaw(buf,denylist,hits);
  }else if(ext==='.hwpx'||ext==='.zip'){
    const zip=await JSZip.loadAsync(buf);
    const skipped=[];
    for(const name of Object.keys(zip.files)){
      if(zip.files[name].dir)continue;
      if(!/\.(xml|hml|txt|hpf)$|^Preview\/PrvText/i.test(name)){skipped.push(name);continue;}
      scanText(await zip.files[name].async('string'),denylist,name,hits);
    }
    if(skipped.length)notes.push(`검사하지 않은 항목 ${skipped.length}개: ${skipped.slice(0,5).join(', ')}`);
  }else if(ext==='.hml'||ext==='.xml'||ext==='.txt'){
    scanText(buf.toString('utf8'),denylist,path.basename(file),hits);
  }else if(ext==='.pdf'){
    scanText(await pdfText(buf),denylist,'pdf',hits);
  }else throw new Error(`검사할 수 없는 형식: ${ext}`);
  const seen=new Set();
  const uniq=hits.filter(h=>{const k=h.pattern+h.text;if(seen.has(k))return false;seen.add(k);return true;});
  return {ok:uniq.length===0,hits:uniq,notes};
}

function listFiles(p){
  if(!fs.statSync(p).isDirectory())return [p];
  return fs.readdirSync(p).sort().flatMap(n=>listFiles(path.join(p,n)));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2);
  const denylist=loadDenylist();
  if(!denylist)console.warn('경고: tmp/template-privacy-denylist.txt 없음 - 이름 검사를 건너뜁니다.');
  let bad=0;
  for(const f of args.flatMap(listFiles)){
    const r=await checkTemplatePrivacy(f,{denylist});
    console.log(`${r.ok?'OK  ':'HIT '} ${f} (${fs.statSync(f).size}B) hits=${r.hits.length}`);
    for(const h of r.hits)console.log(`     [${h.pattern}] ${h.text}`);
    for(const n of r.notes)console.log(`     note: ${n}`);
    if(!r.ok)bad++;
  }
  console.log(bad?`검사 실패: ${bad}개 파일`:'0 hits');
  process.exit(bad?1:0);
}
