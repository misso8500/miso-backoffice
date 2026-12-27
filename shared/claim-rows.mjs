import {normalizeName,normalizeNumber} from './service-calendar.mjs';

export function claimRows(month,rows) {
  if(!Array.isArray(rows)||!rows.length||rows.length>20000)throw Error('청구 자료를 1~20,000행으로 준비해 주세요.');
  const seen=new Set();
  return rows.map((row,i)=>{
    const {date,count,minutes}=row??{};
    const number=normalizeNumber(row?.number), name=normalizeName(row?.name), worker=normalizeName(row?.worker);
    const key=JSON.stringify([number,worker,date]);
    if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||date.slice(0,7)!==month||
      !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
      typeof row.number!=='string'||!/^L\d{10}$/.test(number)||
      ![row.name,row.worker].every(v=>typeof v==='string'&&v.trim()&&v.length<=50)||
      !Number.isInteger(count)||count<1||count>1440||
      !(minutes===null||(Number.isInteger(minutes)&&minutes>0&&minutes<=1440)))
      throw Error((i+2)+'행의 인정번호, 이름, 해당 월 제공일자, 횟수와 시간을 확인해 주세요.');
    if(seen.has(key))throw Error((i+2)+'행 중복입니다. 같은 수급자·요양보호사·일자는 한 행으로 합쳐 주세요.');
    seen.add(key);
    return {number,name,worker,date,count,minutes};
  });
}
