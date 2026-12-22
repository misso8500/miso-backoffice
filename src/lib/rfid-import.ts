import { normalizeTransfers } from '../../shared/rfid-import.mjs';

export async function parseTransfers(buffer:ArrayBuffer, month:string) {
  if (buffer.byteLength > 3_000_000) throw Error('3MB 이하의 엑셀 파일을 선택해 주세요.');
  const {default:{Workbook}} = await import('exceljs');
  const book = await new Workbook().xlsx.load(buffer).catch(() => {
    throw Error('엑셀을 읽지 못했습니다. 암호 없는 .xlsx 파일을 선택해 주세요.');
  });
  const [sheet] = book.worksheets;
  if (!sheet || book.worksheets.length !== 1 || sheet.rowCount > 10001) throw Error('시트 한 개, 10,000행 이하의 전체 전송내용을 선택해 주세요.');
  const columns = new Map<string,number>();
  sheet.getRow(1).eachCell((cell,index) => columns.set(cell.text.replace(/\s/g,''),index));
  const fields = ['구분','수급자성명','인정번호','요양요원','급여종류','총시간','시작시간','종료시간','사용여부'];
  if (!fields.every(field => columns.has(field))) throw Error('첫 행에 인정번호와 사용여부가 있는 전체 RFID 실시간전송내용을 선택해 주세요.');
  const raw:unknown[] = [];
  for (let i=2;i<=sheet.rowCount;i++) {
    const row = sheet.getRow(i);
    const [kind,name,number,worker,service,total,start,end,use] = fields.map(field => row.getCell(columns.get(field)!).text.trim());
    raw.push({kind,name,number,worker,service,minutes:total ? Number(total) : null,start,end:end || null,
      active:use==='사용' ? true : use==='미사용' ? false : null});
  }
  const rows = normalizeTransfers(raw,month);
  return {rows, duplicates:raw.length-rows.length};
}
