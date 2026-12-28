import ExcelJS from 'exceljs';

export async function calendarFile({number='L1234567890',name='A',time='08:00',total=2,day1='1 (일반)',schedule}={}) {
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('달력');
  for(const [cell,value] of Object.entries({
    C2:2026,I2:11,M2:'방문요양',B6:'수급자명',P6:'장기요양인정번호',B7:name,P7:number,
    B10:day1,F10:'2 (일반)',B11:schedule??'[가족/담당자]\n'+time+'~09:00\n[방문/지원자]\n16:00~17:00',
    V21:'횟수',O23:'합계',V23:total
  }))sheet.getCell(cell).value=value;
  sheet.mergeCells('B10:E10');sheet.mergeCells('B11:E11');
  return {name:name+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await book.xlsx.writeBuffer()};
}
