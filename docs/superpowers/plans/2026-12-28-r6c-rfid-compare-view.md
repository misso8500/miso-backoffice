# R6c RFID 대조 화면 재구성 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RFID 확인 메뉴를 "재료 줄 + 왼쪽 명단 + 오른쪽 수급자 한 명의 대조 화면(달력/목록 탭, 그날 조치·기록)"으로 바꾸고, 수급자 한 명의 RFID 파일로 그 사람 전송내역을 교체할 수 있게 한다.

**Architecture:** 대조 계산은 기존 `compareCalendar`(`shared/calendar-comparison.mjs`) + `reviewCases`(`shared/calendar-exceptions.mjs`)를 그대로 쓰고, 결과를 화면용으로 나누는 순수 함수를 `shared/rfid-compare-view.mjs`에 둔다. 새 화면 `src/RfidCompareView.tsx`가 기존 API(`/api/work/rfid-imports`, `/api/work/rfid`, `/api/work/calendar-reviews`)를 읽고, 기존 부품(`ManualRecordDialog`, 예외 저장, `ServiceCalendarImport` 읽기 로직, `RfidBulkCheck`)을 import한다. 서버 변경은 수급자 한 명 교체(Task 3)뿐이다.

**Tech Stack:** React + TS(Vite), Node ESM 서버(SQLite/Postgres 어댑터), `node --test`, Playwright UI 스크립트(`playwright-core`, 없으면 `npm i --no-save playwright-core`).

**Spec:** `docs/superpowers/specs/2026-12-28-r6c-rfid-compare-view-design.md` · 확정 시안: `docs/superpowers/specs/2026-12-28-r6c-rfid-compare-mockup.html` (모양·색·배치의 기준. 브라우저로 열어 볼 것)

## Global Constraints

- 디자인 토큰만 쓴다. 새 CSS는 `src/design/`에 두고 `tests/design-tokens.test.mjs` 한도를 넘지 않는다(px 글자 크기·font-weight 숫자 금지: `var(--text-*)`, `var(--weight-*)`).
- 설명 문단 금지. 화면 글은 숫자·칩·버튼 이름·빈 상태 한 줄. 문구는 마지막 Task에서 unslop 스킬로 다듬는다.
- 판정 규칙(`shared/calendar-comparison.mjs`)과 예외 저장(`server/calendar-exceptions.mjs`) 변경 금지.
- 미전송은 **태그**(`전송기록 없음`), **종료**(`종료미전송`) 두 가지뿐. 시작 누락 칩은 만들지 않는다.
- 테스트 데이터·스크린샷에 실제 이름 금지(가상 이름).
- PC 1400px·휴대폰 390px에서 `document.documentElement.scrollWidth<=innerWidth+2`.
- 옛 화면(`WorkRfid`)은 지우지 않는다. 개발자 메뉴 "RFID 확인(이전)"으로 R10까지 남긴다.

## Review Focus

- 같은 날 방문 두 건(정상 + 미전송): 달력 칸은 가장 심한 결과 색 + "외 1건", 그날 패널에 두 방문 모두 → Task 1 `dayCells` 테스트, Task 5 UI 검사.
- 수급자 교체 파일에 다른 수급자 행이 섞임 / 다른 달 / 빈 파일 → 저장 거부, 다른 수급자 전송내역은 그대로 → Task 3 테스트.
- 교체 중 다른 사람이 월 파일을 새로 올림(버전 충돌) → 409, 입력 유지 → Task 3 테스트.
- 저장 중(busy)·미저장 사유 입력 중 다른 수급자/달로 이동 → 확인창, 취소하면 그대로 → Task 5 UI 검사.
- 달력·전송내역이 하나도 없는 달 → 재료 줄 두 칸이 점선 상태, 오른쪽은 빈 상태 한 줄, 오류 없음 → Task 4 UI 검사.

---

### Task 1: 화면용 분류 순수 함수

