// lines:2 → pdf-stamp text2로 찍는다(한 줄에 안 들어가면 띄어쓰기나 ~ 뒤에서 두 줄).
// mark:true → 체크 칸. 값이 '1'일 때만 at 자리에 check를 찍고, 다른 값이면 아무것도 찍지 않는다.
export type BundleField={page:number;key:FieldKey;at:[number,number];width:number;size?:number;lines?:2;mark?:boolean};
export type BundleForm={pdf:string;pages:number|null;fields:BundleField[];cover?:{page:number;at:[number,number];w:number;h:number}[]};
export type ScheduleDay='mon'|'tue'|'wed'|'thu'|'fri'|'sat'|'sun';
type DateKey<P extends string>=`${P}.y`|`${P}.m`|`${P}.d`;
export type FieldKey='name'|'birth'|'address'|'phone'|'grade'|'number'|'centerPhone'|'caregiver'
 |'center.rep'|'center.address'|'signer.name'|'signer.relation'
 |'guardian.name'|'guardian.relation'|'guardian.phone'|'guardian.address'|'guardian.birth'
 |'reduction.general'|'reduction.reduced'|'reduction.basic'
 |DateKey<'period.start'>|DateKey<'period.end'>|DateKey<'date'>|`schedule.${1|2}.${ScheduleDay}`;
export type Schedule={rows:{label:'이용시간1'|'이용시간2';days:Record<ScheduleDay,string>}[];note:string};
export type BundleOptions={date:string;centerPhone:string;schedule:Schedule;caregiver:string|null};
export type BundleValues={values:Record<FieldKey,string>;blanks:{key:FieldKey;label:string}[];differs:{key:FieldKey;label:string;prospect:string;recipient:string}[]};
export type BundleExclusion={id:string;label:string;copy:'r'|'c';reason:'na'|'monthly'|'drive'|'paper'|'no-pdf'};
export type BundlePlan={copies:{copy:'r'|'c';items:{id:string;label:string;group:string}[]}[];excluded:BundleExclusion[]};
export const bundleForms:Record<string,BundleForm>;
export function blankSchedule():Schedule;
export function normalizeSchedule(x:unknown):Schedule;
export function bundleValues(prospect:Record<string,any>,recipient:Record<string,any>|null,opts:BundleOptions):BundleValues;
export function bundlePlan(person:unknown,progress:{cells?:Record<string,{na?:boolean}>}|null|undefined,available:Set<string>):BundlePlan;
export const keyLabels:Record<string,string>;
