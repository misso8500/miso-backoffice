import {useState} from 'react';
import {requestJson} from './storage';

const states={complete:'검증 완료',partial:'일부 미보관',failed:'실패',running:'진행 중'};
type Report={state:keyof typeof states;at:string;files?:number;folders?:number;issues?:number;removed?:number};
type Status={last:Report|null;success:Report|null};
const time=(at:string)=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
export default function DriveBackupStatus(){
  const [data,setData]=useState<Status>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function refresh(){
    setBusy(true);setError('');setData(undefined);
    try{setData(await requestJson<Status>('/api/work/drive-backup-status',{cache:'no-store'}));}
    catch{setError('백업 상태를 조회하지 못했습니다. 백업을 실행한 Mac의 로그를 확인하세요.');}
    finally{setBusy(false);}
  }
  const last=data?.last;
  return <details onToggle={e=>{if(e.currentTarget.open&&!busy)void refresh();}}>
    <summary>Drive 독립 백업과 복원 검증</summary>
    <p>이 서버의 실행 기록만 표시합니다. 별도 Mac에서 보관한 사본은 해당 기기에서 확인하세요.</p>
    {busy&&<p role="status">확인 중…</p>}
    {error&&<p role="alert">{error}</p>}
    {data&&!last&&<p>이 서버에서 확인할 수 있는 백업 기록이 없습니다.</p>}
    {last&&<>
      <strong>{time(last.at)} · {states[last.state]}</strong>
      {last.files!=null&&<p>폴더 {last.folders}개 · 파일 {last.files}개 · 미보관 {last.issues}건 · 이전 성공본에서 사라진 파일 {last.removed}개</p>}
      {last.state!=='complete'&&<p>최근 성공 {data?.success?time(data.success.at):'기록 없음'}</p>}
    </>}
    <p>백업 Mac에서 <code>npm run drive:verify</code>로 최근 성공본을 검사하고 <code>npm run drive:restore</code>로 새 폴더에 복원합니다. 원본은 변경되지 않습니다.</p>
    <button className="secondary-button" disabled={busy} onClick={()=>void refresh()}>백업 상태 새로고침</button>
  </details>;
}
