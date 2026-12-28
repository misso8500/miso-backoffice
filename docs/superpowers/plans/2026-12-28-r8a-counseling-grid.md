# R8a 직원 정기 상담 격자 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 직원 상담일지 화면 위에 직원 × 분기 격자를 놓고, 오늘 탭의 "직원 정기 상담"을 남은 직원 기준으로 판단한다.

**Architecture:** 격자 계산은 `shared/counseling-grid.mjs` 순수 함수 하나로 하고, 화면(기존 context·list API 결과)과 오늘 탭 서버(직접 조회)가 같은 함수를 쓴다. 직원 묶기(`groupedWorkers`)는 서버에서 shared로 옮겨 둘이 함께 쓴다. 새 테이블·새 API 없음.

**Tech Stack:** React + TS(Vite), Node ESM 서버, SQLite/Postgres 어댑터, `node --test`, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-28-r8a-counseling-grid-design.md`

## Global Constraints

- 새 입력 칸, 서버 새 테이블을 만들지 않는다.
- 대상: 그 분기에 근로계약이 하루라도 걸친 직원. 초안(`isDraft`)과 사용 안 함(`enabled===false`) 계약은 뺀다. 주민번호 13자리가 같은 계약은 한 줄. 직종 제외 없음.
- 보관한 일지는 세지 않는다.
- 칸: ✓ `done`(일지 있음) / `late`(분기가 지났는데 없음) / `warn`(진행 중 분기인데 없음) / `null`(아직 안 온 분기, 또는 그 분기에 계약 없음 → 칸 비활성).
- 화면 문구·테스트 데이터에 실제 직원 이름을 쓰지 않는다(가상 이름만).

## Review Focus

- 계약 종료일 없음(`contractEndDate=''`): 시작 이후 모든 분기 대상이어야 한다 → Task 1 테스트.
- 분기 중간 입사·퇴사: 걸친 분기만 대상, 나머지 칸은 `null` → Task 1 테스트.
- 같은 분기 일지 여러 건: 최신 상담일 일지를 연다 → Task 1 테스트.
- 일지의 계약 ID가 같은 사람의 다른 계약(재계약 전 계약): 같은 줄로 셈 → Task 1 테스트.
- 오늘 탭: 대상 직원이 0명인 분기 말은 할 일로 올리지 않고 완료로도 치지 않는다(수동 체크 유지) → Task 2 테스트.

---

### Task 1: 격자 계산 순수 함수와 직원 묶기 이동

**Files:**
- Create: `shared/counseling-grid.mjs`, `shared/counseling-grid.d.mts`(기존 shared 타입 선언 방식이 있으면 그 방식을 따른다)
- Modify: `server/staff-counseling.mjs:7-12` (`contract`, `groupedWorkers`를 shared에서 import)
- Test: `tests/counseling-grid.test.mjs`

**Interfaces:**
- Produces:
  - `counselingContract(row) -> {id,name,birthDate,jobTitle,contractStartDate,contractEndDate,enabled,isDraft}` (DB 행 → 계약, 기존 `contract`와 같음)
  - `groupedWorkers(rows) -> CounselingWorker[]` (기존 그대로 이동)
  - `quarterRange(year:number, q:1|2|3|4) -> {start:'YYYY-MM-DD', end:'YYYY-MM-DD'}`
  - `counselingGrid({workers, records, year, today}) -> {rows:{workerId,name,birthDate,jobTitle}[], cells: Record<workerId, Record<'1'|'2'|'3'|'4', GridCellValue|null>>, remaining:(q)=>{workerId,name}[]}`
    - `GridCellValue = {tone:'done'|'late'|'warn', recordId?:string, date?:string, counselorName?:string, hasContent?:boolean, contractId:string, defaultDate:string}`
    - `records`는 `CounselingSummary` 모양(`id, employeeContractId, date, counselorName, hasContent, archived`).
    - `contractId`는 그 분기에 걸친 계약 중 `counselingContractForDate`로 고른 것, `defaultDate`는 today가 분기 안이면 today, 지난 분기면 분기 마지막 날.
    - `remaining(q)`는 그 분기에 칸이 있고 `tone!=='done'`인 직원.
  - 줄 정렬은 `groupedWorkers`와 같은 이름순, 그 해 어느 분기에도 대상이 아닌 직원은 줄에서 뺀다.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/counseling-grid.test.mjs`:
  - `quarterRange(2026,1)` → `{start:'2026-01-01',end:'2026-03-31'}`, `quarterRange(2026,4).end==='2026-12-31'`.
  - `groupedWorkers`: 주민번호 같은 두 행 → 한 직원, 주민번호 없는 두 행(같은 이름) → 두 직원.
  - 종료일 없는 계약(2026-02-10 시작), today `2026-12-28`, 기록 없음 → 1~3분기 `late`, 4분기 `warn`, `defaultDate` 4분기 `2026-12-28`, 1분기 `2026-03-31`.
  - 2026-05-01~2026-08-15 계약 → 1분기·4분기 `null`, 2·3분기 칸 있음.
  - 같은 2분기 기록 두 건(04-10, 06-20) → `recordId`는 06-20 건, tone `done`.
  - 보관 기록만 있음 → `done` 아님.
  - 재계약(주민번호 같음) 앞 계약 ID로 쓴 기록 → 그 사람 줄 `done`.
  - 초안 계약만 있는 직원 → rows에 없음.
  - today `2026-06-01`이면 3·4분기 `null`.
  - `remaining(4)` → 4분기 미완 직원 이름 목록.

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/counseling-grid.test.mjs` / Expected: FAIL (모듈 없음)

- [ ] **Step 3: 구현** — `shared/counseling-grid.mjs`에 위 함수들. `groupedWorkers`·`contract`는 `server/staff-counseling.mjs`에서 잘라 옮기고 서버는 import. 계약이 분기에 걸침 = `start<=quarterEnd && (!end || end>=quarterStart)`.

- [ ] **Step 4: 통과 확인** — Run: `node --test tests/counseling-grid.test.mjs tests/staff-counseling.test.mjs` / Expected: 모두 PASS

- [ ] **Step 5: Commit** — `git commit -m "feat(상담 격자): 직원×분기 격자 계산"`

### Task 2: 오늘 탭 완료 기준을 남은 직원으로

**Files:**
- Modify: `server/work-today.mjs:63-66` (`autoSignals`의 staffCounsel 부분), 할 일 제목 만드는 곳(`todo.push` duty 루프)
- Test: `tests/work-today.test.mjs`

**Interfaces:**
- Consumes: `groupedWorkers`, `counselingGrid` (Task 1)
- Produces: `duties`의 staffCounsel 항목에 `remaining: string[]`(남은 이름) 추가. 미완이면 할 일 제목 `직원 정기 상담 · 남은 N명`.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/work-today.test.mjs`에 `test('staff counsel done only when every target has a record', ...)`:
  - 테스트 픽스처 `employment_contracts`에 직원 2명(`가상직원1`, `가상직원2`, 4분기 걸침) + `work_staff_counseling` 테이블 생성(`server/staff-counseling-schema.sql` 실행) 후 `가상직원1`만 2026-11 일지 → `store.today(date)` duties staffCounsel `source===null`, `remaining` deepEqual `['가상직원2']`, todo 제목 `'직원 정기 상담 · 남은 1명'`.
  - 두 번째 직원 일지 추가 → `source==='auto'`.
  - 대상 0명(계약 없음) → `source===null`, `remaining` `[]`, 제목은 원래 `'직원 정기 상담'`.
  - 픽스처에 `resident_registration_number`, `job_title` 열이 없으므로 조회는 `SELECT * FROM employment_contracts`.

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/work-today.test.mjs` / Expected: 새 테스트 FAIL

- [ ] **Step 3: 구현** — `autoSignals`에서 분기 시작~`lastDay(month)` 일지(`payload` 파싱, `archived` 제외)와 계약으로 `counselingGrid({year, today: lastDay(month) 와 오늘 중 이른 날, ...}).remaining(분기)`; 대상 ≥1이고 남은 0이면 `done.set('staffCounsel', 최신 updated_at)`. 남은 이름은 `autoSignals` 반환값에 따로 실어 duty에 붙인다.

- [ ] **Step 4: 통과 확인** — Run: `node --test tests/work-today.test.mjs tests/today.test.mjs` / Expected: PASS

- [ ] **Step 5: Commit** — `git commit -m "feat(오늘): 직원 정기 상담은 대상 전원 기준"`

### Task 3: 상담일지 화면의 격자

**Files:**
- Create: `src/CounselingGrid.tsx`
- Modify: `src/StaffCounseling.tsx` (격자 놓기, 칸 클릭 → 기존 `select(id)` 또는 미리 채운 `create`), `src/lib/staff-counseling.ts` (`emptyCounseling`에 선택 인자 `preset?:{employeeContractId, subject, date}`), `src/StaffCounseling.css`
- Test: `tests/staff-counseling-ui.mjs`, `docs/staff-counseling.md`, `docs/today-tab.md:53,115`

**Interfaces:**
- Consumes: `counselingGrid`, `GridBoard`(`src/design/GridBoard.tsx`, props `rows, columns, cell, onCellClick, selected`)
- Produces: `CounselingGrid({context, records, year, today, onOpen:(recordId)=>void, onNew:(preset)=>void})`

- [ ] **Step 1: 실패하는 UI 검사 추가** — `tests/staff-counseling-ui.mjs`에:
  - 격자 제목 `직원 정기 상담 현황`과 연도 선택이 보인다. 열 이름 `1분기`~`4분기`.
  - 일지 있는 칸 텍스트에 상담일(`MM-DD`)과 상담자 이름, 내용 없으면 `내용 미입력` title.
  - 빈 칸(late/warn) 클릭 → 새 서식, 상담대상이 그 직원, 상담일이 `defaultDate`.
  - ✓ 칸 클릭 → 그 일지 상세 열림. 미저장 입력이 있으면 기존 `canLeave()` 확인이 뜬다.
  - 대상 아닌 칸은 `aria-disabled`.
  - 390px 폭에서 격자가 가로 스크롤 안에 들어간다(`.ds-grid-scroll`).

- [ ] **Step 2: 실패 확인** — Run: `node tests/staff-counseling-ui.mjs` / Expected: 격자 검사 FAIL

- [ ] **Step 3: 구현** — 격자는 목록 위 전체 폭. 연도는 목록 필터 `year`와 같은 상태를 쓴다(빈 값이면 올해). 칸 text: done → `MM-DD 상담자`, late → `안 함`, warn → `이번 분기`. 

- [ ] **Step 4: 통과 확인** — Run: `node tests/staff-counseling-ui.mjs && npm run build` / Expected: PASS, 빌드 성공

- [ ] **Step 5: 문서** — `docs/staff-counseling.md`에 "분기 현황 격자" 절(대상 규칙, 칸 뜻, 칸 누르기), `docs/today-tab.md` 직원 정기 상담 완료 기준을 "그 분기 대상 직원 전원" 으로 수정.

- [ ] **Step 6: Commit** — `git commit -m "feat(상담 격자): 상담일지 화면에 직원×분기 격자"`
