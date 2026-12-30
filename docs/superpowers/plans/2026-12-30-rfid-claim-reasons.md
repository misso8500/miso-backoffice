# RFID 확인 청구 전 사유 기록·직접 입력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 요양요원전송내역 + 실시간전송내용을 한 번에 받아 전송수정·종료미전송·미전송·210분 이상·1일 2회·계획 외 전송을 판정하고, 사유와 청구 직접 입력을 RFID 확인 처리 기록에 남겨 청구 밑작업 인쇄에 보여 준다.

**Architecture:** 월 전체 파일은 출처별 원본(`work_rfid_sources`)으로 저장하고, 두 출처를 합친 결과를 지금처럼 `work_rfid_imports.payload`에 쓴다(다른 읽는 곳은 그대로). 판정은 `compareCalendar`에 `claimRules` 옵션으로 새 플래그를 더하고, 사유·직접 입력은 기존 덧붙이기 이벤트(`work_calendar_reviews`)에 `claim` 필드로 담는다. 같은 방문 규칙은 `reviewCases`의 `claimRules` 분기에서 바꾼다.

**Tech Stack:** Node ESM(`.mjs`), React + TypeScript, exceljs, node:test, Playwright UI 스크립트(`tests/*-ui.mjs`), SQLite(로컬)·Postgres(운영) 같은 SQL.

**Spec:** `docs/superpowers/specs/2026-12-30-rfid-claim-reasons-design.md`

## Global Constraints

- 새 판정·같은 방문 규칙은 **`month >= '2026-12'`** 에서만 켠다(`claimRules`). 그 전 달은 지금 결과와 바이트 단위로 같아야 한다.
- 210분 기준은 **이상**(`>= 210`).
- 사유 목록(이 순서): `병원 동행, 외출 동행, 장보기 동행, 일정 변경, 대체 근무, 태그 미전송, 수기 제공기록, 전산 정정, 입원·일시중지, 서비스 취소, 기타`. 기타는 메모 필수. 예전 사유 값은 읽기·표시만 계속 지원.
- 전송수정은 사유 없이 닫힌다.
- 핸드폰번호 칸은 읽지 않는다. `tmp/` 실제 파일은 테스트에 쓰지 않는다(가상 이름·번호로 엑셀을 코드로 만든다).
- 화면 문구는 존댓말 짧은 문장. 항목 이름은 `태그미전송 · 시작미전송 · 종료미전송 · 전송수정 · 210분 이상 · 1일 2회 · 계획 외 전송`으로 통일.

## Review Focus

1. 사유를 남긴 뒤 롱텀에서 종료를 채운 요양요원전송내역을 다시 올림 → 사유 유지, 다시 열리지 않음 (Task 4 테스트).
2. 요양요원전송내역만 다시 올림 → 지난번 실시간전송내용과 다시 합쳐 계획 외 전송이 그대로 남음 (Task 2 테스트).
3. 11월분(`2026-11`) 판정·상태가 예전과 같음 (Task 3·4 테스트).
4. 1일 2회 사유를 한 번 저장하면 그날 1일 2회 방문 모두 닫힘, 다른 날은 그대로 (Task 5 테스트).
5. 태그미전송을 '병원 동행' 사유로 기입한 방문이 급여 근거(`hourEvidence`)에 남음 (Task 5 테스트).

---

### Task 0: 화면 시안 확인 — 완료 (2026-12-30)

확정 시안: `docs/superpowers/specs/2026-12-30-rfid-claim-reasons-mockup-rfid.html`(RFID 확인), `docs/superpowers/specs/2026-12-30-rfid-claim-reasons-mockup-claim.html`(청구 밑작업 화면·인쇄). 시안 1의 달력 변경 확인 판은 이 계획 범위 밖(QA 2·3).

