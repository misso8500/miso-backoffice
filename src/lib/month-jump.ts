import {createContext,useContext} from 'react';

export type MonthTarget='전송자료'|'자료 범위 미확인'|'확인 필요'|'미해결 전송 누락'|'수기 처리 중'|'배정 미연결'|'저장 대장 미반영'|'근무시간'|'청구 대조';
export type MonthJump={month:string;target:MonthTarget};
export const MonthNavigation=createContext<{jump?:MonthJump;go?:(jump:MonthJump)=>void}>({});
export function useMonthTarget(month:string) {
  const {jump}=useContext(MonthNavigation);
  return jump?.month===month?jump.target:undefined;
}
