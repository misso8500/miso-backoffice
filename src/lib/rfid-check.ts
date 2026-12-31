import { stripNameTags } from '../../shared/service-calendar.mjs';
import {checkRfid} from '../../shared/rfid-review.mjs'
import type {Snapshot,Review} from '../../shared/rfid-review.mjs'
import type {RfidRecipient} from '../../shared/work-rfid.mjs'
export {checkRfid}
export type Entry = {
  line:number; name:string; worker:string; number:string; kind:string; edited?:boolean; correctedAt?:string
  from:number; to:number; start:number|null; end:number|null
}

const pad = (value:number) => String(value).padStart(2,'0')
export const day = (seconds:number) => new Date(seconds*1000).toISOString().slice(0,10)
export const time = (seconds:number|null) => seconds===null?'없음':new Date(seconds*1000).toISOString().slice(11,19)
export function difference(seconds:number) {
  const n=Math.abs(seconds)
  return (seconds<0?'−':'+')+Math.floor(n/60)+'분 '+pad(n%60)+'초'
}

function stamp(raw:string) {
  const value=raw.trim().replace(/\s*\(수정\)$/,'')
  if (!value || ['-','입력','미전송'].includes(value)) return null
  const m=value.match(/^(\d{4})[.-](\d\d)[.-](\d\d)\s+(\d\d?):([0-5]\d)(?::([0-5]\d))?$/)
  if (!m || +m[4]>23) throw Error('일시 형식 오류')
  const iso=m.slice(1,4).join('-')
  const seconds=Date.parse(iso+'T'+m[4].padStart(2,'0')+':'+m[5]+':'+(m[6]||'00')+'Z')/1000
  if(!Number.isFinite(seconds)||day(seconds)!==iso) throw Error('날짜 오류')
  return seconds
}

// 전송수정일 "2026.12.04\n\n18:53" → "2026-12-04 18:53". 비어 있으면 없음.
export function correctedStamp(raw:string){
  const seconds=stamp(raw)
  return seconds===null?undefined:new Date(seconds*1000).toISOString().slice(0,16).replace('T',' ')
}

export async function parseRfid(buffer:ArrayBuffer, plans=false){
  const {default:{Workbook}}=await import('exceljs')
  const sheet=(await new Workbook().xlsx.load(buffer)).worksheets[0]
  const columns=new Map<string,number>()
  sheet?.getRow(2).eachCell((cell,i)=>{
    if(cell.value==null)return
    const label=cell.master.text.replace(/\s/g,'')
    const group=sheet.getRow(1).getCell(i).master.text.replace(/\s/g,'')
    columns.set(['시작','종료'].includes(label)?group+label:label,i)
  })
  const required=['수급자성명(서명)','인정관리번호','급여계약통보시작','급여계약통보종료']
  if(!plans) required.push('구분','서비스제공시작','서비스제공종료')
  if(!sheet||required.some(k=>!columns.has(k))) throw Error('수급자 전송파일의 두 줄 머리글과 급여계약통보 열을 확인하세요.')
  const entries:Entry[]=[], errors:string[]=[]
  sheet.eachRow((row,line)=>{
    if(line<=2)return
    const get=(key:string)=>columns.has(key)?row.getCell(columns.get(key)!).master.text.trim():''
    const clean=(key:string)=>stripNameTags(get(key)).replace(/\s+/g,' ')
    const name=clean('수급자성명(서명)'), number=get('인정관리번호').replace(/\s/g,'').toUpperCase()
    if(!name&&!number&&!get('NO')&&!get('급여계약통보시작'))return
    try{
      const from=stamp(get('급여계약통보시작')),to=stamp(get('급여계약통보종료'))
      if(!number||!name||from===null||to===null||from>=to) throw Error('수급자 또는 계획 시간 확인')
      const correctedAt=plans?undefined:correctedStamp(get('전송수정일'))
      entries.push({...(correctedAt?{correctedAt}:{}),line,name,number,worker:clean('요양요원(서명)'),kind:get('구분'),from,to,
        edited:!plans && ['서비스제공시작','서비스제공종료'].some(k=>/\(수정\)$/.test(get(k))),
        start:plans?null:stamp(get('서비스제공시작')),end:plans?null:stamp(get('서비스제공종료'))})
    }catch(e){errors.push(line+'행 '+(e instanceof Error?e.message:'입력 오류'))}
  })
  if(!entries.length&&!errors.length)throw Error('조회할 행이 없습니다.')
  return {entries,errors}
}

// 수정 전송된 건은 원본 구분(종료미전송 등)이 아니라 수정 후 시각으로 판정한다.
const timed=<T extends {kind:string;correctedAt?:string}>(row:T)=>row.correctedAt?{...row,kind:''}:row
export type Tag = Omit<Snapshot,'file'> & {correctedAt?:string}
export function tagLabel(row:Tag,reviews:Review[]=[]){
  const result=checkRfid(timed(row))
  if(result.endsWith('미전송'))return result
  const corrected=reviews.some(({before,completion})=>{
    const after=completion?.after
    return after ? after.from===row.from && after.to===row.to && after.start===row.start && after.end===row.end :
      before.from===row.from && before.to===row.to && result==='정상'
  })
  return row.edited || row.correctedAt || row.kind.includes('수정') || corrected ? '전송수정' : '전송완료'
}

export function compareRfid(records:Entry[], plans:Entry[],people:RfidRecipient[]=[]){
  const key=(r:Entry)=>[r.number,r.from,r.to].join('|')
  const found=new Set(records.map(key))
  const result=[...records]
  for(const p of plans){
    if(found.has(key(p)))continue
    found.add(key(p))
    result.push({...p,kind:'계획표만 존재',start:null,end:null})
  }
  const byNumber=new Map<string,RfidRecipient|null>()
  for(const person of people){
    const number=person.careNumber?.replace(/\s/g,'').toUpperCase()
    if(number)byNumber.set(number,byNumber.has(number)?null:person)
  }
  return result.map(row=>{
    const person=byNumber.get(row.number)
    const match=person && person.name.trim()===row.name ? person : undefined
    const tag=tagLabel(row,match?.document.reviews)
    const timing=checkRfid(timed(row))
    return {...row,recipientId:match?.id,tag,status:timing==='정상'&&tag==='전송수정'?tag:timing}
  }).sort((a,b)=>a.from-b.from)
}