- [x] **Step 1:** frontend-design 스킬로 클릭 가능한 시안을 만든다: ① 재료 줄의 월 전체 전송내역 칸(두 파일 함께 놓기, 각 파일 올린 시각, 하나만 있을 때 안내) ② 그날 패널의 항목 칩과 처리 영역(미전송 → 태그/시작 고르기 + 시간·요양보호사·사유, 210분/1일 2회/종료미전송/계획 외 → 사유, 전송수정 → "자동 포함 · MM/DD 수정") ③ [일정 없는 날 기입] 창 ④ 인쇄 쪽 두 표. 1400px·390px.
- [x] **Step 2:** 사용자에게 보여 주고 고칠 점을 반영한다. 확정한 모양을 Task 6·7의 기준으로 삼는다.

---

### Task 1: 요양요원전송내역 읽기와 두 출처 합치기

**Files:**
- Create: `src/lib/rfid-worker-import.ts`
- Modify: `shared/rfid-import.mjs` (`normalizeTransfers`에 `source`·`outside` 허용, `mergeSources` 추가), `shared/rfid-import.d.mts`
- Test: `tests/rfid-worker-import.test.mjs`

**Interfaces:**
- Produces:
  - `parseWorkerTransfers(buffer: ArrayBuffer, month: string): Promise<{rows: Transfer[]}>` — 두 줄 머리글(1행 묶음 이름 + 2행 `시작`/`종료`). 칸: `구분, 수급자 성명 (서명), 인정관리번호, 요양 요원 (서명), 급여 종류, 총시간, 서비스제공 시작/종료, 전송 수정일, 사용여부(첫 칸)`. 이름 끝 ` (Y)`/` (N)` 제거, 총시간 `71분`→71·`-`→null, 시각 `2026.12.01 10:45:37`→`2026-12-01 10:45:37`, 종료 끝 ` (수정)` 제거, 종료 비었거나 숫자 없음→null, `전송 수정일`→`correctedAt`(`rfid-check.ts`의 `correctedStamp` 재사용), 급여 종류 `요양`→`방문요양`, `source:'worker'`. 머리글이 안 맞으면 `Error('첫 두 줄에 급여계약통보와 서비스제공 시작·종료가 있는 요양요원 전송내역을 선택해 주세요.')`. 3MB·10,000행 제한은 `parseTransfers`와 같다.
  - `detectTransferFile(buffer): Promise<'worker'|'realtime'|null>` — 1행에 `수급자성명`+`사용여부`면 realtime, 2행에 `시작`이 있고 1행에 `서비스제공`이 있으면 worker.
  - `parseTransfers`(기존)는 결과 행에 `source:'realtime'`을 붙인다.
  - `normalizeTransfers(input, month)`: `source`(`'worker'|'realtime'`, 선택)와 `outside`(boolean, 선택)를 검사해 보존한다. 없으면 붙이지 않는다(옛 자료와 같은 모양).
  - `mergeSources(worker: Transfer[]|null, realtime: Transfer[]|null): Transfer[]` — 둘 다 있으면 worker 전부 + 인정번호·시작 시각(분 단위, `start.slice(0,16)`)으로 worker와 짝이 없는 realtime 행에 `outside:true`. 하나만 있으면 그대로. 시작 시각순.

- [ ] **Step 1: 실패하는 테스트** — `tests/rfid-worker-import.test.mjs`에서 exceljs로 가상 요양요원전송내역(5행: 자동전송, 전송수정 `(수정)`+전송수정일, 종료미전송+전송수정일+채운 종료, 종료 `미전송` 글자, 미사용 시작전송)을 만들어:
  - `parseWorkerTransfers` 결과의 `kind`, `end`, `correctedAt`, `minutes`, `active`, `service==='방문요양'`, `source==='worker'`, 전화번호 키 없음.
  - `detectTransferFile`이 두 형식을 구분하고 다른 엑셀은 `null`.
  - `mergeSources(worker, realtime)`: 짝 있는 realtime 행은 빠지고, 짝 없는 사용 1행·미사용 1행만 `outside:true`로 남음. `mergeSources(null, realtime)`은 realtime 그대로(`outside` 없음).
