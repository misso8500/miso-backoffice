import { stripNameTags } from '../../shared/service-calendar.mjs';
import {normalizeTransfers} from '../../shared/rfid-import.mjs';
import {correctedStamp} from './rfid-check.ts';

const squash = (text:string) => text.replace(/\s/g,'');

async function load(buffer:ArrayBuffer) {
  if (buffer.byteLength > 3_000_000) throw Error('3MB 이하의 엑셀 파일을 선택해 주세요.');
  const {default:{Workbook}} = await import('exceljs');
  const book = await new Workbook().xlsx.load(buffer).catch(() => {
    throw Error('엑셀을 읽지 못했습니다. 암호 없는 .xlsx 파일을 선택해 주세요.');
  });
  return book;
}

export async function detectTransferFile(buffer:ArrayBuffer):Promise<'worker'|'realtime'|null> {
  try {
    const [sheet] = (await load(buffer)).worksheets;
    if (!sheet) return null;
    const first:string[] = [], second:string[] = [];
    sheet.getRow(1).eachCell({includeEmpty:false},cell => first.push(squash(cell.master.text)));
    sheet.getRow(2).eachCell({includeEmpty:false},cell => second.push(squash(cell.master.text)));
    if (first.includes('수급자성명') && first.includes('사용여부')) return 'realtime';
    if (second.includes('시작') && first.includes('서비스제공')) return 'worker';
  } catch { /* 읽을 수 없으면 알 수 없는 파일 */ }
  return null;
}

// 시각 "2026.12.01 10:45:37" → "2026-12-01 10:45:37". 숫자가 없으면(미전송, -) null.
function time(raw:string) {
  const value = raw.replace(/\(수정\)\s*$/,'').trim();
  if (!/\d/.test(value)) return null;
  const m = value.match(/^(\d{4})[.-](\d\d)[.-](\d\d)\s+(\d\d):(\d\d):(\d\d)$/);
  return m ? m[1]+'-'+m[2]+'-'+m[3]+' '+m[4]+':'+m[5]+':'+m[6] : value;
}

export async function parseWorkerTransfers(buffer:ArrayBuffer, month:string) {
  const book = await load(buffer);
  const [sheet] = book.worksheets;
  if (!sheet || book.worksheets.length !== 1 || sheet.rowCount > 10002) throw Error('시트 한 개, 10,000행 이하의 요양요원 전송내역을 선택해 주세요.');
  const columns = new Map<string,number>();
  sheet.getRow(2).eachCell({includeEmpty:false},(cell,index) => {
    const group = squash(sheet.getRow(1).getCell(index).master.text), label = squash(cell.master.text);
    if (!label) return;
    if (['시작','종료'].includes(label)) columns.set(group+label,index);
    else if (group === '사용여부') { if (!columns.has('사용여부')) columns.set('사용여부',index); }
    else columns.set(label,index);
  });
  const fields = ['구분','수급자성명(서명)','인정관리번호','요양요원(서명)','급여종류','총시간','서비스제공시작','서비스제공종료','사용여부'];
  if (!['급여계약통보시작','급여계약통보종료',...fields].every(field => columns.has(field))) throw Error('첫 두 줄에 급여계약통보와 서비스제공 시작·종료가 있는 요양요원 전송내역을 선택해 주세요.');
  const raw:unknown[] = [];
  for (let i=3;i<=sheet.rowCount;i++) {
    const row = sheet.getRow(i);
    const get = (field:string) => columns.has(field) ? row.getCell(columns.get(field)!).master.text.trim() : '';
    const [kind,name,number,worker,service,total,start,end,use] = fields.map(get);
    if (!name && !number && !start) continue;
    let correctedAt:string|undefined;
    try { correctedAt = correctedStamp(get('전송수정일')); } catch { throw Error(i+'행의 전송수정일을 확인해 주세요.'); }
    const minutes = total.match(/^(\d+)\s*분?$/);
    raw.push({...(correctedAt ? {correctedAt} : {}),kind,
      name:stripNameTags(name).replace(/\s+/g,' '),number:number.replace(/\s/g,'').toUpperCase(),
      worker:worker.replace(/\s*\([YN]\)$/i,'').trim(),service:service === '요양' ? '방문요양' : service,
      minutes:minutes ? Number(minutes[1]) : null,start:time(start) ?? '',end:time(end),
      active:use === '사용' ? true : use === '미사용' ? false : null});
  }
  return {rows:normalizeTransfers(raw,month)};
}
