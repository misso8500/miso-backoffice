# 수급자 정기 평가 현황 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 수급자 → 정기 평가 현황 화면에서 반기별로 수급자 × 정기 평가(욕구사정·낙상·욕창·인지·결과평가) 실시일을 체크하고, 기한 상태·계획 통보·인정 갱신을 한눈에 보며 인쇄한다.

**Architecture:** 기한·칸 상태 계산은 순수 함수(`src/lib/periodic-checks.ts`). 서버는 `server/recipient-periodic-checks.mjs` 스토어(법정의무교육 스토어와 같은 버전 검사·일괄 저장)와 두 테이블. 화면 `src/RecipientPeriodicChecks.tsx`는 App의 `recipients`를 받아 자동 열을 계산한다.

**Tech Stack:** React+TS, Node HTTP 서버(.mjs), SQLite/PostgreSQL 공용 쿼리, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-11-recipient-periodic-checks-design.md`

## Global Constraints
- 항목 id·라벨·주기: `needs` 욕구사정(연), `fall` 낙상위험도, `sore` 욕창위험도, `cognitive` 인지기능, `result` 급여제공 결과평가(반기). 저장 키: 연 항목 `needs`, 반기 항목 `${id}:${half}` (half 1|2).
- 기간: 상반기 `YYYY-01-01~YYYY-06-30`, 하반기 `YYYY-07-01~YYYY-12-31`. 연 항목 기한 `YYYY-12-31`, 반기 항목 기한 = 반기 말일.
- 신규 수급자(급여 시작일이 조회 반기 안): `needs`·`fall`·`sore`·`cognitive` 기한 = 급여 시작일. `result`는 그대로.
- 칸 문구: 실시 `MM.DD`, 해당 없음 `해당 없음`, 기한 지남 `미실시`, 기한 30일 이내 `임박 MM.DD`, 그 외 `MM.DD까지`.
- 입력 검증(서버): 실시일은 해당 항목 기간(연 항목은 그 해, 반기 항목은 그 반기) 안의 실제 날짜, 사유 ≤100자, recipientId는 `/^[\w:-]{1,100}$/`, 알 수 없는 키 400, 버전 불일치 409(아무것도 저장 안 함).
- 사례관리 회의: `appliedDate`는 `meetingDate` 다음 날부터 30일 이내, 둘 다 선택 입력이지만 `appliedDate`만 있으면 400.
- 메뉴 `정기 평가 현황`(수급자 그룹), 화면 aria-label `정기 평가 현황`, 저장 버튼 `N건 한 번에 저장`, 인쇄 버튼 `현황 인쇄`.

## Review Focus
- 하반기에 신규로 시작한 수급자 → 상반기 조회에는 없고, 하반기에는 기한이 급여 시작일: Task 2 테스트(대상 산출)와 Task 1 테스트(기한).
- 같은 연도의 욕구사정을 상반기에 입력 → 하반기 조회에도 보임: Task 2 테스트.
- 두 사람 동시 편집 중 한 명 충돌 → 둘 다 저장 안 됨: Task 2 테스트.
- 저장 전 입력이 있는 상태에서 반기 이동 → 확인창: Task 3 UI 테스트.
- 390px → 가로 넘침은 표 스크롤 안에만: Task 3 UI 테스트 scrollWidth 검사.

---

### Task 1: 기한·칸 상태 순수 함수
**Files:** Create `src/lib/periodic-checks.ts`; Test `tests/periodic-checks.test.mjs`
**Interfaces (Produces):**
- `export const periodicItems: { id: 'needs'|'fall'|'sore'|'cognitive'|'result'; label: string; cycle: 'year'|'half'; newRecipient: boolean }[]`
- `export function halfRange(year: number, half: 1|2): { start: string; end: string }`
- `export function itemKey(id, half): string`
- `export type CheckEntry = { date: string } | { na: true; reason: string }`
- `export function itemDeadline(item, year, half, serviceStartDate: string): string`
- `export function cellStatus(entry: CheckEntry | null, deadline: string, today: string): { kind: 'done'|'na'|'overdue'|'soon'|'due'; text: string }`

- [ ] Step 1: tests — `halfRange(2026,2)` → `{start:'2026-07-01',end:'2026-12-31'}`; `itemKey('needs',2)==='needs'`, `itemKey('fall',1)==='fall:1'`; `itemDeadline(needs,2026,2,'2026-08-10')==='2026-08-10'` (신규), `itemDeadline(result,2026,2,'2026-08-10')==='2026-12-31'`, `itemDeadline(fall,2026,1,'2025-03-01')==='2026-06-30'`; `cellStatus({date:'2026-03-02'},…)` → `{kind:'done',text:'03.02'}`; `{na:true,reason:'입원'}` → `{kind:'na',text:'해당 없음'}`; null, deadline `2026-06-30`, today `2026-07-01` → `{kind:'overdue',text:'미실시'}`; today `2026-06-05` → `{kind:'soon',text:'임박 06.30'}`; today `2026-04-01` → `{kind:'due',text:'06.30까지'}`.
- [ ] Step 2: `node --test tests/periodic-checks.test.mjs` → FAIL (module not found)
- [ ] Step 3: implement
- [ ] Step 4: same command → PASS
- [ ] Step 5: commit `ADD 정기 평가 현황 기한·칸 상태 계산`

### Task 2: 서버 스토어·스키마·API
**Files:** Create `server/recipient-periodic-checks.mjs`; Modify `server/work-task-schema.sql` (끝에 `-- 수급자 정기 평가 현황` 절), `server/postgres/schema.sql` (테이블 + RLS/REVOKE), `server/work-task-stores.mjs`, `server/work-tasks.mjs`; Test `tests/recipient-periodic-checks.test.mjs`
**Interfaces:**
- Consumes: Task 1 키 규칙(서버에 같은 규칙을 둔다: `.mjs`라 TS를 import하지 않음 — 키·기간 계산은 작은 중복으로 허용, 테스트로 일치 확인).
- Produces:
  - `createPeriodicCheckStore(transaction)` → `{ periodicChecks(year, half), savePeriodicCheckRecords(year, body, current), savePeriodicMeeting(year, half, body, current) }`
  - `periodicChecks` 반환: `{year, half, rows:[{recipientId, name, careGrade, serviceStartDate, months:string[], record:{version, items}}], meeting:{version, meetingDate, appliedDate}}` — rows는 이름 가나다순.
  - `savePeriodicCheckRecords` body `{changes:[{recipientId, version, items:{[key]: entry|null}}]}` → `{saved:[{recipientId, record}]}`.
- [ ] Step 1: tests (sqlite + postgres-adapter 모드, 법정의무교육 테스트의 setup 방식으로 `recipients`·`recipient_service_months`를 만들고 스키마 절을 실행):
  - 상반기 대상 = 1~6월 월별 대상의 합집합, 하반기에만 있는 수급자는 상반기 rows에 없음
  - 두 수급자 변경을 한 번에 저장 → 둘 다 version 1; 하나의 version이 틀리면 409이고 둘 다 저장 안 됨
  - 상반기에 `needs` 저장 → 하반기 조회 record에도 `needs`
  - 반기 밖 날짜(`fall:1`에 `2026-07-02`) → 400; 알 수 없는 키 → 400; 사유 101자 → 400; `null`이면 삭제
  - 회의: `appliedDate`가 회의 31일 뒤 → 400; 정상 저장 → version 1; 버전 틀림 → 409
  - API: `GET /api/work/periodic-checks/2026/1` 200, 로그인 없으면 401
  - 스키마: postgres 두 테이블에 `ENABLE ROW LEVEL SECURITY`와 `REVOKE ALL ON TABLE … FROM anon, authenticated`
- [ ] Step 2: `node --test tests/recipient-periodic-checks.test.mjs` → FAIL
- [ ] Step 3: implement (법정의무교육 `applyRecords`와 같은 버전 검사·트랜잭션)
- [ ] Step 4: `node --test tests/recipient-periodic-checks.test.mjs tests/staff-training.test.mjs` → PASS
- [ ] Step 5: commit `ADD 정기 평가 현황 서버: 반기 대상·실시일 일괄 저장·사례관리 회의`

### Task 3: 화면·메뉴·인쇄
**Files:** Create `src/RecipientPeriodicChecks.tsx`, `src/RecipientPeriodicChecks.css`, `src/lib/print-sheet.ts`; Modify `src/App.tsx` (메뉴·뷰·이동 보호), `docs/recipient-periodic-checks.md`(새 사용 안내); Test `tests/recipient-periodic-checks-ui.mjs`
**Interfaces:**
- Consumes: Task 1 함수, Task 2 API, App의 `recipients: Recipient[]`(자동 열: `shared/recipient-validity.mjs`의 `recognitionPeriods`/`currentRecognition`/`renewalDate`, `planSummary.regularRequirement`).
- Produces: `export function printSheet(title: string, css: string, markup: string): void` in `src/lib/print-sheet.ts`.
- [ ] Step 1: UI test(법정의무교육 UI 테스트 구조): API로 2026 상반기 두 달에 수급자 2명 지정 → 메뉴 `정기 평가 현황` → 반기 `상반기` → 행 2개; `김미소 낙상위험도` 칸 클릭 → 실시일 입력·적용 → `저장 전`·`1건 한 번에 저장` → 저장 후 API record에 `fall:1`; `해당 없음`+사유 저장; 저장 전 상태에서 `하반기` 클릭 시 확인창(dismiss하면 상반기 유지); 사례관리 회의일·반영일 저장; `현황 인쇄` → iframe srcdoc에 `정기 평가 현황`, 수급자 이름, `03.02` 포함; 데스크톱·390px, `scrollWidth<=innerWidth+2`, pageerror 없음.
- [ ] Step 2: run → FAIL (메뉴 없음)
- [ ] Step 3: implement — 법정의무교육 화면의 Modal·pending·일괄 저장 패턴을 따른다. 표는 `.training-table-scroll`처럼 가로 스크롤 컨테이너 안에. 인쇄는 `printSheet`.
- [ ] Step 4: `npm run typecheck && node --test tests/periodic-checks.test.mjs tests/recipient-periodic-checks.test.mjs && node tests/recipient-periodic-checks-ui.mjs` → PASS; 전체 `node --test tests/*.test.mjs`는 기존 copay 1건 외 통과(디자인 토큰 테스트 포함)
- [ ] Step 5: commit `ADD 수급자 정기 평가 현황 화면: 반기별 실시일 체크·기한 상태·계획 통보·인정 갱신·인쇄`
