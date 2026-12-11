import {workError} from './work-tasks.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';

// 수급자 정기 평가 현황. The evaluations themselves are entered in 롱텀케어; this store keeps only the date each
// was done (or "해당 없음" with a reason), per recipient and year. Targets of a half are the recipients picked in
// any month of that half on the service screen. Key and period rules mirror src/lib/periodic-checks.ts.
const yearly=['needs'],halfly=['fall','sore','cognitive','result'];
const keyPeriod=(key,year)=>{
  if(yearly.includes(key))return [`${year}-01-01`,`${year}-12-31`];
  const [id,half]=key.split(':');
  if(!halfly.includes(id)||!['1','2'].includes(half))return null;
  return half==='1'?[`${year}-01-01`,`${year}-06-30`]:[`${year}-07-01`,`${year}-12-31`];
};
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T00:00:00Z`))&&new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)===value;
const addDays=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);
function checkYear(value){const year=Number(value);if(!Number.isInteger(year)||year<2000||year>2999)throw workError(400,'연도를 확인해 주세요.');return year;}
function checkHalf(value){const half=Number(value);if(half!==1&&half!==2)throw workError(400,'반기를 확인해 주세요.');return half;}
function checkEntry(key,entry,year){
  const period=keyPeriod(key,year);
  if(!period)throw workError(400,'평가 항목을 확인해 주세요.');
  if(entry===null)return null;
  if(entry?.na===true){
    const reason=typeof entry.reason==='string'?entry.reason.trim():'';
    if(reason.length>100)throw workError(400,'해당 없음 사유는 100자 이내로 적어 주세요.');
    return {na:true,reason};
  }
  if(!validDate(entry?.date)||entry.date<period[0]||entry.date>period[1])throw workError(400,`실시일은 ${period[0]}부터 ${period[1]} 사이로 입력해 주세요.`);
  return {date:entry.date};
}
const record=row=>row?{version:Number(row.version),items:JSON.parse(row.payload).items}:{version:0,items:{}};
const meeting=row=>row?{version:Number(row.version),...JSON.parse(row.payload)}:{version:0,meetingDate:'',appliedDate:''};

export function createPeriodicCheckStore(transaction){
  return {
    async periodicChecks(yearValue,halfValue){
      const year=checkYear(yearValue),half=checkHalf(halfValue);
      const [from,to]=half===1?[`${year}-01`,`${year}-06`]:[`${year}-07`,`${year}-12`];
      return transaction(async q=>{
        const months=new Map();
        for(const row of (await q('SELECT month,recipient_ids FROM recipient_service_months WHERE month BETWEEN $1 AND $2 ORDER BY month',[from,to])).rows){
          for(const id of JSON.parse(row.recipient_ids||'[]'))months.set(id,[...(months.get(id)??[]),row.month]);
        }
        const people=(await q(`SELECT id,name,care_grade,service_start_date FROM recipients WHERE ${recipientNotDeleted()}`,[])).rows.filter(row=>months.has(row.id));
        const records=new Map((await q('SELECT * FROM recipient_periodic_checks WHERE year=$1',[year])).rows.map(row=>[row.recipient_id,row]));
        const found=(await q('SELECT * FROM recipient_periodic_meetings WHERE year=$1 AND half=$2',[year,half])).rows[0];
        const rows=people.map(row=>({recipientId:row.id,name:row.name,careGrade:row.care_grade||'',serviceStartDate:row.service_start_date||'',months:months.get(row.id),record:record(records.get(row.id))}))
          .sort((a,b)=>a.name.localeCompare(b.name,'ko')||a.recipientId.localeCompare(b.recipientId));
        return {year,half,rows,meeting:meeting(found)};
      });
    },
    // Changes for several recipients are saved together: one request, one transaction, a version check each.
    async savePeriodicCheckRecords(yearValue,body,current){
      const year=checkYear(yearValue),changes=body?.changes;
      if(!Array.isArray(changes)||!changes.length||changes.length>500)throw workError(400,'저장할 평가 체크를 확인해 주세요.');
      const checked=changes.map(change=>{
        if(typeof change?.recipientId!=='string'||!/^[\w:-]{1,100}$/.test(change.recipientId)||!Number.isInteger(change.version)||change.version<0||!change.items||typeof change.items!=='object')throw workError(400,'수급자 정보를 확인해 주세요.');
        return {recipientId:change.recipientId,version:change.version,items:Object.fromEntries(Object.entries(change.items).map(([key,entry])=>[key,checkEntry(key,entry,year)]))};
      });
      return transaction(async q=>{
        const saved=[],now=new Date().toISOString();
        for(const change of checked){
          const old=(await q(`SELECT * FROM recipient_periodic_checks WHERE year=$1 AND recipient_id=$2${q.forUpdate??''}`,[year,change.recipientId])).rows[0];
          if(Number(old?.version??0)!==change.version)throw workError(409,'다른 화면에서 평가 체크가 변경되었습니다. 입력은 유지됩니다. 새로고침 후 다시 확인해 주세요.');
          const items=old?JSON.parse(old.payload).items:{};
          for(const [key,entry] of Object.entries(change.items)){if(entry===null)delete items[key];else items[key]=entry;}
          const payload=JSON.stringify({items});
          if(old)await q('UPDATE recipient_periodic_checks SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE year=$4 AND recipient_id=$5 RETURNING recipient_id',[payload,current.me.id,now,year,change.recipientId]);
          else await q('INSERT INTO recipient_periodic_checks(year,recipient_id,payload,version,updated_by,updated_at) VALUES($1,$2,$3,1,$4,$5) RETURNING recipient_id',[year,change.recipientId,payload,current.me.id,now]);
          saved.push({recipientId:change.recipientId,record:{version:change.version+1,items}});
        }
        return {saved};
      });
    },
    // 사례관리 회의 (기관 단위, 반기 1회): the meeting date and the date its result was applied (within 30 days).
    async savePeriodicMeeting(yearValue,halfValue,body,current){
      const year=checkYear(yearValue),half=checkHalf(halfValue);
      const [start,end]=half===1?[`${year}-01-01`,`${year}-06-30`]:[`${year}-07-01`,`${year}-12-31`];
      const meetingDate=body?.meetingDate||'',appliedDate=body?.appliedDate||'';
      if(!Number.isInteger(body?.version)||body.version<0)throw workError(400,'조회 버전을 확인해 주세요.');
      if(meetingDate&&(!validDate(meetingDate)||meetingDate<start||meetingDate>end))throw workError(400,`회의일은 ${start}부터 ${end} 사이로 입력해 주세요.`);
      if(appliedDate&&!meetingDate)throw workError(400,'회의일을 먼저 입력해 주세요.');
      if(appliedDate&&(!validDate(appliedDate)||appliedDate<=meetingDate||appliedDate>addDays(meetingDate,30)))throw workError(400,'반영일은 회의 다음 날부터 30일 이내로 입력해 주세요.');
      return transaction(async q=>{
        const old=(await q(`SELECT * FROM recipient_periodic_meetings WHERE year=$1 AND half=$2${q.forUpdate??''}`,[year,half])).rows[0];
        if(Number(old?.version??0)!==body.version)throw workError(409,'다른 화면에서 사례관리 회의가 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
        const payload=JSON.stringify({meetingDate,appliedDate}),now=new Date().toISOString();
        if(old)await q('UPDATE recipient_periodic_meetings SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE year=$4 AND half=$5 RETURNING year',[payload,current.me.id,now,year,half]);
        else await q('INSERT INTO recipient_periodic_meetings(year,half,payload,version,updated_by,updated_at) VALUES($1,$2,$3,1,$4,$5) RETURNING year',[year,half,payload,current.me.id,now]);
        return {version:body.version+1,meetingDate,appliedDate};
      });
    }
  };
}
