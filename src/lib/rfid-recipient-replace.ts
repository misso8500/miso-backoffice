import type {Entry} from './rfid-check.ts'

export type RecipientTransfer = {
  number:string; name:string; worker:string; service:string; kind:string
  minutes:number|null; start:string; end:string|null; active:boolean
}

const stamp = (seconds:number) => new Date(seconds*1000).toISOString().slice(0,19).replace('T',' ')

// Longtermcare's per-recipient compare file, as parsed by parseRfid, into stored transfer rows.
export function entriesToTransfers(entries:Entry[], month:string, number:string):RecipientTransfer[] {
  return entries.map(entry => {
    if(entry.number!==number) throw Error('다른 수급자 행이 있습니다.')
    if(entry.start===null) throw Error('시작 시각이 없는 행이 있습니다.')
    const start = stamp(entry.start), end = entry.end===null ? null : stamp(entry.end)
    if(start.slice(0,7)!==month) throw Error(Number(month.slice(5))+'월 자료가 아닙니다.')
    return {
      number:entry.number, name:entry.name, worker:entry.worker, service:'방문요양', kind:entry.kind,
      minutes:entry.end===null ? null : Math.round((entry.end-entry.start)/60), start, end, active:true,
    }
  })
}
