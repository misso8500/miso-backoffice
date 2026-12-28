# R4 이번 달 마감 1~3·7단계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 월말 마감의 앞 단계가 업무를 막지 않게 한다. 다섯 가지를 만든다.

1. 기초정보가 비어 있어도 서비스 매칭과 RFID 검사가 돌아간다. 빈 값은 표시만 하고 "해야 할 것"에 보완 항목으로 쌓는다.
2. RFID 전송내역 **파일 하나만** 올려도 1차 검사가 된다. 계획표는 있으면 정확도를 높이는 선택 자료다.
3. 점검 안 한 날을 **날짜 묶음으로 한 번에** 점검 완료 처리할 수 있다.
4. 일정을 등록하거나 바꿀 때 **월 한도액 초과를 경고**한다.
5. 연도별 **수가·한도액·공휴일 설정**을 둔다.

사용자가 R4로 넘긴 휴대폰 메뉴 시트 문제도 함께 고친다.

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§4-7·8, §7.5 1~3·7단계, §12)

## Global Constraints

- 디자인 v1을 따른다.
  - 새 CSS는 `src/design/`에 두고 TOKEN_ONLY로 쓴다.
  - 상태 칩 의미를 고정한다. 한도 초과는 late, 확인 필요는 warn이다.
  - 설명 문단을 쓰지 않는다. 안내는 GuideSlide로 한다.
  - 빈 값은 빈 서식과 출처 버튼으로 보여준다.
- 포털에 이미 넣는 내용을 다시 입력하게 하지 않는다.
- 막지 않고 표시한다. 기초정보가 없다는 이유로 저장이나 검사를 거부하지 않는다. 데이터가 틀린 경우의 검증(형식 오류 등)은 지금처럼 유지한다.
- **수가·한도액 데이터 출처**(Ruling A)
  - 2026년: 국민건강보험공단 `월 한도액 및 급여비용(2026.1.1. 기준)` 표의 방문요양 30~240분 8구간과 1~5등급·인지지원 한도액. 모두 확인된 값이다.
  - 2027년: 언론 보도로 확인한 값만 넣고 `verified: false`로 표시한다. 1등급 2,891,400 / 2등급 2,682,300 / 3등급 1,586,300 / 4등급 1,462,000 / 5등급 1,254,900 / 인지지원 700,200, 180분 59,190이다. 나머지 시간대는 비워 둔다.
  - 확인되지 않은 값이 계산에 들어가면 결과에 "2027 수가표 확인 필요"를 붙인다.
  - 설정 화면에서 값을 고칠 수 있다. 고친 값은 서버 설정에 저장되고 코드 기본값보다 우선한다.
- **공휴일**(Ruling B): 한국천문연구원 표에서 가져온 2026·2027 관공서 공휴일과 대체공휴일 목록을 기본값으로 쓴다(아래 목록). 2027년은 "월력요항 공식 발표 전" 자료라고 표시한다. 설정 화면에서 날짜를 더하거나 뺄 수 있다. R3 `duty-rules`의 `holidays` 기본값과 연결한다.
  - 2026: 01-01, 02-16~18, 03-01, 03-02, 05-05, 05-24, 05-25, 06-03, 06-06, 07-17, 08-15, 08-17, 09-24~26, 10-03, 10-05, 10-09, 12-25
  - 2027: 01-01, 02-06~09, 03-01, 05-01, 05-03, 05-05, 05-13, 06-06, 07-17, 07-19, 08-15, 08-16, 09-14~16, 10-03, 10-04, 10-09, 10-11, 12-25, 12-27
- 테스트에는 가상 이름만 쓴다. `tmp/`, `data/`, 운영 DB는 건드리지 않는다.
- 새 SQL은 `tests/postgres-smoke.mjs`에 단계를 추가해서 로컬 Postgres로 확인한다(R3에서 만든 방식).
- PR은 `main`을 대상으로 만든다(메모리 stacked-pr-merge).

## Rulings

- **A.** 위 수가·한도액 출처와 표시 규칙을 따른다.
- **B.** 공휴일 기본값과 덮어쓰기 규칙을 따른다.
- **C. 한도 계산**
  - 대상은 해당 월에 등록된 급여제공 달력(`recipient_service_calendars`) 중 방문요양 항목이다.
  - 한 번 방문할 때마다 (종료 − 시작)분을 구하고, 그 시간이 속하는 **이하 구간 중 가장 큰 구간**의 수가를 적용한다.
  - 30분 미만 방문은 계산에서 빼고 "30분 미만" 표시를 붙인다.
  - 한도는 수급자 등급의 월 한도액이다. 등급이 없으면 막지 않고 "등급 미등록 · 한도 확인 불가"로 표시한다.
  - 가산(야간·휴일 등)은 이번에 계산하지 않는다. 결과에 "가산 제외 추정치"라고 적는다.
