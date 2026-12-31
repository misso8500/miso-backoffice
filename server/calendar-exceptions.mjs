import {dashboardMonths,summarizeMonth} from './operations-dashboard.mjs';
import {reviewFilter,missingPairs} from '../shared/month-overview.mjs';
import {transferPairs,unlinked} from '../shared/transfer-pairs.mjs';
import {createRecipientServiceMonthStore} from './recipient-service-months.mjs';
import {claimRows} from '../shared/claim-rows.mjs';
import {manualRecord,manualLibrary,recordHash} from './manual-record.mjs';
import {workError} from './work-tasks.mjs';
import {createRfidStore} from './work-rfid.mjs';
import {createTransferStore} from './rfid-import.mjs';
import {snapshotReader} from './read-snapshot.mjs';
import {isShort} from '../shared/claim-colors.mjs';
import {CLAIM_FLAGS,claimRulesFor,compareCalendar} from '../shared/calendar-comparison.mjs';
import {evidence,legacyReasons,noteReasons,reasonFlags,reasons,reviewCases,TAG_ERROR,validDay,EXCLUDE_REASON,UNUSED_REASON,isUnused} from '../shared/calendar-exceptions.mjs';
import {claimPrepFrom} from './claim-prep.mjs';
import {monthChanges,withChanges} from './schedule-changes.mjs';
import {normalizeManagerVisits,MANAGER_REASONS} from '../shared/manager-rfid.mjs';
import {claimLongtermIn,readChecks} from './claim-longterm.mjs';
import {loadServiceWorkers} from './recipient-service-months.mjs';
import {workRequestId} from './work-journal.mjs';
import {recipientNotDeleted} from './recipient-deletions.mjs';
import {normalizeNumber} from '../shared/service-calendar.mjs';
import {checkKeys} from '../shared/claim-longterm.mjs';

function checkMonth(month) {
  if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))throw workError(400,'조회 월을 확인해 주세요.');
}

async function readEvents(q,month) {
  const {rows}=await q('SELECT payload FROM work_calendar_reviews WHERE month=$1 ORDER BY seq',[month]);
  return rows.map(row=>JSON.parse(row.payload));
}

async function latestManagerVisits(q,month) {
  const [row]=(await q('SELECT version,payload,file_name,updated_at FROM work_manager_rfid_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[month])).rows;
  return row?{version:row.version,fileName:row.file_name,updatedAt:row.updated_at,rows:JSON.parse(row.payload)}:null;
}
async function claimNotes(q,month) {
  const {rows}=await q('SELECT n.item_key,n.reason,n.note,n.updated_by,n.updated_at,m.name AS updated_by_name FROM work_claim_prep_notes n LEFT JOIN work_members m ON m.id=n.updated_by WHERE n.month=$1',[month]);
  return new Map(rows.map(r=>[r.item_key,{reason:r.reason,note:r.note,updatedBy:r.updated_by,updatedByName:r.updated_by_name??'',updatedAt:r.updated_at}]));
}

const CLAIM_KINDS=['태그미전송','시작미전송'];
const clock=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
// 청구 입력(롱텀에 손으로 넣을 시작·종료·요양보호사). 요양보호사는 명부에서 다시 읽는다.
function checkClaim(claim) {
  if(!claim||typeof claim!=='object'||!CLAIM_KINDS.includes(claim.kind)||!clock(claim.start)||!clock(claim.end)||claim.start>=claim.end||
    typeof claim.workerId!=='string'||!claim.workerId||claim.workerId.length>200)
    throw workError(400,'청구 입력의 종류, 시작·종료 시각과 요양보호사를 확인해 주세요.');
}
async function claimOf(q,claim) {
  const staff=(await loadServiceWorkers(q)).find(w=>w.id===claim.workerId&&w.enabled&&!w.isDraft&&!w.anchorContractId);
  if(!staff)throw workError(400,'요양보호사를 근로자 명부에서 선택해 주세요.');
  return {kind:claim.kind,start:claim.start,end:claim.end,worker:{id:staff.id,name:staff.name}};
}
const claimMinutes=claim=>{const m=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));return m(claim.end)-m(claim.start);};
// 급여 근거에서 빼는 항목: 중복 전송, 그리고 같은 수급자·날짜의 청구 입력(취소 안 된 것)과 시간이 겹치는 계획 외 전송.
function payrollSkip(cases) {
  const claims=new Map();
  for(const {item,history} of cases) {
    const last=history.at(-1);
    if(!last?.claim||last.cancelled)continue;
    const key=item.number+'/'+item.date;
    claims.set(key,[...(claims.get(key)??[]),last.claim]);
  }
  return ({item})=>{
    if(item.flags.includes(CLAIM_FLAGS.dup))return true;
    if(!item.actual||item.plan||!item.flags.includes(CLAIM_FLAGS.outside))return false;
    const from=item.actual.start.slice(11,16),to=item.actual.end?item.actual.end.slice(11,16):from;
    return (claims.get(item.number+'/'+item.date)??[]).some(c=>from<c.end&&c.start<to||from===to&&from>=c.start&&from<c.end);
  };
}
const checkReason=(reason,note,errorDate)=>{
  if(![...reasons,...legacyReasons].includes(reason)||typeof note!=='string'||note.length>500||(reason==='기타'&&!note.trim()))
    throw workError(400,'사유와 처리 상태를 확인해 주세요. 기타 사유에는 메모가 필요합니다.');
  if(reason===TAG_ERROR?!validDay(errorDate):errorDate!==undefined)throw workError(400,'태그 오류는 오류 지정일을 함께 적어 주세요.');
};
async function append(q,month,events) {
  for(const event of events) {
    const saved=await q('INSERT INTO work_calendar_reviews(month,seq,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING seq',
      [month,event.seq,JSON.stringify(event)]);
    if(!saved.rows.length)throw changed();
  }
}

