import type {EmploymentContract} from '../src/types';
export function conditionType(contract:EmploymentContract|undefined,recipientId:string,days:string[],confirmed?:boolean):'방문'|'가족'|undefined;
export type MatchingInfo={
  added:number;
  decisions:{key:string;reason?:string;detail?:string;source?:string;classification:string;automatic:boolean}[];
  stale:{name:string;worker:string}[];
  history:{recipientId:string;changes:{workerId:string;before:string;after:string}[];version:number;source:string;at:string;actor:string;name:string;before:string;after:string}[];
};