- **D. RFID 파일 하나로 1차 검사**
  - 전송내역만 있으면 계획표 없이 할 수 있는 판정만 한다. 미전송, 진행 중, 전송 수정, 비정상 시간이 여기에 해당한다.
  - "계획과 시각 차이" 판정은 계획표가 있을 때만 한다. 그 칸은 "계획표를 올리면 확인 가능"으로 표시한다.
- **E. 날짜 묶음 점검**
  - RFID 확인 화면에서 날짜 여러 개를 골라 [이 날짜 점검 완료]를 누르면, 그날 기록이 있는 수급자 전원의 `records[date].checked`를 true로 바꾼다.
  - 이상 건이 남은 날은 건너뛰고, 몇 일을 건너뛰었는지 한 줄로 알려준다.
  - R3 "RFID 점검 안 한 날"과 같은 기준을 쓴다(평일, 전원 체크).
- **F. 막지 않는 매칭**
  - 서비스 매칭과 RFID 매칭에서 기초정보(담당 사회복지사, 계약기간, 서비스 진행 여부, 연락처)가 없어 거부하거나 숨기던 곳을 찾아서, 표시로 바꾼다.
  - 표시 예: "담당 미배정", "계약기간 미등록"
  - 보완이 필요한 사람 수는 오늘 탭 "해야 할 것"에 한 줄로 올린다. 예: "기초정보 보완 3명" → 수급자 화면.
- **G. 휴대폰 메뉴 시트**: 저장하지 않은 입력이 있어 이동 확인 창에서 [취소]를 누르면 메뉴 시트도 닫는다.

## Review Focus

1. **한도 계산이 맞는지**: 2026 3등급, 180분 22회면 57,020×22 = 1,254,440이다. 한도 1,528,200 이하이므로 초과가 아니어야 한다. 23회 이상 가정에서 경계값도 확인한다.
2. **2027 확인 안 된 수가 구간이 필요한 일정**: 결과에 "확인 필요"가 붙고, 이 값을 금액으로 확정해서 보여주지 않는다.
3. **설정 화면에서 바꾼 값**: 코드 기본값보다 우선하고, 동시에 저장해도 버전 충돌을 막는다.
4. **날짜 묶음 점검에 이상 건이 남은 날이 섞인 경우**: 그날은 건너뛰고, 다른 날만 체크한다.
5. **기초정보가 없는 수급자**: 매칭과 RFID 결과에 나타난다. 지금처럼 빠지거나 오류가 나면 안 된다.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `shared/care-rates.mjs` + `.d.mts` (신규) | `DEFAULT_RATES[year]`(수가 8구간, 한도 6등급, verified), `DEFAULT_HOLIDAYS[year]`, `resolveRates(year, overrides)`, `resolveHolidays(year, overrides)` |
| `shared/limit-check.mjs` + `.d.mts` (신규) | `planAmount(entries, rates)`, `limitStatus({grade, entries, year, rates})` |
| `server/care-settings.mjs`, `server/care-settings-schema.sql`, `server/postgres/schema.sql` | 연도별 설정 저장(`care_year_settings(year PK, payload, version)`), GET/PUT 라우트 |
| `server/work-today.mjs` | 공휴일 설정 연결, "기초정보 보완 n명", "한도 초과 n명" 줄 |
| 서비스 달력 서버·화면(기존 `server/service-calendars.mjs`, 달력 등록 화면) | 한도 상태 반환과 표시 |
| RFID(`src/RfidCheck.tsx`, `shared/rfid-review.mjs`, `server/work-rfid.mjs`) | 파일 하나 검사, 날짜 묶음 점검 |
| 매칭(`src/StaffServiceConnections.tsx`, `src/ServiceWorkerMatching.tsx`, `src/RfidMatches.tsx` 및 서버) | 막지 않는 표시 |
| `src/CareSettings.tsx` (신규, 개발자 또는 내 기록·서류철 그룹) | 수가·한도·공휴일 설정 화면 |
| 모바일 메뉴(`src/MobileTabBar.tsx` 또는 App의 이동 확인) | Ruling G |

---

### Task 1: 연도별 수가·한도·공휴일 기본값과 설정 저장

- `shared/care-rates.mjs`에 Global Constraints의 값을 그대로 넣는다. 2027년 값은 `verified:false`, 빈 수가 구간은 `null`로 둔다.
- `resolveRates`와 `resolveHolidays`는 설정 저장값을 덮어쓴다.
- 서버에 `care_year_settings` 테이블을 만든다(SQLite·Postgres, RLS+REVOKE). 라우트:
  - `GET /api/work/care-settings/:year` → `{ rates, holidays, verified, overridden, version }`
  - `PUT /api/work/care-settings/:year` → 버전 검사 후 저장
- R3 `work-today.mjs`의 `dutiesFor(..., { holidays: [] })`를 `resolveHolidays(year, 설정)`로 바꾼다.
- 테스트:
  - 2026 값이 공단 표와 같다(8구간과 6등급을 하나씩 확인한다).
  - 2027 180분은 59,190이고, 60분은 null이며, verified는 false다.
  - 덮어쓰기와 버전 충돌을 검사한다.
  - 2026-12 지급일: 12/25가 공휴일이므로 12/24이고, 급여 기한은 12/22다.
  - 2027-09-25는 토요일이므로 지급일은 9/24다. 9/14~16은 추석이라 평일 계산에서 빠진다.
