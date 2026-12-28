import ExcelJS from 'exceljs';

const mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function addPage(book,title,{month=11,number='L1234567890',name='A',time='08:00',total=2,day1='1 (일반)',schedule,schedule2}={}) {
  const sheet=book.addWorksheet(title);
  for(const [cell,value] of Object.entries({
    C2:2026,I2:month,M2:'방문요양',B6:'수급자명',P6:'장기요양인정번호',B7:name,P7:number,
    B10:day1,F10:'2 (일반)',B11:schedule??'[가족/담당자]\n'+time+'~09:00\n[방문/지원자]\n16:00~17:00',
    ...(schedule2?{F11:schedule2}:{}),
    V21:'횟수',O23:'합계',V23:total
  }))sheet.getCell(cell).value=value;
  sheet.mergeCells('B10:E10');sheet.mergeCells('B11:E11');
}

export async function calendarFile(options={}) {
  const book=new ExcelJS.Workbook();
  addPage(book,'달력',options);
  return {name:(options.name??'A')+'.xlsx',mimeType,buffer:await book.xlsx.writeBuffer()};
}

// 서비스 일정표처럼 수급자별 달력이 'Page 1', 'Page 2'… 시트로 묶인 파일.
export async function calendarBundle(pages) {
  const book=new ExcelJS.Workbook();
  pages.forEach((options,i)=>addPage(book,'Page '+(i+1),options));
  return {name:'report.xlsx',mimeType,buffer:await book.xlsx.writeBuffer()};
}
