import {conditionType} from '../../shared/rfid-assignment.mjs';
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

// Rebuild actual links from the latest month without mutating planned assignments.
export function matchTransfers(rows:Transfer[],people:Person[],workers:ServiceWorker[],contracts:EmploymentContract[]) {
  const byId=new Map(contracts.map(c=>[c.id,c]));
  const pairs=transferPairs(rows,people,workers);
  for(const pair of pairs) {
    pair.days.sort();
    if(!pair.issue && pair.employee && pair.recipientId)
      pair.serviceType=conditionType(byId.get(pair.employee.id),pair.recipientId,pair.days);
  }
  return pairs;
}
