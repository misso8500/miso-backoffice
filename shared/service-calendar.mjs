export const normalizeNumber = value => String(value ?? '').replace(/[\s-]/g,'').toUpperCase();
export const normalizeName = value => String(value ?? '').replace(/\s/g,'');

export function calendarPerson(people,calendar) {
  if(!calendar||typeof calendar.name!=='string'||!calendar.name.trim()||typeof calendar.number!=='string'||!/^L\d{10}$/.test(calendar.number))
    throw Error('수급자명과 인정번호를 확인해 주세요.');
  const matches=people.filter(p=>normalizeNumber(p.number)===calendar.number);
  if(matches.length!==1 || normalizeName(matches[0].name)!==normalizeName(calendar.name))
    throw Error('인정번호와 이름이 일치하는 수급자 한 명을 찾을 수 없습니다.');
  return matches[0];
}

export function normalizeSchedule(input,month) {
  if(!Array.isArray(input)||!input.length||input.length>310)throw Error('일정은 1~310건이어야 합니다.');
  const keys=new Set();
  const rows=input.map(item=>{
    const {date,start,end,worker,kind}=item??{};
    const time=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||date.slice(0,7)!==month||
       !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
       !time(start)||!time(end)||end<=start||
       ![worker,kind].every(s=>typeof s==='string'&&s.trim()&&s.length<=80))throw Error('예정일·시간·요양요원·급여 구분을 확인해 주세요.');
    const row={date,start,end,worker:worker.trim(),kind:kind.trim()};
    const key=JSON.stringify(row);
    if(keys.has(key))throw Error(date+' 일정이 중복되었습니다.');
    keys.add(key);
    return row;
  });
  return rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
