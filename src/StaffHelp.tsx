import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CircleHelp, X } from 'lucide-react';

// How to use 출근부 and 업무수행일지, written with the exact button names on the screen.
const guides: Record<'attendance' | 'journal', { title: string; steps: ReactNode[]; tips: ReactNode[] }> = {
  attendance: {
    title: '출근부 사용법',
    steps: [
      <>위의 <b>작성 월</b>에서 달을 고릅니다.</>,
      <>롱텀케어 <b>근무내역 조회</b>에서 그 달 엑셀(.xlsx)을 내려받은 뒤, <b>롱텀케어 근무내역 불러오기</b>를 눌러 선택합니다. 날짜마다 출근·퇴근 시각, 연차, 휴무가 채워지고 바로 저장됩니다.</>,
      <>롱텀케어 파일이 없으면 <b>근거로 빈 날짜 채우기</b>를 누릅니다. 방문 기록과 연차 계획으로 빈 날짜를 채우고, 공휴일은 직접 휴무로 바꿉니다.</>,
      <>표에서 색으로 근태를 확인합니다. <span className="staff-kind-sample" data-kind="work">출근</span> <span className="staff-kind-sample" data-kind="leave">연차</span> <span className="staff-kind-sample" data-kind="off">휴무</span> <span className="staff-kind-sample" data-kind="pending">확인 필요</span> 다른 날은 근태와 시간을 고칩니다. 시각은 <b>900</b>, <b>1830</b>처럼 숫자만 쓰고 Enter로 내려갑니다.</>,
      <>여러 날이 같으면 표 위에서 요일이나 날짜를 고르고 <b>출근·휴무로·연차로</b>를 눌러 한 번에 넣습니다. 날짜 칸은 Shift를 누르고 선택하면 사이의 날짜가 모두 선택됩니다.</>,
      <><b>이달 확정</b>을 누릅니다. 확정해야 업무수행일지를 확정할 수 있습니다.</>,
      <><b>확정 월 인쇄</b>로 인쇄합니다. 확정 뒤 고칠 일이 생기면 <b>수정 사유 남기고 다시 열기</b>를 누릅니다.</>,
    ],
    tips: [
      <>이달이나 다음 달을 미리 만들려면 <b>월말까지 가안 채우기</b>를 누르고 <b>가안 인쇄</b>로 뽑습니다. 가안에는 ‘가안 · 확정 전’ 표시가 찍힙니다. 아직 오지 않은 근무일이 있는 달은 확정할 수 없습니다.</>,
      <>인정시간은 출근~퇴근 시간에서 휴게 1시간을 뺀 시간입니다. 롱텀케어 파일마다 휴게를 빼는 기준이 달라서, 롱텀케어 합계와 맞는 기준을 자동으로 고릅니다. 불러온 합계가 롱텀케어 합계와 다르면 경고가 나옵니다.</>,
      <>연차가 있는 달은 <b>연차대장 → 연차 일수 직접 등록</b>에서 그해 부여 일수를 먼저 저장해야 확정할 수 있습니다.</>,
      <>이미 입력한 날짜가 롱텀케어 기록과 다르면, 바꾸기 전에 한 번 더 묻습니다.</>,
    ],
  },
  journal: {
    title: '업무수행일지 사용법',
    steps: [
      <>그 달 <b>출근부를 먼저 저장</b>합니다. 출근부가 초안이어도 일지 가안을 쓰고 인쇄할 수 있고, 일지 확정은 출근부를 확정한 뒤에 합니다.</>,
      <><b>초순·중순·하순 업무 채우기</b>를 누르면 출근일의 빈 오전·오후 칸에 정해진 업무가 들어가고 저장됩니다. 매일 RFID 체크, 1~10일 근무시간 계산·급여대장, 11~20일 급여명세서·이의 신청, 21일부터 본인부담금·청구 밑작업입니다.</>,
      <>카톡 기록이 있으면 업무 채우기보다 먼저 <b>카톡 초안 불러오기</b>를 누르고 그 달 초안 파일(journal-YYYY-MM.json)을 선택합니다. 비어 있는 오전·오후 업무와 기타 사항 칸이 채워지고 저장됩니다.</>,
      <>표에서 날짜 줄을 누르면 오른쪽에 그날 기록이 열립니다. 내용을 확인하고 고칩니다.</>,
      <>기타 사항의 <b>확인 필요</b>는 실제로 했으면 오전·오후 업무로 옮기고, 아니면 지웁니다. <b>시간외</b>는 일지에 넣을지 정합니다.</>,
      <>확인을 마친 날은 <b>이 날짜 검토 완료</b>에 체크합니다.</>,
      <><b>검토하고 일지 확정</b>을 누른 뒤, <b>확정 월 인쇄</b>(한 달 전체) 또는 <b>선택일 인쇄</b>(고른 날짜)로 인쇄합니다.</>,
    ],
    tips: [
      <>초안 불러오기는 이미 글이 있는 칸을 덮어쓰지 않습니다. 다시 불러와도 직접 쓴 내용은 그대로입니다.</>,
      <><b>최신 수행 근거 가져오기</b>는 앱에 기록된 업무 수행 내역을 해당 날짜에 덧붙입니다.</>,
      <>카톡 기록이 없는 출근일(예: 토요일 근무)은 칸이 비어 있으니 직접 채웁니다.</>,
    ],
  },
};

export default function StaffHelp({ kind }: { kind: 'attendance' | 'journal' }) {
  const [open, setOpen] = useState(false);
  const guide = guides[kind];
  return <>
    <button type="button" className="staff-help-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <CircleHelp size={20} aria-hidden="true"/>{guide.title}
    </button>
    {open && <HelpDialog title={guide.title} onClose={() => setOpen(false)}>
      <ol className="staff-help-steps">{guide.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
      <h3>알아두기</h3>
      <ul className="staff-help-tips">{guide.tips.map((tip, index) => <li key={index}>{tip}</li>)}</ul>
    </HelpDialog>}
  </>;
}

function HelpDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => { element.close(); if (opener?.isConnected) opener.focus(); };
  }, []);
  return <dialog ref={dialog} className="staff-help-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="staff-help-body">
      <header><h2 id={titleId}>{title}</h2><button type="button" className="secondary-button" autoFocus onClick={onClose} aria-label="사용법 닫기"><X size={18} aria-hidden="true"/>닫기</button></header>
      {children}
    </div>
  </dialog>;
}
