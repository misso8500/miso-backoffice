import {useMemo,useRef,useState} from 'react';
import {Expand,X} from 'lucide-react';
import data from '../docs/guides/guides.json';
import PageHeading from './PageHeading';
import {
  applyContent,lines,parsePath,pathText,STEP_TITLES,stepsOf,summarize,VERDICTS,verdictKey,worstVerdict,
  type Guide,type GuideEdit,type Judgement,type Shot,type Step,
} from './lib/user-checklist';
import './UserChecklist.css';

const defaults=data as Guide[];
const images=import.meta.glob<string>('../docs/guides/shots/**/*.png',{eager:true,query:'?url',import:'default'});
const imageUrl=(path:string)=>images['../docs/guides/'+path];
const judgementKey=(user:string)=>'miso.checklist.v1.'+user;
const contentKey=(user:string)=>'miso.checklist.content.v1.'+user;
function read<T>(key:string):T|Record<string,never>{
  try{const value=JSON.parse(localStorage.getItem(key)??'{}');return value&&typeof value==='object'?value:{};}catch{return {};}
}
const UNKNOWN='받는 곳 확인 필요 · 어느 메뉴에서 받는지 아직 정리되지 않았습니다. [편집 모드]에서 경로를 적어 주세요.';

function PathView({path}:{path:string[]|null}){
  if(!path)return <p className="checklist-unknown">{UNKNOWN}</p>;
  return <p className="checklist-path">{path.map((part,i)=><span key={i}>{i>0&&<i aria-hidden="true">›</i>}<b className={part.startsWith('*')?'is-key':undefined}>{part.replace(/^\*/,'')}</b></span>)}</p>;
}

function Shots({shots,title}:{shots:Shot[];title:string}){
  const [index,setIndex]=useState(0),[broken,setBroken]=useState<Record<string,boolean>>({});
  const dialog=useRef<HTMLDialogElement>(null);
  const shot=shots[Math.min(index,shots.length-1)],url=imageUrl(shot.image);
  return <figure className="checklist-shots">
    {shots.length>1&&<div className="checklist-tabs" role="group" aria-label={title+' 화면 선택'}>
      {shots.map((item,i)=><button type="button" key={item.image} aria-pressed={i===index} onClick={()=>setIndex(i)}>{item.label}</button>)}
    </div>}
    {!url||broken[shot.image]?<div className="checklist-empty">미리보기 없음</div>:
      <button type="button" className="checklist-frame" aria-label={title+' 화면 크게 보기'} onClick={()=>dialog.current?.showModal()}>
        <img src={url} alt={shot.caption} decoding="async" onError={()=>setBroken({...broken,[shot.image]:true})}/>
      </button>}
    <figcaption><span>{shot.caption}</span>{url&&<button type="button" className="secondary-button" onClick={()=>dialog.current?.showModal()}><Expand size={15} aria-hidden="true"/> 크게 보기</button>}</figcaption>
    <dialog className="manual-lightbox" ref={dialog} aria-label={shot.label+' 미리보기'}>
      <header><strong>{shot.label}</strong><button type="button" className="secondary-button" onClick={()=>dialog.current?.close()}><X size={17}/>닫기</button></header>
      <div className="manual-zoom"><img src={url} alt={shot.caption}/></div>
      <footer>{shot.caption}</footer>
    </dialog>
  </figure>;
}

