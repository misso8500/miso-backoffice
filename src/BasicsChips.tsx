import {StatusChip} from './design/StatusChip';
import './design/basics-chips.css';

// 기초정보 빈 항목 표시. 매칭·검사는 막지 않고 보완할 곳만 알린다(Ruling F).
export default function BasicsChips({markers}:{markers?:string[]}) {
  if(!markers?.length)return null;
  return <span className="basics-chips">{markers.map(label=><StatusChip key={label} tone="warn" label={label} title={label+' · 수급자 기초정보에서 보완'}/>)}</span>;
}
