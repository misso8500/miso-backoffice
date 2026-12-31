import ManualPreview from './ManualPreview';
import {useEffect,useRef,useState,type RefObject} from 'react';
import {ArrowRight,Search} from 'lucide-react';
import {navGroups,viewTitles,type ViewId} from './lib/navigation';
import {screenGuides} from './lib/screen-guides';
import PageHeading from './PageHeading';
import './UserManual.css';

type Topic={id:string;group:string;title:string;steps:string[];note?:string;views:ViewId[]};
const workflows:Omit<Topic,'group'>[]=[
  {id:'monthly',title:'한 달 업무 순서',views:['recipientServices','staffServiceConnections','rfid','payroll'],steps:[
    '서비스 관리에서 연도와 월을 고릅니다. 개인별 달력을 등록하고 등록된 인원과 일정이 맞는지 확인합니다.',
    '서비스 매칭에서 같은 달의 수급자와 요양보호사를 확인합니다. 배정을 고쳤다면 [선택·매칭 적용]을 누릅니다.',
    'RFID 확인에 요양요원전송내역과 실시간전송내용을 함께 올립니다. 롱텀케어 RFID › 전송내역 › 요양요원 전송내역에서 날짜를 한 달, 구분을 전체로 두고 엑셀을 받고, 같은 화면의 실전송내역도 엑셀로 받습니다.',
    'RFID 확인에서 날짜를 누릅니다. 미전송은 롱텀 급여청구에 넣을 시간을, 210분 이상·서비스 시간 초과(계획보다 30분 이상 길게)·1일 2회·계획 외 전송·전송수정은 사유를 남깁니다. 전송수정 사유는 나중에 소명할 기록입니다.',
    '본인부담금 수납대장을 확인한 뒤 급여대장에서 귀속월을 고릅니다. 근무시간을 저장하고 누락을 점검합니다.',
    '급여대장의 지급액과 공제액을 검토한 뒤 확정하고 명세서를 내려받습니다.',
  ],note:'업무 화면을 열면 먼저 연월을 확인하세요. 설명서 바로가기로는 귀속월이 전달되지 않습니다.'},
  {id:'tag',title:'RFID 전송 누락 찾기',views:['recipientServices','rfid'],steps:[
    '서비스 관리에서 대상 월을 고르고 [태그 미전송 의심]을 누릅니다.',
    '조회 범위가 미확인이면 RFID 확인에서 파일의 실제 조회 종료 시각을 입력하고 [기준 시각 적용]을 누릅니다.',
    '미해결 전송 누락 목록에서 제공일, 수급자와 요양보호사를 확인합니다. 달력의 예정 시간과 실제 전송 기록을 대조합니다.',
    '확인한 사유와 처리 내역을 기록합니다. 정정 파일을 등록했다면 미해결 건을 다시 확인합니다.',
  ],note:'조회 종료 시각 이후의 일정은 누락 여부를 판단할 수 없습니다. 자료 범위 미확인 건을 별도로 확인하세요.'},
  {id:'staffing',title:'하루 근무자와 대체 배정 확인',views:['staffServiceConnections','recipientServices','payroll'],steps:[
    '서비스 매칭에서 월별 배정을 열고 RFID 자동 매칭을 펼칩니다.',
    '하루 근무 또는 대체 후보를 선택합니다. 근무자별 제공 날짜와 배정 근거, 변경 이력을 확인합니다.',
    '직접 해제한 배정은 해제 사유를 확인합니다. 다시 반영할 때만 서비스 구분을 선택하고 배정을 채운 뒤 [선택·매칭 적용]을 누릅니다.',
    '서비스 관리에서 [저장 급여대장 미반영]을 열고 누락 점검 표에서 제공 근거를 펼칩니다.',
  ],note:'배정 채우기는 검색 조건과 관계없이 반영 가능한 전체 조합에 적용됩니다. 저장 전에 다른 배정도 확인하세요.'},
  {id:'contact',title:'동명이인 연락처 수정',views:['recipients','staffDirectory'],steps:[
    '수급자 기초정보 또는 직원 기초정보에서 이름이나 기존 전화번호를 검색합니다.',
    '출생연도와 구분 표시, 기존 연락처를 대조한 뒤 정확한 사람을 선택합니다.',
    '연락처를 수정하고 저장합니다. 저장 완료 안내를 확인한 다음 상세를 닫고 명단의 새 번호를 확인합니다.',
  ],note:'저장에 실패했다면 입력한 값을 확인하고 화면을 닫기 전에 오류 안내를 읽어 주세요.'},
  {id:'pay',title:'근무시간부터 급여 확정까지',views:['payroll','copay'],steps:[
    '급여대장에서 귀속월을 확인합니다. [1 근무시간]에서 RFID 근무시간 초안을 펼쳐 [RFID 실적 조회]를 누릅니다.',
    '근무일과 시간을 검토한 뒤 필요한 행을 반영하고 저장합니다. 휴일과 근로자의 날 시간도 확인합니다.',
    '[4 누락 점검]에서 제공 근거와 청구 횟수, 저장 대장 미반영 항목을 비교합니다.',
    '[2 급여대장]에서 직접 입력과 고정 공제 표시, 실지급 합계를 확인합니다. 검토가 끝나면 [확정]을 누릅니다.',
    '[3 명세서]에서 대상자를 확인하고 명세서를 내려받습니다.',
  ],note:'대장 등재 여부와 실제 이체 여부는 별도로 확인하세요.'},
  {id:'compare',title:'청구·지급 엑셀 원본 비교',views:['payroll'],steps:[
    '급여대장 → 4 누락 점검 → 청구·지급 원본 금액 비교를 엽니다. 같은 제공월의 엑셀 두 개를 준비합니다. 파일당 5MB, 데이터 20,000행까지 비교할 수 있습니다.',
    '청구자료와 지급자료의 시트를 고릅니다. 제목 행과 추천 열을 확인하고, 후보가 여럿이면 공통 대조 번호·귀속월·금액 열을 직접 선택합니다.',
    '귀속월에는 제공월이나 제공일을 사용합니다. 지급일을 고르지 마세요. 번호 앞의 0은 텍스트로 보존하고 합계 행은 제거합니다. 숨긴 행도 읽습니다.',
    '[금액 비교]를 누릅니다. 차액은 지급액에서 청구액을 뺀 값입니다. 한쪽에만 있는 건은 차액이 비어 있습니다.',
    '비교 결과를 선택하고 원본 파일과 행 번호로 찾습니다. [검색 결과 엑셀 다운로드]로 현재 조건의 전체 내역을 받습니다.',
  ],note:'원본 비교는 브라우저 안에서만 처리합니다. 월별 청구 자료 등록과 급여대장 저장은 별도 작업입니다.'},
  {id:'fix',title:'셀 오류와 중복 번호 해결',views:['payroll'],steps:[
    '열 설정 오류가 있으면 제목 행과 대조 번호·귀속월·금액이 서로 다른 열인지 확인합니다.',
    '[셀 오류 엑셀 다운로드]로 셀 주소와 수정 방법을 받습니다. 예를 들어 지급자료 C12는 지급 파일의 선택한 시트에서 C열 12행입니다.',
    '잘못된 날짜와 빈 금액을 원본에서 확인합니다. 금액 수식은 원 단위 정수 값으로 바꾸고 저장한 뒤 수정한 파일을 다시 선택합니다.',
    '중복 번호는 묶음을 펼쳐 양쪽의 행과 금액을 비교합니다. 분할 지급 또는 정정인지 확인하기 전에는 임의로 합치지 마세요.',
  ],note:'한쪽이라도 번호가 반복되면 해당 번호의 양쪽 금액 모두 비교 합계에서 빠집니다. 내려받은 검토 파일에는 원본 행 번호와 금액이 남습니다.'},
  {id:'evidence',title:'누락 서류와 통계 근거 찾기',views:['documentRegister','operationsDashboard'],steps:[
    '통합 문서대장에서 기준일과 대상 구분을 고릅니다. 누락 또는 만료를 선택한 뒤 이름이나 서류명을 검색합니다.',
    '점검 항목을 눌러 해당 인정기간이나 직원 서류를 확인합니다. 원본이 연결되지 않았다면 서류 연결 정보를 확인합니다.',
    '운영 통계에서 기준월과 추이 항목을 고릅니다. 표에서 확인할 달의 숫자를 눌러 집계에 포함된 기록을 봅니다.',
  ],note:'0은 집계 결과가 0인 경우입니다. — 표시는 자료가 없거나 합계를 계산할 수 없는 경우입니다.'},
];
const topics:Topic[]=[
  ...workflows.map(item=>({...item,group:'업무별 안내'})),
  ...navGroups.flatMap(group=>group.views.filter((id):id is Exclude<ViewId,'userManual'|'userChecklist'|'designGallery'|'careSettings'|'memoSort'|'payrollReconcile'|'claimPrep'|'rfidLegacy'>=>id!=='userManual'&&id!=='userChecklist'&&id!=='designGallery'&&id!=='payrollReconcile'&&id!=='claimPrep'&&id!=='rfidLegacy'&&id!=='careSettings'&&id!=='memoSort').map((id):Topic=>({
    id,group:group.title,title:viewTitles[id],views:[id],steps:screenGuides[id].steps,note:screenGuides[id].notHere,
  }))),
];
const normalize=(text:string)=>text.toLowerCase().replace(/\s/g,'');
const index=topics.map(topic=>({topic,text:normalize([topic.group,topic.title,...topic.steps,topic.note,...topic.views.map(v=>viewTitles[v])].join(' '))}));
type Position={query:string;topic:string};