**Files:**
- Create: `shared/rfid-compare-view.mjs`, `shared/rfid-compare-view.d.mts`
- Test: `tests/rfid-compare-view.test.mjs`

**Interfaces:**
- Consumes: `ReviewCase` (`shared/calendar-exceptions.mjs`의 `reviewCases` 결과: `{item:{name,number,date,plan,actual,flags,...},history,orphan,status,open}`), `pendingFlags`.
- Produces:
  - `visitResult(entry: ReviewCase) -> {kind:'ok'|'edit'|'miss'|'wait', miss?:'tag'|'end', check?:boolean, resolved:boolean, progress:boolean}`
    - `ok`: flags에 `정상`. `miss/tag`: `전송기록 없음`. `miss/end`: `종료미전송`. `wait`: `pendingFlags` 중 하나. 그 밖(`시간 차이`,`제공자 변경`,`총시간 확인`,`계획 외 제공`)은 `edit`; `수급자 확인`,`연결 확인`,`미사용 기록 있음`,`달력 미등록`은 `edit` + `check:true`. 우선순위: wait > miss/tag > miss/end > edit > ok.
    - `resolved`: status가 `예외 처리 완료` 또는 `재점검 정상`. `progress`: status가 `처리 중` 또는 `변경 후 재확인`.
  - `recipientSummary(cases: ReviewCase[]) -> {planDays:number, ok:number, edit:number, miss:number, open:number}` — `planDays`=plan 있는 서로 다른 date 수, ok/edit/miss=방문 건수(wait 제외, resolved도 원래 분류에 셈), `open`=`entry.open`인 건수.
  - `dayCells(cases: ReviewCase[]) -> Map<date, {tone:'ok'|'edit'|'miss'|'resolved'|'wait', visits:ReviewCase[], extra:number}>` — tone은 미해결 건 중 가장 심한 것(miss > edit > wait > ok), 모든 문제 건이 resolved면 `resolved`. `extra`=visits.length-1.
  - `casesByRecipient(cases) -> Map<number(인정번호), ReviewCase[]>`

- [ ] **Step 1: 실패하는 테스트** — `tests/rfid-compare-view.test.mjs`, 가짜 `ReviewCase`를 만드는 `mk(flags, status='정상', date='2026-12-05', extra={})` 도우미로:
  - `visitResult(mk(['정상'])).kind==='ok'`; `mk(['전송기록 없음'])` → `{kind:'miss',miss:'tag'}`; `mk(['종료미전송'])` → `miss:'end'`; `mk(['시간 차이'])` → `edit`; `mk(['연결 확인'])` → `edit`,`check:true`; `mk(['예정'])` → `wait`; `mk(['종료미전송','시간 차이'])` → `miss/end`.
  - `mk(['시간 차이'],'예외 처리 완료').resolved===true`; `'처리 중'` → `progress:true, resolved:false`.
  - `recipientSummary`: 12/01 정상, 12/01 두 번째 방문 전송기록 없음, 12/03 시간 차이(예외 처리 완료), 12/04 예정(plan 있음) → `{planDays:3, ok:1, edit:1, miss:1, open:1}` (예정은 planDays에만 셈, resolved 12/03은 edit에 세고 open에서 빠짐).
  - `dayCells`: 12/01 → `tone:'miss', extra:1`; 12/03 → `tone:'resolved'`.
- [ ] **Step 2: 실패 확인** — `node --test tests/rfid-compare-view.test.mjs` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** (`.d.mts`에 타입)
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: Commit** — `feat(RFID 대조): 화면용 결과 분류`

### Task 2: 파일 칸 디자인 부품

**Files:**
- Create: `src/design/FileDrop.tsx`, `src/design/file-drop.css`
- Modify: `src/DesignGallery.tsx`(견본 추가)
- Test: `tests/file-drop-ui.mjs`(기존 `tests/*-ui.mjs`처럼 Vite + Playwright로 디자인 갤러리를 연다), `tests/design-tokens.test.mjs` 통과

