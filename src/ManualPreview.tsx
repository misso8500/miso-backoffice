import {useRef,useState} from 'react';
import {Expand,ZoomIn,ZoomOut,X} from 'lucide-react';
import {viewTitles,type ViewId} from './lib/navigation';

const closeups={
  monthly:'월별 업무 현황',
  tag:'달력과 전송 대조',
  staffing:'RFID 자동 매칭',
  contact:'직원 연락처 수정',
  compare:'두 파일의 열 선택',
  fix:'셀 오류 목록',
  duplicate:'중복 번호 확인',
};
type Screen=Exclude<ViewId,'userManual'|'userChecklist'|'designGallery'|'careSettings'|'memoSort'|'payrollReconcile'|'claimPrep'|'rfidLegacy'>|keyof typeof closeups;
const captions:Record<Screen,string>={
  monthly:'상단에서 다음 업무를 읽고 아래 건수를 눌러 해당 목록을 엽니다.',
  tag:'자료 기준 시각과 점검 항목 아래에서 날짜별 누락 기록을 확인합니다.',
  staffing:'검색창 아래에서 하루 근무, 대체 후보, 직접 해제 항목을 선택합니다.',
  contact:'왼쪽 명단의 구분 표시와 오른쪽 상세의 대상자가 같은지 확인합니다.',
  compare:'왼쪽은 청구자료, 오른쪽은 지급자료입니다. 각 파일의 귀속월과 금액 열을 확인합니다.',
  fix:'셀 주소를 보고 원본을 수정합니다. 여러 건이면 셀 오류 목록을 내려받습니다.',
  duplicate:'같은 대조 번호로 묶인 청구 행과 지급 행의 금액을 비교합니다.',
  work:'오늘의 업무에서 확인할 대상을 누릅니다. 아래 이 달의 할 일에서 새 업무를 적고 진행 상태를 확인합니다.',
  signLedger:'제목과 서명 줄을 쓰고 저장한 뒤 인쇄하거나 한글 파일로 받습니다.',
  inbox:'지금 가져오기로 연락을 모은 뒤 마감 설정 기준을 확인합니다.',
  recipientServices:'상단의 연도와 월을 선택하고 아래에 표시되는 업무 현황을 확인합니다.',
  staffServiceConnections:'월별 배정과 수급자별 근무 조건을 상단 탭에서 전환합니다.',
  visits:'조회할 연도와 월을 선택한 뒤 라운딩 일정을 확인합니다.',
  rfid:'조회 월과 수급자 검색 아래에서 월 전체 RFID 전송 파일을 등록합니다.',
  copay:'수납 대상 월을 고르고 종합현황 엑셀 가져오기를 시작합니다.',
  recipients:'수급자 목록 위의 필터와 검색창으로 대상자를 좁힙니다.',
  quickRegister:'왼쪽에서 기초정보를 입력하고 오른쪽에서 남은 항목을 확인합니다.',
  prospects:'상담 단계별 인원과 등록한 잠재고객을 확인합니다.',
  periodicChecks:'연도와 반기를 선택하고 평가 대상자와 진행 상태를 확인합니다.',
  recipientStatus:'상단 탭에서 연도별 현황, 월별 현황과 공문 미리보기를 선택합니다.',
  staffDirectory:'직원 목록의 정렬과 검색, 재직 상태 필터로 직원을 찾습니다.',
  employmentContracts:'근로계약 목록에서 직원을 찾거나 새 계약을 추가합니다.',
  records:'상단에서 출근부와 업무 기록 관련 메뉴를 선택합니다.',
  staffCounseling:'직원과 조회 기간을 고른 뒤 상담일지 양식을 확인합니다.',
  training:'교육 연도와 필터를 선택한 뒤 직원별 수료 상태를 확인합니다.',
  staffYearRoster:'명단과 서류를 확인할 연도를 선택하고 출력 형식을 고릅니다.',
  payroll:'귀속월 아래에서 근무시간, 급여대장, 명세서 또는 누락 점검을 엽니다.',
  institution:'기관 연락처와 공문 서식, 평가·고시 자료를 탭으로 구분합니다.',
  evaluation:'영역별 점검 항목을 선택하거나 지표 번호와 업무 내용을 검색합니다.',
  operationsDashboard:'기준월과 추이 항목을 고르면 최근 여섯 달의 그래프가 바뀝니다.',
  documentRegister:'기준일을 선택하고 상태별 인원 버튼으로 누락·만료 서류를 찾습니다.',
  developmentTickets:'디자인 개선을 펼치거나 사용자 QA의 결과 필터를 선택합니다.',
};
const sequences:Partial<Record<string,Screen[]>>={
  monthly:['monthly','staffServiceConnections','rfid','copay','payroll'],
  tag:['tag','monthly'],staffing:['staffing','monthly'],contact:['contact','recipients'],
  pay:['payroll','copay'],compare:['compare','duplicate','fix'],fix:['fix','duplicate','compare'],
  evidence:['documentRegister','operationsDashboard'],
};
const names={...viewTitles,...closeups};
const images=import.meta.glob<string>('./manual-previews/*.png',{eager:true,query:'?url',import:'default'});

export default function ManualPreview({topic}:{topic:string}){
  const screens=sequences[topic]??[topic as Screen];
  const [current,setCurrent]=useState(0);
  const [zoom,setZoom]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const screen=screens[current];
  const url=images['./manual-previews/'+screen+'.png'];
  const caption=captions[screen];
  return <figure className="manual-preview">
    {screens.length>1&&<div className="manual-scenes" role="group" aria-label="예시 화면 선택">
      {screens.map((id,i)=><button type="button" key={id} aria-pressed={current===i}
        onClick={()=>setCurrent(i)}>{names[id]}</button>)}
    </div>}
    <button type="button" className="manual-thumb" aria-label={names[screen]+' 미리보기 확대'} aria-haspopup="dialog"
      onClick={()=>{setZoom(false);dialog.current?.showModal();}}>
      <img src={url} alt={caption} decoding="async"/>
    </button>
    <figcaption>
      <span>가상 자료 · PC 화면</span>
      <button type="button" onClick={()=>{setZoom(false);dialog.current?.showModal();}}><Expand size={16} aria-hidden="true"/> 크게 보기</button>
    </figcaption>
    <div aria-live="polite">{caption}</div>
    <dialog className="manual-lightbox" ref={dialog} aria-label={names[screen]+' 미리보기'}>
      <header><strong>{names[screen]}</strong>
        <button type="button" className="secondary-button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>
          {zoom?<ZoomOut size={17}/>:<ZoomIn size={17}/>}{zoom?'화면 맞춤':'확대'}</button>
        <button type="button" className="secondary-button" onClick={()=>dialog.current?.close()}><X size={17}/>닫기</button>
      </header>
      <div className="manual-zoom" data-zoom={zoom} tabIndex={0} role="region" aria-label="예시 화면">
        <img src={url} alt={caption}/>
      </div>
      <footer>{caption}</footer>
    </dialog>
  </figure>;
}
