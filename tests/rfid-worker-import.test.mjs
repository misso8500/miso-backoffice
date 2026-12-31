// 요양요원전송내역 읽기와 두 출처 합치기. 모든 값은 가상이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {parseWorkerTransfers,detectTransferFile} from '../src/lib/rfid-worker-import.ts';
import {parseTransfers} from '../src/lib/rfid-import.ts';
import {normalizeTransfers,mergeSources} from '../shared/rfid-import.mjs';

const L1='L1111111111';
async function workerFile(){
  const book=new ExcelJS.Workbook(),s=book.addWorksheet('전송');
  const top=['NO','구분','수급자\n성명\n(서명)','인정관리번호','요양\n요원\n(서명)','핸드폰번호','급여\n종류','총시간','급여계약통보','급여계약통보','서비스제공','서비스제공','전송\n수정일','사용여부','사용여부'];
  s.addRow(top);
  s.addRow(top.map((v,i)=>[8,10].includes(i)?'시작':[9,11].includes(i)?'종료':i===13?'요양요원':i===14?'수급자':v));
  const r=(kind,name,min,start,end,fix,use)=>[1,kind,name,L1,'가상요원 (Y)','010-0000-0000','요양',min,'2026.12.01 10:00:00','2026.12.01 12:00:00',start,end,fix,use,use];
  [r('자동전송','가상하나 (Y)','71분','2026.12.01 10:45:37','2026.12.01 11:56:37','','사용'),
   r('전송수정','가상하나 (Y)','72분','2026.12.02 10:45:37','2026.12.02 11:57:07 (수정)','2026.12.04\n\n18:53','사용'),
   r('종료미전송','가상하나 (Y)','-','2026.12.03 10:45:37','2026.12.03 11:50:00','2026.12.04\n\n18:53','사용'),
   r('종료미전송','가상하나 (Y)','-','2026.12.04 10:45:37','미전송','','사용'),
   r('시작전송','가상하나 (Y)','-','2026.12.05 10:45:37','','','미사용')].forEach(x=>s.addRow(x));
  return book.xlsx.writeBuffer();
}
async function realtimeFile(){
  const book=new ExcelJS.Workbook(),s=book.addWorksheet('전송');
  s.addRow(['구분','수급자 성명','인정번호','요양요원','급여종류','총시간','시작시간','종료시간','사용여부']);
  s.addRow(['자동전송','가상하나',L1,'가상요원','방문요양','71','2026-12-01 10:45:37','2026-12-01 11:56:37','사용']);
  return book.xlsx.writeBuffer();
}

test('요양요원전송내역을 읽는다',async()=>{
  const {rows}=await parseWorkerTransfers(await workerFile(),'2026-12');
  assert.deepEqual(rows.map(r=>r.kind),['자동전송','전송수정','종료미전송','종료미전송','시작전송']);
  assert.deepEqual(rows.map(r=>r.end),['2026-12-01 11:56:37','2026-12-02 11:57:07','2026-12-03 11:50:00',null,null]);
  assert.deepEqual(rows.map(r=>r.correctedAt),[undefined,'2026-12-04 18:53','2026-12-04 18:53',undefined,undefined]);
  assert.deepEqual(rows.map(r=>r.minutes),[71,72,null,null,null]);
  assert.deepEqual(rows.map(r=>r.active),[true,true,true,true,false]);
  assert.ok(rows.every(r=>r.service==='방문요양'&&!('source' in r)&&r.name==='가상하나'&&r.worker==='가상요원'&&!('phone' in r)&&!Object.keys(r).some(k=>/전화|핸드폰/.test(k))));
  const wrong=await realtimeFile(),good=await workerFile(),lackBuf=await (async()=>{const b=new ExcelJS.Workbook(),w=b.addWorksheet('a');w.addRow(['구분','서비스제공','서비스제공']);w.addRow(['구분','시작','종료']);return b.xlsx.writeBuffer();})();
  await assert.rejects(()=>parseWorkerTransfers(wrong,'2026-11'),/요양요원 전송내역/);
  await assert.rejects(()=>parseWorkerTransfers(good,'2026-11'),/조회 월과 다릅니다/);
  await assert.rejects(()=>parseWorkerTransfers(lackBuf,'2026-12'),/급여계약통보와 서비스제공/);
  await assert.rejects(()=>parseWorkerTransfers(wrong,'2026-12'),/요양요원 전송내역/);
});

test('머리글에 위아래로 합친 빈 칸이 있어도 요양요원전송내역으로 읽는다',async()=>{
  // 롱텀 엑셀은 머리글 두 줄을 세로로 합치고, 위 칸이 빈 채로 합친 열도 있다.
  const book=new ExcelJS.Workbook();await book.xlsx.load(await workerFile());
  const s=book.worksheets[0];
  s.getCell('P1').value=null;s.getCell('P2').value=null;s.mergeCells('P1:P2');
  s.mergeCells('A1:A2');
  const buf=await book.xlsx.writeBuffer();
  assert.equal(await detectTransferFile(buf),'worker');
  assert.equal((await parseWorkerTransfers(buf,'2026-12')).rows.length,5);
});

test('파일 종류를 구분한다',async()=>{
  assert.equal(await detectTransferFile(await workerFile()),'worker');
  assert.equal(await detectTransferFile(await realtimeFile()),'realtime');
  const other=new ExcelJS.Workbook();other.addWorksheet('a').addRow(['가','나']);
  assert.equal(await detectTransferFile(await other.xlsx.writeBuffer()),null);
  assert.ok(!('source' in (await parseTransfers(await realtimeFile(),'2026-12')).rows[0]));
});

test('두 출처를 합친다',()=>{
  const base={number:L1,name:'가상하나',worker:'가상요원',service:'방문요양',kind:'자동전송',minutes:71,end:null};
  const worker=normalizeTransfers([{...base,start:'2026-12-01 10:45:37',active:true,source:'worker'}],'2026-12');
  const rt=normalizeTransfers([
    {...base,start:'2026-12-01 10:45:59',active:true,source:'realtime'},
    {...base,start:'2026-12-03 09:00:00',active:true,source:'realtime'},
    {...base,start:'2026-12-02 09:00:00',active:false,source:'realtime'}],'2026-12');
  assert.equal(worker[0].source,'worker');
  const merged=mergeSources(worker,rt);
  assert.deepEqual(merged.map(r=>[r.start,r.active,r.outside]),[['2026-12-01 10:45:37',true,undefined],['2026-12-02 09:00:00',false,true],['2026-12-03 09:00:00',true,true]]);
  assert.ok(merged.every(r=>!('source' in r)));
  assert.ok(!('outside' in merged[0]));
  const only=mergeSources(null,rt);
  assert.equal(only.length,3);
  assert.ok(only.every(r=>!('outside' in r)&&!('source' in r)));
  assert.ok(!('outside' in normalizeTransfers([{...base,start:'2026-12-01 10:45:37',active:true,outside:false}],'2026-12')[0]));
  assert.throws(()=>normalizeTransfers([{...base,start:'2026-12-01 10:45:37',active:true,source:'x'}],'2026-12'),/2행/);
});
