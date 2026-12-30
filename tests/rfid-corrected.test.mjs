// 수정 전송(전송수정일) 표시. 모든 값은 가상이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {parseRfid} from '../src/lib/rfid-check.ts';
import {parseTransfers} from '../src/lib/rfid-import.ts';
import {entriesToTransfers} from '../src/lib/rfid-recipient-replace.ts';
import {normalizeTransfers} from '../shared/rfid-import.mjs';
import {compareCalendar,needsReview} from '../shared/calendar-comparison.mjs';
import {visitResult,recipientSummary,dayCells} from '../shared/rfid-compare-view.mjs';

// 롱텀 "요양요원 전송내역" 엑셀 모양: 두 줄 머리글, 세로 병합, 칸 안 줄바꿈.
async function workerFile(rows){
  const book=new ExcelJS.Workbook(),s=book.addWorksheet('전송');
  const top=['NO','구분','수급자\n성명\n(서명)','인정관리번호','요양\n요원\n(서명)','핸드폰번호','급여\n종류','종일\n방문\n요양','총시간','급여계약통보','급여계약통보','서비스제공','서비스제공','특정\n내용','전송\n수정일','사용여부','사용여부','처리상태',''];
  s.addRow(top);
  s.addRow(top.map((v,i)=>[9,10,11,12].includes(i)?(i%2?'시작':'종료'):i===15?'요양요원':i===16?'수급자':v));
  for(const i of [1,2,3,4,5,6,7,8,9,14,15,18,19])s.mergeCells(1,i,2,i);
  s.mergeCells(1,10,1,11);s.mergeCells(1,12,1,13);s.mergeCells(1,16,1,17);
  rows.forEach((r,i)=>s.addRow([i+1,r.kind,'가상수급\n\n(N)','L0000000001','가상요원\n\n(Y)','010-0000-0000','방문요양','N',180,
    '2026.12.'+r.d+'\n\n09:00','2026.12.'+r.d+'\n\n12:00','2026.12.'+r.d+'\n\n'+r.s,r.e?'2026.12.'+r.d+'\n\n'+r.e:'',
    '',r.c?'2026.12.'+r.c+'\n\n18:53':'','Y','Y','완료','x']));
  return book.xlsx.writeBuffer();
}

test('요양요원 전송내역 파일에서 전송수정일을 읽는다',async()=>{
  const {entries,errors}=await parseRfid(await workerFile([
    {kind:'자동전송',d:'01',s:'09:00',e:'12:00'},
    {kind:'종료미전송',d:'02',s:'09:00',e:'12:10',c:'04'},
    {kind:'종료미전송',d:'03',s:'09:00',e:''},
  ]));
  assert.deepEqual(errors,[]);
  assert.deepEqual(entries.map(e=>[e.kind,e.name,e.worker,e.correctedAt]),[
    ['자동전송','가상수급','가상요원',undefined],['종료미전송','가상수급','가상요원','2026-12-04 18:53'],['종료미전송','가상수급','가상요원',undefined]]);
  const {rows}=entriesToTransfers(entries,'2026-12','L0000000001');
  assert.equal(rows[1].correctedAt,'2026-12-04 18:53');
  assert.equal('correctedAt' in rows[0],false);
  assert.deepEqual(normalizeTransfers(rows,'2026-12').map(r=>r.correctedAt),[undefined,'2026-12-04 18:53',undefined]);
  assert.throws(()=>normalizeTransfers([{...rows[0],correctedAt:'어제'}],'2026-12'),/2행/);
});

test('월 전체 전송내용도 전송수정일 열이 있으면 읽는다',async()=>{
  const book=new ExcelJS.Workbook(),s=book.addWorksheet('전체');
  s.addRow(['구분','수급자성명','인정번호','요양요원','급여종류','총시간','시작시간','종료시간','전송수정일','사용여부']);
  s.addRow(['종료미전송','가상','L0000000001','요원','방문요양','180','2026-12-01 09:00:00','2026-12-01 12:00:00','2026.12.04 18:53','사용']);
  s.addRow(['자동전송','가상','L0000000001','요원','방문요양','180','2026-12-02 09:00:00','2026-12-02 12:00:00','','사용']);
  const {rows}=await parseTransfers(await book.xlsx.writeBuffer(),'2026-12');
  assert.deepEqual(rows.map(r=>r.correctedAt),['2026-12-04 18:53',undefined]);
});

const plan=(d,start='09:00',end='12:00')=>({date:'2026-12-'+d,start,end,kind:'방문요양',worker:'가상요원'});
const sent=(d,start,end,kind,correctedAt)=>({number:'L0000000001',name:'가상',worker:'가상요원',service:'방문요양',kind,minutes:180,
  start:'2026-12-'+d+' '+start+':00',end:end&&'2026-12-'+d+' '+end+':00',active:true,...(correctedAt?{correctedAt}:{})});
const person={name:'가상',careNumber:'L0000000001',schedule:[plan('01'),plan('02'),plan('03'),plan('04')]};

test('수정 전송은 누락이 아니라 따로 판정하고, 시간 차이는 수정 후 시각으로 본다',()=>{
  const report=compareCalendar([person],[
    sent('01','09:00','12:00','자동전송'),
    sent('02','09:00','12:05','종료미전송','2026-12-04 18:53'),
    sent('03','09:00','13:00','종료미전송','2026-12-05 10:00'),
    sent('04','09:00','12:00','종료미전송'),
  ],'2026-12-31T00:00:00','2026-12-31T00:00');
  assert.deepEqual(report.map(r=>r.flags),[['정상'],['수정 전송'],['수정 전송','시간 차이'],['종료미전송']]);
  assert.equal(needsReview(report[1]),false);
  assert.equal(needsReview(report[2]),true);
  const cases=report.map(item=>({item,history:[],status:'',open:needsReview(item)}));
  assert.deepEqual(cases.map(c=>visitResult(c).kind),['ok','fixed','edit','miss']);
  assert.equal(visitResult(cases[1]).correctedAt,'2026-12-04 18:53');
  assert.equal(visitResult(cases[2]).correctedAt,'2026-12-05 10:00');
  assert.deepEqual(recipientSummary(cases),{planDays:4,ok:1,fixed:1,edit:1,miss:1,open:2,cancel:0,dup:0,reason:0});
  assert.equal(dayCells(cases).get('2026-12-02').tone,'fixed');
  assert.equal(dayCells([cases[0],{...cases[1],item:{...cases[1].item,date:'2026-12-01'}}]).get('2026-12-01').tone,'fixed');
});
