import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {filterPayments,readRecords,comparePayments,suggestColumns,suggestHeader} from '../src/lib/claim-payment.ts';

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

test('결과별 건수와 행 검색은 파일별로 구분하며 중복 순번과 전체 합계를 유지한다',()=>{
  const data=rows=>read(rows.map(([id,amount])=>[id,202608,amount]));
  const result=comparePayments(data([['a',1],['b',2],['c',3],['x',1],['x',2],['y',1]]),
    data([['a',1],['b',4],['d',5],['y',2],['y',3]]));
  const initial=filterPayments(result,'확인 필요','양쪽','');
  assert.deepEqual(initial.counts,{'전체':6,'확인 필요':5,'금액 일치':1,'금액 차이':1,'중복 번호':2,'청구자료에만 있음':1,'지급자료에만 있음':1});
  assert.equal(filterPayments(result,'전체','양쪽','4').rows.length,2);
  assert.equal(filterPayments(result,'전체','청구','4').rows[0].status,'청구자료에만 있음');
  assert.equal(filterPayments(result,'금액 일치','양쪽','2').rows.length,1);
  assert.equal(filterPayments(result,'전체','양쪽','2').rows.length,1);
  assert.equal(filterPayments(result,'금액 차이','양쪽','4').rows.length,0);
  assert.deepEqual(filterPayments(result,'중복 번호','지급','6').duplicates.map(g=>g.index),[2]);
  assert.equal(filterPayments(result,'전체','양쪽','1.1').invalid,true);
  assert.equal(filterPayments(result,'전체','양쪽','0').invalid,true);
  assert.deepEqual([result.claimed,result.paid],[6,10]);
});

test('검색 결과 엑셀은 전체 검색 범위를 담고 금액 0과 빈칸을 구분하며 원본 번호를 제외한다',async()=>{
  const {paymentWorkbook}=await import('../src/lib/claim-payment-export.ts');
  const data=Array.from({length:55},(_,i)=>['private-'+i,202608,i]);
  const result=comparePayments(read(data),read([['private-0',202608,0],['private-1',202608,-10]]));
  const visible=filterPayments(result,'전체','양쪽','');
  const report={month:'2026-08',filter:'전체',side:'양쪽',query:'',visible};
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await paymentWorkbook(report));
  const sheet=book.getWorksheet('금액 비교');
  assert.equal(sheet.rowCount,56);
  assert.equal(sheet.getCell('F2').value,0);
  assert.equal(sheet.getCell('F3').value,-11);
  assert.equal(sheet.getCell('E4').value,null);
  assert.equal(sheet.getCell('F4').value,null);
  assert.equal(sheet.getCell('B56').value,56);
  assert.equal(book.getWorksheet('검토 범위').getCell('B6').value,55);
  assert(!JSON.stringify(book.worksheets.map(s=>s.getSheetValues())).includes('private-'));
  await assert.rejects(paymentWorkbook({...report,visible:filterPayments(result,'전체','양쪽','999')}),/내려받을/);
});

test('한 행의 여러 오류와 다음 오류를 셀 주소로 보고하고 원본 값은 포함하지 않는다',()=>{
  assert.throws(()=>read([[null,'2026-07','private-money'],['private-key','invalid',0],['B',202608,10]]),error=>{
    assert.deepEqual(error.issues.map(issue=>issue.address),['A2','B2','C2','B3']);
    assert.match(error.issues[1].message,/다릅니다/);
    assert.match(error.issues[3].message,/형식/);
    assert(!JSON.stringify(error.issues).includes('private-'));
    return true;
  });
});

test('셀 오류 엑셀은 펼치지 않은 행까지 기록하고 원본 값과 파일 오류 메시지는 제외한다',async()=>{
  const {paymentIssueWorkbook}=await import('../src/lib/claim-payment-export.ts');
  const problems=[{label:'청구자료',issues:[],error:'private-file'}];
  await assert.rejects(paymentIssueWorkbook('2026-08',problems),/셀 오류/);
  try{read(Array.from({length:14},()=>['private-key',202608,'private-money']));}
  catch(e){problems.push({label:'지급자료',issues:e.issues});}
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await paymentIssueWorkbook('2026-08',problems));
  const sheet=book.worksheets[0];
  assert.equal(sheet.rowCount,15);
  assert.deepEqual(sheet.getRow(15).values.slice(1,5),['2026-08','지급자료','C15','금액']);
  assert(!JSON.stringify(sheet.getSheetValues()).includes('private-'));
});
