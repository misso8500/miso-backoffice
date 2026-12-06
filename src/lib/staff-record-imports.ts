// Reads the files that fill staff documents: the 롱텀케어 근무내역 조회 workbook and a chat-based journal draft.
// The interpretation lives in shared/staff-imports.mjs so node tests can check it without a browser.

export async function readLongtermGrid(file: File): Promise<string[][]> {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('10MB 이하의 엑셀 파일을 선택해 주세요.');
  const buffer = await file.arrayBuffer();
  const magic = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (magic[0] === 0xd0 && magic[1] === 0xcf && magic[2] === 0x11 && magic[3] === 0xe0) {
    throw new Error('이전 형식(.xls) 파일입니다. 롱텀케어에서 받은 파일을 Excel로 연 뒤 .xlsx로 저장한 사본을 선택해 주세요.');
  }
  const { default: { Workbook } } = await import('exceljs');
  const workbook = new Workbook();
  try { await workbook.xlsx.load(buffer); }
  catch { throw new Error('엑셀을 읽을 수 없습니다. 롱텀케어 근무내역 조회에서 받은 .xlsx 파일을 확인해 주세요.'); }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('엑셀에 시트가 없습니다.');
  const grid: string[][] = [];
  // Merged cells report the merged value in every cell they cover, which the day-column reading relies on.
  for (let line = 1; line <= sheet.rowCount; line++) {
    const row = sheet.getRow(line), cells: string[] = [];
    for (let column = 1; column <= sheet.columnCount; column++) cells.push(row.getCell(column).text);
    grid.push(cells);
  }
  return grid;
}

export async function readJsonFile(file: File): Promise<unknown> {
  if (!file.size || file.size > 2 * 1024 * 1024) throw new Error('2MB 이하의 초안 파일을 선택해 주세요.');
  try { return JSON.parse(await file.text()); }
  catch { throw new Error('초안 파일을 읽을 수 없습니다. journal-YYYY-MM.json 파일을 선택해 주세요.'); }
}
