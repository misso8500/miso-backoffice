import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {checkTemplatePrivacy,loadDenylist} from '../scripts/check-template-privacy.mjs';
import {bundleItems} from '../shared/new-recipient-steps.mjs';

const dir='public/templates/new-recipient';

test('public/templates/new-recipient의 모든 파일은 개인정보 패턴이 없다',async()=>{
  const denylist=loadDenylist();
  if(!denylist)console.warn('denylist 없음: 이름 검사 건너뜀');
  const files=fs.readdirSync(dir);
  assert.ok(files.length>=9);
  for(const f of files){
    const r=await checkTemplatePrivacy(path.join(dir,f),{denylist});
    assert.deepEqual(r.hits,[],f);
  }
  const r=await checkTemplatePrivacy('public/templates/delegation-form.pdf',{denylist});
  assert.deepEqual(r.hits,[]);
});

test('묶음 항목의 모든 template 파일이 있다',()=>{
  for(const it of Object.values(bundleItems)){
    if(it.template)assert.ok(fs.existsSync(path.join(dir,it.template)),it.template);
  }
});

test('가상 휴대전화가 든 hwpx는 걸린다',async()=>{
  const zip=new JSZip();
  zip.file('Contents/section0.xml','<t>연락처 010-1234-5678</t>');
  const tmp=path.join(process.env.TMPDIR||'/tmp',`fake-${process.pid}.hwpx`);
  fs.writeFileSync(tmp,await zip.generateAsync({type:'nodebuffer'}));
  try{
    const r=await checkTemplatePrivacy(tmp,{denylist:['가상이름']});
    assert.equal(r.ok,false);
    assert.equal(r.hits[0].pattern,'휴대전화');
  }finally{fs.rmSync(tmp,{force:true});}
});
