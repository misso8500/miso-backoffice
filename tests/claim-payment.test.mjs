import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {readRecords,comparePayments,suggestColumns,suggestHeader} from '../src/lib/claim-payment.ts';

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
test('다른 달, 잘못된 날짜, 빈칸과 계산할 수 없는 금액은 중단한다',()=>{
  const row=['A','2026-08',100];
  assert.throws(()=>read([row],{...columns,month:1}),/다르게/);
  for(const month of ['2026-09','2026-08-32','2026-08-00',null])assert.throws(()=>read([['A',month,1]]),/귀속월/);
  for(const amount of [null,0.1,'1,2','1e3',{formula:'1+1',result:2},Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>read([['A','2026-08',amount]]),/금액/);
  assert.throws(()=>read([['','2026-08',10]]),/대조 번호/);
});

test('제목 행과 자료별 금액 열을 찾고 지급일과 개인정보는 추천에서 제외한다',()=>{
  const sheet=new ExcelJS.Workbook().addWorksheet('자료');
  sheet.addRow(['개인정보']);
  sheet.addRow(['지급일','청구 금액 (원)','제공월','청구 번호','지급액','가상 이름']);
  sheet.addRow(['2026-09-01',100,'202608','private',90,'가상 이름']);
  assert.equal(suggestHeader(sheet,'청구자료'),2);
  assert.deepEqual(suggestColumns(sheet,'청구자료',2).columns,{key:4,month:3,amount:2});
  assert.deepEqual(suggestColumns(sheet,'지급자료',2).columns,{key:4,month:3,amount:5});
  assert.equal(suggestColumns(sheet,'지급자료',2).labels.has(6),false);
  assert.equal(suggestColumns(sheet,'지급자료',3).labels.size,0);
});
test('중복 후보, 반복 제목, 일반 번호와 금액에는 임의로 열을 지정하지 않는다',()=>{
  const sheet=new ExcelJS.Workbook().addWorksheet('자료');
  sheet.addRow(['번호','금액','지급월']);
  const titles=['청구번호','제공월','지급액','실지급액'];
  sheet.addRow(titles);sheet.addRow(titles);sheet.addRow(['A','202608',1,2]);
  assert.equal(suggestHeader(sheet,'지급자료'),0);
  assert.equal(suggestColumns(sheet,'지급자료',2).columns.amount,0);
  assert.deepEqual(suggestColumns(sheet,'지급자료',1).columns,{key:0,month:0,amount:0});
});

test('한쪽만 중복되어도 양쪽을 분리하고 다른 번호와 원본 행을 보존한다',()=>{
  const record=(id,amount)=>[id,'2026-08',amount];
  const result=comparePayments(read([record('private-a',100),record('b',50),record('c',10),record('c',-10)]),
    read([record('private-a',60),record('b',40),record('private-a',40)]));
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].difference,-10);
  assert.deepEqual([result.claimed,result.paid],[50,40]);
  assert.deepEqual(result.duplicates[0].payments,[{row:2,amount:60},{row:4,amount:40}]);
  assert.equal(result.duplicates[0].claims[0].amount,100);
  assert.deepEqual(result.duplicates[1].payments,[]);
  assert.ok(!JSON.stringify(result).includes('private-a'));
  const repeated=read([record('x',10),record('x',10)]);
  const only=comparePayments(repeated,repeated);
  assert.equal(only.rows.length,0);
  assert.equal(only.duplicates.length,1);
});
