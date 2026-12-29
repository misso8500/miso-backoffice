import type {Entry} from './rfid-check.ts'

export type RecipientTransfer = {
  number:string; name:string; worker:string; service:string; kind:string
  minutes:number|null; start:string; end:string|null; active:boolean; correctedAt?:string
}

const stamp = (seconds:number) => new Date(seconds*1000).toISOString().slice(0,19).replace('T',' ')

// 저장된 행에서 이 수급자의 급여종류(가장 많은 값)를 가져온다. 없으면 방문요양.
function storedService(existing:{number:string;service:string}[], number:string) {
  const counts = new Map<string,number>()
  for(const row of existing) if(row.number===number && row.service) counts.set(row.service, (counts.get(row.service) ?? 0)+1)
  let best = '방문요양', top = 0
  for(const [service, count] of counts) if(count>top) { best = service; top = count }
  return best
}

// Longtermcare's per-recipient compare file, as parsed by parseRfid, into stored transfer rows.
// 시작 시각이 없는 행은 전송된 적 없는 예정 방문이라 빼고 개수만 돌려준다.
export function entriesToTransfers(entries:Entry[], month:string, number:string, existing:{number:string;service:string}[] = []):{rows:RecipientTransfer[]; skipped:number} {
  const service = storedService(existing, number)
  let skipped = 0
  const rows:RecipientTransfer[] = []
  for(const entry of entries) {
    if(entry.number!==number) throw Error('다른 수급자 행이 있습니다.')
    if(entry.start===null) { skipped++; continue }
    const start = stamp(entry.start), end = entry.end===null ? null : stamp(entry.end)
    if(start.slice(0,7)!==month) throw Error(Number(month.slice(5))+'월 자료가 아닙니다.')
    rows.push({
      number:entry.number, name:entry.name, worker:entry.worker, service, kind:entry.kind,
      minutes:entry.end===null ? null : Math.round((entry.end-entry.start)/60), start, end, active:true,
      ...(entry.correctedAt ? {correctedAt:entry.correctedAt} : {}),
    })
  }
  return {rows, skipped}
}
