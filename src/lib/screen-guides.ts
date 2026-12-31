import type { ViewId } from './navigation';

/** The short "이 화면에서 하는 일" box under each screen title. [이름] is a button or tab on that screen. */
export type ScreenGuideText = { steps: string[]; notHere?: string };

export const screenGuides: Record<ViewId, ScreenGuideText> = {
  quickRegister: { steps: ['인정서와 계약서를 보며 원하는 순서로 입력합니다.', '누락 항목을 누르면 해당 칸으로 이동합니다.', '여러 명을 등록할 때는 [저장 후 계속 등록]을 누릅니다.'] },
  work: {
    steps: [
      '급한 일부터 위에 있습니다.',
      '줄의 버튼으로 해당 화면에 갑니다.',
      '진행표 칸을 눌러 완료를 체크합니다.',
    ],
  },
  memoSort: {
    steps: [
      '포스트잇을 누릅니다.',
      '오른쪽에서 보낼 곳과 내용을 확인합니다.',
      '[옮기기]를 누르면 다음 포스트잇으로 넘어갑니다.',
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
      '연월을 고르고 현황의 건수를 누릅니다.',
      '선택한 달의 개인별 달력을 등록합니다.',
      '라운딩 계획·일자·담당자를 고치고 [한 번에 저장]을 누릅니다.',
    ],
    notHere: '수급자 일정 변경은 롱텀케어에서 합니다.',
  },
  staffServiceConnections: {
    steps: [
      '[월별 배정]에서 서비스 월을 고릅니다.',
      'RFID 자동 매칭에서 하루 근무자도 확인합니다.',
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
      '위 세 칸에 전송내역, 급여제공 달력, 관리자 RFID를 끌어 놓습니다.',
      '왼쪽 명단의 빨간 숫자는 남은 문제 수입니다.',
      '날짜를 눌러 미전송은 청구 시간을, 나머지는 사유를 남깁니다.',
      '달력에 없는 방문은 [일정 없는 날 기입]으로 적습니다.',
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
      '신규 등록은 수급자 간편등록에서 합니다.',
      '이름을 눌러 연락처와 주소를 확인합니다.',
      '[담당자 관리]에서 담당자를 이관합니다.',
      '[기간·갱신]에서 갱신 대상을 봅니다.',
    ],
    notHere: '공단 수급자 등록은 롱텀케어에서 합니다.',
  },
  prospects: {
    steps: [
      '첫 연락이 오면 [새 잠재고객]을 누릅니다.',
      '고객 카드 아래 서류철 탭에서 했음·철함을 체크합니다.',
      '칸이 모두 끝나면 [수급자 카드 발급]을 누릅니다.',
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
      '날짜를 누르거나 끌어서 고릅니다.',
      '근무 형태 버튼을 누릅니다.',
      '⚠ 날은 오른쪽 근거를 보고 고칩니다.',
      '미리 만들 때는 [월말까지 가안 채우기]를 누릅니다.',
    ],
    notHere: '요양보호사 일지는 스마트 장기요양 앱에서 씁니다.',
  },
  signLedger: {
    steps: [
      '[새 확인대장]을 누르고 제목과 확인 내용을 씁니다.',
      '[이 달의 수급자 불러오기]로 이름을 채우거나 직접 씁니다. 비워 두면 종이에 손으로 씁니다.',
      '[새로 저장]한 뒤 [인쇄]하거나 [한글 파일 받기]로 받아 서명을 받습니다.',
    ],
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
      '연도를 고르고 직원별 서류 칸을 눌러 파일을 봅니다.',
      '서류를 정리한 뒤 [새로 확인]을 누릅니다.',
      '용지 방향을 고르고 [명단 인쇄]나 [엑셀 내려받기]를 누릅니다.',
      '평가용 공문은 [공문 미리보기]에서 뽑습니다.',
    ],
  },
  payroll: {
    steps: [
      '[1 근무시간]에서 RFID 실적을 반영하고 [저장]합니다.',
      '[4 누락 점검] 후 [2 급여대장]에서 금액을 보고 [확정]합니다.',
      '[3 명세서]에서 명세서를 내려받습니다.',
      '[연도 설정]에서 요율·세액표를 확인합니다.',
    ],
    notHere: '임금 신고는 희망이음에서 합니다.',
  },
  operationsDashboard: {
    steps: [
      '기준월을 선택해 최근 여섯 달의 수치를 비교합니다.',
      '추이 항목을 바꿔 수급자 수와 근무 인원, 청구 횟수를 살펴봅니다.',
      '전송 누락은 달력 등록 여부와 RFID 조회 범위를 함께 확인합니다.',
    ],
  },
  documentRegister: {
    steps: [
      '기준일을 고르고 누락·만료 항목을 봅니다.',
      '수급자 서류는 [원본 확인]으로 파일 유무를 확인합니다.',
      '이름을 검색해 서류와 등록 상태를 봅니다.',
      '[업무별 묶음 출력]에서 파일과 순서를 확인합니다.',
    ],
  },
  userManual: {
    steps: [
      '업무 이름이나 궁금한 내용을 검색합니다.',
      '목차에서 설명을 고르고 필요한 업무 화면을 엽니다.',
      '뒤로 가기를 누르면 보던 설명으로 돌아옵니다.',
    ],
  },
  userChecklist: {
    steps: [
      '업무를 고르고 단계마다 미리보기를 봅니다.',
      '처음 맡은 근무자가 혼자 할 수 있는지 판정하고 메모를 남깁니다.',
      '[편집 모드]에서 받는 경로와 관찰 내용을 고칩니다.',
    ],
  },
  claimPrep: {
    steps: [
      '맨 위 네 칸에서 출근부·배상보험·60시간·인건비를 보고 처리를 표시합니다.',
      '달력의 ● 날짜를 눌러 확인합니다. 관리자 RFID는 RFID 확인에서 올립니다.',
      '어긋난 건은 그날 칸에서 사유를 남깁니다.',
      '[인쇄 묶음 만들기]를 누르면 수급자마다 달력 한 장씩 나옵니다.',
    ],
  },
  careSettings: {
    steps: [
      '연도를 고르고 확인 필요 칸을 공식 자료와 맞춰 고치거나 [이 값 확인함]을 누릅니다.',
      '공휴일은 날짜를 고르고 [공휴일 추가]를 누르거나 [삭제]를 누릅니다.',
      '[저장]을 누르면 마감 화면의 계산에 반영됩니다.',
    ],
  },
  designGallery: {
    steps: [
      '부품을 바꾸면 이 화면과 기준 스크린샷을 함께 확인합니다.',
      '[패널 열기]로 옆 패널이 열리고 닫히는지 봅니다.',
    ],
  },
  rfidLegacy: {
    steps: [
      '위 진행 줄이 ① 전송내역 → ② 급여제공 달력 → ③ 대조 결과 중 빠진 것을 알려 줍니다.',
      '수급자를 펼치면 달력에 전송·미해결·사유가 칠해져 있습니다.',
      '미해결 건은 사유를 남기고 롱텀케어에서 고칩니다.',
    ],
    notHere: '태그 수정은 롱텀케어에서 합니다.',
  },
  payrollReconcile: {
    steps: [
      '연도와 가져온 달을 고릅니다.',
      '● 칸은 원본 금액과 앱 계산이 다른 곳입니다.',
    ],
  },
  developmentTickets: {
    steps: [
      '디자인 개선에서 작업 범위와 완료 기준을 확인합니다.',
      '업무 화면을 확인한 뒤 검증 결과를 기록합니다.',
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

const initiallyFolded = new Set<ViewId>([
  'recipients', 'staffDirectory', 'recipientServices', 'staffServiceConnections', 'developmentTickets', 'userManual', 'userChecklist',
]);

export function guideFolded(view: ViewId): boolean {
  try {
    const saved = globalThis.localStorage?.getItem(key(view));
    if (saved === 'open' || saved === 'folded') return saved === 'folded';
  } catch { /* Use the screen default when storage is unavailable. */ }
  return initiallyFolded.has(view);
}

export function setGuideFolded(view: ViewId, folded: boolean): void {
  try {
    if (folded === initiallyFolded.has(view)) globalThis.localStorage?.removeItem(key(view));
    else globalThis.localStorage?.setItem(key(view), folded ? 'folded' : 'open');
  } catch { /* The guide can still be toggled for this visit. */ }
}
