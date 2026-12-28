import {normalizeNumber,normalizeSchedule,type Calendar,type ScheduleEntry} from '../../shared/service-calendar.mjs';

export async function parseCalendar(buffer:ArrayBuffer,month:string):Promise<Calendar> {
  if(buffer.byteLength>2_000_000)throw Error('2MB 이하의 파일을 선택해 주세요.');
  const [{default:JSZip},{default:{Workbook}}]=await Promise.all([import('jszip'),import('exceljs')]);
  const zip=await JSZip.loadAsync(buffer).catch(()=>{throw Error('암호 없는 .xlsx 파일이 필요합니다.');});
  // Printed calendars may reference missing picture anchors. Only sheet cells are needed.
  let size=0;
  for(const entry of Object.values(zip.files)) {
    size+=(entry as unknown as {_data?:{uncompressedSize:number}})._data?.uncompressedSize??0;
    if(size>20_000_000)throw Error('압축 해제한 파일이 너무 큽니다.');
  }
  zip.remove('xl/drawings');zip.remove('xl/media');
  for(const sheet of zip.file(/^xl\/worksheets\/sheet\d+\.xml$/))
    zip.file(sheet.name,(await sheet.async('string')).replace(/<drawing\b[^>]*\/>/g,''));
  const book=await new Workbook().xlsx.load(await zip.generateAsync({type:'arraybuffer'}));
  const [sheet]=book.worksheets;
  if(book.worksheets.length!==1||sheet.rowCount>300||sheet.columnCount>150)throw Error('수급자 한 명의 월별 달력 파일을 선택해 주세요.');
  const text=(r:number,c:number)=>sheet.getCell(r,c).text.trim();
  const headers=new Map<string,number>();
  sheet.getRow(6).eachCell((cell,c)=>{if(cell.master===cell)headers.set(cell.text.replace(/\s/g,''),c);});
  const nameCol=headers.get('수급자명'),numberCol=headers.get('장기요양인정번호');
  if(!nameCol||!numberCol||text(2,13)!=='방문요양')throw Error('방문요양 급여제공계획 달력 양식을 확인해 주세요.');
  const actual=text(2,3)+'-'+text(2,9).padStart(2,'0');
  if(actual!==month)throw Error('조회 월과 다릅니다. 파일은 '+actual+' 자료입니다.');
  const name=text(7,nameCol),number=normalizeNumber(text(7,numberCol));
  if(!name||!/^L\d{10}$/.test(number))throw Error('수급자명 또는 인정번호가 없습니다.');
  const entries:ScheduleEntry[]=[];
  const dates=new Map<number,string>();
  let total:number|undefined,countColumn=0;
  for(let i=10;i<=sheet.rowCount;i++) {
    const row=sheet.getRow(i);
    row.eachCell((cell,c)=>{if(cell.master===cell&&cell.text.trim()==='횟수')countColumn=c;});
    if(countColumn) {
      row.eachCell(cell=>{if(cell.text.trim()==='합계')total=Number(text(i,countColumn));});
      continue;
    }
    row.eachCell((cell,c)=>{
      if(cell.master!==cell)return;
      const value=cell.text.trim();
      const day=value.match(/^(\d{1,2})(?:\s+[^\s()[\]][^()[\]]*?)?\s*\([^)]*\)$/); // '25  성탄절 (일반)' 같은 공휴일 칸 포함
      if(day){dates.set(c,month+'-'+day[1].padStart(2,'0'));return;}
      if(!value)return;
      const date=dates.get(c);
      // '[가족/요원A] 11:00~12:00' or, for 일반 방문요양, just '[요원B] 12:00~14:30' → 방문.
      const rest=value.replace(/\[(?:([^/\]]+)\/)?([^/\]]+)\]\s*(\d{2}:\d{2})\s*~\s*(\d{2}:\d{2})/g,
        (_,kind:string|undefined,worker:string,start:string,end:string)=>{
          if(!date)throw Error(cell.address+'의 날짜를 확인할 수 없습니다.');
          entries.push({date,kind:kind??'방문',worker,start,end});
          return '';
        });
      if(rest.trim())throw Error(cell.address+'의 일정을 읽을 수 없습니다.');
    });
  }
  if(total===undefined||total!==entries.length)throw Error('달력의 합계와 읽은 일정 수가 다릅니다. 원본을 확인해 주세요.');
  return {name,number,entries:normalizeSchedule(entries,month)};
}
