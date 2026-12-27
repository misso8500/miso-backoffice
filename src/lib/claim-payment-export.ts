import type {CellIssue,filterPayments,PaymentFilter,PaymentSide} from './claim-payment';
import type {Worksheet} from 'exceljs';

export type PaymentReport={
  month:string;
  filter:PaymentFilter;
  side:PaymentSide;
  query:string;
  visible:ReturnType<typeof filterPayments>;
};

function prepare(sheet:Worksheet,headers:string[],widths:number[],money:number[]){
  sheet.columns=widths.map(width=>({width}));
  const head=sheet.addRow(headers);
  head.font={bold:true,color:{argb:'FFFFFFFF'}};
  head.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF36555C'}};
  head.height=22;
  for(const index of money)sheet.getColumn(index).numFmt='#,##0;[Red]-#,##0;0';
}

export async function paymentWorkbook({month,filter,side,query,visible}:PaymentReport){
  const {rows,duplicates}=visible;
  if(visible.invalid||(!rows.length&&!duplicates.length))throw Error('내려받을 결과가 없습니다.');
  const {default:{Workbook}}=await import('exceljs');
  const book=new Workbook();
  const summary=book.addWorksheet('검토 범위');
  prepare(summary,['항목','내용'],[26,80],[]);
  summary.addRows([
    ['귀속월',month],['비교 결과',filter],['검색 파일',query?side:'양쪽'],
    ['검색 행',query?Number(query):'전체'],['검색 결과(건)',rows.length+duplicates.length],
    ['일대일 및 단독 내역(건)',rows.length],['중복 번호(건)',duplicates.length],
    ['차액 기준','지급액에서 청구액을 뺀 금액입니다. 한쪽에만 있는 건의 차액은 비워 둡니다.'],
    ['중복 번호','같은 묶음의 원본 행을 함께 확인하세요. 중복 금액은 합산하지 않습니다.'],
    ['확인 사항','지급 여부와 차이 사유는 원본에서 확인하세요.']
  ]);
  if(rows.length){
    const sheet=book.addWorksheet('금액 비교',{views:[{state:'frozen',ySplit:1}]});
    prepare(sheet,['결과','청구 행','지급 행','청구액(원)','지급액(원)','지급액 − 청구액(원)'],[24,12,12,22,22,25],[4,5,6]);
    for(const {status,claim,payment,difference} of rows){
      sheet.addRow([status,claim?.row,payment?.row,claim?.amount,payment?.amount,difference]);
    }
    sheet.autoFilter='A1:F'+sheet.rowCount;
  }
  if(duplicates.length){
    const sheet=book.addWorksheet('중복 번호',{views:[{state:'frozen',ySplit:1}]});
    prepare(sheet,['화면 묶음','원본 파일 구분','원본 행','금액(원)'],[18,20,14,22],[4]);
    for(const {index,claims,payments} of duplicates){
      for(const entry of claims)sheet.addRow(['중복 '+index,'청구',entry.row,entry.amount]);
      for(const entry of payments)sheet.addRow(['중복 '+index,'지급',entry.row,entry.amount]);
    }
    sheet.autoFilter='A1:D'+sheet.rowCount;
  }
  return book.xlsx.writeBuffer();
}

export type FileProblem={label:'청구자료'|'지급자료';issues:CellIssue[];error?:string};

export async function paymentIssueWorkbook(month:string,problems:FileProblem[]){
  if(!problems.some(p=>p.issues.length))throw Error('내려받을 셀 오류가 없습니다.');
  const {default:{Workbook}}=await import('exceljs');
  const book=new Workbook();
  const sheet=book.addWorksheet('셀 오류',{views:[{state:'frozen',ySplit:1}]});
  prepare(sheet,['귀속월','원본 구분','셀 주소','점검 항목','수정 방법'],[14,16,14,16,80],[]);
  for(const {label,issues} of problems){
    for(const {address,field,message} of issues)sheet.addRow([month,label,address,field,message]);
  }
  sheet.autoFilter='A1:E'+sheet.rowCount;
  return book.xlsx.writeBuffer();
}
