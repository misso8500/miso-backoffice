import test from 'node:test'; import assert from 'node:assert/strict';
import {rosterStatus,jobLabel,folderYear,checkDocuments,documentsComplete} from '../shared/roster-documents.mjs';
const f=(kind,path,n=1)=>Array.from({length:n},(_,i)=>({id:`${kind}${path}${i}`,name:`${kind}${i}.jpg`,path,mimeType:'image/jpeg',kind}));
test('status: through year end is 재직중, joined and left within year is 입사, earlier hire leaving mid-year is 재직중',()=>{
  assert.equal(rosterStatus({start:'2025-03-01',end:''},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-03-01',end:''},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-03-01',end:'2026-09-30'},2026),'입사');
  assert.equal(rosterStatus({start:'2024-01-01',end:'2026-05-31'},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-01-01',end:'2026-12-31'},2026),'재직중');
});
test('job label always shows 요양보호사 1급',()=>{
  assert.equal(jobLabel('요양보호사'),'요양보호사 1급'); assert.equal(jobLabel('요양보호사(방문)'),'요양보호사 1급');
  assert.equal(jobLabel('사회복지사'),'사회복지사'); assert.equal(jobLabel(''),'');
});
test('folder year uses the nearest year-named folder',()=>{
  assert.equal(folderYear('2026/'),2026); assert.equal(folderYear(' 2026년 /'),2026); assert.equal(folderYear('2026/범죄조회/'),2026);
  assert.equal(folderYear('2025/2026/'),2026); assert.equal(folderYear('공통/'),null); assert.equal(folderYear(''),null); assert.equal(folderYear('계약2026/'),null);
});
test('complete set is all ok',()=>{
  const r=checkDocuments([...f('certificate','공통/'),...f('health','2026/',2),...f('criminal','2026/'),...f('disabilityAbuse','2026/'),...f('elderAbuse','2026/'),...f('contract','2026/',3)],2026);
  assert.deepEqual([r.certificate.label,r.health.label,r.criminal.label,r.contract.label],['✓','✓','✓','✓']); assert.equal(documentsComplete(r),true);
});
test('labels for missing and excess',()=>{
  const r=checkDocuments([...f('health','2026/',5),...f('criminal','2026/'),...f('contract','2026/',1)],2026);
  assert.equal(r.certificate.label,'없음'); assert.equal(r.health.label,'5장(최대 4)'); assert.equal(r.health.ok,false);
  assert.equal(r.criminal.label,'장애인학대·노인학대 없음'); assert.equal(r.contract.label,'1/3');
  assert.equal(checkDocuments(f('contract','2026/',4),2026).contract.label,'4장(3장 기준)');
});
test('other years do not count; unassigned yearly files are reported',()=>{
  const r=checkDocuments([...f('contract','2025/',3),...f('contract','',2),...f('health','',1),...f('certificate','')],2026);
  assert.equal(r.contract.label,'없음 · 연도 미지정 2개'); assert.equal(r.contract.unassigned,2); assert.equal(r.contract.files.length,0);
  assert.equal(r.health.label,'없음 · 연도 미지정 1개'); assert.equal(r.certificate.label,'✓');
});
test('unclassified files are counted',()=>{
  assert.equal(checkDocuments([...f('','2026/',2)],2026).unclassified,2);
});