export default function UserManual({position,navigate}:{position:RefObject<Position>;navigate:(view:ViewId)=>void}){
  const [state,setState]=useState(position.current);
  const [query,topicId]=[state.query,state.topic];
  const words=query.trim().toLowerCase().split(/\s+/);
  const results=index.filter(entry=>words.every(word=>entry.text.includes(word))).map(entry=>entry.topic);
  const current=results.find(item=>item.id===topicId)??results[0];
  const selected=useRef<HTMLButtonElement>(null);
  useEffect(()=>{selected.current?.scrollIntoView({block:'nearest'});},[current?.id]);
  function update(next:Position){position.current=next;setState(next);}
  const choose=(topic:string)=>update({query,topic});
  return <section className="user-manual">
    <PageHeading title="사용 설명서" guide="userManual" description="업무 순서를 따라가거나 화면 이름과 궁금한 내용으로 찾아보세요."/>
    <div className="manual-search">
      <label><Search size={19} aria-hidden="true"/><input type="search" aria-label="설명서 검색" placeholder="예) 전송 누락, 중복 번호, 연락처" value={query}
        onChange={e=>update({query:e.target.value,topic:''})}/></label>
      <span role="status">{results.length}개 항목</span>
      {query&&<button className="secondary-button" onClick={()=>update({query:'',topic:'monthly'})}>검색 초기화</button>}
    </div>
    {!current?<p>일치하는 설명이 없습니다. 단어를 줄이거나 화면 이름으로 검색해 보세요.</p>:
      <div className="manual-layout">
        <nav className="manual-index" aria-label="설명서 목차">
          {results.map((item,i)=><div key={item.id}>
            {item.group!==results[i-1]?.group&&<h2>{item.group}</h2>}
            <button type="button" ref={item===current?selected:undefined} aria-current={item===current?'true':undefined}
              onClick={()=>choose(item.id)}>{item.title}</button>
          </div>)}
        </nav>
        <label className="manual-picker">목차
          <select aria-label="설명서 목차" value={current.id} onChange={e=>choose(e.target.value)}>
            {results.map(item=><option value={item.id} key={item.id}>{item.group} · {item.title}</option>)}
          </select>
        </label>
        <article aria-labelledby="manual-title">
          <span>{current.group}</span>
          <h2 id="manual-title">{current.title}</h2>
          <ManualPreview key={current.id} topic={current.id}/>
          <ol>{current.steps.map(step=><li key={step}>{step}</li>)}</ol>
          {current.note&&<p>{current.note}</p>}
          <h3>업무 화면 바로가기</h3>
          <div className="manual-actions">{current.views.map(view=><button key={view} className="secondary-button" onClick={()=>navigate(view)}>
            {viewTitles[view]} 열기 <ArrowRight size={16} aria-hidden="true"/>
          </button>)}</div>
        </article>
      </div>}
  </section>;
}