function StepCard({guide,step,order,judged,onJudge}:{guide:Guide;step:Step;order:number;judged:Judgement;onJudge:(next:Judgement)=>void}){
  const title=STEP_TITLES[step.id],id=verdictKey(guide.id,step.id);
  return <article className="checklist-step" aria-labelledby={'h-'+id} data-step={step.id}>
    <span className="checklist-order" aria-hidden="true">{String(order).padStart(2,'0')}</span>
    <div className="checklist-step-body">
      <h3 id={'h-'+id}>{title}</h3>
      {step.id==='prepare'&&<div className="checklist-files">{guide.files.map(file=><div key={file.name}><strong>{file.name}</strong><PathView path={file.path}/><small>{file.shape}</small></div>)}</div>}
      {step.shots.length>0&&<Shots shots={step.shots} title={title}/>}
      <div><h4>확인할 점</h4><ul>{step.checks.map(check=><li key={check}>{check}</li>)}</ul></div>
      {!!step.good?.length&&<div className="checklist-good"><strong>잘 되어 있는 점</strong>{step.good.map(text=><p key={text}>{text}</p>)}</div>}
      {!!step.obs?.length&&<div className="checklist-obs"><strong>개발 측 관찰</strong>{step.obs.map(text=><p key={text}>{text}</p>)}</div>}
      <fieldset className="checklist-verdict"><legend>개발자 판정</legend>
        {VERDICTS.map(verdict=><label key={verdict} data-v={verdict}><input type="radio" name={'v-'+id} checked={judged.verdict===verdict} onChange={()=>onJudge({...judged,verdict})}/>{verdict}</label>)}
      </fieldset>
      <label className="checklist-note">메모<textarea value={judged.note??''} placeholder="막힌 지점, 받는 경로, 근무자에게 알려 줘야 할 것" onChange={e=>onJudge({...judged,note:e.target.value})}/></label>
    </div>
  </article>;
}

function Editor({guide,onSave,onReset}:{guide:Guide;onSave:(edit:GuideEdit)=>void;onReset:()=>void}){
  const [where,setWhere]=useState(guide.where);
  const [files,setFiles]=useState(guide.files.map(f=>({...f,pathText:pathText(f.path)})));
  const [steps,setSteps]=useState(Object.fromEntries(guide.steps.map(s=>[s.id,{checks:s.checks.join('\n'),good:(s.good??[]).join('\n'),obs:(s.obs??[]).join('\n'),captions:s.shots.map(x=>x.caption)}])));
  const [saved,setSaved]=useState('');
  function save(e:React.FormEvent){
    e.preventDefault();
    onSave({where:where.trim(),files:files.map(({pathText:text,...f})=>({name:f.name.trim(),path:parsePath(text),shape:f.shape.trim()})),
      steps:Object.fromEntries(Object.entries(steps).map(([id,s])=>[id,{checks:lines(s.checks),good:lines(s.good),obs:lines(s.obs),captions:s.captions.map(c=>c.trim())}]))});
    setSaved('저장했습니다. 편집 모드를 끄면 결과를 볼 수 있습니다.');
  }
  const patchStep=(id:string,field:'checks'|'good'|'obs',value:string)=>setSteps({...steps,[id]:{...steps[id],[field]:value}});
  return <form className="checklist-editor" onSubmit={save} aria-label={guide.title+' 편집'}>
    <label>화면 위치<input value={where} onChange={e=>setWhere(e.target.value)}/></label>
    {files.map((file,i)=><fieldset key={i}><legend>받는 파일 {i+1}</legend>
      <label>파일 이름<input value={file.name} onChange={e=>setFiles(files.map((f,j)=>j===i?{...f,name:e.target.value}:f))}/></label>
      <label>받는 경로 <small>› 로 구분 · 다른 파일과 다른 칸은 앞에 * · 비우면 ‘확인 필요’</small><input value={file.pathText} onChange={e=>setFiles(files.map((f,j)=>j===i?{...f,pathText:e.target.value}:f))}/></label>
      <label>파일 모양<input value={file.shape} onChange={e=>setFiles(files.map((f,j)=>j===i?{...f,shape:e.target.value}:f))}/></label>
    </fieldset>)}
    {guide.steps.map(step=><fieldset key={step.id}><legend>{STEP_TITLES[step.id]}</legend>
      <label>확인할 점 <small>한 줄에 하나</small><textarea value={steps[step.id].checks} onChange={e=>patchStep(step.id,'checks',e.target.value)}/></label>
      <label>잘 되어 있는 점 <small>한 줄에 하나</small><textarea value={steps[step.id].good} onChange={e=>patchStep(step.id,'good',e.target.value)}/></label>
      <label>개발 측 관찰 <small>한 줄에 하나</small><textarea value={steps[step.id].obs} onChange={e=>patchStep(step.id,'obs',e.target.value)}/></label>
      {step.shots.map((shot,j)=><label key={shot.image}>미리보기 설명 · {shot.label}<input value={steps[step.id].captions[j]} onChange={e=>setSteps({...steps,[step.id]:{...steps[step.id],captions:steps[step.id].captions.map((c,k)=>k===j?e.target.value:c)}})}/></label>)}
    </fieldset>)}
    <div className="checklist-editor-bar">
      <button type="submit" className="primary-button">이 업무 저장</button>
      <button type="button" className="secondary-button" onClick={()=>{onReset();setSaved('기본값으로 되돌렸습니다.');}}>기본값으로 되돌리기</button>
      {saved&&<span role="status">{saved}</span>}
    </div>
  </form>;
}

