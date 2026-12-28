import {StatusChip} from './design/StatusChip';
import type {LimitStatus} from '../shared/limit-check.mjs';
import {limitChip} from './lib/limit-chip';

export default function LimitChip({limit}:{limit?:LimitStatus}) {
  const chip=limitChip(limit);
  return chip?<StatusChip tone={chip.tone} label={chip.label} title={chip.title}/>:null;
}