- [ ] **Step 2:** `node --test tests/rfid-worker-import.test.mjs` → FAIL(모듈 없음).
- [ ] **Step 3:** 구현. 두 줄 머리글 읽기는 `src/lib/rfid-check.ts` `parseRfid`의 열 찾기(`group+label`)를 따른다.
- [ ] **Step 4:** `node --test tests/rfid-worker-import.test.mjs tests/rfid-import.test.mjs tests/rfid-corrected.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(RFID 확인): 요양요원전송내역 읽기와 실시간전송내용 합치기`.

---

### Task 2: 출처별 저장과 다시 올리기

**Files:**
- Modify: `server/rfid-import.mjs` (`saveTransfers`, `load`), `server/work-task-schema.sql`, `server/postgres/schema.sql`, `server/work-tasks.mjs` (PUT `/api/work/rfid-imports` 본문 그대로)
- Test: `tests/rfid-import.test.mjs`

**Interfaces:**
- Consumes: `normalizeTransfers`, `mergeSources` (Task 1)
- Produces:
  - 표 `work_rfid_sources(month TEXT, version INTEGER, source TEXT CHECK(source IN ('worker','realtime')), file_name TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(month,version,source))` — Postgres는 RLS 켜고 `REVOKE ALL ... FROM PUBLIC, anon, authenticated`.
  - `saveTransfers(month, {version, source?, rows, fileName?}, current)`: `source`가 있으면 그 출처 원본을 새 `version`으로 저장하고, 다른 출처는 그 달 가장 최근 원본을 가져와 `mergeSources`한 결과를 `work_rfid_imports`에 쓴다(합치지 않고 통째로 바꿈, `compareTransfers`·`confirmChanges` 안 씀). `source`가 없으면 지금 동작 그대로(옛 화면 호환).
  - `load()`/`transferMonth()` 결과에 `sources: {worker?: {fileName, updatedAt, count}, realtime?: {...}}`.
- Note: 출처 원본을 다시 합치면 그 달 수급자별 다시 올리기(`replaceRecipientTransfers`) 결과는 덮인다. 결과에 `replacedRecipientsDropped: number`를 넣어 화면이 알린다.

- [ ] **Step 1: 실패하는 테스트** (`tests/rfid-import.test.mjs`에 추가, 기존 SQLite 준비 함수 사용):
  - `worker 올림 → realtime 올림`: payload = worker 행 + realtime 짝 없는 행(`outside:true`), `sources.worker`·`sources.realtime` 둘 다 있음.
  - `realtime만 다시 올림`: worker는 지난번 원본으로 다시 합쳐짐.
  - `worker만 다시 올림(종료 채움)`: 그 행의 `end`가 새 값, 계획 외 전송 행 유지.
  - `source 없는 옛 요청`: 기존 테스트 그대로 통과.
  - 버전 충돌은 409.
- [ ] **Step 2:** `node --test tests/rfid-import.test.mjs` → FAIL.
- [ ] **Step 3:** 구현. SQLite 스키마는 `work-task-schema.sql`에 같은 표(RLS 줄 제외).
- [ ] **Step 4:** `node --test tests/rfid-import.test.mjs tests/rfid-recipient-replace.test.mjs tests/rfid-matching.test.mjs tests/work-rfid.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(RFID 확인): 월 전체 전송자료를 출처별로 저장하고 다시 합친다`.

---

### Task 3: 판정 규칙 (`compareCalendar` claimRules)

**Files:**
- Modify: `shared/calendar-comparison.mjs`, `shared/calendar-comparison.d.mts`, `server/calendar-exceptions.mjs:49`, `src/RfidCompareView.tsx:138`, `src/CalendarComparison.tsx:72`
- Test: `tests/calendar-comparison.test.mjs`

