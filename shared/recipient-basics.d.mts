export type BasicsMarker = '계약기간 미등록' | '담당 미배정' | '연락처 없음';
export function basicsMarkers(person: { serviceStartDate?: string; serviceEndDate?: string; assignedBackofficeUserId?: string; phone?: string; representativePhone?: string }): BasicsMarker[];
export function rowBasicsMarkers(row: Record<string, unknown>): BasicsMarker[];
