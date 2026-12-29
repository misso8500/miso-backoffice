import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PDFDocument} from 'pdf-lib';
import {bundleForms,bundleValues,bundlePlan,blankSchedule} from '../shared/bundle-forms.mjs';
import {buildBundlePdf,padForDuplex,planTocRows} from '../shared/bundle-pdf-core.mjs';
import {tocRows} from '../shared/new-recipient-steps.mjs';

const font=fs.readFileSync('public/fonts/NanumGothic-Regular.ttf');
const available=new Set(['contract','careGuide11','rfidConsent']);
const realPages=Object.fromEntries(await Promise.all([...available].map(async id=>[id,(await PDFDocument.load(fs.readFileSync('public/'+'templates/new-recipient/pdf/'+bundleForms[id].pdf))).getPageCount()])));
const loader=()=>{const calls=[];return {calls,load:async p=>{calls.push(p);return fs.readFileSync('public/'+p);}};};
const person={name:'홍길동',residentRegistrationNumber:'400101-1000001',address:'가상시 1',phone:'010-1111-2222',contactName:'홍보호',contactRelation:'자녀',contactPhone:'010-3333-4444',application:{hasGuardian:'yes'}};
const values=(extra={})=>bundleValues({...person,...extra},null,{date:'2026-12-29',centerPhone:'062-000-0000',schedule:blankSchedule(),caregiver:null}).values;
const cover={center:'미소 노인재가복지센터',recipient:'홍길동',birth:'1940-01-01',grade:'3등급'};
const plan=(cells={})=>bundlePlan(person,{cells},available);
const build=(input={},l=loader())=>buildBundlePdf({plan:plan(),values:values(),forms:bundleForms,duplex:'none',cover,...input},l.load,font);
const r=['contract','careGuide11','rfidConsent'],c=['contract'];
const sum=ids=>ids.reduce((a,id)=>a+realPages[id],0);

test('수급자용 표지가 1쪽이고 센터용 표지가 그다음 부의 첫 쪽(쪽 수 합은 실제 PDF와 같다)', async () => {
  const out=await build();
  assert.equal(out.pages,1+sum(r)+1+sum(c));
  const doc=await PDFDocument.load(out.bytes);
  assert.equal(doc.getPageCount(),out.pages);
  const a4=p=>{const {width,height}=doc.getPage(p).getSize();return Math.round(width)===595&&Math.round(height)===842;};
  assert.ok(a4(0));assert.ok(a4(1+sum(r)));
  assert.ok(!a4(1));// 계약서 1쪽은 가로
});

test('같은 서식은 한 번만 load한다', async () => {
  const l=loader();await build({},l);
  const forms=l.calls.filter(p=>p.endsWith('.pdf'));
  assert.equal(forms.length,new Set(forms).size);
  assert.equal(forms.length,3);
});

test('duplex copy면 센터용 표지가 홀수 쪽에서 시작', async () => {
  const out=await build({duplex:'copy'});
  const rLen=1+sum(r),start=rLen+rLen%2;// 0부터 센 위치가 짝수 = 홀수 쪽
  assert.equal(start%2,0);
  assert.equal(out.pages,start+1+sum(c));
  assert.deepEqual(padForDuplex([[1,5,21],[1,5]],'copy'),[27]);
  assert.deepEqual(padForDuplex([[1,5],[1,4]],'copy'),[]);
});

test('duplex item이면 모든 서류가 홀수 쪽에서 시작', async () => {
  const sections=[[1,...r.map(id=>realPages[id])],[1,...c.map(id=>realPages[id])]];
  const blanks=padForDuplex(sections,'item');
  let at=0;const starts=[];
  for(const n of sections.flat()){while(blanks.includes(at))at++;starts.push(at);at+=n;}
  for(const s of starts)assert.equal(s%2,0,`시작 ${s}`);
  const out=await build({duplex:'item'});
  assert.equal(out.pages,sum(r)+sum(c)+2+blanks.length);
  // layout: 단위마다 시작 쪽이 홀수(1부터)이고 빈 쪽 수가 blanks와 같다.
  const units=out.layout.flatMap(p=>p.units);
  assert.deepEqual(units.map(u=>u.start%2),units.map(()=>1));
  assert.equal(units.filter(u=>u.blankAfter).length,blanks.length);
  assert.equal(out.layout[0].units[0].id,'cover');assert.equal(units.at(-1).start+units.at(-1).pages-1,out.pages);
  assert.deepEqual(padForDuplex([[1,1]],'none'),[]);
});

test('빈 plan이면 에러 empty', async () => {
  const all=Object.fromEntries(r.flatMap(id=>['r','c'].map(cp=>[`bundle.${cp}.${id}`,{na:true}])));
  await assert.rejects(build({plan:plan(all)}),/empty/);
  await assert.rejects(build({plan:{copies:[{copy:'r',items:[]},{copy:'c',items:[]}],excluded:[]}}),/empty/);
});

test('80자 주소는 overflow에 contract·address', async () => {
  const address='경기도 가상시 가상구 '+'가상'.repeat(34);// 띄어쓰기가 적어 두 줄로 나눠도 넘친다
  assert.equal(address.length,80);
  const out=await build({values:values({address})});
  assert.ok(out.overflow.some(o=>o.item==='contract'&&o.key==='address'),JSON.stringify(out.overflow));
});

test('표지 목차는 해당 없음만 빼고 묶음에 안 들어가는 줄도 싣는다', () => {
  const p=plan({'bundle.r.emergencyGuide':{na:true}});
  const rows=planTocRows(p,'r');
  assert.deepEqual(rows,tocRows({cells:{'bundle.r.emergencyGuide':{na:true}}},'r'));
  assert.ok(!rows.some(x=>x.id==='emergencyGuide'));
  assert.ok(rows.some(x=>x.id==='certificate'));
  assert.deepEqual(rows.map(x=>x.no),rows.map((_,i)=>i+1));
});