**Interfaces:**
- Produces:
  - `compareCalendar(people, rows, now, through, options?: {claimRules?: boolean})`.
  - `claimRulesFor(month: string): boolean` → `month >= '2026-12'` (같은 파일에서 export, 호출하는 세 곳이 쓴다).
  - 새 플래그 상수 `export const CLAIM_FLAGS = {endMissing:'종료미전송', endBlank:'종료 입력 필요', long:'210분 이상', twice:'1일 2회', outside:'계획 외 전송'}`.
- 규칙(claimRules가 true일 때만):
  - `outside:true` 행은 계획과 짝짓지 않고 `{...base, actual, flags:['계획 외 전송']}` 항목으로 낸다(미사용 행 포함). 지금 `!actual.active`면 건너뛰는 규칙보다 먼저 본다.
  - 짝지은 전송의 `kind==='종료미전송'`이면 `종료미전송` 추가, `end`가 없으면 `종료 입력 필요`도 추가. 이때 `correctedAt`이 있어도 `수정 전송`만으로 닫히지 않는다.
  - 총시간 = `actual.minutes ?? (end-start)/60`; `>= 210`이면 `210분 이상`.
  - 같은 인정번호·날짜·`service`의 사용 중 전송(계획 외 사용 행 포함)이 2건 이상이면 그 전송이 붙은 모든 항목에 `1일 2회`.
  - 결과가 `['정상']`만이던 항목에 새 플래그가 붙으면 `정상`은 뺀다.

- [ ] **Step 1: 실패하는 테스트**: 표의 각 줄(종료미전송 채움/빈칸, 전송수정+210분 겹침 → 두 플래그, 1일 2회 두 방문 모두, 급여 종류 다르면 1일 2회 아님, outside 사용·미사용 → 계획 외 전송이며 계획과 짝 안 됨, 계획만 있고 전송 없음 → `전송기록 없음`), 그리고 `claimRules` 없이 같은 입력 → 지금 결과와 `deepEqual`.
- [ ] **Step 2:** `node --test tests/calendar-comparison.test.mjs` → FAIL.
- [ ] **Step 3:** 구현하고 세 호출부에 `{claimRules: claimRulesFor(month)}`를 넘긴다.
- [ ] **Step 4:** `node --test tests/calendar-comparison.test.mjs tests/rfid-compare-view.test.mjs tests/rfid-corrected.test.mjs tests/claim-prep.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(RFID 확인): 종료미전송·210분 이상·1일 2회·계획 외 전송 판정`.

---

### Task 4: 같은 방문 규칙과 사유 목록 (`reviewCases` claimRules)

**Files:**
- Modify: `shared/calendar-exceptions.mjs`, `shared/calendar-exceptions.d.mts`, `shared/rfid-compare-view.mjs` (`visitResult`)
- Test: `tests/rfid-day-marks.test.mjs`(또는 새 `tests/claim-reasons.test.mjs`)

