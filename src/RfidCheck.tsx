import {useState,useEffect,useMemo,useRef} from 'react'
import {GuideSlide} from './design/GuideSlide'
import {MaterialLine} from './design/MaterialLine'
import {compareRfid,day,difference,parseRfid,time,tagLabel,type Entry} from './lib/rfid-check'

type Source={file:string;entries:Entry[];errors:string[]}
const filters=['이상 전체','계획 불일치','태그미전송','종료미전송','시작미전송','초과전송','시간 오류','전송수정','전송완료','전체']
function stampLabel(n:number|null,base:number){
  return n!==null&&day(n)!==day(base)?day(n)+' '+time(n):time(n)
}

import {requestJson} from './storage'
import type {RfidDocument,RfidRecipient} from '../shared/work-rfid.mjs'
import {checkRfid,sameTransfer,type Snapshot} from '../shared/rfid-review.mjs'

type Props={onPlanned?:(value:boolean)=>void;userId?:string;onOpenManual?:()=>void;onRows:(rows:ReturnType<typeof compareRfid>)=>void;month:string;people:RfidRecipient[];locked:boolean;onSaving:(value:boolean)=>void;onSaved:(id:string,doc:RfidDocument)=>void}
function describe(r:Snapshot,edited=false){
  return [day(r.from),r.worker,r.kind,'계획 '+time(r.from)+'–'+stampLabel(r.to,r.from),'실제 '+stampLabel(r.start,r.from)+'–'+stampLabel(r.end,r.from),checkRfid(r)==='정상'?(edited?'전송수정':tagLabel(r)):checkRfid(r),r.file+' '+r.line+'행'].join(' · ')
}
const normalize=(s?:string)=>s?.replace(/\s/g,'').toUpperCase()
export default function RfidCheck({month,people,locked,onSaving,onSaved,onRows,userId='',onOpenManual,onPlanned}:Props){
  const planInput=useRef<HTMLInputElement>(null)
  const [saving,setSaving]=useState(false),[message,setMessage]=useState('')
  const [recheck,setRecheck]=useState(false)
  const [notes,setNotes]=useState<Record<string,string>>({})
  const [choices,setChoices]=useState<Record<string,string>>({})
  const [source,setSource]=useState<Source>(),[plans,setPlans]=useState<Source>()
  useEffect(()=>{onPlanned?.(!!plans)},[plans,onPlanned])
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [date,setDate]=useState(''),[query,setQuery]=useState(''),[filter,setFilter]=useState(filters[0])
  async function upload(file:File,plan:boolean,again=false){
    if(Object.values(notes).some(v=>v.trim())&&!window.confirm('저장 전 입력한 내용을 지우고 새 파일을 열까요?'))return
    setNotes({});setChoices({});setMessage('')
    if(!plan)setRecheck(again)
    setBusy(true)
    setError('')
    if(plan)setPlans(undefined)
    else {setSource(undefined);setPlans(undefined);setQuery('');setDate('');setFilter(filters[0])}
    try{
      const result={file:file.name,...await parseRfid(await file.arrayBuffer(),plan)}
      if(plan)setPlans(result)
      else setSource(result)
    }catch(e){setError(e instanceof Error?e.message:'파일을 읽지 못했습니다.')}
    finally{setBusy(false)}
  }
  const rows=useMemo(()=>compareRfid(source?.entries??[],plans?.entries??[],people).map(r=>!plans&&r.status==='계획 불일치'?{...r,status:'계획표 필요'}:r),[source,plans,people])
  useEffect(()=>{onRows(rows)},[rows,onRows])
  const scoped=rows.filter(r=>(!date||day(r.from)===date)&&[r.name,r.worker,r.number].some(s=>s.includes(query.trim())))
  const matches=(f:string,r:typeof rows[number])=>f==='전체'||(f==='이상 전체'?!['정상','계획표 필요'].includes(r.status):r.tag===f||r.status===f)
  const visible=scoped.filter(r=>matches(filter,r))
  const history=people.flatMap(person=>(person.document.reviews??[]).map((review,index)=>({person,review,index})))
  const pending=history.filter(item=>!item.review.completion)
  const done=history.filter(item=>item.review.completion)
  function editor(key:string,person:RfidRecipient,entry:Entry,file:string,index?:number){
    const label=index===undefined?'수정 근거':'수정 내역'
    const note=notes[key]??''
    async function save(){
      if(locked||saving||!note.trim())return
      setSaving(true);onSaving(true);setError('');setMessage('')
      try{
        const body={kind:index===undefined?'review':'resolve',recipientId:person.id,version:person.document.version,index,note,entry:{...entry,file}}
        const result=await requestJson<{document:RfidDocument}>('/api/work/rfid?month='+month,{method:'PUT',body:JSON.stringify(body)})
        onSaved(person.id,result.document)
        setNotes(old=>({...old,[key]:''}))
        if(index===undefined)setRecheck(false)
        setMessage(person.name+' · '+day(entry.from)+' '+(index===undefined?'수정 근거 저장 완료. 롱텀 수정 후 파일을 다시 올려 주세요.':'업데이트 완료'))
      }catch(e){setError(e instanceof Error?e.message:'저장 실패')}
      finally{setSaving(false);onSaving(false)}
    }
    return <div className="rf-note">
      <textarea aria-label={person.name+' '+label} placeholder={label+' 입력 (필수)'} maxLength={2000} value={note} disabled={saving} onChange={e=>setNotes({...notes,[key]:e.target.value})}/>
      <button type="button" className="secondary-button" disabled={!note.trim()||locked||saving||busy} onClick={save}>{index===undefined?'근거 저장':'업데이트 완료'}</button>
    </div>
  }
  function reason(r:Entry & {status:string}){
    if(r.status==='정상'||r.status==='전송수정'||r.status==='계획표 필요')return '—'
    if(!day(r.from).startsWith(month))return day(r.from).slice(0,7)+' 월 선택 필요'
    const matches=people.filter(p=>normalize(p.careNumber)===r.number&&p.name.trim()===r.name)
    if(matches.length!==1)return locked?'명단 확인 중':'수급자명·인정번호 확인'
    const person=matches[0]
    const existing=person.document.reviews?.find(v=>!v.completion&&v.before.from===r.from&&v.before.to===r.to)
    if(existing)return '수정 대기 · '+existing.reason
    return editor('reason-'+r.kind+r.line,person,r,(r.kind==='계획표만 존재'?plans:source)?.file??'')
  }
  return <section className="rf-check" aria-label="전송 정합성 조회">
    <strong>RFID 전송 정합성 조회</strong>
    <p>조회 월에 해당하는 이상 건에 근거를 저장한 뒤 롱텀에서 수정하세요. 파일 전체 기간을 조회하며 저장한 이력은 월별로 유지됩니다.</p>
    <div className="rfid-toolbar">{[false,true].map(plan=><label key={String(plan)}>{plan?'전체 계획표 추가 (선택)':'수급자 전송파일 (.xlsx)'}
      <input ref={plan?planInput:undefined} type="file" accept=".xlsx" disabled={busy||saving||(plan&&!source)} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file,plan)}}/>
      {(plan?plans:source)?.file}</label>)}
      {plans&&<button className="secondary-button" disabled={busy||saving} onClick={()=>setPlans(undefined)}>계획표 해제</button>}
    </div>
    {userId&&<GuideSlide view="rfid" item="check" userId={userId} onOpenManual={onOpenManual}/>}
    {source&&!plans&&<MaterialLine missing="계획표" enables="시각 차이 확인" action={{label:'계획표 올리기',onClick:()=>planInput.current?.click()}}/>}
    {busy&&<p role="status">읽는 중…</p>}{error&&<p role="alert">{error}</p>}
    {[source,plans].map((s,i)=>s&&s.errors.length>0&&<details key={i} open><summary>{s.file} · 판정 제외 {s.errors.length}건</summary>{s.errors.join(', ')}</details>)}
    {message&&<p role="status">{message}</p>}
    {locked&&!busy&&<p>월별 명단 로딩 또는 기존 RFID 편집이 끝난 후 저장할 수 있습니다.</p>}
    <h4>{month} 수정 대기 {pending.length}건</h4>
    <label>롱텀 수정본 재업로드 <input type="file" accept=".xlsx" disabled={saving||busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file,false,true)}}/></label>
    {pending.map(({person,review,index})=>{
      const key=month+'-'+person.id+'-'+index
      const candidates=recheck?source?.entries.filter(r=>normalize(person.careNumber)===r.number&&r.name===person.name.trim()&&day(r.from)===day(review.before.from))??[]:[]
      const chosen=candidates.find(r=>String(r.line)===choices[key])
      return <article className="rf-review" key={key}>
        <strong>{person.name} · {review.reason}</strong>
        <p>수정 전 · {describe(review.before)}</p>
        {recheck&&source&&(candidates.length?<><label>수정 후 · 같은 날의 해당 일정을 선택하세요
          <select disabled={saving} value={choices[key]??''} onChange={e=>{setChoices({...choices,[key]:e.target.value});setNotes({...notes,[key]:''})}}>
            <option value="">전송 건 선택 ({candidates.length}건)</option>
            {candidates.map(r=><option key={r.line} value={r.line}>{describe({...r,file:source.file})}</option>)}
          </select></label>
          {chosen&&<><p>수정 후 · {describe({...chosen,file:source.file},true)}</p>
          {sameTransfer(review.before,chosen)?'변경 없음':checkRfid(chosen)!=='정상'?'이상이 남아 있습니다. 롱텀 수정 후 다시 올려 주세요.':editor(key,person,chosen,source.file,index)}</>}
          </>:<p>같은 수급자와 계획일의 전송 건이 없습니다.</p>)}
      </article>
    })}
    <details><summary>{month} 업데이트 완료 {done.length}건</summary>
      {done.map(({person,review,index})=>{
        const c=review.completion!
        return <article key={person.id+'-'+index} className="rf-review">
          <strong>{person.name} · 수정 근거 · {review.reason}</strong>
          <p>{review.createdBy} · {new Date(review.createdAt).toLocaleString()} · {describe(review.before)}</p>
          <strong>수정 내역 · {c.note}</strong>
          <p>{c.updatedBy} · {new Date(c.updatedAt).toLocaleString()} · {describe(c.after,true)}</p>
        </article>
      })}
    </details>
    {source&&<>
      <details className="rf-criteria"><summary>판정 기준</summary><ul>
        <li>전송내역만으로: 미전송, 진행 중(시작전송), 전송수정, 시간 오류를 판정합니다.</li>
        <li>계획표가 있을 때만: 계획과 시각 차이(시작·종료 각각 ±30분)를 판정합니다. 없으면 "계획표를 올리면 확인 가능"으로 둡니다.</li>
        <li>시작이 범위 안이고 종료가 30분 넘게 늦으면 초과전송입니다.</li>
        <li>원본 구분이 미전송이면 표시 시각이 있어도 미전송으로 봅니다.</li>
        <li>인정관리번호와 계획 시작·종료가 모두 같으면 같은 일정입니다. 행이 통째로 빠진 건은 전체 계획표가 있어야 보입니다.</li>
      </ul></details>
      <div className="rfid-toolbar"><label>계획일<select value={date} onChange={e=>setDate(e.target.value)}><option value="">전체 기간</option>{[...new Set(rows.map(r=>day(r.from)))].map(d=><option key={d}>{d}</option>)}</select></label>
      <label>파일 내 검색<input type="search" value={query} placeholder="수급자·요양요원·인정번호" onChange={e=>setQuery(e.target.value)}/></label></div>
      <div className="rf-filters">{filters.map(f=><button key={f} type="button" aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f} {scoped.filter(r=>matches(f,r)).length}</button>)}</div>
      {!visible.length?<p>해당하는 내역이 없습니다.</p>:<div className="rf-results"><table><thead><tr>{['판정 / 원본 구분','계획일 / 원본 행','수급자 / 요양요원','급여계약통보','서비스제공 (원본)','시작 차이 / 종료 차이','확인 사항','수정 근거'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{visible.map(r=><tr key={r.kind+':'+r.line} data-level={r.status==='정상'?'ok':['계획 불일치','계획표 필요','전송수정'].includes(r.status)?'yellow':'red'}>
        <td><b>{r.tag}</b>{r.status!=='정상'&&r.status!==r.tag&&<> · {r.status}</>}<br/>{r.kind}</td>
        <td>{day(r.from)}<br/>{r.line}행</td><td>{r.name} · {r.number.slice(-4)}<br/>{r.worker}</td>
        <td>{time(r.from)}<br/>{stampLabel(r.to,r.from)}</td>
        <td>{stampLabel(r.start,r.from)}<br/>{stampLabel(r.end,r.from)}</td>
        <td>{!plans&&r.start!==null&&r.end!==null?'계획표를 올리면 확인 가능':<>{r.start===null?'—':difference(r.start-r.from)}<br/>{r.end===null?'—':difference(r.end-r.to)}</>}</td>
        <td>{r.status==='계획표 필요'?'계획표를 올리면 확인 가능':r.status==='계획 불일치'?'30분 범위 이탈 · 실제 제공 시각과 변경 근거 확인 후 계획 조정':r.status==='초과전송'?'계획 종료 +30분 초과':r.status==='전송수정'?'수정 후 허용 범위':r.status==='정상'?'허용 범위':r.status==='시간 오류'?'시작·종료 순서 확인':'원본 태그 확인'}</td>
        <td>{reason(r)}</td>
      </tr>)}</tbody></table></div>}
    </>}
  </section>
}
