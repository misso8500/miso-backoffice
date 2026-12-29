import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import os from 'node:os';
import {checkTemplatePrivacy,loadDenylist,readCfb,hwpBodyText} from '../scripts/check-template-privacy.mjs';
import {bundleItems} from '../shared/new-recipient-steps.mjs';

const dir='public/templates/new-recipient';

test('public/templates/new-recipient의 모든 파일은 개인정보 패턴이 없다',async()=>{
  const denylist=loadDenylist();
  if(!denylist)console.warn('denylist 없음: 이름 검사 건너뜀');
  const files=fs.readdirSync(dir,{recursive:true}).filter(f=>fs.statSync(path.join(dir,f)).isFile());
  assert.ok(files.length>=7);
  assert.ok(files.some(f=>f.endsWith('.pdf')),'하위 폴더 PDF도 검사한다');
  for(const f of files){
    const r=await checkTemplatePrivacy(path.join(dir,f),{denylist});
    assert.deepEqual(r.hits,[],f);
  }
  const r=await checkTemplatePrivacy('public/templates/delegation-form.pdf',{denylist});
  assert.deepEqual(r.hits,[]);
});

// 개인정보·직인이 남아 빼 둔 서식: 빈 서식을 다시 받으면 목록에서 지운다(화면은 '서식 준비 중').
const withheld=new Set(['needs-assessment.hwp','care-guide-11.hwp']);
test('묶음 항목의 모든 template 파일이 있다',()=>{
  for(const it of Object.values(bundleItems)){
    if(it.template&&!withheld.has(it.template))assert.ok(fs.existsSync(path.join(dir,it.template)),it.template);
  }
});

test('가상 휴대전화가 든 hwpx는 걸린다',async()=>{
  const zip=new JSZip();
  zip.file('Contents/section0.xml','<t>연락처 010-1234-5678</t>');
  const tmp=path.join(os.tmpdir(),`fake-${process.pid}.hwpx`);
  fs.writeFileSync(tmp,await zip.generateAsync({type:'nodebuffer'}));
  try{
    const r=await checkTemplatePrivacy(tmp,{denylist:['가상이름']});
    assert.equal(r.ok,false);
    assert.equal(r.hits[0].pattern,'휴대전화');
  }finally{fs.rmSync(tmp,{force:true});}
});

test('hwp 본문을 실제로 읽는다(빈 결과로 통과하지 않는다)',()=>{
  const read=f=>{const st=readCfb(fs.readFileSync(path.join(dir,f)));return {st,body:hwpBodyText(st)};};
  assert.ok(read('contract.hwp').body.includes('계약'));
  assert.ok(read('location-consent.hwp').body.includes('위치'));
  const prv=fs.readdirSync(dir).filter(f=>fs.statSync(path.join(dir,f)).isFile()).filter(f=>read(f).st.get('PrvText')?.length>0);
  assert.ok(prv.length>=1);
});

test('본문을 읽지 못하는 hwp는 실패로 보고한다',async()=>{
  const tmp=path.join(os.tmpdir(),`empty-${process.pid}.hwp`);
  const src=fs.readFileSync(path.join(dir,'status-change.hwp'));
  // OLE 서명만 남기고 나머지를 0으로 두면 읽을 스트림이 없다
  fs.writeFileSync(tmp,Buffer.concat([src.subarray(0,512),Buffer.alloc(1024)]));
  try{
    const r=await checkTemplatePrivacy(tmp,{denylist:[]}).catch(()=>({ok:false}));
    assert.equal(r.ok,false);
  }finally{fs.rmSync(tmp,{force:true});}
});

test('가상 휴대전화를 PrvText(미니스트림)에 넣은 hwp는 걸린다',async()=>{
  const src=path.join(dir,'status-change.hwp');
  const buf=Buffer.from(fs.readFileSync(src));
  const st=readCfb(buf);
  const prv=st.get('PrvText');
  assert.ok(prv.length>=26&&prv.length<4096,'미니스트림 경로여야 한다');
  let pos=0;
  for(const b of Buffer.from('010-1234-5678','utf16le')){
    let rest=pos;
    for(const seg of st.segments.get('PrvText')){
      if(rest<seg.len){buf[seg.off+rest]=b;break;}
      rest-=seg.len;
    }
    pos++;
  }
  const tmp=path.join(os.tmpdir(),`fake-${process.pid}.hwp`);
  fs.writeFileSync(tmp,buf);
  try{
    const r=await checkTemplatePrivacy(tmp,{denylist:[]});
    assert.equal(r.ok,false);
    assert.ok(r.hits.some(h=>h.pattern==='휴대전화'&&h.text.startsWith('PrvText')));
  }finally{fs.rmSync(tmp,{force:true});}
});
