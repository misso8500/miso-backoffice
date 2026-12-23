import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {activePeriod,bundleGroups,bundleWarnings,presetFiles,presets} from '../src/lib/document-bundle.ts';
import {bundlePdf} from '../src/lib/bundle-pdf.ts';

const target={type:'recipient',id:'r',date:'2026-01-10'};
const page=(fileId,kind,periodId,order)=>({fileId,kind,periodId,order});
const source={periods:[
  {id:'old',startDate:'2025-01-01',endDate:'2025-12-31'},
  {id:'now',startDate:'2026-01-01',endDate:'2026-12-31'}
],pages:[page('before','plan','old',1),page('second','recognition','now',2),page('first','recognition','now',1),
  page('id','identity','',1),page('plan','plan','now',1)]};
test('공통 신분증과 선택한 인정기간 서류만 쪽 순서대로 구성하고 빠진 파일을 표시한다',()=>{
  const period=activePeriod(source,target.date);
  assert.equal(period,'now');
  const groups=bundleGroups(target,source,period);
  const kinds=presets.recipient[0].kinds;
  const files=presetFiles(groups,kinds);
  assert.deepEqual(files.map(f=>f.id),['id','first','second','plan']);
  assert.equal(files[1].endpoint,'/api/recipients/r/documents/images/first');
  assert.deepEqual(bundleWarnings(groups,kinds,files),[]);
  assert.deepEqual(bundleWarnings(groups,kinds,files.slice(1)),['신분증 · 1개 제외']);
  assert.deepEqual(presetFiles(groups,presets.recipient[1].kinds).map(f=>f.id),['first','second','plan']);
  assert.deepEqual(bundleWarnings(groups,presets.recipient[2].kinds,files),['복지용구확인서 · 미등록']);
});
test('인정기간이 중복되거나 없으면 자동 선택하지 않는다',()=>{
  assert.equal(activePeriod({...source,periods:[...source.periods,source.periods[1]]},target.date),'');
  assert.equal(activePeriod(source,'2024-10-01'),'');
  const groups=bundleGroups(target,source,'');
  assert.deepEqual(presetFiles(groups,presets.recipient[1].kinds),[]);
});
test('직원 공통 자격증과 해당 연도 서류만 포함한다',()=>{
  const files=['2025/','2026/','미정/'].map((path,i)=>({id:'id'+i,name:'검진',kind:'health',path}));
  files.push({id:'cert',name:'자격증',kind:'certificate',path:'공통/'});
  const groups=bundleGroups({...target,type:'staff'},{files},'');
  assert.deepEqual(presetFiles(groups,presets.staff[0].kinds).map(f=>f.id),['cert','id1']);
  assert.match(groups.find(g=>g.kind==='health').warning,/연도 미지정/);
});
test('여러 쪽 PDF를 선택 순서대로 합치고 중복·읽기 실패·손상은 전체 출력을 중단한다',async()=>{
  const make=async widths=>{
    const doc=await PDFDocument.create();
    for(const width of widths)doc.addPage([width,500]);
    return new Blob([await doc.save()],{type:'application/pdf'});
  };
  const files=[{id:'b',name:'둘'},{id:'a',name:'하나'}];
  const {blob,pages}=await bundlePdf(files,f=>make(f.id==='b'?[150,200]:[100]));
  assert.equal(pages,3);
  const out=await PDFDocument.load(await blob.arrayBuffer());
  assert.deepEqual(out.getPages().map(p=>p.getWidth()),[150,200,100]);
  await assert.rejects(bundlePdf([files[0],files[0]],()=>make([100])),/중복/);
  await assert.rejects(bundlePdf(files,async f=>{if(f.id==='a')throw Error('조회 실패');return make([200]);}),/조회 실패/);
  await assert.rejects(bundlePdf(files,async()=>new Blob(['broken'],{type:'application/pdf'})),/둘 파일/);
});