**Interfaces:**
- Consumes: `CLAIM_FLAGS` (Task 3)
- Produces:
  - `reasons` 배열을 Global Constraints 순서로 바꾸고, `legacyReasons`(예전에만 쓰던 값)를 따로 둬 검사 시 `[...reasons, ...legacyReasons]`를 허용한다.
  - `reasonFlags(item): string[]` — 사유가 필요한 플래그(`needsReview`에 걸리는 것; `수정 전송`·`okFlags`·`pendingFlags` 제외).
  - `reviewCases(report, events, options?: {claimRules?: boolean})`:
    - claimRules일 때 계획이 있는 항목의 기준(anchor)은 `[number, date, plan.start, plan.end, plan.changeId ?? '']`, 계획이 없으면 `[number, date, actual.start.slice(0,16)]`.
    - 상태: 마지막 기록이 `done`이고 `reasonFlags(item)`이 `reasonFlags(last.item)`의 부분집합이면 `예외 처리 완료`(전송 시각·총시간·전송수정일이 바뀌어도). 새 사유 필요 플래그가 생기면 `변경 후 재확인`. 사유 필요 플래그가 없어지면 `재점검 정상`.
    - 짝 없는 기록 중 `item.flags`에 `직접 입력`이 있는 것은 `done`이면 `예외 처리 완료`, 마지막 이벤트 `cancelled:true`면 결과에서 뺀다.
    - claimRules가 없으면 지금 동작 그대로.
  - `visitResult`: 플래그가 `수정 전송`뿐이면 `fixed`(자동 포함). `전송기록 없음` → `{kind:'miss', miss:'tag'}`(지금과 같음). `종료미전송` → `{kind:'miss', miss:'end'}`. `210분 이상`·`1일 2회`·`계획 외 전송` → `kind:'reason'`(새 종류, `dayCells` 심각도는 `edit`과 같게). 결과에 `claim: last?.claim`을 실어 화면이 보여 준다.

- [ ] **Step 1: 실패하는 테스트**: 종료미전송 사유 저장 이벤트 + 같은 방문에 종료 채운 판정 → `예외 처리 완료`; 사유 남긴 뒤 `210분 이상`이 새로 생김 → `변경 후 재확인`; 210분 사유 뒤 200분으로 고침 → `재점검 정상`; 직접 입력 orphan done → 완료, cancelled → 빠짐; `claimRules` 없이 같은 입력 → 지금 상태와 같음; 예전 사유 `'전산 정정'` 이벤트도 읽힘.
- [ ] **Step 2:** 해당 테스트 → FAIL.
- [ ] **Step 3:** 구현. Task 3 호출부들처럼 `reviewCases` 호출부(`server/calendar-exceptions.mjs`, `src/RfidCompareView.tsx`, `server/claim-prep.mjs` 경유 등 `grep -n "reviewCases(" -r src server shared`)에 같은 옵션을 넘긴다.
- [ ] **Step 4:** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(RFID 확인): 사유는 방문에 붙고 다시 올려도 유지된다`.

---

### Task 5: 사유·청구 입력 저장과 급여 근거

**Files:**
- Modify: `server/calendar-exceptions.mjs` (`saveCalendarReview`, 새 `saveDirectEntry`, `hourEvidence`), `server/work-tasks.mjs` (라우트), `server/work-task-stores.mjs`·`server/postgres/api.mjs`에서 스토어 노출이 필요하면 같은 방식으로
- Test: `tests/work-rfid.test.mjs` 또는 `tests/claim-reasons-store.test.mjs`, `tests/payroll-rfid.test.mjs`

**Interfaces:**
- Consumes: `reviewCases`(Task 4), 근로자 명부 `loadServiceWorkers`(`server/recipient-service-months.mjs`)
- Produces:
  - PUT `/api/work/calendar-reviews?month=` 본문에 선택 필드:
    - `claim: {kind:'태그미전송'|'시작미전송', start:'HH:MM', end:'HH:MM', workerId:string}` — 항목 플래그에 `전송기록 없음`이 있을 때만 허용, `start<end`, 요양보호사는 명부에서 이름을 다시 읽어 `{id,name}`로 저장. 없으면 400 `'청구 입력은 미전송 방문에만 남길 수 있습니다.'`.
    - `sameDay: true` — 같은 인정번호·날짜에서 `1일 2회` 플래그가 붙은 열린 항목 모두에 같은 사유 이벤트를 한 트랜잭션으로 남긴다.
    - 이벤트 payload에 `claim` 추가 저장.
  - POST `/api/work/calendar-reviews/direct?month=` `{number, date, claim, reason, note, requestId}` → 짝 없는 이벤트 `{item:{number,name,date,plan:null,actual:null,flags:['직접 입력']}, orphan:true, claim, reason, note, done:true, direct:true}`. 이름은 그 달 수급자 명단에서 인정번호로 찾는다(없으면 404). `requestId`로 중복 저장 방지.
  - POST `/api/work/calendar-reviews/direct/cancel?month=` `{id, previous}` → `{...마지막, cancelled:true}` 이벤트.
  - `hourEvidence`: 마지막 기록에 `claim`이 있으면 사유와 상관없이 `'수기·미전송 확인'` 줄로 남기고 `worker`는 `claim.worker.name`, `minutes`는 claim 시작~종료.
- [ ] **Step 1: 실패하는 테스트**: claim 저장(미전송 아니면 400, 명부 밖 요양보호사 400, 기타 메모 없으면 400), sameDay로 그날 두 방문 닫힘·다른 날 그대로, 직접 입력 저장·중복 requestId·취소, `hourEvidence`에 '병원 동행'+claim 방문이 남음(Review Focus 5).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(RFID 확인): 청구 직접 입력과 1일 2회 한 번에 사유 저장`.