export default function UserChecklist({userId}:{userId:string}){
  const [state,setState]=useState<Record<string,Judgement>>(()=>read(judgementKey(userId)));
  const [edits,setEdits]=useState<Record<string,GuideEdit>>(()=>read(contentKey(userId)));
  const [currentId,setCurrentId]=useState(defaults[0].id);
  const [editing,setEditing]=useState(false);
  const [resets,setResets]=useState(0);
  const [storageFailed,setStorageFailed]=useState(false);
  const guides=useMemo(()=>applyContent(defaults,edits),[edits]);
  const guide=guides.find(g=>g.id===currentId)??guides[0];
  const summary=summarize(guides,state);
  function persist(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));setStorageFailed(false);}catch{setStorageFailed(true);}}
  function judge(stepId:string,next:Judgement){const value={...state,[verdictKey(guide.id,stepId)]:next};setState(value);persist(judgementKey(userId),value);}
  function saveEdit(edit:GuideEdit|undefined){const value={...edits};if(edit)value[guide.id]=edit;else delete value[guide.id];setEdits(value);persist(contentKey(userId),value);}
  const groups=[...new Set(guides.map(g=>g.group))];
  return <section className="user-checklist">
    <PageHeading guide="userChecklist" title="사용자 점검표" description="파일을 받아 올리는 업무마다 처음 맡은 근무자가 묻지 않고 끝낼 수 있는지 개발자가 판정합니다. 화면은 가상 자료로 찍었습니다.">
      <button type="button" className="secondary-button" aria-pressed={editing} onClick={()=>setEditing(!editing)}>{editing?'편집 끝내기':'편집 모드'}</button>
    </PageHeading>
    <p className="checklist-legend">판정 기준 · <b>통과</b> 도움 없이 됨 · <b>안내 필요</b> 설명을 봐야 됨 · <b>막힘</b> 끝낼 수 없음 · <b>미검증</b> 자료가 없어 못 봄</p>
    {storageFailed&&<p role="alert" className="error-banner">이 브라우저에 저장하지 못했습니다. 사생활 보호 모드인지 확인해 주세요.</p>}
    <nav className="checklist-nav" aria-label="점검할 업무">
      {groups.map(group=><div key={group}><b>{group}</b>{guides.filter(g=>g.group===group).map(g=>
        <button type="button" key={g.id} aria-current={g.id===guide.id?'page':undefined} onClick={()=>setCurrentId(g.id)}>
          <span className="checklist-dot" data-v={worstVerdict(g,state)} aria-hidden="true"/>{g.title}</button>)}</div>)}
    </nav>
    <div className="checklist-guide">
      <h2>{guide.title}</h2><p className="checklist-where">{guide.where}</p>
      {editing?<Editor key={guide.id+':'+resets} guide={guide} onSave={saveEdit} onReset={()=>{saveEdit(undefined);setResets(resets+1);}}/>:
        stepsOf(guide).map((step,i)=><StepCard key={guide.id+step.id} guide={guide} step={step} order={i+1} judged={state[verdictKey(guide.id,step.id)]??{}} onJudge={next=>judge(step.id,next)}/>)}
    </div>
    <section className="checklist-summary" aria-labelledby="checklist-summary-title">
      <h2 id="checklist-summary-title">전체 판정 요약 · 개발 티켓 후보</h2>
      {summary.length?<ul>{summary.map(item=><li key={item.label}>
        <span className="checklist-pill" data-v={item.verdict}>{item.verdict}</span>
        <button type="button" className="text-button" onClick={()=>{setEditing(false);setCurrentId(item.guideId);}}>{item.label}</button>{item.note&&' — '+item.note}
      </li>)}</ul>:<p>어느 업무든 ‘막힘’이나 ‘안내 필요’로 판정한 단계가 여기에 모입니다.</p>}
    </section>
  </section>;
}
