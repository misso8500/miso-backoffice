// 기초정보가 비어 있어도 매칭·검사를 막지 않는다. 비어 있는 항목은 표시로만 알린다.
const blank = value => typeof value !== 'string' || !value.trim();

export function basicsMarkers(person) {
  const markers = [];
  if (blank(person.serviceStartDate) || blank(person.serviceEndDate)) markers.push('계약기간 미등록');
  if (blank(person.assignedBackofficeUserId)) markers.push('담당 미배정');
  if (blank(person.phone) && blank(person.representativePhone)) markers.push('연락처 없음');
  return markers;
}

// DB 행(snake_case)을 같은 기준으로 본다.
export const rowBasicsMarkers = row => basicsMarkers({
  serviceStartDate: row.service_start_date, serviceEndDate: row.service_end_date,
  assignedBackofficeUserId: row.assigned_backoffice_user_id, phone: row.phone, representativePhone: row.representative_phone
});
