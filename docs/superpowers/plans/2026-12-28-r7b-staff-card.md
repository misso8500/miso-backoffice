# R7b 직원 카드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 직원 상세 팝업(`StaffDirectory.tsx` 안 대화상자, 탭 3개: 기초정보·서류·근로계약)을 R7a 수급자 카드와 같은 모양의 직원 카드로 바꾼다. 위에는 요약판, 아래에는 이유별 영역 네 개(자격·기한 / 근무·교육·상담 / 급여·보험 / 계약·서류)가 오고, 카드 아래에는 관련 포스트잇·할 일·급여 적용 요청이 붙는다.

**Architecture:** 흩어진 직원 자료를 서버 한 곳(`server/staff-card.mjs`의 `staffCard(profileId, today)`)에서 기존 store 함수로 모아 읽기 전용으로 돌려준다. 새 테이블은 없다. 화면은 R7a의 카드 부품(`person-card.css`의 요약판·영역 모양, `EmptyForm`, `StatusChip`)을 재사용하고, 기존 편집 화면(기초정보 폼, 서류, 연도별 근로계약)은 영역 안으로 옮기기만 한다.

**Tech Stack:** React + TypeScript(Vite), Node 서버, SQLite/Postgres, `node --test`, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§7.6 직원 부분, §4, §2 반목표)

