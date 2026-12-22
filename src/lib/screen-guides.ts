import type { ViewId } from './navigation';

/** The short "이 화면에서 하는 일" box under each screen title. [이름] is a button or tab on that screen. */
export type ScreenGuideText = { steps: string[]; notHere?: string };

export const screenGuides: Record<ViewId, ScreenGuideText> = {
  quickRegister: { steps: ['인정서와 계약서를 보며 원하는 순서로 입력합니다.', '누락 항목을 누르면 해당 칸으로 이동합니다.', '여러 명을 등록할 때는 [저장 후 계속 등록]을 누릅니다.'] },
  work: {
    steps: [
      '할 일을 적고 [붙이기]를 누릅니다.',
      '마치면 그 포스트잇의 [완료]를 누릅니다.',
      '일한 사람의 도장을 누르면 기록이 남습니다.',
    ],
  },
  inbox: {
    steps: [
      '[지금 가져오기]로 새 연락을 모읍니다.',
      '연락을 열어 마감일을 정하고 [확인]을 누릅니다.',
      '필요 없는 연락은 체크해 정리합니다.',
    ],
    notHere: '공단 서류 입력은 롱텀케어에서 합니다.',
  },
  recipientServices: {
    steps: [
      '연월을 고르고 업무 현황에서 건수를 눌러 해당 목록을 엽니다.',
      '달력은 선택한 월 기준이며 갱신·일시정지는 현재 기준입니다. 개인별 달력을 일괄 등록합니다.',
      '라운딩 계획·일자·담당자 칸을 고칩니다.',
      '다 고쳤으면 [한 번에 저장]을 누릅니다.',
    ],
    notHere: '수급자 일정 변경은 롱텀케어에서 합니다.',
  },
  staffServiceConnections: {
    steps: [
      '[월별 배정]에서 서비스 월을 고릅니다.',
      'RFID 자동 매칭에서 하루 근무자와 확인할 항목을 보고 월별 배정을 채웁니다.',
      '필요하면 수급자를 직접 체크하고 요양보호사를 고릅니다.',
      '다 골랐으면 [선택·매칭 적용]을 누릅니다.',
    ],
  },
  visits: {
    steps: [
      '날짜를 누르고 [방문계획 수급자 추가]를 누릅니다.',
      '방문일·담당자를 정하고 [방문 계획 저장]을 누릅니다.',
      '다녀온 뒤 [실제 방문 완료]를 누릅니다.',
    ],
    notHere: '업무수행일지는 스마트 장기요양 앱에서 씁니다.',
  },
  rfid: {
    steps: [
      '전체 RFID 전송내용에서 월 전체 파일을 선택해 변경 건을 확인하고 등록합니다.',
      '월별 일정과 RFID 대조에서 자료 기준 시각을 적용하고 확인할 건을 살펴봅니다.',
      '확인한 날짜를 눌러 [RFID 확인 완료]에 체크합니다.',
      '다 고쳤으면 [한 번에 저장]을 누릅니다.',
    ],
    notHere: '태그 수정은 롱텀케어에서 합니다.',
  },
  copay: {
    steps: [
      '[종합현황 엑셀 임포트]로 그달 파일을 올립니다.',
      '[수납대장]에 수납을 적고 [변경 전체 저장]을 누릅니다.',
      '[급여명세서]·[영수증]을 확인하고 인쇄합니다.',
    ],
    notHere: '급여제공기록은 롱텀케어에서 씁니다.',
  },
  recipients: {
    steps: [
      '새 수급자는 수급자 간편등록 화면에서 등록합니다.',
      '이름을 눌러 주소·보호자·담당자를 확인합니다.',
      '[담당자 관리]에서 라운딩 추천과 담당 이력을 보고 여러 명을 이관합니다.',
      '[기간·갱신]에서 갱신할 사람을 봅니다.',
    ],
    notHere: '공단 수급자 등록은 롱텀케어에서 합니다.',
  },
  prospects: {
    steps: [
      '첫 연락이 오면 [새 잠재고객]을 누릅니다.',
      '상담·방문 뒤 [활동 기록 저장]을 누릅니다.',
      '계약하면 [계약 수급자 연결]을 누릅니다.',
    ],
  },
  periodicChecks: {
    steps: [
      '평가 칸을 눌러 실시일을 넣고 [적용]을 누릅니다.',
      '다 넣었으면 [한 번에 저장]을 누릅니다.',
      '반기말에 [현황 인쇄]로 남은 사람을 봅니다.',
    ],
    notHere: '평가 내용은 롱텀케어에 입력합니다.',
  },
  staffDirectory: {
    steps: [
      '새 직원은 [직원 추가]로 넣습니다.',
      '희망이음 입사보고를 마치면 처리일만 적습니다.',
      '다 고쳤으면 [직원 정보 저장]을 누릅니다.',
    ],
    notHere: '입사보고 입력은 희망이음에서 합니다.',
  },
  employmentContracts: {
    steps: [
      '새 계약은 [근로계약 등록]을 누릅니다.',
      '계약 없는 직원은 [근로계약 작성]을 누릅니다.',
      '이름을 눌러 내용을 확인하고 고칩니다.',
    ],
    notHere: '입사보고·임금 신고는 희망이음에서 합니다.',
  },
  records: {
    steps: [
      '[출근부]의 예외 날짜만 고치고 [이달 확정]을 누릅니다.',
      '[업무수행일지]도 보고 [검토하고 일지 확정]을 누릅니다.',
      '확정한 달은 [확정 월 인쇄]로 뽑습니다.',
    ],
    notHere: '요양보호사 일지는 스마트 장기요양 앱에서 씁니다.',
  },
  staffCounseling: {
    steps: [
      '[새 상담일지]를 누르고 직원을 고릅니다.',
      '상담·조치를 적고 [상담일지 저장]을 누릅니다.',
      '저장한 일지는 [인쇄·PDF]로 뽑습니다.',
    ],
  },
  training: {
    steps: [
      '수료한 칸을 눌러 수료일을 넣고 [수료 처리]를 누릅니다.',
      '[한 번에 저장]을 누르면 끝입니다.',
      '점검 때는 [수료 현황 인쇄]로 한 장에 뽑습니다.',
    ],
  },
  recipientStatus: {
    steps: [
      '[연도별]에서 칸을 눌러 고치고 [한 번에 저장]을 누릅니다.',
      '[월별]을 눌러 그달 수급자 현황을 봅니다.',
      '[공문 미리보기] 탭에서 확인하고 [엑셀 내려받기]를 누릅니다.',
    ],
    notHere: '요양보호사 이름은 현황표에 적지 않습니다.',
  },
  staffYearRoster: {
    steps: [
      '연도를 고르고 명단 표에서 직원별 서류 칸을 봅니다.',
      '칸을 누르면 드라이브 폴더와 서류를 볼 수 있고, 정리 후 [새로 확인]을 누릅니다.',
      '용지 방향(가로·세로)을 고르고 [명단 인쇄]나 [엑셀 내려받기]로 서류 확인 표를 뽑습니다.',
      '기관 평가용 공문은 [공문 미리보기] 탭에서 뽑습니다.',
    ],
  },
  payroll: {
    steps: [
      '[1 근무시간]에 롱텀케어의 시간을 적고 [저장]합니다.',
      '[2 급여대장]에서 금액을 보고 [확정]합니다. 고칠 땐 [확정 해제]합니다.',
      '[3 명세서]에서 명세서를 내려받고, 지난 기록은 [지난 급여 가져오기]로 올립니다.',
      '해마다 [연도 설정]의 요율·간이세액표·산재 요율을 확인합니다.',
    ],
    notHere: '임금 신고는 희망이음에서 합니다.',
  },
  developmentTickets: {
    steps: [
      '번호 순서대로 개발할 기능과 현재 상태를 확인합니다.',
      '각 제목 아래에서 업무가 어떻게 달라지는지 확인합니다.',
    ],
  },
  evaluation: {
    steps: [
      '영역을 선택하거나 지표 번호와 업무 내용으로 검색합니다.',
      '지표를 펼쳐 배점과 준비할 기록을 확인합니다.',
      '주의사항과 원본 쪽수를 확인한 뒤 업무를 점검합니다.',
    ],
  },
  institution: {
    steps: [
      '[기관 연락처]에서 전화·팩스를 찾습니다.',
      '[공문 서식]에서 서식을 찾아 [다운로드]합니다.',
      '기준이 헷갈리면 [평가·고시 자료]를 엽니다.',
    ],
  },
};

const key = (view: ViewId) => `miso.guide.${view}`;

/** True when this person folded the box on this screen. Blocked storage counts as open. */
export function guideFolded(view: ViewId): boolean {
  try { return globalThis.localStorage?.getItem(key(view)) === 'folded'; } catch { return false; }
}

export function setGuideFolded(view: ViewId, folded: boolean): void {
  try {
    if (folded) globalThis.localStorage?.setItem(key(view), 'folded');
    else globalThis.localStorage?.removeItem(key(view));
  } catch { /* The box still folds for this visit. */ }
}