**Interfaces:**
- Produces: `FileDrop({label, status, done, accept, multiple, disabled, actionLabel, onFiles}: {label:string; status:string; done?:boolean; accept:string; multiple?:boolean; disabled?:boolean; actionLabel?:string; onFiles:(files:File[])=>void})`
  - 칸 전체가 끌어 놓기 영역. `done`이면 초록 바탕(`--state-success-surface`) 실선, 아니면 점선 테두리. 버튼 글자 기본: done이면 "다시 올리기", 아니면 "파일 선택". 숨은 `<input type=file>`은 `aria-label={label}`. 끌어 놓는 중 테두리 `--brand`. `accept`에 맞지 않는 파일은 `onFiles`에 넘기지 않는다.

- [ ] **Step 1: 실패하는 UI 검사** — 갤러리의 FileDrop 견본에서: `getByLabel('급여제공 달력')`에 `setInputFiles`로 .xlsx 두 개 → 견본이 표시하는 "2개 받음"; done 견본의 버튼 이름 "다시 올리기"; 390px에서 가로 넘침 없음; disabled면 버튼 disabled.
- [ ] **Step 2: 실패 확인** — `node tests/file-drop-ui.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `node tests/file-drop-ui.mjs && node --test tests/design-tokens.test.mjs` → PASS
- [ ] **Step 5: Commit** — `feat(디자인): 파일 칸 부품`

### Task 3: 수급자 한 명 전송내역 교체 (서버 + 파일 변환)

**Files:**
- Create: `src/lib/rfid-recipient-replace.ts`
- Modify: `server/rfid-import.mjs`(`replaceRecipientTransfers` 추가), `server/work-tasks.mjs:427-434`(라우트), SQLite 스키마(기존 rfid 테이블을 만드는 SQL 파일)와 `server/postgres/schema.sql`(새 테이블 + RLS·anon/authenticated 차단, 기존 테이블과 같은 방식), `docs/work-rfid.md`
- Test: `tests/rfid-import.test.mjs`, `tests/rfid-recipient-replace.test.mjs`

**Interfaces:**
- Produces:
  - 클라이언트 `entriesToTransfers(entries: Entry[], month: string, number: string) -> Transfer[]` (`Entry`는 `src/lib/rfid-check.ts`의 `parseRfid` 결과). 변환: `start`/`end` 초 → `'YYYY-MM-DD HH:MM:SS'`(UTC 표기 그대로, `rfid-check.ts`의 `day`/`time`과 같은 기준), `end:null` 허용, `service:'방문요양'`, `minutes`: 둘 다 있으면 분 차이 아니면 `null`, `active:true`, `kind`·`worker`·`name`·`number`는 그대로. 파일에 다른 인정번호가 있거나 행의 달이 `month`와 다르면 `Error('…')`(한 줄 메시지: "다른 수급자 행이 있습니다." / "M월 자료가 아닙니다.").
  - 서버 `replaceRecipientTransfers(month, {number, rows, version, fileName}, current) -> {version, updatedAt, rows, replaced:{number, before:number, after:number}}`
    - `normalizeTransfers(rows, month)` 후 모든 행 `number===body.number` 아니면 400. `rows` 빈 배열 허용(그 수급자 전송 0건으로 교체).
    - `latest=load(q,month)`; `body.version!==latest.version` → 409 "등록 내역이 변경됐습니다. 새로고침 후 다시 확인해 주세요."
    - 새 payload = latest.rows 중 `number!==body.number` + 새 rows, start 순 정렬. 새 버전 INSERT(기존 `saveTransfers`와 같은 방식, `source_hash`는 새 payload 해시), 이어서 `matchMonth`.
    - 새 테이블 `work_rfid_recipient_replacements(month TEXT, version INTEGER, recipient_number TEXT, file_name TEXT, before_count INTEGER, after_count INTEGER, updated_by TEXT, updated_at TEXT, PRIMARY KEY(month,version))`에 한 줄.
  - API `PUT /api/work/rfid-imports/recipient?month=YYYY-MM` body `{number, rows, version, fileName}` → 위 반환값. 본문 한도 `readWorkBody(request, 500_000)`.
  - `transferMonth` 반환에 `replacements: {version, number, fileName, before, after, updatedBy, updatedAt}[]`(그 달 것, 최신순) 추가.

- [ ] **Step 1: 실패하는 테스트**
  - `tests/rfid-recipient-replace.test.mjs`(순수 변환): 가짜 `Entry` 두 개(같은 번호, 12월, 하나는 `end:null`) → 행 두 개, 두 번째 `end===null`, `minutes===null`; 다른 번호 섞임 → throw "다른 수급자 행이 있습니다."; 11월 행 → throw "11월 자료가 아닙니다."
  - `tests/rfid-import.test.mjs`에 `test('replace one recipient keeps others', …)`: 월 파일(L0000000001 두 건, L0000000002 한 건) 저장 → `replaceRecipientTransfers` L0000000001 한 건으로 → 결과 rows 2건(L…2 그대로), version+1, `replaced.before===2, after===1`, `transferMonth().replacements[0].fileName==='가상.xlsx'`.
  - 같은 파일에 `test('replace rejects other numbers, stale version')`: rows에 L…2 섞임 → 400; version 낡음 → 409, 저장된 rows 변화 없음.
- [ ] **Step 2: 실패 확인** — `node --test tests/rfid-import.test.mjs tests/rfid-recipient-replace.test.mjs` → FAIL
- [ ] **Step 3: 구현** — 변환은 `src/lib/rfid-recipient-replace.ts`, 서버는 위 시그니처. Postgres·SQLite 둘 다 새 테이블.
- [ ] **Step 4: 통과 확인** — 같은 명령 + `node --test tests/work-rfid.test.mjs` → PASS
- [ ] **Step 5: 문서** — `docs/work-rfid.md`에 "수급자 한 명 RFID 교체" 절(받는 경로: 롱텀 → RFID → 전송내역 → 수급자 이름 검색 → 급여계약통보비교 → 엑셀, 교체 범위, 이력).
- [ ] **Step 6: Commit** — `feat(RFID): 수급자 한 명 전송내역 교체`

### Task 4: 새 화면 뼈대 — 재료 줄, 명단, 숫자 줄, 달력·목록 탭

**Files:**
- Create: `src/RfidCompareView.tsx`(화면, 데이터 읽기), `src/RfidCompareCalendar.tsx`, `src/RfidCompareList.tsx`, `src/design/rfid-compare.css`
- Modify: `src/lib/navigation.ts`(ViewId `rfidLegacy` 추가: 제목 "RFID 확인(이전)", `dev` 그룹 views에 추가), `src/App.tsx`(`rfid` → `RfidCompareView`, `rfidLegacy` → 기존 `WorkRfid`; 기존 rfid busy 확인 로직은 두 화면 모두에 적용), `src/ServiceCalendarImport.tsx`(파일 읽기·미리보기·저장 로직을 `useCalendarImport(month, rows, version)` 같은 훅으로 꺼내 export — 서비스 관리 화면 동작은 그대로)
- Test: `tests/rfid-compare-ui.mjs`(새, 기존 `tests/work-rfid-ui.mjs`의 임시 API·가짜 데이터 준비 방식을 따른다), 기존 `tests/work-rfid-ui.mjs`·`tests/rfid-flow-ui.mjs`는 `rfidLegacy` 화면을 열도록 진입 경로만 고친다

**Interfaces:**
- Consumes: Task 1 전부, Task 2 `FileDrop`, `compareCalendar`, `reviewCases`, `RfidRecipient`(GET `/api/work/rfid`의 rows), GET `/api/work/rfid-imports?month`, GET `/api/work/calendar-reviews?month`(CalendarComparison과 같은 입력).
- Produces:
  - `RfidCompareView({onBusy, navigate, userId}: 기존 WorkRfid와 같은 props)`
  - 내부 상태: `month`, `selectedNumber`, `tab:'calendar'|'list'`(기본 calendar), `filter:'all'|'ok'|'edit'|'miss'`, `openDate:string|''`
  - `RfidCompareCalendar({month, cells, selected, onSelect, filter})`, `RfidCompareList({cases, openKey, onToggle, filter, renderActions})` — `renderActions(entry)`는 Task 5가 채운다(이 Task에선 빈 자리).

- [ ] **Step 1: 실패하는 UI 검사** `tests/rfid-compare-ui.mjs` (가상 수급자 3명: 문제 2건인 "가상하나", 문제 없는 "가상둘", 달력 없는 "가상셋"; 월 전송내역 등록):
  - 재료 줄: "월 전체 전송내역" 칸이 done(초록), "급여제공 달력" 칸에 "3명 중 2명 등록".
  - 명단 순서 첫 줄 "가상하나"와 숫자 `2`, "가상둘" ✓, "가상셋" "달력 없음". 처음 선택은 가상하나.
  - 숫자 줄 텍스트: `계획`·`정상 전송`·`일정 수정`·`미전송` 네 칸, 값이 테스트 데이터와 같음. `미전송` 누르면 달력에 미전송 날만 색이 남고 다시 누르면 해제.
  - 기본 탭 "달력" 선택됨, 월요일 시작 머리(`월`~`일`), 미전송 칸에 `종료 누락` 또는 `태그 누락` 칩. "목록" 탭으로 바꾸면 표 머리 `날짜/계획/전송/비교/결과`.
  - "가상셋" 누르면 빈 상태 한 줄 "이 수급자의 12월 달력이 없습니다."
  - 전송내역·달력 없는 달로 이동: 두 칸 모두 점선, 오류 없음(Review Focus).
  - 개발자 메뉴 "RFID 확인(이전)"이 옛 화면을 연다.
  - 1400px·390px 가로 넘침 없음, 스크린샷 `/private/tmp/miso-rfid-compare-<폭>.png`.
- [ ] **Step 2: 실패 확인** — `node tests/rfid-compare-ui.mjs` → FAIL
- [ ] **Step 3: 구현** — 배치·색은 시안 그대로(명단 220px, 숫자 줄 4칸 상태 배경, 달력 칸 최소 86px, 휴대폰 폭에서 명단 가로 스크롤·칸은 날짜+칩만). 자료 기준 시각(`through`)은 숫자 줄 오른쪽 [기준 시각] 버튼 → 팝오버(기존 `rfid-coverage` PUT 그대로). 화면 맨 아래 `<details>` "날짜 묶음 점검"에 기존 `RfidCheck`+`RfidBulkCheck`를 옛 화면과 같은 props로 둔다.
- [ ] **Step 4: 통과 확인** — `node tests/rfid-compare-ui.mjs && node tests/work-rfid-ui.mjs && node tests/rfid-flow-ui.mjs && npm run build` → 모두 PASS
- [ ] **Step 5: Commit** — `feat(RFID 대조): 명단·숫자 줄·달력/목록 화면`

### Task 5: 그날 패널, 조치 세 가지, 개인별 올리기

**Files:**
- Create: `src/RfidDayActions.tsx`
- Modify: `src/RfidCompareView.tsx`, `src/RfidCompareCalendar.tsx`(그날 패널), `src/RfidCompareList.tsx`(펼침)
- Test: `tests/rfid-compare-ui.mjs`

**Interfaces:**
- Consumes: Task 1 `visitResult`, Task 3 `entriesToTransfers`·PUT `/api/work/rfid-imports/recipient`, `ManualRecordDialog`, PUT `/api/work/calendar-reviews?month`(CalendarComparison의 `record(entry, decision)`과 같은 본문), `reasons`, `parseRfid`(`src/lib/rfid-check.ts`), Task 4 달력 훅.
- Produces: `RfidDayActions({entry, disabled, onManual, onSave}: {entry:ReviewCase; disabled:boolean; onManual:(entry)=>void; onSave:(d:{reason:string;note:string;done:boolean})=>Promise<void>})`
  - 버튼: **수기 기록지**(→ `onManual`), **롱텀에서 수정함**(→ `onSave({reason:'전산 정정', note:'', done:true})`), 사유 `<select>`(`reasons`) + 메모 + **사유 남기기**(`done:true`) + 보조 **처리 중으로 저장**(`done:false`). `기타`는 메모 없으면 사유 남기기 disabled. 정상 건이면 버튼 대신 "계획대로 전송됐습니다."
  - 아래 기록 목록: `entry.history` 각 줄 "MM/DD 작성자 · 사유 · 메모".
  - 칩: resolved → 회색 "조치함", progress → 원래 색 + " · 처리 중".

- [ ] **Step 1: 실패하는 UI 검사 추가**
  - 달력 미전송 칸 클릭 → 그날 패널 제목 "12월 N일", 계획·전송·요원 줄, 세 조치 버튼.
  - 사유 `일정 변경` + 메모 "가상 메모" → 사유 남기기 → 칸 칩 "조치함", 명단 숫자 2→1, 패널 기록에 "일정 변경 · 가상 메모".
  - 롱텀에서 수정함 → 다른 날 칸 "조치함", 기록 사유 "전산 정정".
  - 처리 중으로 저장 → 칩에 "처리 중", 명단 숫자 변화 없음.
  - 수기 기록지 → `ManualRecordDialog` 열림(닫기 가능).
  - 같은 날 두 방문 칸: "외 1건", 패널에 방문 두 개(Review Focus).
  - 목록 탭에서 문제 줄 클릭 → 같은 조치 영역이 아래로 펼쳐짐.
  - 메모 입력 중 다른 수급자 클릭 → 확인창, 취소하면 그대로(Review Focus).
  - "이 수급자 달력 올리기" → 견본 달력 파일 → "가상셋"의 달력 없음이 사라짐.
  - "이 수급자 RFID 올리기" → 가상하나 급여계약통보비교 견본(테스트에서 exceljs로 생성) → 숫자 줄 값이 파일 기준으로 바뀜, 다른 수급자 숫자 그대로. 다른 수급자 파일 → 한 줄 오류, 저장 안 됨.
- [ ] **Step 2: 실패 확인** — `node tests/rfid-compare-ui.mjs` → 새 검사 FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `node tests/rfid-compare-ui.mjs && npm run build` → PASS
- [ ] **Step 5: Commit** — `feat(RFID 대조): 그날 조치·기록과 개인별 올리기`

### Task 6: 문구 정리와 문서

**Files:**
- Modify: 새 화면 파일들의 화면 문구, `src/lib/screen-guides.ts`(rfid 안내 단계가 새 배치와 맞도록), `docs/work-rfid.md`, `docs/month-close.md`(RFID 단계 설명)
- Test: 전체

- [ ] **Step 1: unslop 스킬로 새 화면 문구 점검** — 남는 글이 숫자·칩·버튼·빈 상태 한 줄인지, 두 줄 넘는 안내가 없는지. 바꾼 문구는 UI 검사의 기대 문자열도 같이 고친다.
- [ ] **Step 2: 문서** — `docs/work-rfid.md` 첫 절을 새 화면 설명(재료 줄, 명단, 숫자 줄, 탭, 조치 세 가지, 개인별 올리기, 옛 화면 위치)으로.
- [ ] **Step 3: 전체 확인** — `node --test tests/*.test.mjs && node tests/rfid-compare-ui.mjs && node tests/file-drop-ui.mjs && node tests/work-rfid-ui.mjs && npm run build` → 모두 PASS
- [ ] **Step 4: Commit** — `docs(RFID 대조): 문구 정리와 문서`
