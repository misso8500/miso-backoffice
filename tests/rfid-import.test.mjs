import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {parseTransfers} from '../src/lib/rfid-import.ts';
import {normalizeTransfers,compareTransfers} from '../shared/rfid-import.mjs';

test('월 전체 전송내용은 미사용과 종료 누락을 보존하고 전화번호를 저장하지 않는다',async()=>{
  const book=new ExcelJS.Workbook(), sheet=book.addWorksheet('전체');
  sheet.addRow(['구분','수급자성명','인정번호','요양요원','핸드폰번호','급여종류','총시간','시작시간','종료시간','사용여부']);
  const row=['전송수정','테스트','L1234567890','직원','01012345678','방문요양','60','2026-11-01 09:00:00','','사용'];
  sheet.addRow(row);sheet.addRow(row);
  sheet.addRow([...row.slice(0,9),'미사용']);
  const file=await book.xlsx.writeBuffer();
  const {rows,duplicates}=await parseTransfers(file,'2026-11');
  assert.equal(duplicates,1);assert.equal(rows.length,2);
  assert.equal(rows[0].end,null);assert.equal(rows[1].active,false);
  assert(!JSON.stringify(rows).includes('01012345678'));
  await assert.rejects(parseTransfers(file,'2026-12'),/조회 월/);
  assert.throws(()=>normalizeTransfers([{...rows[0],start:'2026-11-31 12:00:00'}],'2026-11'),/2행/);
  const other={...rows[0],start:'2026-11-02 09:00:00'};
  assert.equal(compareTransfers(rows,[other]).merged.length,3);
});
