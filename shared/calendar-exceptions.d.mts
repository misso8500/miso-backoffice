import type {Comparison} from './calendar-comparison.mjs';
export type ReviewEvent={id:number;seq:number;item:Comparison;orphan:boolean;reason:string;note:string;done:boolean;at:string;actor:string;version:number};
export type ReviewCase={item:Comparison;history:ReviewEvent[];status:string;orphan:boolean;open:boolean};
export const reasons:string[];
export function evidence(item:Comparison):string;
export function reviewCases(report:Comparison[],events:ReviewEvent[]):ReviewCase[];
