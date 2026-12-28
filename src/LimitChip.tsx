import {StatusChip} from './design/StatusChip';
import type {LimitStatus} from '../shared/limit-check.mjs';

const won=(v:number|null)=>v==null?'확인 필요':v.toLocaleString('ko-KR')+'원';

/** 월 한도 상태: 초과는 late, 90% 이상은 warn. 금액을 확정할 수 없으면 확인 필요로 둔다. */
export default function LimitChip({limit}:{limit?:LimitStatus}) {
  if(!limit)return null;
  const title=`예상 ${won(limit.amount)} / 한도 ${limit.limit==null?'확인 불가':won(limit.limit)} · ${limit.notes.join(' · ')}`;
  if(limit.over===true)return <StatusChip tone="late" label="한도 초과 예상" title={title}/>;
  if(limit.amount==null||limit.limit==null)return <StatusChip tone="pending" label="한도 확인 필요" title={title}/>;
  if(limit.ratio!=null&&limit.ratio>=0.9)return <StatusChip tone="warn" label={`한도 ${Math.floor(limit.ratio*100)}%`} title={title}/>;
  return null;
}
