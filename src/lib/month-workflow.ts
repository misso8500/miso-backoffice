import type {MonthTarget} from './month-jump';

export type Overview={
  version:number;updated:string|null;through:string;unlinked:number;missing:number;
  manual:number;open:number;payroll:number|null;provided:number;
  uncovered:number;upcoming:number;hasClaims:boolean;
};
type Action={stage:number;label:string;reason:string;target:MonthTarget|'달력'};

// A count only describes schedules within the confirmed RFID window.
export function missingStatus(data:Overview,saved:number):{label:string;target:MonthTarget|'달력'} {
  if(!saved)return {label:'달력 미등록',target:'달력'};
  if(!data.version)return {label:'RFID 미등록',target:'전송자료'};
  if(!data.through)return {label:'기준 시각 미설정',target:'확인 필요'};
  if(data.uncovered&&!data.missing)return {label:'조회 범위 부족',target:'자료 범위 미확인'};
  const scope=data.uncovered||data.upcoming?'조회분 ':'';
  return {label:scope+data.missing+'건',target:'미해결 전송 누락'};
}

export function nextAction(d:Overview,saved:number):Action {
  if(!saved)return {stage:0,label:'개인별 달력 등록',reason:'수급자별 달력 엑셀을 함께 선택하세요. 일정이 있어야 전송 누락을 찾을 수 있습니다.',target:'달력'};
  if(!d.version)return {stage:1,label:'전체 전송내용 등록',reason:'선택한 달의 전체 인원 RFID 파일을 준비하세요. 정정할 때도 월 전체 파일을 사용합니다.',target:'전송자료'};
  if(!d.through)return {stage:2,label:'자료 기준 시각 적용',reason:'공단에서 조회한 마지막 시각을 입력해야 지난 일정의 전송 누락을 찾을 수 있습니다.',target:'확인 필요'};
  if(d.uncovered)return {stage:2,label:'조회 범위 확인',reason:'지난 일정 '+d.uncovered+'건이 조회 범위 밖입니다. 최신 전체 파일과 실제 조회 종료 시각을 확인하세요.',target:'자료 범위 미확인'};
  if(d.manual)return {stage:2,label:'수기 기록 확인',reason:'수기 처리 중인 '+d.manual+'건의 실제 제공 내용과 처리 상태를 확인하세요.',target:'수기 처리 중'};
  if(d.missing)return {stage:2,label:'전송 누락 점검',reason:'지난 일정 중 '+d.missing+'건에 연결된 전송이 없습니다. 취소나 태그 미전송 여부를 확인하세요.',target:'미해결 전송 누락'};
  if(d.open)return {stage:2,label:'일정 차이 검토',reason:'미해결 '+d.open+'건의 제공 시간과 제공자, 변경 이력을 확인하세요.',target:'확인 필요'};
  if(d.unlinked)return {stage:2,label:'배정 확인',reason:'실적과 연결되지 않은 배정 '+d.unlinked+'건을 확인하세요. 하루 근무자도 포함합니다.',target:'배정 미연결'};
  if(d.upcoming)return {stage:2,label:'전송자료 갱신',reason:'예정 또는 진행 중인 일정이 '+d.upcoming+'건입니다. 서비스 종료 후 월 전체 자료를 다시 올리세요.',target:'전송자료'};
  if(!d.provided)return {stage:2,label:'전송자료 확인',reason:'대조할 제공 실적이 없습니다. 해당 월 자료와 실제 서비스 여부를 확인하세요.',target:'전송자료'};
  if(d.payroll===null)return {stage:3,label:'근무시간 확인',reason:'저장 대장을 대조할 수 없습니다. 1 근무시간에서 RFID 실적을 조회하고 반영할 행을 선택하세요.',target:'근무시간'};
  if(d.payroll)return {stage:3,label:'급여대장 점검',reason:'저장한 대장에 근로자 이름이 없는 조합이 '+d.payroll+'건입니다.',target:'저장 대장 미반영'};
  return {stage:3,label:d.hasClaims?'청구·급여 최종 대조':'청구 자료 확인',reason:d.hasClaims?
    '4 누락 점검에서 청구 횟수와 근무시간 차이를 확인하세요. 실제 이체 여부는 별도 확인이 필요합니다.':
    '4 누락 점검에서 월별 청구 대조 양식을 내려받고 작성한 파일을 등록하세요.',target:'청구 대조'};
}