**Base:** `main`(#70 포함). PR은 `main` 대상.

## Global Constraints

- 반목표를 지킨다. 설명 문단과 "미등록" 글자를 두지 않고(빈 서식 `EmptyForm`), 자료가 없는 기능은 회색 "준비 중" 칩 하나로만 둔다.
- 저장 형식과 기존 편집 흐름(기초정보 저장·삭제, 희망이음 처리 현황, 서류, 연도별 근로계약)을 바꾸지 않는다. 위치만 옮긴다.
- 디자인 v1(TOKEN_ONLY, 상태 색 의미 고정, 기호 병기). 새 CSS는 `src/design/`.
- **개인정보**: 주민번호는 화면·응답·로그에 없다. 생년월일은 지금처럼 직원 기초정보 안에서만 보인다(요약판·새 응답에 넣지 않음). 테스트는 가상 이름. `tmp/`, `data/`, 운영 DB는 건드리지 않는다.
- 새 라우트는 `tests/postgres-smoke.mjs`에 단계를 추가한다.
- 화면 문구는 unslop을 거친다.

## Rulings

- **A. 같은 직원 찾기**: 직원 카드의 기준은 직원 기초정보(`staff_directory_profiles`) 한 줄이다. 다른 자료와는 그 직원의 근로계약 묶음 id들(`staffDirectoryEntries`가 붙이는 contracts)과 `staff:<profileId>`, 그리고 이름+생년월일 키(`getWorkerKey`)로 잇는다. 이 규칙은 `server/staff-card.mjs`의 `workerKeys(profile, contracts)` 한 곳에 둔다.
- **B. `GET /api/work/staff-card?id=<profileId>`** → (모두 읽기 전용)
  ```
  { summary: { phone, status, trainingMissing: number, trainingDue: string|null, healthCheck: 'done'|'missing'|'unknown', insurance: 'done'|'todo'|'none' },
    qualifications: { healthCheckYear: string|null, reporting: string, reportingDate: string, longevity: boolean|null },
    training: { year, missing: string[], done: { item: string, date: string }[] },
    counseling: { latest: string|null, thisYear: { date, quarter, counselorName }[] },
    recipients: string[],                       // 이번 달 서비스 매칭에서 이 직원이 맡은 수급자 이름
    payroll: { month, net: number|null, corrections: number }[],   // 최근 6개월, 확정·가져온 달만
    insurance: { acq: string|null, loss: string|null } }          // R5 work_duty_checks 완료일
  ```
  - 법정의무교육: 그해 `staffTrainingYear(year)`에서 이 직원의 미이수 항목. `trainingDue`는 그해 12-31.
  - 건강검진: 그해 `staffYearRoster(year)`의 이 직원 줄에서 건강검진 제출 여부. 직원 폴더가 없으면 `unknown`.
  - 보험: 입사·퇴사 신고 점검(`insuranceAcq`/`insuranceLoss`)이 끝났으면 done, 남았으면 todo, 해당 없으면 none.
  - 상담: `staffCounselingList()`에서 이 직원 계약 id들의 올해 기록.
  - 급여: `payroll_months`의 확정·가져온 달 스냅샷에서 이 직원 줄의 실지급액, 그 달 정정 건수.
  - 응답에 생년월일·주민번호·계좌는 넣지 않는다.
- **C. 카드 구성** (`StaffDirectory.tsx`의 대화상자를 `src/StaffCard.tsx`로 떼어 낸다. 대화상자 이름 `"{이름} 직원 상세"`는 유지)
  - **요약판**: 연락처(전화 링크), 재직 상태, 법정의무교육 "미이수 N"(late, 0이면 done "교육 이수"), 건강검진(done/warn "건강검진 미제출"/칩 없음), 보험 신고(todo면 warn "보험 신고 확인").
  - **영역**(한 번에 하나, R7a와 같은 토글·저장 확인):
    1. `qual` 자격·기한: 입사보고 상태·일자, 건강검진 연도, 장기근속 대상. 보수교육·퇴직금은 "준비 중" 칩.
    2. `work` 근무·교육·상담: 법정의무교육 이수·미이수, 올해 상담 목록(분기), 이번 달 담당 수급자. [법정의무교육 열기] [상담일지 열기]는 해당 화면으로 이동.
    3. `pay` 급여·보험: 최근 6개월 실지급액과 정정 칩, 사회보험 취득·상실 신고 점검일. 원천징수·배상책임 변경 이력은 "준비 중" 칩.
    4. `docs` 계약·서류: 지금의 "기초정보" 편집 폼(연락·재직, 희망이음 처리 현황), "서류", "연도별 근로계약"을 이 영역 안 세 묶음으로.
  - 새 직원 추가(아직 id 없음)일 때는 요약판 없이 계약·서류 영역만 펼친다.
  - 열어본 이유: 카드를 여는 쪽이 `initialArea`(`qual|work|pay|docs`)를 넘길 수 있다. 기본은 `docs`(지금 첫 탭이 기초정보이므로).
- **D. 카드 아래**: R7a의 `GET /api/work/person-related?name=`(포스트잇·할 일)에 더해, 그 직원의 반영 전 급여 적용 요청(`payroll_requests` status `requested`, worker_name 일치)을 `requests`로 돌려주도록 확장한다. 없으면 그리지 않는다.

## Review Focus

1. **근로계약이 여러 해인 직원, 이름이 같은 직원**: 교육·상담·급여·담당 수급자가 다른 사람 것과 섞이지 않는다(이름만이 아니라 계약 id·생년월일 키로).
2. **자료가 하나도 없는 직원**(새로 등록, 폴더 없음, 급여 없음): 카드가 깨지지 않고 빈 칸·준비 중·"unknown"으로 보인다.
3. **기존 편집 흐름**: 계약·서류 영역에서 기초정보 저장, 삭제, 서류, 연도별 근로계약이 예전과 똑같이 동작하고, 저장 안 한 입력이 있으면 영역 이동·닫기 때 묻는다.
4. **응답의 개인정보**: staff-card 응답에 생년월일·주민번호·계좌가 없다.
5. **휴대폰 폭**: 요약판 칩과 급여 표가 넘치지 않는다.

---

### Task 1: 직원 카드 자료 라우트
**Files:** Create `server/staff-card.mjs` · Modify `server/work-task-stores.mjs`, `server/work-tasks.mjs`, `tests/postgres-smoke.mjs` · Test `tests/staff-card.test.mjs`
- [ ] 실패 테스트(임시 SQLite, 가상 직원 2명 — 같은 이름·다른 생년월일 포함): 교육 미이수 수, 올해 상담, 이번 달 담당 수급자, 확정 달 실지급액·정정 수, 보험 점검, 자료 없는 직원의 기본값, 응답에 생년월일·주민번호 없음, 없는 id 404.
- [ ] 구현(`workerKeys`, `staffCard`), PASS, Postgres smoke 단계. 커밋 `feat(직원 카드): 직원 카드 자료 조회`

### Task 2: 관련 항목에 급여 적용 요청 추가
**Files:** Modify `server/recruit.mjs`(`personRelated`), `src/RecipientOverviewPanel.tsx`(타입만) · Test `tests/recruit.test.mjs`
- [ ] 실패 테스트: requested 상태·같은 이름의 요청만 `requests`에, applied는 제외.
- [ ] 구현, PASS. 커밋 `feat(사람 카드): 관련 항목에 반영 전 급여 적용 요청`

### Task 3: 직원 카드 화면
**Files:** Create `src/StaffCard.tsx`, `src/lib/staff-card.ts`(요약판 칩 계산 순수 함수 `staffChips(summary)`) · Modify `src/StaffDirectory.tsx`(대화상자를 StaffCard로), `src/design/person-card.css`(공용 클래스면 그대로) · Test `tests/staff-card-chips.test.mjs`, `tests/staff-records-ui.mjs` 또는 직원 상세를 여는 기존 UI 테스트, 새 `tests/staff-card-ui.mjs`
- [ ] 실패 테스트(순수): `staffChips` 네 칩의 tone·label.
- [ ] UI 실패 테스트(가상 응답): 요약판, 영역 네 개, 계약·서류 영역의 기존 편집 폼, 준비 중 칩, 관련 항목, 새 직원 추가 시 계약·서류만.
- [ ] 기존 UI 테스트의 탭 클릭(`기초정보`/`서류`/`근로계약`)을 영역·묶음으로 바꾼다(Ruling 기록).
- [ ] 구현, PASS. 커밋 `feat(직원 카드): 요약판과 이유별 영역`

### Task 4: 검사, 문서
- [ ] 관련 UI 전부, 전체 node 테스트, typecheck, build, Postgres smoke.
- [ ] `docs/person-card.md`에 "직원 카드(R7b)" 절. 티켓 "사람 카드 · 직원(R7b)"(+`development-tickets-ui` 개수).
- [ ] 커밋 `docs(직원 카드): R7b 문서·검사`
