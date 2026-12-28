import type {LimitStatus} from '../../shared/limit-check.mjs';
import type {StatusTone} from '../design/status';

const won=(v:number)=>v.toLocaleString('ko-KR')+'원';

/** 월 한도 칩: 초과 late, 90% 이상 warn, 금액·한도를 모르면 warn "한도 확인 필요". 그 밖에는 칩 없음. */
export function limitChip(limit?:LimitStatus):{tone:StatusTone;label:string;title:string}|null {
  if(!limit)return null;
  const amount=limit.amount!=null?won(limit.amount):limit.partialAmount!=null?`최소 ${won(limit.partialAmount)}`:'확인 필요';
  const title=`예상 ${amount} / 한도 ${limit.limit==null?'확인 불가':won(limit.limit)} · ${limit.notes.join(' · ')}`;
  if(limit.over===true)return {tone:'late',label:'한도 초과 예상',title};
  if(limit.amount==null||limit.limit==null)return {tone:'warn',label:'한도 확인 필요',title};
  if(limit.ratio!=null&&limit.ratio>=0.9)return {tone:'warn',label:`한도 ${Math.floor(limit.ratio*100)}%`,title};
  return null;
}
