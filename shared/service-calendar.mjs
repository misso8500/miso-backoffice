export const normalizeNumber = value => String(value ?? '').replace(/[\s-]/g,'').toUpperCase();
// 롱텀 엑셀 이름 칸에는 줄바꿈과 함께 '(5등급)'·'(인지지원등급)' 같은 등급이나 서명 표시 '(Y)/(N)'가 붙어 온다.
// 사람을 맞출 때는 공백과 이 꼬리표를 뗀다(5등급 수급자가 '수급자 확인'으로 빠지던 문제, 2026-12-31).
export const stripNameTags = value => String(value ?? '').replace(/\s*\((?:[YN]|[^()]*등급)\)\s*$/i, '').replace(/\s*\((?:[YN]|[^()]*등급)\)\s*$/i, '').trim();
export const normalizeName = value => stripNameTags(String(value ?? '').replace(/\s/g,''));
// 롱텀 달력 칸에 요원이 여럿 적힐 수 있다('[가족/요원A,관리자B]': 5등급 인지활동형의 요양보호사+프로그램관리자).
// 태그는 그중 한 명만 하므로 적힌 이름 중 하나와 같으면 예정 제공자로 본다.
// 요양보호사 자리가 비고 프로그램관리자만 적힌 칸(',관리자B')은 방문 계획이 아니다. 대조에서 뺀다(2026-12-31 사용자).
export const managerOnlyPlan = planned => { const parts = String(typeof planned === 'string' ? planned : planned?.name ?? '').split(/[,，]/); return parts.length > 1 && !normalizeName(parts[0]); };
export const hasPlanWorker = (planned, worker) => {
  const name = normalizeName(worker);
  return !!name && String(planned ?? '').split(/[,，]/).some(part => normalizeName(part) === name);
};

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
