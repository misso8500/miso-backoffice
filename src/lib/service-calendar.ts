import type {Worksheet} from 'exceljs';
import {normalizeName,normalizeNumber,normalizeSchedule,type Calendar,type ScheduleEntry} from '../../shared/service-calendar.mjs';

export type ParsedCalendar=Calendar & {notes:string[]};

// 개인별 달력(시트 1장)과 여러 수급자를 묶은 서비스 일정표(시트 여러 장)를 모두 읽는다.
// 묶음은 시트별 오류를 errors에 모으고 나머지 수급자는 계속 읽는다. 시트 1장짜리는 오류를 그대로 던진다.
export async function parseCalendars(buffer:ArrayBuffer,month:string):Promise<{calendars:ParsedCalendar[];errors:string[]}> {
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
  const sheets=(await new Workbook().xlsx.load(await zip.generateAsync({type:'arraybuffer'}))).worksheets;
  if(!sheets.length||sheets.length>300)throw Error('시트가 1~300장인 달력 파일을 선택해 주세요.');
  const people=new Map<string,ParsedCalendar>(),failed=new Set<string>(),errors:string[]=[];
  for(const sheet of sheets) {
    const where=sheets.length>1?sheet.name+' — ':'';
    let number='';
    try{
      const page=readSheet(sheet,month);
      number=page.number;
      if(failed.has(number))throw Error('같은 수급자의 다른 장을 읽지 못해 함께 제외합니다.');
      const notes=page.notes.map(n=>where+n);
      const prior=people.get(number);
      if(!prior){people.set(number,{...page,notes});continue;}
      // 월중 등급 변경 등으로 한 수급자가 여러 장에 나뉘어 나온다. 같은 날 시간이 겹치면 합치지 않는다.
      if(normalizeName(prior.name)!==normalizeName(page.name))throw Error('같은 인정번호의 수급자명이 다릅니다.');
      const overlap=page.entries.find(e=>prior.entries.some(p=>p.date===e.date&&p.start<e.end&&e.start<p.end));
      if(overlap)throw Error(overlap.date+' 일정이 같은 수급자의 앞 장과 겹칩니다.');
      prior.entries=normalizeSchedule([...prior.entries,...page.entries],month);
      prior.notes.push(...notes);
    }catch(e){
      // 한 장이라도 못 읽은 수급자는 일부 일정만 등록되지 않도록 통째로 뺀다.
      if(number){failed.add(number);people.delete(number);}
      errors.push(where+(e instanceof Error?e.message:'시트를 읽지 못했습니다.'));
    }
  }
  if(sheets.length===1&&errors.length)throw Error(errors[0]);
  return {calendars:[...people.values()],errors};
}

function readSheet(sheet:Worksheet,month:string):ParsedCalendar {
  if(sheet.rowCount>300||sheet.columnCount>150)throw Error('수급자 한 명의 월별 달력 시트가 아닙니다.');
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
  if(total===undefined||!Number.isInteger(total))throw Error('달력의 합계 횟수를 찾을 수 없습니다. 원본을 확인해 주세요.');
  // 합계 횟수는 청구 기준이라 같은 날 이어진 방문은 1회로, 4시간을 넘는 방문은 2회로 셀 수 있다. 막지 않고 알린다.
  const notes=total===entries.length?[]:['청구 횟수 '+total+'회 · 읽은 일정 '+entries.length+'건. 원본과 같은지 확인하세요.'];
  return {name,number,entries:normalizeSchedule(entries,month),notes};
}
