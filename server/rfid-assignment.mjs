import {transferPairs} from '../shared/transfer-pairs.mjs';
import {assignmentDecision,providerChange} from '../shared/rfid-assignment.mjs';
import {createRecipientServiceMonthStore} from './recipient-service-months.mjs';

const key=(recipient,worker)=>JSON.stringify([recipient,worker]);
const describe=state=>!state.checked?'대상 해제':state.workers.map(w=>w.workerName+' ('+w.serviceType+')').join(', ')||'미배정';

async function assignmentLog(q,month) {
  const {rows}=await q('SELECT * FROM service_assignment_events WHERE month=$1 ORDER BY version,recipient_id',[month]);
  const history=[],manualRemoval=new Set(),automatic=new Map();
  for(const row of rows) {
    const id=row.recipient_id;
    const {name,before,after}=JSON.parse(row.payload);
    const workerIds=new Set([...before.workers,...after.workers].map(w=>w.workerId));
    const status=(state,workerId)=>!state.checked?'대상 해제':
      state.workers.find(w=>w.workerId===workerId)?.serviceType??'미배정';
    const changes=Array.from(workerIds,workerId=>({
      workerId,before:status(before,workerId),after:status(after,workerId)
    })).filter(change=>change.before!==change.after);
    history.push({recipientId:id,changes,name,version:row.version,source:row.source,at:row.created_at,actor:row.actor_name,
      before:describe(before),after:describe(after)});
    if(!after.checked)manualRemoval.add(key(id,''));
    else manualRemoval.delete(key(id,''));
    for(const w of before.workers) {
      if(!after.workers.some(v=>v.workerId===w.workerId)) {
        manualRemoval.add(key(id,w.workerId));
        automatic.delete(key(id,w.workerId));
      }
    }
    for(const w of after.workers) {
      if(before.workers.some(v=>v.workerId===w.workerId&&v.serviceType===w.serviceType))continue;
      const k=key(id,w.workerId);
      manualRemoval.delete(k);
      if(row.source.startsWith('RFID 자동'))automatic.set(k,row.source);
      else automatic.delete(k);
    }
  }
  return {history:history.reverse(),manualRemoval,automatic};
}

export async function matchMonth(q,month,batch,current) {
  const service=createRecipientServiceMonthStore(fn=>fn(q));
  const roster=batch.version?await service.recipientServiceMonth(month):null;
  const log=await assignmentLog(q,month);
  const result={added:0,decisions:[],stale:[],history:log.history};
  if(!batch.version)return result;
  const directory=await service.calendarDirectory(month);
  const people=directory.map(p=>({...p,longTermCareNumber:p.number}));
  const {workers}=await service.serviceWorkers();
  const workerIds=new Set(workers.map(w=>w.id));
  const pairs=transferPairs(batch.rows,people,workers);
  const byId=new Map(roster.rows.map(r=>[r.id,r]));
  const contracts=new Map((await q('SELECT id,work_conditions FROM employment_contracts WHERE work_conditions IS NOT NULL',[])).rows
    .map(r=>[r.id,{workConditions:typeof r.work_conditions==='string'?JSON.parse(r.work_conditions):r.work_conditions}]));
  const prior=new Date(month+'-01T00:00:00Z');
  prior.setUTCMonth(prior.getUTCMonth()-1);
  const lastMonth=(await q('SELECT payload FROM work_rfid_imports WHERE month=$1 ORDER BY version DESC LIMIT 1',[prior.toISOString().slice(0,7)])).rows[0];
  const previous=new Map(),peers=new Map(),actual=new Set();
  for(const p of transferPairs(lastMonth?JSON.parse(lastMonth.payload):[],people,workers)) {
    if(p.issue)continue;
    if(!previous.has(p.recipientId))previous.set(p.recipientId,new Set());
    previous.get(p.recipientId).add(p.employee.id);
  }
  for(const pair of pairs) {
    pair.days.sort();
    if(!peers.has(pair.recipientId))peers.set(pair.recipientId,[]);
    peers.get(pair.recipientId).push(pair);
    if(!pair.issue)actual.add(key(pair.recipientId,pair.employee.id));
  }
  const changes=new Map();
  for(const pair of pairs) {
    const id=pair.recipientId,person=byId.get(id),worker=pair.employee;
    const k=key(id,worker?.id);
    const removed=log.manualRemoval.has(k)||log.manualRemoval.has(key(id,''));
    const decision=assignmentDecision(pair,person,contracts.get(worker?.id),removed);
    const classification=providerChange(pair,peers.get(id),previous.get(id)??new Set());
    const entry={key:pair.key,classification,reason:decision.reason,detail:decision.detail,source:log.automatic.get(k),automatic:!removed&&log.automatic.has(k)};
    result.decisions.push(entry);
    if(!current||!decision.type)continue;
    const list=changes.get(id)??person.workers;
    if(list.length>=30||list.some(w=>!workerIds.has(w.workerId))){entry.reason='기존 배정 확인';continue;}
    changes.set(id,[...list,{workerId:worker.id,serviceType:decision.type}]);
    entry.automatic=true;
    entry.source='RFID 자동 '+batch.version+'회차';
    result.added++;
  }
  for(const person of roster.rows)for(const w of person.workers) {
    const k=key(person.id,w.workerId);
    if(person.checked&&log.automatic.has(k)&&!actual.has(k))
      result.stale.push({name:person.name,worker:w.workerName});
  }
  if(changes.size) {
    const ids=new Set(roster.rows.filter(p=>p.checked).map(p=>p.id));
    for(const id of changes.keys())ids.add(id);
    await service.saveRecipientServiceMonth(month,{
      version:roster.version,recipientIds:[...ids],
      workerAssignments:Array.from(changes,([recipientId,workers])=>({recipientId,workers}))
    },current,'RFID 자동 '+batch.version+'회차');
  }
  return result;
}