- 커밋: `feat(마감): 연도별 수가·한도·공휴일 기본값과 설정`

### Task 2: 월 한도 계산과 경고

- `shared/limit-check.mjs`
  - `planAmount(entries, rates) → { amount, visits, under30, unknownBands: number[] }`
  - `limitStatus({ grade, entries, year, rates }) → { amount, limit|null, over: boolean|null, ratio, notes: string[] }`
  - notes 문구: "가산 제외 추정치", "등급 미등록 · 한도 확인 불가", "2027 수가표 확인 필요", "30분 미만 n회 제외"
- 서버: 서비스 달력 조회와 저장 응답에 수급자별 `limit` 상태를 붙인다. 오늘 탭에 "한도 초과 예상 n명" 줄을 올리고, 줄을 누르면 서비스 관리(`recipientServices`)로 간다.
- 화면: 서비스 관리와 달력 등록 화면의 수급자 줄에 상태 칩을 붙인다. 초과는 late, 90% 이상은 warn이다. `title`에 금액, 한도, notes를 넣는다.
- 테스트: Review Focus 1·2의 수치 경계, 등급 없음, 30분 미만, 미확인 구간을 확인한다.
- 커밋: `feat(마감): 월 한도액 초과 경고`

### Task 3: RFID 파일 하나로 1차 검사와 날짜 묶음 점검

- `RfidCheck`에서 계획표가 없어도 검사가 시작되게 한다(Ruling D). 계획 비교 칸은 `MaterialLine`("계획표 없음 → 시각 차이 확인 [계획표 올리기]")으로 보여준다.
- 이 화면의 긴 설명 문단 두 개(R0 설계 때 지적한 89행·125행 부근)를 GuideSlide 단계와 접히는 "판정 기준"으로 바꾼다.
- 날짜 묶음 점검(Ruling E)
  - 서버: `work-rfid.mjs`에 `kind:'bulkCheck'`(dates[])를 추가하고 수급자별로 행 잠금과 버전 증가를 처리한다.
  - 화면: 날짜를 고르는 데 R0 `CalendarBoard`를 쓴다.
- 테스트: 파일 하나로 검사, 묶음 점검에서 이상 건이 남은 날 건너뛰기, 버전 충돌을 확인한다.
- 커밋: `feat(마감): RFID 파일 하나 검사·날짜 묶음 점검`

### Task 4: 막지 않는 매칭과 기초정보 보완 줄

- 먼저 저장소에서 막는 조건을 모두 찾아 보고서에 목록으로 적는다(파일:줄, 조건, 현재 동작).
- 각 조건을 표시로 바꾼다(Ruling F). 형식 검증은 그대로 둔다.
- 오늘 탭에 "기초정보 보완 n명" 줄을 추가한다. 기준은 계약기간, 담당 사회복지사, 연락처 중 하나라도 비어 있는 활성 수급자다.
- 테스트: 기초정보가 없는 가상 수급자가 매칭과 RFID 결과에 나타나고 표시가 붙는지, 오늘 줄의 수를 확인한다.
- 커밋: `feat(마감): 기초정보 없어도 매칭·검사 진행`

### Task 5: 설정 화면과 휴대폰 메뉴 시트

- `src/CareSettings.tsx`
  - 연도를 고르는 칸, 수가 8칸, 한도 6칸, 공휴일 목록(추가·삭제)을 둔다.
  - `verified:false`인 칸에는 warn 칩 "확인 필요"를 붙이고 출처 문구를 보여준다.
  - [저장]을 둔다. 화면은 내 기록·서류철 그룹 끝에 "수가·공휴일 설정"으로 둔다.
- Ruling G를 고친다. 그리고 `tests/staff-counseling-ui.mjs`에서 Escape로 우회하던 부분을 없앤다.
- 커밋: `feat(마감): 수가·공휴일 설정 화면, 휴대폰 메뉴 시트 정리`

### Task 6: 화면 검사·Postgres 점검·문서

- UI 검사를 만든다: 한도 칩, RFID 파일 하나, 묶음 점검, 설정 저장, 휴대폰 시트.
- 기존 `tests/*-ui.mjs`를 전부 돌려 통과시킨다.
- `tests/postgres-smoke.mjs`에 `care_year_settings`, 묶음 점검, 오늘 줄 단계를 추가한다. 로컬 Postgres 17에서 실행한다.
- `docs/month-close.md`(신규): 각 기능, 데이터 출처와 확인 필요 표시, 한도 계산 규칙과 한계, 뒤로 미룬 과제를 적는다.
- `development-tickets.json`에 "이번 달 마감 1~3·7(R4)"을 추가한다.
- 커밋: `docs(마감): R4 문서·검사`
