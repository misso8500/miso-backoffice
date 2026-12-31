export type ViewId = 'work'|'memoSort'|'inbox'|'recipientServices'|'staffServiceConnections'|'visits'|'rfid'|'copay'|'recipients'|'quickRegister'|'prospects'|'periodicChecks'|'recipientStatus'|'staffDirectory'|'employmentContracts'|'records'|'staffCounseling'|'training'|'staffYearRoster'|'payroll'|'institution'|'evaluation'|'operationsDashboard'|'documentRegister'|'userManual'|'developmentTickets'|'userChecklist'|'designGallery'|'careSettings'|'payrollReconcile'|'claimPrep'|'rfidLegacy'|'signLedger';
export type NavGroup = { id: 'work'|'month'|'recipient'|'staff'|'docs'|'dev'; title: string; tabLabel: string; icon: 'House'|'CalendarDays'|'UserRound'|'Users'|'FolderOpen'|'Code'; views: ViewId[] };

export const navGroups: NavGroup[] = [
  { id: 'work', title: '오늘', tabLabel: '오늘', icon: 'House', views: ['work', 'memoSort', 'inbox', 'signLedger'] },
  { id: 'month', title: '이번 달 마감', tabLabel: '마감', icon: 'CalendarDays', views: ['recipientServices', 'staffServiceConnections', 'rfid', 'copay', 'payroll', 'claimPrep'] },
  { id: 'recipient', title: '방문·상담', tabLabel: '방문·상담', icon: 'UserRound', views: ['visits', 'prospects', 'periodicChecks', 'staffCounseling'] },
  { id: 'staff', title: '사람', tabLabel: '사람', icon: 'Users', views: ['recipients', 'quickRegister', 'recipientStatus', 'staffDirectory', 'employmentContracts', 'staffYearRoster'] },
  { id: 'docs', title: '내 기록·서류철', tabLabel: '서류철', icon: 'FolderOpen', views: ['records', 'training', 'evaluation', 'institution', 'operationsDashboard', 'documentRegister', 'userManual', 'careSettings'] },
  { id: 'dev', title: '개발자', tabLabel: '개발자', icon: 'Code', views: ['developmentTickets', 'userChecklist', 'designGallery', 'payrollReconcile', 'rfidLegacy'] },
];

export const viewTitles: Record<ViewId, string> = {
  work: '센터 업무',
  memoSort: '포스트잇 정리',
  inbox: '고시 확인',
  signLedger: '확인대장',
  recipientServices: '서비스 관리',
  staffServiceConnections: '서비스 매칭',
  visits: '라운딩',
  rfid: 'RFID 확인',
  rfidLegacy: 'RFID 확인(이전)',
  copay: '본인부담금',
  claimPrep: '청구 밑작업',
  recipients: '수급자 기초정보',
  quickRegister: '수급자 간편등록',
  prospects: '잠재고객 관리',
  periodicChecks: '정기 평가 현황',
  recipientStatus: '수급자 현황',
  staffDirectory: '직원 기초정보',
  employmentContracts: '근로계약서',
  records: '상근 근로자 관리',
  staffCounseling: '직원 상담일지',
  training: '법정의무교육',
  staffYearRoster: '연도별 근무자 명단',
  payroll: '급여대장',
  evaluation: '평가지표 분석',
  operationsDashboard: '운영 통계',
  documentRegister: '통합 문서대장',
  userManual: '사용 설명서',
  developmentTickets: '개발 티켓',
  userChecklist: '사용자 점검표',
  designGallery: '디자인 견본',
  payrollReconcile: '급여 계산 대조',
  careSettings: '수가·공휴일 설정',
  institution: '기관 연락처·공문 서식',
};

export function groupOf(view: ViewId): NavGroup {
  return navGroups.find(group => group.views.includes(view)) as NavGroup;
}

export function locationLabel(view: ViewId): { group: string; screen: string } {
  const group = groupOf(view).title, screen = viewTitles[view];
  // A group named like its only screen shows the screen name alone.
  return { group: group === screen ? '' : group, screen };
}

export function isViewId(value: unknown): value is ViewId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(viewTitles, value);
}
