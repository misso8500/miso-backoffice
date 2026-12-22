import type {Transfer} from './rfid-import.mjs';
import type {Pair} from '../src/lib/rfid-matching';
import type {ServiceWorker,WorkerMatch} from '../src/ServiceWorkerMatching';
export function transferPairs(rows:Transfer[],people:{id:string;name:string;longTermCareNumber:string}[],workers:ServiceWorker[]):Pair[];
export function unlinked(pair:Pair,assignments:Record<string,WorkerMatch[]>):boolean;