---

### Task 6: 청구 밑작업 자료와 인쇄 두 표

**Files:**
- Modify: `server/claim-prep.mjs` (`claimPrepFrom`), `src/lib/claim-prep-print.ts` (`recipientPage`, 타입), `src/ClaimPrep.tsx` (수정 전송 사유 입력칸 제거, **관리자 RFID 올리기·관리자 사유 입력 제거 → 읽기 전용**, 재료 상태 세 칸에 [RFID 확인] 이동 버튼, 요약 줄 `사유 미기록 · 급여청구 직접 입력 · 사유 기록 · 자동 포함 · 관리자 방문 확인 필요`)
- Test: `tests/claim-prep.test.mjs`, `tests/claim-prep-print.test.mjs`, `tests/claim-prep-ui.mjs`

**Interfaces:**
- Consumes: Task 4의 상태·`claim`, Task 5의 직접 입력 이벤트
- Produces (`ClaimRecipient`에 추가):
  - `claims: {date, kind, start, end, worker, reason, note}[]` — 태그·시작 미전송 기입과 직접 입력, 날짜순.
  - `reasonLog: {date, flags: string[], time: string, reason, note, actor}[]` — 사유 필요 플래그가 있었던 방문(`claims` 제외)과 확인이 필요한 관리자 방문(`flags: ['관리자 방문 · 달력 시간 밖']` 등, 사유는 `manager|` 메모), 날짜순.
  - `autoIncluded: {date, time, correctedAt, note?}[]` — `수정 전송`만 있는 방문, 기존 `corrected|` 메모가 있으면 `note`.
  - `missingReasons: number` — 열린 사유 필요 건 수.
- 인쇄 `recipientPage` 순서: 머리(사유 미기록 N건 배지) → **급여청구 직접 입력** 표(날짜·구분·시작~종료·요양보호사·사유) → **사유 기록** 표(날짜·항목·시간·사유·메모·기록한 사람) → 자동 포함 줄 → 기존 달력. 빈 표는 그리지 않는다.
- `saveClaimNote`의 `corrected|` 키는 claimRules 달에서 400(새로 받지 않음).
- [ ] **Step 1: 실패하는 테스트**: `claimPrepFrom` 결과의 네 필드, 인쇄 HTML에 두 표 머리글과 값, 빈 표 없음, 사유 미기록 배지.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `node --test tests/*.test.mjs` + `WORK_UI_PLAYWRIGHT_MODULE=... WORK_UI_CHROME_PATH=... node tests/claim-prep-ui.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(청구 밑작업): 급여청구 직접 입력과 사유 기록 표를 인쇄한다`.

---

### Task 7: RFID 확인 화면 (Task 0 시안 기준)