const changed=()=>workError(409,'일정, 전송자료 또는 처리 이력이 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
const latest=Symbol();
async function comparison(q,month,version) {
  const inner=fn=>fn(q);
  const batch=await createTransferStore(inner).transferMonth(month);
  if(version!==latest&&batch.version!==version)throw changed();
  const people=await createRfidStore(inner,snapshotReader(inner)).rfidMonth(month);
  // 일정 변경 기록을 합친 계획으로 대조한다(화면 RfidCompareView와 같은 규칙).
  const changes=await monthChanges(q,month);
  const rows=withChanges(people.rows,changes);
  const at=new Date().toISOString();
  const now=new Date(Date.parse(at)+9*3600000).toISOString().slice(0,19);
  const report=compareCalendar(rows,batch.rows,now,batch.through,{claimRules:claimRulesFor(month)});
  return {people:rows,report,at,batch,changes};
}

async function claimPrepIn(q,month) {
  const {report,batch,people,changes}=await comparison(q,month,latest);
  const manager=await latestManagerVisits(q,month);
  const notes=await claimNotes(q,month);
  const cases=reviewCases(report,await readEvents(q,month),{claimRules:claimRulesFor(month)});
  const unused=new Set(cases.filter(isUnused).map(entry=>entry.item.plan));
  const longterm=await claimLongtermIn(q,month,people,unused);
  return {...claimPrepFrom(month,people,cases,batch,{changes,manager,notes}),longterm};
}

export function createCalendarReviewStore(transaction) {
  return {
    operationsDashboard(end,metric=null) {
      checkMonth(end);
      return transaction(async q=>{
        const result=[];
        for(const month of metric===null?dashboardMonths(end):[end]) {
          const {report,batch}=await comparison(q,month,latest);
          const cases=reviewCases(report,await readEvents(q,month),{claimRules:claimRulesFor(month)});
          const [record]=(await q('SELECT payload FROM work_claim_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[month])).rows;
          const data=summarizeMonth(month,batch,cases,record?JSON.parse(record.payload):null,metric);
          if(!data)throw workError(400,'통계 항목을 확인해 주세요.');
          if(metric!==null)return data;
          result.push(data);
        }
        return result;
      });
    },
    async claimPrep(month) {
      checkMonth(month);
      return transaction(q=>claimPrepIn(q,month));
    },
    // 관리자 방문 사유와 수정 전송 사유. 지금 청구 밑작업에 보이는 항목에만 남길 수 있다. 사유를 비우면 지운다.
    async saveClaimNote(month,body,current) {
      checkMonth(month);
      const {key,reason,note}=body??{};
      if(typeof key!=='string'||!/^(manager|corrected)\|/.test(key)||key.length>2000||typeof reason!=='string'||typeof note!=='string'||note.length>500||
        (reason&&!MANAGER_REASONS.includes(reason))||(reason==='기타'&&!note.trim()))
        throw workError(400,'사유와 메모를 확인해 주세요. 기타 사유에는 메모가 필요합니다.');
      // 2026-12~: 전송수정은 사유 없이 청구에 자동 포함된다. 예전에 남긴 메모는 읽기만 한다.
      if(claimRulesFor(month)&&key.startsWith('corrected|'))throw workError(400,'전송수정은 자동 포함되어 사유를 받지 않습니다.');
      return transaction(async q=>{
        const data=await claimPrepIn(q,month);
        const keys=new Set(data.recipients.flatMap(r=>[...r.manager.filter(v=>v.result!=='ok').map(v=>v.noteKey),...r.days.filter(d=>d.corrected).map(d=>d.corrected.key)]));
        if(!keys.has(key))throw workError(409,'항목이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
        if(!reason)await q('DELETE FROM work_claim_prep_notes WHERE month=$1 AND item_key=$2',[month,key]);
        else await q(`INSERT INTO work_claim_prep_notes(month,item_key,reason,note,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6)
          ON CONFLICT(month,item_key) DO UPDATE SET reason=excluded.reason,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
          [month,key,reason,note.trim(),current.me.id,new Date().toISOString()]);
        return claimPrepIn(q,month);
      });
    },
    // 롱텀 청구 전 입력의 처리 기록(날짜·메모). 지금 보이는 항목에만 남길 수 있고, done:false면 지운다.
    async saveClaimCheck(month,body,current) {
      checkMonth(month);
      const {key,done,doneOn='',note=''}=body??{};
      if(typeof key!=='string'||key.length>500||typeof done!=='boolean'||typeof note!=='string'||note.length>200||
        (done&&(typeof doneOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(doneOn)||new Date(doneOn+'T00:00:00Z').toISOString().slice(0,10)!==doneOn)))
        throw workError(400,'처리 날짜와 메모를 확인해 주세요.');
      return transaction(async q=>{
        const prep=await claimPrepIn(q,month);
        if(!checkKeys(prep.longterm).has(key))throw workError(409,'항목이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
        if(!done)await q('DELETE FROM work_claim_prep_checks WHERE month=$1 AND item_key=$2',[month,key]);
        else await q(`INSERT INTO work_claim_prep_checks(month,item_key,done_on,note,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6)
          ON CONFLICT(month,item_key) DO UPDATE SET done_on=excluded.done_on,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
          [month,key,doneOn,note.trim(),current.me.id,new Date().toISOString()]);
        prep.longterm.checks=await readChecks(q,month);
        return prep;
      });
    },
    managerRounding(month) {
      checkMonth(month);
      return transaction(async q=>{
        const batch=await latestManagerVisits(q,month);
        if(!batch)return {month,registered:false};
        const people=(await q(`SELECT id,long_term_care_number FROM recipients WHERE ${recipientNotDeleted()}`,[])).rows;
        const ids=new Map();
        for(const person of people){
          const number=normalizeNumber(person.long_term_care_number);
          if(!ids.has(number))ids.set(number,[]);
          ids.get(number).push(person.id);
        }
        // 동명이인에게 전송 내역이 붙지 않도록 고유한 인정번호로만 연결한다.
        const unverified=[];
        for(const [number,list] of ids)if(!/^L\d{10}$/.test(number)||list.length!==1)unverified.push(...list);
        const visits=[];
        for(const {number,date,start,end,manager} of batch.rows){
          const matches=ids.get(normalizeNumber(number));
          if(matches?.length===1)visits.push({recipientId:matches[0],date,start,end,manager});
        }
        visits.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
        return {month,registered:true,visits,unverified,unmatched:batch.rows.length-visits.length};
      });
    },
    async saveManagerVisits(month,body,current) {
      checkMonth(month);
      let rows;
      try {rows=normalizeManagerVisits(body?.rows,month);}catch(error){throw workError(400,error.message);}
      const fileName=typeof body.fileName==='string'?body.fileName.slice(0,200):'';
      return transaction(async q=>{
        const prior=await latestManagerVisits(q,month);
        const version=prior?.version??0;
        const conflict=()=>workError(409,'관리자 방문 자료가 변경되었습니다. 새로고침 후 다시 올려 주세요.');
        if(body.version!==version)throw conflict();
        const saved=await q('INSERT INTO work_manager_rfid_imports(month,version,payload,file_name,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING version',
          [month,version+1,JSON.stringify(rows),fileName,current.me.id,new Date().toISOString()]);
        if(!saved.rows.length)throw conflict();
        return claimPrepIn(q,month);
      });
    },
    payrollAudit(month,payroll,hoursOnly=false) {
      checkMonth(month);
      return transaction(async q=>{
        const {report,batch,people:calendarPeople}=await comparison(q,month,latest);
        const cases=reviewCases(report,await readEvents(q,month),{claimRules:claimRulesFor(month)});
        if(hoursOnly)return {rfidVersion:batch.version,through:batch.through,records:hourEvidence(cases)};
        const drafts=new Map((await q('SELECT evidence_hash,payload FROM work_manual_records WHERE month=$1',[month]))
          .rows.map(r=>[r.evidence_hash,JSON.parse(r.payload)]));
        const visits=[];
        let pending=0;
        const skip=payrollSkip(cases);
        for(const entry of cases) {
          if(skip(entry))continue;
          const {item,history,status,orphan,open}=entry;
          const {name,number,date,actual}=item;
          const claim=history.at(-1)?.claim;
          // 청구 입력으로 닫은 미전송 방문과 직접 입력은 입력한 시작·종료를 제공시간으로 쓴다.
          if(claim&&!open&&!actual&&!history.at(-1).cancelled){
            visits.push({name,number,date,worker:claim.worker.name,minutes:claimMinutes(claim),flag:'수기·미전송 확인'});
            continue;
          }
          if(orphan){if(open)pending++;continue;}
          const manual=status==='예외 처리 완료'&&history.at(-1)?.reason==='수기 제공기록';
          const draft=manual&&drafts.get(recordHash(item));
          if(actual)visits.push({name,number,date,worker:actual.worker,minutes:actual.end&&actual.minutes||null,
            flag:manual?'수기 대조':open?item.flags.join(' · '):''});
          else if(draft?.worker&&draft.start&&draft.end&&Number(draft.total)>0)
            visits.push({name,number,date,worker:draft.worker,minutes:Number(draft.total),flag:'수기 초안 확인'});
          else if(manual||open)pending++;
        }
        if(payroll) {
          const count=filter=>cases.filter(entry=>reviewFilter(entry,filter)).length;
          const services=createRecipientServiceMonthStore(fn=>fn(q));
          const {workers}=await services.serviceWorkers();
          const directory=await services.calendarDirectory(month);
          const roster=await services.recipientServiceMonth(month);
          const assignments=Object.fromEntries(roster.rows.filter(r=>r.checked).map(r=>[r.id,r.workers]));
          const people=directory.map(p=>({...p,longTermCareNumber:p.number}));
          const pairs=transferPairs(batch.rows,people,workers);
          const claims=await q('SELECT version FROM work_claim_imports WHERE month=$1 LIMIT 1',[month]);
          return {calendarCount:calendarPeople.filter(p=>p.schedule.length).length,hasClaims:claims.rows.length>0,
            uncovered:count('자료 범위 미확인'),
            upcoming:report.filter(r=>r.flags.includes('예정')||r.flags.includes('진행 중')).length,
            payroll:payroll.version&&!payroll.legacy?missingPairs(visits,payroll):null,provided:visits.length,updated:batch.updatedAt,version:batch.version,through:batch.through,
            unlinked:pairs.filter(p=>unlinked(p,assignments)).length,
            missing:count('미해결 전송 누락'),manual:count('수기 처리 중'),open:count('확인 필요')};
        }
        const [record]=(await q('SELECT version,payload,updated_at FROM work_claim_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[month])).rows;
        return {visits,pending,through:batch.through,rfidVersion:batch.version,
          version:record?.version??0,updated:record?.updated_at,claims:record?JSON.parse(record.payload):[]};
      });
    },
    saveClaims(month,body,current) {
      checkMonth(month);
      let rows;
      try {rows=claimRows(month,body?.rows);}catch(error){throw workError(400,error.message);}
      return transaction(async q=>{
        const [prior]=(await q('SELECT version FROM work_claim_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[month])).rows;
        const version=prior?.version??0;
        const conflict=()=>workError(409,'청구 자료가 변경되었습니다. 다시 조회해 주세요.');
        if(body.version!==version)throw conflict();
        const saved=await q('INSERT INTO work_claim_imports(month,version,payload,updated_at,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING version',
          [month,version+1,JSON.stringify(rows),new Date().toISOString(),current.me.id]);
        if(!saved.rows.length)throw conflict();
        return {version:version+1};
      });
    },
    manualLibrary(month) {
      checkMonth(month);
      return transaction(async q=>{
        const {people,report}=await comparison(q,month,latest);
        return manualLibrary(q,month,people,reviewCases(report,await readEvents(q,month),{claimRules:claimRulesFor(month)}));
      });
    },
    manualRecord(month,body,current,write) {
      checkMonth(month);
      return transaction(async q=>{
        const {people,report}=await comparison(q,month,body.version);
        return manualRecord(q,month,body,current,people,report,write);
      });
    },
    calendarReviews(month) {
      checkMonth(month);
      return transaction(q=>readEvents(q,month));
    },
    async saveCalendarReview(month,body,current) {
      checkMonth(month);
      const {reason,note,done,version,previous,signature,orphan,claim,sameDay,errorDate,excluded,fix}=body??{};
      // 수기 수정: 롱텀에서 시간을 고쳤지만 자료에 남지 않은 전송(미만전송 등)에 고친 시각을 적는다.
      if(fix!==undefined&&(!fix||typeof fix!=='object'||!clock(fix.start)||!clock(fix.end)||fix.start>=fix.end||claim!==undefined||excluded))throw workError(400,'수기로 고친 시작·종료 시각을 확인해 주세요.');
      if(excluded!==undefined&&excluded!==true)throw workError(400,'확정에서 뺄 전송을 확인해 주세요.');
      // 하나로 확정: 고르지 않은 전송에는 정해진 사유만 남긴다(사유 목록에 없는 값).
      if(excluded){if(![EXCLUDE_REASON,UNUSED_REASON].includes(reason)||typeof note!=='string'||note.length>500||done!==true||claim!==undefined||sameDay!==undefined||errorDate!==undefined)throw workError(400,'확정에서 뺄 전송을 확인해 주세요.');}
      else checkReason(reason,note,errorDate);
      if(typeof done!=='boolean'||typeof orphan!=='boolean'||
        !Number.isInteger(previous)||typeof signature!=='string')throw workError(400,'사유와 처리 상태를 확인해 주세요. 기타 사유에는 메모가 필요합니다.');
      const claimRules=claimRulesFor(month);
      if((claim!==undefined||sameDay!==undefined)&&!claimRules)throw workError(400,'이 달은 청구 입력을 남길 수 없습니다.');
      if(sameDay!==undefined&&typeof sameDay!=='boolean')throw workError(400,'같은 날 방문 선택을 확인해 주세요.');
      if(claim!==undefined)checkClaim(claim);
      return transaction(async q=>{
        const {report,at}=await comparison(q,month,version);
        const conflict=changed;
        const events=await readEvents(q,month);
        const cases=reviewCases(report,events,{claimRules});
        const matches=cases.filter(c=>c.orphan===orphan&&evidence(c.item)===signature&&
          (c.history.at(-1)?.seq??0)===previous);
        if(matches.length!==1)throw conflict();
        const [entry]=matches;
        // 2026-12~: 정상으로 끝난 전송 방문에도 참고 사유를 덧붙일 수 있다(청구 밑작업 사유 기록에 남는다).
        const noteOnly=claimRules&&!orphan&&!entry.open&&!!entry.item.actual&&['정상','재점검 정상'].includes(entry.status);
        if(excluded && isUnused(entry))throw changed();
        if(excluded&&(!claimRules||orphan||!entry.item.actual||entry.status==='대기'))throw workError(400,'같은 날 전송만 하나로 확정할 수 있습니다.');
        if(!entry.open&&entry.status!=='예외 처리 완료'&&!noteOnly&&!excluded)throw workError(400,'점검이 필요한 항목만 기록할 수 있습니다.');
        if(noteOnly&&!excluded&&(claim!==undefined||sameDay||!done||!noteReasons.includes(reason)))throw workError(400,'전송한 방문에는 동행·일정 변경 같은 참고 사유만 남길 수 있습니다.');
        if(claimRules && !orphan && done && reason==='전산 정정' && !fix && entry.item.actual?.end &&
          entry.item.flags.includes('시간 차이') && isShort(entry.item))
          throw workError(400,'미만전송을 전산 정정할 때는 고친 시작·종료 시각을 함께 입력해 주세요.');
        if(fix!==undefined&&(!claimRules||orphan||!entry.item.actual))throw workError(400,'수기 수정은 전송이 있는 방문에만 남길 수 있습니다.');
        if(claim!==undefined&&(orphan||!(entry.item.flags.includes('전송기록 없음')||entry.item.flags.includes(CLAIM_FLAGS.outside))))throw workError(400,'청구 입력은 미전송 방문에만 남길 수 있습니다.');
        const saved=claim===undefined?undefined:await claimOf(q,claim);
        let targets=[entry];
        if(sameDay) {
          const twice=CLAIM_FLAGS.twice;
          if(orphan||!entry.item.flags.includes(twice))throw workError(400,'같은 날 두 번 방문한 항목에서만 한 번에 기록할 수 있습니다.');
          // 사유 플래그가 1일 2회·210분 이상·서비스 시간 초과뿐인 방문만 함께 닫는다. 다른 확인이 남은 방문은 열린 채 둔다.
          const plain=c=>reasonFlags(c.item).every(f=>f===twice||f===CLAIM_FLAGS.long||f===CLAIM_FLAGS.over);
          targets=[entry,...cases.filter(c=>c!==entry&&!c.orphan&&c.open&&c.item.number===entry.item.number&&
            c.item.date===entry.item.date&&c.item.flags.includes(twice)&&plain(c))];
        }
        let seq=events.at(-1)?.seq??0;
        const added=targets.map(target=>{
          seq++;
          return {id:target.history[0]?.id??seq,seq,item:target.item,orphan,reason,note:note.trim(),done,at,
            actor:current.me.name||current.me.id,actorId:current.me.id,version,...(saved?{claim:saved}:{}),...(errorDate?{errorDate}:{}),...(excluded?{excluded:true}:{}),...(fix?{fix:{start:fix.start,end:fix.end}}:{})};
        });
        await append(q,month,added);
        return [...events,...added];
      });
    },
    // 전송도 계획도 없는 방문을 청구용으로 직접 남긴다(짝 없는 기록). requestId로 같은 요청을 한 번만 저장한다.
    async saveDirectEntry(month,body,current) {
      checkMonth(month);
      if(!claimRulesFor(month))throw workError(400,'이 달은 청구 입력을 남길 수 없습니다.');
      const requestId=workRequestId(body?.requestId);
      const {number,date,claim,reason,note}=body;
      checkReason(reason,note);
      if(typeof number!=='string'||!normalizeNumber(number)||number.length>50)throw workError(400,'인정번호를 확인해 주세요.');
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(month+'-')||
        !Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw workError(400,'조회 월 안의 날짜를 확인해 주세요.');
      checkClaim(claim);
      return transaction(async q=>{
        const key=normalizeNumber(number);
        const events=await readEvents(q,month);
        // 같은 요청을 다시 보내면(응답을 못 받은 재시도) 명부가 바뀌었어도 지금 기록을 그대로 돌려준다.
        const prior=events.find(e=>e.direct&&e.requestId===requestId);
        if(prior) {
          const same=JSON.stringify([prior.item.number,prior.item.date,prior.claim.kind,prior.claim.start,prior.claim.end,prior.claim.worker.id,prior.reason,prior.note,prior.actorId])===
            JSON.stringify([key,date,claim.kind,claim.start,claim.end,claim.workerId,reason,note.trim(),current.me.id]);
          if(!same)throw workError(409,'이 요청은 이미 다른 내용으로 처리되었습니다.');
          return events;
        }
        const {people,batch,at}=await comparison(q,month,latest);
        const found=people.filter(p=>normalizeNumber(p.careNumber??'')===key);
        if(found.length!==1)throw workError(404,'수급자를 찾을 수 없습니다.');
        const event={id:0,seq:0,item:{number:key,name:found[0].name,date,plan:null,actual:null,flags:['직접 입력']},orphan:true,direct:true,
          claim:await claimOf(q,claim),reason,note:note.trim(),done:true,at,actor:current.me.name||current.me.id,actorId:current.me.id,version:batch.version,requestId};
        event.id=event.seq=(events.at(-1)?.seq??0)+1;
        await append(q,month,[event]);
        return [...events,event];
      });
    },
    // 처리 기록 취소: 직접 입력은 기입을 취소하고, 방문 기록은 사유·청구 입력을 지워 처음 기록하기 전 상태로 돌린다.
    // 기록은 덧붙이기만 하므로 취소 이벤트를 하나 더 남긴다.
    cancelCalendarReview:(month,body,current)=>cancelReview(month,body,current,false),
    cancelDirectEntry:(month,body,current)=>cancelReview(month,body,current,true),
  };
  async function cancelReview(month,body,current,directOnly) {
      checkMonth(month);
      const {id,previous}=body??{};
      if(!Number.isInteger(id)||!Number.isInteger(previous))throw workError(400,'취소할 기록을 확인해 주세요.');
      return transaction(async q=>{
        const events=await readEvents(q,month);
        const history=events.filter(e=>e.id===id);
        if(!history.length||(directOnly&&!history[0].direct))throw workError(404,directOnly?'직접 입력 기록을 찾을 수 없습니다.':'취소할 기록을 찾을 수 없습니다.');
        const last=history.at(-1);
        if(last.seq!==previous||last.cancelled)throw changed();
        const base={id,seq:(events.at(-1)?.seq??0)+1,cancelled:true,at:new Date().toISOString(),actor:current.me.name||current.me.id,actorId:current.me.id};
        // 미사용 직전에 저장했던 사유·수기 입력도 함께 복원한다.
        const prior=last.excluded&&last.reason===UNUSED_REASON ? history.at(-2) : undefined;
        const event=prior&&!prior.cancelled ? {...prior,...base,cancelled:false} : last.direct?{...last,...base}
          :{...base,item:last.item,orphan:last.orphan,reason:'',note:'',done:false,version:last.version};
        await append(q,month,[event]);
        return [...events,event];
      });
  }
}

// Keep unresolved evidence alongside actuals so a partial total cannot fill a whole row.
export function hourEvidence(cases) {
  const skip=payrollSkip(cases);
  return cases.flatMap(entry=>{
    if(skip(entry))return [];
    const {item,history,status,orphan,open}=entry;
    const {name,number,date,actual,plan}=item;
    const last=history.at(-1),reason=last?.reason;
    if(last?.cancelled&&last.direct)return [];
    // 하나로 확정에서 뺀 전송은 근무 근거가 아니다.
    if(last?.excluded&&!last.cancelled&&!open)return [];
    // 청구 입력(롱텀에 손으로 넣는 시작·종료)이 있으면 사유와 상관없이 그 시간을 확인할 근거로 남긴다.
    if(last?.claim&&!actual)return [{number,name,date,worker:last.claim.worker.name,service:'',care:plan?.kind||'',
      minutes:claimMinutes(last.claim),flag:'수기·미전송 확인'}];
    if(orphan&&!open)return [];
    if(!actual&&!open&&status!=='대기'&&reason!=='수기 제공기록'&&reason!=='태그 미전송')return [];
    const flag=orphan?'기록 변경 확인':open||status==='대기'?item.flags.join(' · ')||status:
      !actual||reason==='수기 제공기록'?'수기·미전송 확인':
      ['서비스 취소','입원·일시중지','태그 미전송'].includes(reason)?reason:
      !actual.end||!actual.minutes?'제공시간 확인':'';
    return [{number,name,date,worker:actual?.worker||plan?.worker||'',service:actual?.service||'',
      care:plan?.kind||'',minutes:actual?.minutes??null,flag}];
  });
}
