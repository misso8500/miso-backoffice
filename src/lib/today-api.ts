// 오늘 탭 API 호출. 순수 계산은 today.ts(노드 테스트 대상)에 둔다.
import {requestJson} from '../storage';
import type {DutyId,TodayData} from './today';

export const loadToday=(date:string,signal?:AbortSignal)=>requestJson<Partial<TodayData>>('/api/work/today?date='+date,{signal,cache:'no-store'},true)
  .then((v):TodayData=>({todo:Array.isArray(v?.todo)?v.todo:[],duties:Array.isArray(v?.duties)?v.duties:[],rfidUnchecked:Number(v?.rfidUnchecked)||0}));
export const checkDuty=(month:string,duty:DutyId,ref:string|undefined,done:boolean)=>
  requestJson<{doneAt:string|null}>(`/api/work/duties/${month}/${duty}`,{method:'PUT',body:JSON.stringify({ref:ref??'',done})});
export const dismissMemo=(id:string,reason:string)=>
  requestJson(`/api/work/quick-memos/${encodeURIComponent(id)}/dismiss`,{method:'POST',body:JSON.stringify({reason})});