**Files:**
- Modify: `src/RfidCompareView.tsx`(재료 줄: 두 파일 받기·`detectTransferFile`·출처별 올린 시각·안내, **세 번째 칸 서비스관리자 RFID**(지금 `src/ClaimPrep.tsx`·`src/lib/manager-rfid-import.ts`의 올리기를 옮김), 일정 없는 날 기입 버튼, 명단 아래 [이 수급자 달력 올리기]·[이 수급자 RFID 올리기] 유지), `src/RfidDayActions.tsx`(항목 칩과 처리 영역), `src/RfidCompareCalendar.tsx`(`조치함`→`사유 기록됨`, `reason` 종류 칩), `src/design/rfid-compare.css`, `src/lib/screen-guides.ts`·`src/UserManual.tsx`·`docs/work-rfid.md`(받는 경로: 롱텀케어 → RFID → 전송내역 → 요양요원 전송내역 → 날짜 1개월 → 구분 전체 → 엑셀, 그리고 실시간전송내용)
- Create: `src/RfidDirectEntryDialog.tsx`
- Test: `tests/rfid-compare-ui.mjs`

**Interfaces:**
- Consumes: Task 1 `parseWorkerTransfers`·`detectTransferFile`, Task 2 PUT 본문 `{version, source, rows, fileName}`·`sources`, Task 4 `visitResult`, Task 5 API.
- 동작:
  - 두 파일을 한 번에 놓으면 형식을 보고 각각 PUT(worker 먼저). 하나만 놓아도 된다. 둘 다 없으면 지금 오류 문구.
  - 요양요원전송내역만 있으면 `실시간전송내용을 함께 올리면 계획 외 전송도 확인합니다.`, 실시간만 있으면 `요양요원전송내역을 올리면 롱텀에서 고친 시간과 전송수정일을 함께 봅니다.`.
  - 미전송 방문: [태그미전송] [시작미전송] → 시작·종료(기본값 = 계획, 같은 날 계획 외 전송이 있으면 그 시각) · 요양보호사(근로자 명부, 기본값 = 계획) · 사유 · 메모 → [저장]. 시작미전송 선택 시 `롱텀 실전송내역에서 시작 시각을 확인해 적어 주세요.`
  - 210분 이상·종료미전송·계획 외 전송: 사유·메모 → [사유 남기기]. 1일 2회: [그날 방문 모두에 사유 남기기](sameDay).
  - 전송수정만: `자동 포함 · MM/DD 수정`, 버튼 없음.
  - 그 밖의 차이: 지금 버튼(롱텀에서 수정함·수기 기록지·사유) 유지.
  - 관리자 방문: 달력 칸에 `관 HH:MM`, 확인 필요면 칩. 그날 패널에 방문 시간·관리자·그날 달력과 결과, 사유(`MANAGER_REASONS`)·메모 → [사유 저장] = `PUT /api/work/claim-prep-notes`(`key: 'manager|'+visit.key`). 관리자 판정은 `GET /api/work/claim-prep?month=` 결과에서 읽는다.
- [ ] **Step 1: 실패하는 UI 단계 추가** (`tests/rfid-compare-ui.mjs`, 가상 자료): 두 파일 PUT이 `source`별로 감, 안내 문구, 미전송 → 태그미전송 저장 본문에 `claim`, 1일 2회 sameDay, 전송수정 자동 포함 문구, 직접 입력 창 저장·취소, 1400·390.
- [ ] **Step 2:** UI 스크립트 실행 → FAIL.
- [ ] **Step 3:** 구현. unslop 스킬로 새 문구를 한 번 다듬는다.
- [ ] **Step 4:** `npm run build` + UI 스크립트(`rfid-compare-ui.mjs`, `rfid-flow-ui.mjs`, `claim-prep-ui.mjs`) + `node --test tests/*.test.mjs` → PASS. Playwright로 1400·390 화면을 찍어 Task 0 시안과 비교(앱 왼쪽 메뉴 220px 포함).
- [ ] **Step 5:** Commit `feat(RFID 확인): 항목별 사유·청구 입력 화면과 두 파일 한 번에 받기`.
