import { managerRowsFromTable, normalizeManagerVisits, type ManagerVisit } from '../../shared/manager-rfid.mjs';

/** 롱텀 "서비스관리자 RFID 전송내용" 엑셀을 읽어 관리자 방문 행으로 바꾼다. 핸드폰번호 칸은 읽지 않는다. */
export async function parseManagerVisits(buffer: ArrayBuffer, month: string): Promise<ManagerVisit[]> {
  if (buffer.byteLength > 3_000_000) throw Error('3MB 이하의 엑셀 파일을 선택해 주세요.');
  const { default: { Workbook } } = await import('exceljs');
  const book = await new Workbook().xlsx.load(buffer).catch(() => { throw Error('엑셀을 읽지 못했습니다. 암호 없는 .xlsx 파일을 선택해 주세요.'); });
  const [sheet] = book.worksheets;
  if (!sheet || sheet.rowCount > 2002) throw Error('시트 한 개, 2,000행 이하의 서비스관리자 RFID 전송내용을 선택해 주세요.');
  const table: string[][] = [];
  for (let i = 1; i <= sheet.rowCount; i++) {
    const row = sheet.getRow(i), cells: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c++) cells.push(row.getCell(c).text);
    table.push(cells);
  }
  return normalizeManagerVisits(managerRowsFromTable(table), month);
}
