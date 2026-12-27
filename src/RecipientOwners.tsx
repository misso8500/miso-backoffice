import {useEffect,useRef,useState} from 'react';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import {fixedWorkAssignees} from '../shared/work-assignees.mjs';
import {visitAssigneeIds} from '../shared/work-visits.mjs';
import {requestJson} from './storage';
import type {BackofficeUser} from './types';
import './RecipientOwners.css';

export const socialWorkers=fixedWorkAssignees.filter(w=>visitAssigneeIds.includes(w.id))
  .map(({id,name})=>({id,name,birthDate:'',createdAt:''}));
type Change={from:string;previous:string;owner:string;at:string};
type Person={id:string;name:string;birthDate:string;enabled:boolean;draft:boolean;updatedAt:string;
  owner:string;suggestion:string;explanation?:string;history:Change[];proof:{id:string;date:string;kind:string;tagged:boolean}[]};
type Data={today:string;rows:Person[]};
const path='/api/work/recipient-owners';
function previousDay(date:string) {
  return new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
}
function periods(person:Person) {
  const events=person.history.filter((e,i)=>person.history[i+1]?.from!==e.from);
  const first=person.history[0];
  const result=events.map((e,i)=>({owner:e.owner,from:e.from,to:events[i+1]?previousDay(events[i+1].from):'현재'}));
  if(first?.previous)result.unshift({owner:first.previous,from:'시작일 미상',to:previousDay(first.from)});
  if(!first&&person.owner)result.push({owner:person.owner,from:'시작일 미상',to:'현재'});
  return result.reverse();
}
type Props={users:BackofficeUser[];close:()=>void;refresh:()=>Promise<void>};
export default function RecipientOwners({users,close,refresh}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [data,setData]=useState<Data>();
  const [filter,setFilter]=useState('active'),[query,setQuery]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const [target,setTarget]=useState('recommend'),[date,setDate]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function load(){
    setBusy(true);setError('');
    try{
      const result=await requestJson<Data>(path,{cache:'no-store'});
      setData(result);setDate(result.today);setSelected([]);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{dialog.current?.showModal();void load();},[]);
  const rows=data?.rows??[];
  const labels=recipientLabels(rows);
  const title=(r:Person)=>r.name+(labels.has(r.id)?' ('+labels.get(r.id)+')':'');
  const owner=(id:string)=>!id?'미배정':users.find(u=>u.id===id)?.name??'기존 담당자 확인 필요';
  const visible=rows.filter(r=>(filter==='all'||(r.enabled&&!r.draft&&
    (filter==='active'||(filter==='none'?!r.owner:filter==='suggest'?!!r.suggestion:r.owner===filter))))&&
    title(r).includes(query.trim()));
  const next=(r:Person)=>target==='recommend'?r.suggestion:target;
  const eligible=visible.filter(r=>r.enabled&&!r.draft&&next(r)!==r.owner&&(target!=='recommend'||!!r.suggestion));
  const eligibleIds=new Set(eligible.map(r=>r.id));
  const changes=eligible.filter(r=>selected.includes(r.id)).map(r=>({
    id:r.id,previous:r.owner,owner:next(r),updatedAt:r.updatedAt,recommended:target==='recommend'
  }));
  const reset=()=>{setSelected([]);setNotice('');};
  async function save(){
    if(!changes.length||busy||!window.confirm(date+'부터 '+changes.length+'명의 담당자를 '+(target==='recommend'?'추천대로 배정':target?owner(target)+'에게 이관':'해제')+'할까요?'))return;
    setBusy(true);setError('');setNotice('');
    try{
      const result=await requestJson<{count:number}>(path,{method:'PUT',body:JSON.stringify({date,changes})});
      setSelected([]);setNotice(result.count+'명의 담당 변경을 저장했습니다.');
      await refresh();await load();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <dialog ref={dialog} className="recipient-owners" aria-labelledby="owner-heading" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><h2 id="owner-heading">사회복지사 담당 관리</h2><button type="button" className="secondary-button" disabled={busy} onClick={close}>닫기</button></header>
    <p>이달과 직전 두 달의 라운딩을 월별 한 건씩 확인합니다. 미배정자는 방문 완료가 가장 많은 직원을 추천합니다. 방문이 없으면 계획을 사용하고 동률은 직접 확인합니다.</p>
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {busy&&<p role="status">담당 정보를 확인하고 있습니다.</p>}
    <fieldset disabled={busy}>
      <div className="owner-tools">
        <label>현재 담당<select value={filter} onChange={e=>{setFilter(e.target.value);reset();}}>
          <option value="active">활성 명부</option><option value="none">미배정</option>
          <option value="suggest">추천 있음</option>
          {users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
          <option value="all">전체 이력 · 해지자 포함</option>
        </select></label>
        <label>수급자 검색<input type="search" value={query} onChange={e=>{setQuery(e.target.value);reset();}}/></label>
        <button type="button" className="secondary-button" onClick={()=>void load()}>다시 조회</button>
      </div>
      <div className="owner-tools">
        <label>새 담당<select value={target} onChange={e=>{setTarget(e.target.value);reset();}}>
          <option value="recommend">미배정자 추천 적용</option>
          {socialWorkers.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
          <option value="">배정 해제</option>
        </select></label>
        <label>적용일<input type="date" max={data?.today} value={date} onChange={e=>setDate(e.target.value)}/></label>
        <button type="button" className="primary-button" disabled={!changes.length||!date||date>(data?.today??'')} onClick={()=>void save()}>선택 {changes.length}명 적용</button>
      </div>
      <label><input type="checkbox" disabled={!eligible.length} checked={!!eligible.length&&changes.length===eligible.length}
        onChange={e=>setSelected(e.target.checked?eligible.map(r=>r.id):[])}/> 변경 가능 {eligible.length}명 전체 선택</label>
      <div className="owner-list">
        {visible.map(r=><article key={r.id}>
          <label><input type="checkbox" disabled={!eligibleIds.has(r.id)} checked={selected.includes(r.id)}
            onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/> {title(r)}</label>
          <span>{!r.enabled?'해지 · ':r.draft?'임시등록 · ':''}{owner(r.owner)}
            {eligibleIds.has(r.id)&&<strong> → {owner(next(r))}</strong>}</span>
          <div>{!r.owner&&r.enabled&&!r.draft&&<b>{r.suggestion?'추천 '+owner(r.suggestion):'직접 확인'}</b>}
            {r.explanation&&<small>{r.explanation}</small>}
            {r.proof.map(v=><small key={v.date}>{v.date} {v.tagged?'RFID 방문':v.kind} · {owner(v.id)}</small>)}
          </div>
          <details><summary>담당 이력</summary>
            {periods(r).map(period=><p key={period.from}>{period.from} ~ {period.to} · {owner(period.owner)}</p>)}
            {!r.history.length&&!r.owner&&<p>담당 이력이 없습니다.</p>}
            {r.history.length>0&&<details><summary>변경 기록 {r.history.length}건</summary>
              {r.history.map(e=><small key={e.at}>{e.from} 적용 · {owner(e.previous)} → {owner(e.owner)}</small>)}
            </details>}
          </details>
        </article>)}
        {!busy&&data&&!visible.length&&<p>조건에 맞는 수급자가 없습니다.</p>}
      </div>
    </fieldset>
  </dialog>;
}
