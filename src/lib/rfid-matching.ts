import {transferPairs} from '../../shared/transfer-pairs.mjs';
import type { Transfer } from '../../shared/rfid-import.mjs';
import type { EmploymentContract, Recipient } from '../types';
import type { ServiceWorker, WorkerMatch } from '../ServiceWorkerMatching';

type Person = Pick<Recipient,'id'|'name'|'longTermCareNumber'>;
type Kind = WorkerMatch['serviceType'];
export type Pair = {
  key:string; name:string; number:string; worker:string;
  recipientId?:string; employee?:ServiceWorker;
  visits:Transfer[]; days:string[]; minutes:number; incomplete:number;
  issue:string; serviceType?:Kind;
};

function contractType(contract:EmploymentContract|undefined,recipientId:string,days:string[]):Kind|undefined {
  const types=new Set<Kind>();
  for(const day of days) {
    const conditions=contract?.workConditions?.conditions.filter(c=>
      c.recipientId===recipientId && c.matchingStatus!=='pending' &&
      c.effectiveStartDate && c.effectiveStartDate<=day && day<=c.effectiveEndDate &&
      (c.matchingStatus==='active'||day<c.statusDate));
    if(!conditions?.length) return;
    for(const c of conditions) {
      if(c.familyCare || ['가족','가족요양'].includes(c.serviceType.trim())) types.add('가족');
      else if(['방문','방문요양'].includes(c.serviceType.trim())) types.add('방문');
      else return;
    }
  }
  return types.size===1 ? [...types][0] : undefined;
}

// Rebuild actual links from the latest month without mutating planned assignments.
export function matchTransfers(rows:Transfer[],people:Person[],workers:ServiceWorker[],contracts:EmploymentContract[]) {
  const byId=new Map(contracts.map(c=>[c.id,c]));
  const pairs=transferPairs(rows,people,workers);
  for(const pair of pairs) {
    pair.days.sort();
    if(!pair.issue && pair.employee && pair.recipientId)
      pair.serviceType=contractType(byId.get(pair.employee.id),pair.recipientId,pair.days);
  }
  return pairs;
}
