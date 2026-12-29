# R8b-2 신규 수급자 단계 추적·보류 고객 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 잠재고객 카드에 ①~⑦ 단계와 판정 후 할 일 체크리스트(했음/철함/파일), 대기 n일째, 보류 고객 흐름을 붙이고 오늘 탭 "해야 할 것"에 빠진 칸을 올린다.

**Architecture:** 단계·할 일 정의와 진행 계산은 순수 함수 하나(`shared/new-recipient-steps.mjs`)에 모은다. 서버는 payload에 `checklist`·`hold`만 저장하고, 자동 근거(팩스 기록·드라이브 연결·연결 수급자의 등급/계획서/달력/담당)는 읽을 때 모아 계산 함수에 넘긴다. 화면은 기존 `ProspectManagement` 상세에 체크리스트 패널을 더한다.

**Tech Stack:** React+TS(Vite), Node ESM `.mjs`, `node:test`, SQLite + PostgreSQL 어댑터, Playwright UI 스크립트(`tests/*-ui.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-29-r8b2-new-recipient-stages-design.md`

## Global Constraints
- 공단·포털 데이터를 다시 입력받지 않는다. 포털 일은 "했음" 체크만.
- 자동 근거는 저장하지 않고 읽을 때 계산. 자동 ✓ 칸은 "자동" 표시·잠금.
- 철함·파일 칸은 "했음"(또는 자동 ✓) 뒤에만 빠짐으로 센다. 해당 없음(`na`)은 빠짐에서 제외.
- 주민번호 등 R8b-1 비밀값 처리 경로는 건드리지 않는다. 테스트는 가상 값만.
- SQLite·PostgreSQL 어댑터 양쪽 테스트(`for(const mode of ['sqlite','postgres-adapter'])` 관례).
- 화면 작업은 시안 먼저, 구현 후 스크린샷을 시안과 비교.
- 위임장·목차 인쇄는 범위 밖(R8b-3).

## Review Focus
1. 해당 없음을 켠 할 일 → 단계가 막히지 않고 "남은 n"에서 빠짐. (Task 1 테스트)
2. 기존 7단계 데이터를 열고 아무것도 안 바꾼 채 저장 → 단계가 변환표대로 유지되고 `deferred` 사유가 보류 메모로 보존. (Task 2 테스트)
3. 재신청 → ②~⑦ 체크·na·파일 연결이 비워지고 이전 상태가 이력에 남음; 같은 요청 두 번은 한 번만 적용(requestId). (Task 2 테스트)
4. 연결 수급자가 삭제됐거나 없는 고객 → 자동 근거 없음으로 손 체크만, 오류 없음. (Task 2 테스트)
5. 대기 시작일이 하나도 없음 → "대기 중", 일수 `null`; 미래 실사일 → 음수 일수 대신 `null`. (Task 1 테스트)

---

### Task 0: 할 일 표 확인과 화면 시안 (코드 없음)

- [x] **Step 1:** (완료: 표대로) 설계의 "단계와 할 일" 표를 사용자에게 보여 고칠 곳을 받는다. 받은 결과로 설계 문서 표를 고치고 커밋한다.
- [x] **Step 2:** (완료: v2 확정) 클릭 가능한 HTML 시안(목록 단계 탭 + 상세 체크리스트 + 보류 대화상자)을 `tmp/mockups/r8b2.html`(git 밖)에 만들어 사용자 확인을 받는다. 확인된 시안 스크린샷을 `docs/superpowers/specs/assets/r8b2-mockup.png`로 커밋.

### Task 1: 단계·할 일 정의와 진행 계산

**Files:**
- Create: `shared/new-recipient-steps.mjs`, `shared/new-recipient-steps.d.mts`
- Test: `tests/new-recipient-steps.test.mjs`

**Interfaces — Produces:**
- `newRecipientSteps: {id:StepId,label:string,wait?:boolean}[]` — 순서: `call`①, `application`②, `survey`③, `gradeWait`⏳, `grade`④, `contract`⑤, `tagWait`⏳, `bundle`⑥, `firstVisit`⑦.
- `newRecipientTasks: {id:string,step:StepId,label:string,filed:boolean,file:DocumentKind|null,auto?:AutoKey,date?:boolean}[]` — Task 0에서 확정한 표 그대로. `file`은 `prospectDocumentKinds` 키.
- `type Checklist = Record<taskId,{doneAt?:string,filedAt?:string,na?:boolean,date?:string}>`
- `type Evidence = {faxedAt?:string, files:Partial<Record<DocumentKind,true>>, recipient?:{grade:boolean,plan:boolean,calendar:boolean,assignee:boolean}, hasAgent:boolean, legacyWaitingAt?:string}`
- `newRecipientProgress(checklist:Checklist, evidence:Evidence, today:string) → {step:StepId, waitStart:string|null, waitDays:number|null, missing:{taskId:string,field:'done'|'filed'|'file'}[], cells:Record<taskId,{done:'manual'|'auto'|null,filed:boolean|null,file:boolean|null,na:boolean}>, complete:boolean}`
- `legacyStageToState(stage:string, stageReason:string) → {checklist:Checklist, hold?:Hold, closed?:'lost'|'converted'}`
- `type Hold={reason:'ungraded'|'dropped'|'consultOnly',note:string,recontactDate:string,result:string}`; `holdReasons` 라벨 맵; `reapplyMessage(reason, name) → string`

- [ ] **Step 1: 실패하는 테스트 작성** — 테스트 이름과 단언:
  - `빈 체크리스트는 ① 첫 전화에서 시작한다`: `step==='call'`.
  - `단계 안 모든 칸이 끝나야 다음으로 간다`: ②의 팩스 했음만 체크(철함·파일 없음) → `step==='application'`, `missing`에 `{field:'filed'}`·`{field:'file'}` 포함.
  - `해당 없음은 빠짐에서 빠지고 진행을 막지 않는다`: ⑤ 모든 할 일 끝 + 동의서 `na:true` → `step==='tagWait'`.
  - `대리인이 없으면 대리인 신분증은 자동 해당 없음`: `hasAgent:false` → 해당 cell `na:true`.
  - `자동 근거는 했음을 auto로 채운다`: `faxedAt` 있음 → 팩스 할 일 `done==='auto'`; `files.application` → `file===true`.
  - `판정 대기 일수는 실사일부터 센다`: 실사일 `2026-12-01`, today `2026-12-13` → `waitDays===12`.
  - `실사일이 없으면 ③ 완료일, 그다음 legacyWaitingAt`: 각 경우 `waitStart` 단언.
  - `시작일이 없거나 미래면 일수는 null`.
  - `태그 대기는 태그 신청 체크한 날부터`.
  - `⑦까지 끝나면 complete`.
  - `기존 7단계 변환표`: 7개 stage 각각 `legacyStageToState` 결과 단언(`deferred`→`hold.reason==='consultOnly'`, `note===stageReason`; `lost`→`closed==='lost'`; `contracted`→`closed==='converted'`; `waiting`→①~③ 체크 끝).
  - `재신청 문구에 이름이 들어간다`.
- [ ] **Step 2:** `node --test tests/new-recipient-steps.test.mjs` → FAIL(모듈 없음).
- [ ] **Step 3:** 구현. 현재 단계 = 빠짐·미완료가 있는 첫 비대기 단계; 그 앞 단계가 모두 끝났고 다음 단계에 아무 체크도 없으면 사이의 대기 단계. 대기 시작일 규칙은 설계 "설계 점검 후 정한 것" 그대로.
- [ ] **Step 4:** 같은 명령 → PASS.
- [ ] **Step 5:** 커밋 `feat(신규 카드): 단계·할 일 정의와 진행 계산`.

### Task 2: 서버 저장 — 체크·보류·재신청·전환, 자동 근거

**Files:**
- Modify: `server/prospects.mjs` (normalize, detail, prospects 목록, 새 메서드), `shared/prospect-details.mjs` (`prospectDocumentKinds`에 Task 0 표의 파일 칸 종류 추가), 라우터(`server/api*.mjs`에서 기존 prospect 라우트 옆)
- Test: `tests/prospect-stages.test.mjs` (설정은 `tests/prospect-recipients.test.mjs`의 `setup` 복사, `recipient_plans`·`recipient_service_calendars`·`employment_contract_recipient_assignments` 테이블을 schema.sql에서 같은 방식으로 추출)

**Interfaces:**
- Consumes: Task 1 전부.
- Produces (store 메서드, 모두 `{prospect,events}` 반환, `version`·`requestId` 검사는 기존 `saveProspect` 관례):
  - `setProspectTask(id, {taskId, field:'done'|'filed'|'na'|'date', value:boolean|string, version, requestId}, current)` — 자동 ✓ 칸의 `done`을 바꾸면 409. 이벤트 kind `task_changed`, payload `{taskId,field,value}`.
  - `holdProspect(id, {reason, note, recontactDate, version, requestId}, current)` — 이벤트 `held`.
  - `resolveHold(id, {result, action:'reapply'|'close', version, requestId}, current)` — `reapply`: ②~⑦ 체크·na 비움, `documents`에서 ②~⑦ 파일 종류 연결 제거, 이벤트 `reapplied` payload `{before:{checklist,documents}}`. `close`: `stage='lost'`.
  - `convertProspect(id, {version, requestId}, current)` — `complete`가 아니거나 `linkedRecipientId` 없으면 400. 성공 시 `stage='contracted'`.
  - 목록·상세 응답의 각 prospect에 `progress`(Task 1 반환값)를 붙인다. 자동 근거는 목록 전체의 `linkedRecipientId`를 모아 테이블별 한 번씩 조회.
- payload: `checklist`, `hold`. 기존 `stage`는 `intake|deferred|lost|contracted` 외 값이면 읽을 때 `legacyStageToState`로 변환해 `checklist`를 채운다(저장 시 새 형태로 기록). `stage`는 이제 열림(`intake`)/보류(`deferred`)/종결(`lost`)/전환(`contracted`)만 쓴다.

- [ ] **Step 1: 실패하는 테스트** (두 mode 모두):
  - `할 일 체크는 버전을 올리고 이력에 남는다`.
  - `같은 requestId는 한 번만 적용된다`.
  - `자동 ✓인 했음은 손으로 끌 수 없다` → 409.
  - `기존 waiting 고객은 판정 대기로 보이고 아무것도 바꾸지 않은 저장 뒤에도 그대로다`.
  - `기존 deferred 사유는 보류 메모로 보존된다`.
  - `재신청은 ②~⑦ 체크와 파일 연결을 비우고 이전 상태를 이력에 남긴다`.
  - `연결 수급자가 없거나 삭제되면 자동 근거 없이 손 체크로 동작한다`.
  - `연결 수급자의 계획서·달력이 있으면 해당 할 일이 auto`.
  - `⑦ 전에 전환하면 400, 끝나면 contracted`.
  - `목록 응답에도 progress가 붙고 주민번호는 여전히 비어 있다`.
- [ ] **Step 2:** `node --test tests/prospect-stages.test.mjs` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `node --test tests/prospect*.test.mjs` → 기존 포함 PASS.
- [ ] **Step 5:** 커밋 `feat(신규 카드): 체크·보류·재신청 저장과 자동 근거`.

### Task 3: 오늘 탭 "해야 할 것"

**Files:**
- Modify: `server/work-today.mjs` (`createTodayStore` todo 조립부, `basicsMissing` 옆에 `prospectTodos(q, date)` 추가)
- Test: 기존 오늘 탭 테스트 파일(`grep -l createTodayStore tests/`)에 추가

**Interfaces:** Consumes Task 2의 진행 계산 경로(같은 근거 조회 함수를 `server/prospects.mjs`에서 export: `loadProspectProgress(q, rows, today)`).
- todo 항목: `{kind:'prospect', id:'prospect:'+id, title:`${name} ${stepLabel} · 남은 ${missing.length}`, due:null, tone:'warn', mine:false, target:'prospects', ref:id}`; 보류는 `recontactDate<=date`일 때만 `{title:`${name} 재신청 안내`, due:recontactDate, tone: date>recontactDate?'late':'warn'}`.

- [ ] **Step 1: 실패하는 테스트**: `열린 고객은 한 줄로 남은 개수와 함께 오른다`, `대기 단계 고객은 오르지 않는다`, `보류 고객은 다시 연락할 날부터 오른다`, `보관·종결·전환 고객은 오르지 않는다`.
- [ ] **Step 2:** 실행 → FAIL. **Step 3:** 구현. **Step 4:** PASS.
- [ ] **Step 5:** 커밋 `feat(오늘): 신규 고객 빠진 칸과 재신청 안내`.

### Task 4: 화면 — 단계 탭, 체크리스트, 보류

**Files:**
- Create: `src/ProspectCard.tsx` (계약자 카드), `src/ProspectSteps.tsx` (서류철 탭 + 파일 카드 + 할 일 줄), `src/ProspectHold.tsx` (보류 대화상자·보류 패널)
- 기준 시안: `docs/superpowers/specs/assets/r8b2-mockup.html` — 모양·문구·배치를 이 시안에 맞춘다(설계 "화면" 절)
- Modify: `src/ProspectManagement.tsx` (단계 탭을 `newRecipientSteps`+보류+닫힘으로, 목록 줄 요약, 상세에 패널 끼우기, 오늘 탭에서 `ref`로 열기), `src/ProspectManagement.css`, `src/lib/screen-guides.ts`(안내 3줄)
- Test: `tests/prospects-ui.mjs` 확장

**Interfaces:** Consumes Task 2 응답의 `progress`와 store 메서드 API 경로.
- 상세는 카드 + 서류철 탭(설계 "화면" 절). 전환 버튼 문구는 [수급자 카드 발급].
- 줄 요약: 대기면 `판정 대기 12일째`/`대기 중`, 아니면 `⑤ 계약 준비 · 남은 3`.
- 셀: 했음 체크(auto면 "자동" 잠금), 철함 체크, 파일 칸은 기존 `ProspectDocuments`의 종류 선택으로 이동, [해당 없음] 토글, `date` 할 일은 날짜 입력.
- 문구 복사 버튼: `navigator.clipboard.writeText(reapplyMessage(...))`.

- [ ] **Step 1:** UI 스크립트에 시나리오 추가: 체크 → 남은 수 감소, 해당 없음 → 단계 넘어감, 보류 → 보류 탭 이동, 재신청 → ② 탭, 모바일 폭(390px) 레이아웃.
- [ ] **Step 2:** 실행 → FAIL. **Step 3:** 구현. **Step 4:** PASS, `npm run build` 통과.
- [ ] **Step 5:** PC·모바일 스크린샷을 Task 0 시안과 나란히 비교, 차이를 고친다.
- [ ] **Step 6:** 커밋 `feat(신규 카드): 단계 탭·체크리스트·보류 화면`.

### Task 5: 마무리 검증
- [ ] `npm run build` 와 `node --test tests/*.test.mjs` 전체 PASS.
- [ ] 설계 문서 상태를 "구현됨"으로, 메모리 갱신.
- [ ] 브랜치 전체 검토(superpowers:requesting-code-review) 후 PR(main 대상).
