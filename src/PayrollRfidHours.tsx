import {useMonthTarget} from './lib/month-jump';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {HourRow} from '../shared/payroll-rules.mjs';
import type {EmploymentContract,Recipient} from './types';
import {requestJson} from './storage';
import {proposeHours,type HourEvidence} from './lib/payroll-rfid';

type Props={dayAdjust?:Record<string,Record<string,unknown>>;month:string;rows:HourRow[];contracts:EmploymentContract[];recipients:Recipient[];locked:boolean;onChange:(rows:HourRow[])=>void};
export default function PayrollRfidHours({dayAdjust,month,rows,contracts,recipients,locked,onChange}:Props) {
  const target=useMonthTarget(month);
  const revision=useRef(0);
  useEffect(()=>()=>{revision.current++;},[rows,locked]);
  const [source,setSource]=useState<HourEvidence>();
  const [selected,setSelected]=useState<string[]>([]);
  const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false);
  const [filter,setFilter]=useState('전체');
  const proposals=useMemo(()=>source?proposeHours(month,source,rows,contracts,recipients).map(p=>p.row&&Object.keys(dayAdjust?.[p.row.id]??{}).length?{...p,reason:'날짜별 조정 있음',status:'확인 필요'}:p):[],[month,source,rows,contracts,recipients,dayAdjust]);
  const token=(p:typeof proposals[number])=>JSON.stringify([p.key,p.row?.id,p.row?.hours,p.row?.visits]);
  const chosen=proposals.filter(p=>!p.reason&&p.status!=='일치'&&selected.includes(token(p)));
  const blanks=proposals.filter(p=>p.status==='빈칸');
  const load=()=>requestJson<HourEvidence>('/api/work/payroll-audit?month='+month+'&hours=1',{cache:'reload'});
  async function preview(){
    setLoading(true);setNotice('');setSelected([]);setSource(undefined);setFilter('전체');
    try{setSource(await load());}
    catch(e){setNotice(e instanceof Error?e.message:'RFID 자료 조회 실패');}
    finally{setLoading(false);}
  }
  async function apply(){
    const original=revision.current;
    setLoading(true);setNotice('');
    try{
      const latest=await load();
      if(original!==revision.current){
        setNotice('급여 입력이 변경되었습니다. 다시 선택해 주세요.');setSelected([]);return;
      }
      if(JSON.stringify(latest)!==JSON.stringify(source)){
        setSource(latest);setSelected([]);setFilter('전체');
        setNotice('실적이 바뀌어 다시 조회했습니다. 변경 내용을 확인하고 다시 선택해 주세요.');return;
      }
    }catch(e){setNotice(e instanceof Error?e.message:'실적 확인 실패');return;}
    finally{setLoading(false);}
    const updates=new Map(chosen.map(p=>[p.row?.id,p]));
    onChange(rows.map(row=>{
      const change=updates.get(row.id);
      return change?{...row,hours:change.hours,visits:change.visits}:row;
    }));
    setNotice(chosen.length+'행을 초안에 반영했습니다. 내용을 확인한 뒤 저장해 주세요.');
    setSelected([]);
  }
  return <details className="payroll-rfid" open={target==='근무시간'}>
    <summary>RFID 근무시간 초안</summary>
    <p>일정과 일치하거나 예외 확인을 마친 전송 기록을 합산합니다. 근무시간과 실제 횟수만 바뀝니다. 휴일·근로자의 날 시간은 별도로 확인하세요.</p>
    <button type="button" className="secondary-button" disabled={loading} onClick={preview}>{loading?'조회 중…':'RFID 실적 조회'}</button>
    {notice&&<p role="status">{notice}</p>}
    {source&&<>
      <p>{month} · {source.rfidVersion?'RFID '+source.rfidVersion+'회차 · '+(source.through||'조회 범위 미확인'):'등록된 전송 자료 없음'} · {proposals.length}개 조합</p>
      <p>월 전체 자료인지 확인하세요. 누락된 행은 서비스 배정을 확인하고, 자료 정정 후에는 다시 조회하세요.</p>
      <div className="payroll-list-tools">
        <select aria-label="RFID 초안 필터" value={filter} disabled={loading} onChange={e=>{setFilter(e.target.value);setSelected([]);}}>
          {['전체','빈칸','기존 값 차이','확인 필요','일치'].map(s=><option key={s} value={s}>{s} ({proposals.filter(p=>s==='전체'||p.status===s).length})</option>)}
        </select>
        <button className="secondary-button" type="button" disabled={loading||locked||!blanks.length} onClick={()=>{setSelected(blanks.map(token));setFilter('빈칸');}}>빈칸만 선택</button>
        <button className="secondary-button" type="button" disabled={loading||locked||!chosen.length} onClick={()=>setSelected([])}>선택 해제</button>
        <button className="primary-button" type="button" disabled={loading||locked||!chosen.length} onClick={apply}>초안에 반영 ({chosen.length}행)</button>
      </div>
      {chosen.some(p=>p.status==='기존 값 차이')&&<p role="alert">선택한 기존 값 차이 {chosen.filter(p=>p.status==='기존 값 차이').length}행은 입력값이 바뀝니다.</p>}
      {proposals.filter(p=>filter==='전체'||p.status===filter).map(p=><div key={p.key} className="rfid-hour-option">
        <label><input type="checkbox" checked={chosen.includes(p)} disabled={loading||locked||!!p.reason||p.status==='일치'}
          onChange={e=>setSelected(e.target.checked?[...selected,token(p)]:selected.filter(k=>k!==token(p)))}/>
          {p.worker} · {p.name} ({p.number.slice(-4)}) · {p.status}</label>
        <span>{p.row?'기존 '+(p.row.hours??'—')+'시간 / '+(p.row.visits??'—')+'회 · ':''}
          {p.reason||('초안 '+p.hours+'시간 / '+p.visits+'회')}</span>
        <details><summary>근거 {p.days.length}일</summary>
          {p.items.map((item,i)=><p key={i}>{item.date} · {item.minutes==null?'시간 미확인':item.minutes+'분'} {item.flag}</p>)}
        </details>
      </div>)}
    </>}
  </details>;
}
