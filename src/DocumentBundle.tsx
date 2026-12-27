import {useEffect,useRef,useState} from 'react';
import {requestDocument} from './RecipientDocuments';
import {activePeriod,bundleGroups,bundleWarnings,presetFiles,presets,sourcePath,
  type BundleFile,type BundleTarget,type StaffSource,type RecipientSource} from './lib/document-bundle';
import {bundlePdf} from './lib/bundle-pdf';

type Source=RecipientSource|StaffSource;
async function load(target:BundleTarget,signal:AbortSignal):Promise<Source>{
  return (await requestDocument(sourcePath(target),{signal})).json();
}

export default function DocumentBundle({target,close}:{target:BundleTarget;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController|null>(null);
  const [source,setSource]=useState<Source>();
  const [period,setPeriod]=useState(''),[preset,setPreset]=useState(0);
  const [selected,setSelected]=useState<BundleFile[]>([]);
  const [busy,setBusy]=useState('서류 조회 중…'),[error,setError]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [output,setOutput]=useState<{url:string;pages:number}>();
  const options=presets[target.type],task=options[preset];
  const groups=source?bundleGroups(target,source,period):[];
  const warnings=bundleWarnings(groups,task.kinds,selected);
  function update(next:BundleFile[]){
    setSelected(next);setConfirmed(false);setOutput(undefined);setError('');
  }
  function reset(value:Source,id:string,index:number){
    setPeriod(id);setPreset(index);setSource(value);
    update(presetFiles(bundleGroups(target,value,id),options[index].kinds));
  }
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const ctrl=new AbortController();
    controller.current=ctrl;
    load(target,ctrl.signal).then(data=>{
      if(!ctrl.signal.aborted)reset(data,'pages' in data?activePeriod(data,target.date):'',0);
    }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);})
      .finally(()=>{if(!ctrl.signal.aborted)setBusy('');});
    return ()=>{ctrl.abort();el.close();};
  },[target]);
  useEffect(()=>()=>{if(output)URL.revokeObjectURL(output.url);},[output]);
  function move(index:number,step:number){
    const next=[...selected];
    next.splice(index+step,0,...next.splice(index,1));
    update(next);
  }
  async function prepare(){
    if(!selected.length||busy||!source||warnings.length&&!confirmed)return;
    const signal=controller.current!.signal;
    setError('');setBusy('연결 정보 확인 중…');
    try{
      const latest=await load(target,signal);
      if(signal.aborted)return;
      if(JSON.stringify(groups)!==JSON.stringify(bundleGroups(target,latest,period))||
        ('version' in source&&'version' in latest&&latest.version!==source.version)){
        reset(latest,'pages' in latest?activePeriod(latest,target.date):'',preset);
        setError('서류 연결이 바뀌었습니다. 최신 목록에서 다시 선택해 주세요.');return;
      }
      let count=0;
      const result=await bundlePdf(selected,async file=>{
        signal.throwIfAborted();
        setBusy('파일 준비 중 '+(++count)+' / '+selected.length);
        try{return await (await requestDocument(file.endpoint,{signal})).blob();}
        catch{throw Error(file.name+' 원본을 읽지 못했습니다. 파일과 접근 권한을 확인하세요.');}
      });
      if(!signal.aborted)setOutput({url:URL.createObjectURL(result.blob),pages:result.pages});
    }catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:'출력 파일을 만들지 못했습니다.');}
    finally{if(!signal.aborted)setBusy('');}
  }
  return <dialog className="register-dialog document-bundle" ref={dialog} aria-label="업무별 묶음 출력"
    onCancel={e=>{e.preventDefault();close();}}>
    <header><h2>{target.name} · 업무별 묶음 출력</h2><button className="secondary-button" onClick={close}>닫기</button></header>
    {source&&<fieldset disabled={!!busy}>
      <div className="register-tools">
        <label>업무<select aria-label="업무" value={preset} onChange={e=>reset(source,period,Number(e.target.value))}>
          {options.map((o,i)=><option key={o.name} value={i}>{o.name}</option>)}
        </select></label>
        {'periods' in source?<label>인정기간<select value={period} onChange={e=>reset(source,e.target.value,preset)}>
          <option value="">기간 선택</option>
          {[...source.periods].sort((a,b)=>b.startDate.localeCompare(a.startDate)).map(p=>
            <option key={p.id} value={p.id}>{p.startDate} ~ {p.endDate}</option>)}
        </select></label>:<span>{target.date.slice(0,4)}년 폴더와 공통 자격증 · 개별 링크 제외</span>}
        <button className="secondary-button" onClick={()=>reset(source,period,preset)}>기본 구성으로</button>
      </div>
      <div className="bundle-columns">
        <section><h3>연결된 서류</h3>
          {groups.map(g=><div key={g.kind}><strong>{g.label}</strong> {g.warning}
            {g.files.map(file=><label key={file.id}><input type="checkbox" checked={selected.some(f=>f.id===file.id)}
              onChange={e=>update(e.target.checked?[...selected,file]:selected.filter(f=>f.id!==file.id))}/>{file.name}</label>)}
          </div>)}
        </section>
        <section><h3>출력 순서 · {selected.length}개 파일</h3>
          {selected.map((file,i)=><div className="bundle-order" key={file.id}><span>{i+1}. {file.name}</span>
            <button disabled={!i} aria-label={file.name+' 위로'} onClick={()=>move(i,-1)}>↑</button>
            <button disabled={i===selected.length-1} aria-label={file.name+' 아래로'} onClick={()=>move(i,1)}>↓</button>
          </div>)}
        </section>
      </div>
      {!!warnings.length&&<div className="bundle-warning"><p>{warnings.join(' / ')}</p>
        <label><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setOutput(undefined);}}/>점검 항목을 확인하고 선택한 파일만 출력합니다</label>
      </div>}
      <p>원본 파일은 그대로 유지됩니다. 출력 전 대상자와 각 쪽의 내용을 확인하세요.</p>
      {!output&&<button className="primary-button" disabled={!selected.length||!!warnings.length&&!confirmed} onClick={()=>void prepare()}>PDF 만들기</button>}
    </fieldset>}
    {busy&&<p role="status">{busy}</p>}{error&&<p role="alert">{error}</p>}
    {output&&<>
      <div className="register-tools"><strong role="status">총 {output.pages}쪽</strong>
        <a href={output.url} target="_blank" rel="noreferrer">PDF 열어 인쇄</a>
        <a href={output.url} download={target.name+'_'+task.name+'.pdf'}>PDF 내려받기</a>
      </div>
      <iframe title="묶음 출력 미리보기" src={output.url}/>
    </>}
  </dialog>;
}
