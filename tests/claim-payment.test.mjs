import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {readRecords,comparePayments} from '../src/lib/claim-payment.ts';

const columns={key:1,month:2,amount:3};
function read(rows,cols=columns){
  const sheet=new ExcelJS.Workbook().addWorksheet('검증');
  sheet.addRow(['번호','제공일','금액']);
  sheet.addRows(rows);
  return readRecords(sheet,1,cols,'2026-08');
}
test('행 순서가 달라도 번호로 대조하고 0원과 한쪽에만 있는 행을 구분한다',()=>{
  const result=comparePayments(read([['001','2026-08',0],['002',202608,'1,500'],['003','20260801',100]]),
    read([['002',new Date('2026-08-01'),1300],['001','2026.08',0],['004','2026/08/01',-20]]));
  assert.deepEqual(result.rows.map(r=>r.difference),[0,-200,null,null]);
  assert.deepEqual(result.rows.map(r=>r.status),['금액 일치','금액 차이','청구자료에만 있음','지급자료에만 있음']);
  assert.equal(result.claimed,1600);
  assert.equal(result.paid,1280);
  assert.equal(result.rows[0].payment.row,3);
  assert.ok(!JSON.stringify(result).includes('001'));
});
test('중복 번호, 다른 달, 잘못된 날짜, 빈칸과 계산할 수 없는 금액은 중단한다',()=>{
  const row=['A','2026-08',100];
  assert.throws(()=>read([row,row]),/2행과 3행/);
  assert.throws(()=>read([row],{...columns,month:1}),/다르게/);
  for(const month of ['2026-09','2026-08-32','2026-08-00',null])assert.throws(()=>read([['A',month,1]]),/귀속월/);
  for(const amount of [null,0.1,'1,2','1e3',{formula:'1+1',result:2},Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>read([['A','2026-08',amount]]),/금액/);
  assert.throws(()=>read([['','2026-08',10]]),/대조 번호/);
});
