# R6 이번 달 마감 8~9단계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이미 있는 본인부담금 관리(롱텀 종합현황 엑셀 → 수납대장 · 이용명세서 · 영수증, 문서별 인쇄)에 세 가지를 붙이고, 청구 직전 인쇄물을 새로 만든다.

1. 공통 부품 **인쇄 묶음**(PrintBundle): 표지 · 목차 · 정한 순서로 한 번에 인쇄한다.
2. 8단계 **묶음 출력**: 표지·목차 → 수급자별 이용명세서 → 영수증(연달아) → 끝에 수납대장.
3. 8단계 **이월 변동** 한 줄: 이번 달 롱텀 표와 지난달 표를 수급자별로 비교해, 바뀐 사람을 "이월 변동 n명"으로 보여준다.
4. 9단계 **청구 밑작업** 화면: 수급자별 달력 한 장에 이상 건을 강조하고 사유를 붙인 인쇄 묶음을 만든다.

**Architecture:** 인쇄 묶음은 HTML 문자열을 만드는 순수 함수와, 기존 `printSheet`로 숨은 프레임에서 인쇄하는 얇은 부품으로 나눈다. 8단계 서식 HTML은 지금처럼 본인부담금 iframe(검토한 서식)이 만들고, React 쪽이 그 HTML을 받아 묶음으로 조립한다. 9단계 자료는 서버에서 기존 `comparison()`과 `reviewCases()`로 수급자별로 묶어 내려준다. 새 테이블은 없다.

**Tech Stack:** React + TypeScript(Vite), Node 서버(`server/*.mjs`), SQLite/Postgres, `node --test`, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§7.1 인쇄 묶음, §7.5 8·9단계, §12-2 본인부담금 정정)

## Global Constraints

- **기존 동작을 바꾸지 않는다.** 본인부담금 가져오기, 수납 저장, 버전 검사, 문서별 인쇄, 직인 24×24mm, "수납완료일 때만 영수증에 수납일"은 그대로 둔다.
- 금액은 롱텀 표 값만 쓴다. 우리 서비스는 본인부담금을 계산하지 않는다(§12-2).
- 포털에 넣는 내용을 다시 입력하게 하지 않는다. 새 입력 칸을 만들지 않는다.
- 막지 않고 표시한다. 미해결 이상 건이 남아도, 미연결 행이 있어도 인쇄할 수 있다. 대신 경고 줄을 보여준다.
- 디자인 v1을 따른다. TOKEN_ONLY, 상태 칩 의미 고정(빨강 늦음·오류, 노랑 확인 필요, 초록 완료), 색과 함께 ●○✓ 기호를 붙인다, 설명 문단을 쓰지 않는다. 테스트 픽스처는 `tokens.css`를 import한다. 인쇄물은 흑백으로 찍혀도 기호로 읽혀야 한다.
- 개인정보
  - 주민번호는 화면, 응답, 인쇄물, 로그에 내보내지 않는다. 장기요양인정번호는 `visibleCareNumber`를 거친 값만 쓴다.
  - 테스트에는 가상 이름만 쓴다. `tmp/`, `data/`, 운영 DB는 건드리지 않는다.
- 새 SQL은 SQLite와 Postgres 양쪽에서 돌아가야 한다. 새 라우트는 `tests/postgres-smoke.mjs`에 단계를 추가한다.
- 화면 문구는 넣기 전에 `unslop:unslop`으로 다듬는다.
- PR은 `main`을 대상으로 한다. 브랜치는 `feature/r6-copay-claim-prep`.
- 디스크 여유가 적다. 스크린샷, 워크트리, 임시 PG는 쓰고 나서 바로 지운다.

## Rulings

- **A. 인쇄 묶음 부품(§7.1)**
  - 순수 함수 `src/lib/print-bundle.ts`
    - `type BundleSection = { id: string; title: string; html: string; note?: string }`
    - `bundleMarkup(input: { title: string; month: string; createdAt: string; sections: BundleSection[]; excluded?: string[]; warnings?: string[] }): string`
    - 표지 한 장: 제목, "YYYY년 M월", 만든 날, 목차(순번 · 제목 · `note`), 경고 줄, "제외: …" 목록. 그다음 섹션을 순서대로 놓고, 섹션마다 앞에서 쪽을 나눈다(`break-before: page`).
    - 제목과 note는 escape한다. `html`은 이미 만든 서식이므로 그대로 넣는다.
  - 부품 `src/design/PrintBundle.tsx`: `PrintBundleButton({ label, disabled, build }: { label: string; disabled?: boolean; build(): Promise<{ title: string; css: string; markup: string }> })`. 누르면 `build()` 후 기존 `printSheet(title, css, markup)`를 부른다. 실패하면 버튼 옆에 오류 한 줄을 띄운다.
  - 표지 CSS는 `src/design/print-bundle.css`(토큰만). DesignGallery에 견본을 추가한다.
- **B. 8단계 묶음 출력**
  - 순서(사용자 결정): 표지·목차 → 수급자마다 이용명세서 → 영수증 → 마지막에 수납대장.
  - 서식 HTML은 iframe이 만든다. `copay-runtime.js`가 `window.copayDocuments(): { css: string; rows: { id: number; name: string; statement: string; receipt: string; linked: boolean }[]; ledger: string }`를 내보낸다. 기존 프로토타입의 명세서·영수증·대장 렌더 함수를 재사용하고, 새 서식을 만들지 않는다.
  - React(`CopayManagement` 위)에 [묶음 출력] 버튼(`PrintBundleButton`)을 둔다. 미연결·삭제 행은 빼고 표지의 "제외: 이름(명부 미연결)"에 적는다. 미저장 입력이 있으면 버튼을 끄고 "저장 후 출력"을 보여준다.
  - 목차 note: 명세서 섹션은 "수납완료 n명 / 미수 n명".
- **C. 이월 변동(사용자 결정: 전월 대비 금액 차이)**
  - 순수 함수 `shared/copay-carryover.mjs`(+`.d.mts`): `carryover(previous: CopayRow[], current: CopayRow[]): Change[]`
    - `Change = { key: string; name: string; kind: 'changed'|'new'|'gone'; fields: { field: 'copay'|'grade'|'rate'|'usage'|'extra'; before: number|string|null; after: number|string|null }[] }`
    - 같은 사람 판단은 `copay-store.mjs`의 `identity()`와 같다(`recipientId`가 있으면 id, 없으면 공백 뺀 이름+등급). 이 함수를 `shared/`로 옮겨 둘이 같이 쓴다.
    - 순서: changed(본인부담금 차이 큰 순) → new → gone.
  - 라우트 `GET /api/work/copay/carryover?month=YYYY-MM` → `{ previousMonth: string; hasPrevious: boolean; changes: Change[] }`. 지난달 = 바로 앞 달력 월이다. 금액은 그대로 쓰고, 수납 정보와 주민번호는 담지 않는다.
  - 화면: iframe 위에 한 줄. 지난달 표가 없으면 `MaterialLine missing="지난달 종합현황" enables="이월 변동 비교"`. 변동이 있으면 경고 칩 "○ 이월 변동 n명" + [보기] → 오른쪽 `SidePanel`에 사람별 "본인부담금 120,000 → 98,000 (−22,000)", "신규", "지난달에 있었음". 변동이 0이면 "✓ 이월 변동 없음".
  - 월은 iframe의 `onMonth`(`setServiceMonth`)와 맞춘다.
- **D. 9단계 청구 밑작업(사용자 결정: 수급자별 달력 + 이상 강조)**
  - 서버 `server/claim-prep.mjs`: `claimPrep(month)`를 `createCalendarReviewStore`에 추가한다. 기존 `comparison(q, month, latest)` + `reviewCases(report, readEvents(q, month))`를 쓴다.
  - 라우트 `GET /api/work/claim-prep?month=` → 
    ```
    { month, through, rfidVersion,
      recipients: [{ key, name, careNumber, hasCalendar: boolean,
        days: [{ date, plan: {start,end}|null, actual: {start,end,minutes,worker}|null,
                 mark: 'open'|'reason'|null, flags: string[], reason: string }],
        open: number, reasoned: number }] }
    ```
    - `mark`: 미해결 case는 `'open'`, 처리 이력의 마지막 사유가 있으면 `'reason'`, 그 밖은 `null`. `reason`은 마지막 이력의 사유와 메모다.
    - 정렬: 미해결 있는 수급자 → 사유만 있는 수급자 → 이름순.
    - 달력 없이 전송만 있는 수급자도 넣고 `hasCalendar:false`.
  - 급여계약통보 시작·종료는 지금 서버에 저장되지 않는다(전송파일을 화면에서만 읽음). R6에서는 "계획" 칸에 급여제공 달력 일정을 쓰고, 급여계약통보 저장은 뒤로 미룬 과제로 문서에 적는다.
  - 화면: 마감 그룹 새 view `claimPrep`(제목 "청구 밑작업", 마감 그룹 맨 끝). 
    - 상단 요약: 수급자 n명, ● 미해결 n건(빨강), ○ 사유 있음 n건(노랑).
    - RFID 전송 자료가 없으면 `MaterialLine missing="RFID 전송 자료" enables="청구 밑작업 인쇄" action=RFID 확인으로 이동`.
    - 미해결이 있으면 경고 줄 "미해결 n건 남음 → 청구 전 RFID 확인에서 처리 [RFID 확인]". 인쇄는 막지 않는다.
    - 목록: 수급자 줄마다 칩. 선택 [이상 있는 수급자만](기본 켬).
    - [인쇄 묶음 만들기]: 순수 함수 `src/lib/claim-prep-print.ts`의 `recipientPage(r: ClaimRecipient, month: string): string`로 수급자 한 장씩 만든다. 한 장 = 제목(이름·인정번호·월) + 7열 월 달력(칸마다 계획 시각 / 실제 시각, 미해결 칸은 굵은 테두리 + "●", 사유 칸은 "○") + 아래 이상 건 표(날짜 · 계획 · 실제 · 확인 사항 · 사유). 묶음은 Ruling A로 조립하고 목차 note는 "● n · ○ n".
- **E. 진행표와 오늘 탭**: 본인부담금 서류 자동 완료(`copayDocs`)는 이미 있다. 바꾸지 않는다. 9단계는 진행표 업무가 아니므로 추가하지 않는다.

## Review Focus

1. **지난달 표에 없던 신규 수급자, 이번 달에 빠진 수급자**: 이월 변동에 "신규"/"지난달에 있었음"으로 나와야 하고 금액 차이로 계산되면 안 된다.
2. **동명이인이나 미연결 행**: 이월 비교는 `identity()` 기준이라 같은 이름·다른 등급은 다른 사람이다. 묶음 출력에서 미연결 행은 빠지고 표지에 이름이 적힌다.
3. **달력 없이 전송만 있는 수급자, 전송 없이 달력만 있는 날**: 청구 밑작업 페이지가 만들어지고, 빈 칸은 "—"로 보인다.
4. **월 경계**: 1월의 지난달은 전년 12월이다. 2월·30일·31일 달 모두 달력 칸 수가 맞아야 한다.
5. **응답과 인쇄물에 주민번호가 없다.** 인정번호는 가린 값이다. 수납 정보는 이월 변동 응답에 없다.

---

### Task 1: 인쇄 묶음 부품

**Files:** Create `src/lib/print-bundle.ts`, `src/design/PrintBundle.tsx`, `src/design/print-bundle.css` · Modify `src/DesignGallery.tsx` · Test `tests/print-bundle.test.mjs`

**Interfaces:** Produces `BundleSection`, `bundleMarkup`, `PrintBundleButton` (Ruling A). Consumes `printSheet` from `src/lib/print-sheet.ts`.

- [ ] **Step 1: 실패 테스트** — `bundleMarkup`
  - 섹션 3개 → 표지 목차에 제목 3개가 순서대로, 섹션 div마다 `break-before:page`.
  - 제목 `"<가>"` → `&lt;가&gt;`로 escape.
  - `excluded:['가나다(명부 미연결)']` → 표지에 "제외: 가나다(명부 미연결)".
  - `month:'2026-12'` → "2026년 12월".
- [ ] **Step 2:** `node --test tests/print-bundle.test.mjs` → FAIL
- [ ] **Step 3:** 구현. CSS는 토큰만 쓴다.
- [ ] **Step 4:** 테스트 PASS, `node --test tests/design-tokens.test.mjs` PASS
- [ ] **Step 5:** 커밋 `feat(공통): 인쇄 묶음 부품`

### Task 2: 8단계 묶음 출력

**Files:** Modify `src/copay-runtime.js`, `src/CopayManagement.tsx` · Test `tests/copay-ui.mjs`(단계 추가)

**Interfaces:** Consumes Task 1. Produces `window.copayDocuments()` (Ruling B).

- [ ] **Step 1: 실패 UI 테스트** (기존 copay-ui 흐름에 이어서)
  - 가명 3명(1명 미연결) 가져오기 후 [묶음 출력] → 인쇄 프레임 markup에 표지, "가" 명세서 → "가" 영수증 → "나" 명세서 → … → 수납대장 순서. 미연결 1명은 섹션에 없고 표지 "제외"에 있다.
  - 수납 입력 후 저장 전 → 버튼 비활성, "저장 후 출력".
  - 인쇄는 `window.print`를 막고 프레임 `srcdoc`를 검사한다.
- [ ] **Step 2:** `node tests/copay-ui.mjs` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `node tests/copay-ui.mjs`, `node tests/copay-prototype-ui.mjs`, `node --test tests/copay.test.mjs` PASS
- [ ] **Step 5:** 커밋 `feat(본인부담금): 명세서·영수증·수납대장 묶음 출력`

### Task 3: 이월 변동

**Files:** Create `shared/copay-carryover.mjs`, `shared/copay-carryover.d.mts`, `src/CopayCarryover.tsx` · Modify `server/copay-store.mjs`(identity 옮김, `carryover(month)`), 라우트 파일(`/api/work/copay` 라우트가 있는 곳), `src/CopayManagement.tsx`, `tests/postgres-smoke.mjs` · Test `tests/copay-carryover.test.mjs`, `tests/copay.test.mjs`, `tests/copay-ui.mjs`

**Interfaces:** Produces `carryover(previous, current): Change[]`, `GET /api/work/copay/carryover` (Ruling C).

- [ ] **Step 1: 실패 테스트** (순수 함수)
  - 같은 id, copay 120000 → 98000 → `kind:'changed'`, `fields` 에 `{field:'copay',before:120000,after:98000}`.
  - 지난달 없음 → `new`; 이번 달 없음 → `gone`.
  - 같은 이름·다른 등급, id 없음 → 다른 사람(new + gone).
  - 아무것도 안 바뀜 → 빈 배열.
  - 순서: changed는 |차이| 큰 순, 그다음 new, gone.
- [ ] **Step 2: 실패 테스트** (store) — `carryover('2027-01')`가 `2026-12`를 지난달로 읽음; 지난달 행이 없으면 `hasPrevious:false`; 응답 JSON에 `payment`, `payer` 키가 없다.
- [ ] **Step 3:** `node --test tests/copay-carryover.test.mjs tests/copay.test.mjs` → FAIL
- [ ] **Step 4:** 구현(순수 함수 → store → 라우트 → 화면 한 줄과 SidePanel)
- [ ] **Step 5:** UI 테스트 추가: 두 달 가져온 뒤 "○ 이월 변동 1명" → [보기] → 패널에 "120,000 → 98,000 (−22,000)". 지난달 없는 달은 재료 줄.
- [ ] **Step 6:** 위 테스트, `node tests/copay-ui.mjs`, Postgres smoke PASS
- [ ] **Step 7:** 커밋 `feat(본인부담금): 전월 대비 이월 변동 표시`

### Task 4: 청구 밑작업 자료 라우트

**Files:** Create `server/claim-prep.mjs` · Modify `server/calendar-exceptions.mjs`(store에 `claimPrep` 추가), `server/work-tasks.mjs`(라우트), `tests/postgres-smoke.mjs` · Test `tests/claim-prep.test.mjs`

**Interfaces:** Produces `GET /api/work/claim-prep?month=` 응답(Ruling D)과 TS 타입 `ClaimRecipient`, `ClaimDay`(`src/lib/claim-prep-print.ts`에 선언, Task 5가 씀).

- [ ] **Step 1: 실패 테스트** (임시 SQLite, 가명 픽스처: 수급자 3명, 달력 2명, 전송 3명)
  - 미해결 이상 1건 → 그 날 `mark:'open'`, 수급자 `open:1`, 목록 맨 앞.
  - 예외 처리 완료 + 사유 "수기 제공기록" → `mark:'reason'`, `reason`에 사유.
  - 달력 없는 수급자 → `hasCalendar:false`, days에 실제 기록만.
  - 응답 문자열에 픽스처 주민번호가 없고, `careNumber`는 가린 값.
  - 잘못된 month → 400.
- [ ] **Step 2:** `node --test tests/claim-prep.test.mjs` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** 테스트와 Postgres smoke PASS
- [ ] **Step 5:** 커밋 `feat(청구): 청구 밑작업 자료 라우트`

### Task 5: 청구 밑작업 화면과 인쇄 묶음

**Files:** Create `src/ClaimPrep.tsx`, `src/lib/claim-prep-print.ts`, `src/design/claim-prep.css` · Modify `src/lib/navigation.ts`(`claimPrep` view, 마감 그룹 끝), `src/App.tsx`(화면 연결), `src/lib/screen-guides.ts`(안내 3줄) · Test `tests/claim-prep-print.test.mjs`, `tests/claim-prep-ui.mjs`

**Interfaces:** Consumes Task 1, Task 4.

- [ ] **Step 1: 실패 테스트** — `recipientPage`
  - `2027-02` → 달력 칸 28개(+앞뒤 빈칸), `2026-12` → 31개.
  - open 칸에 "●"와 굵은 테두리 클래스, reason 칸에 "○".
  - 이상 건 표 행 수 = mark 있는 날 수, 사유 글자 escape.
  - plan/actual 없는 칸은 "—".
- [ ] **Step 2:** `node --test tests/claim-prep-print.test.mjs` → FAIL
- [ ] **Step 3:** 구현(순수 함수 → 화면). 문구는 unslop을 거친다.
- [ ] **Step 4: UI 테스트** `tests/claim-prep-ui.mjs`(임시 SQLite, 인증 모의, PC·모바일)
  - 요약 숫자, 미해결 경고 줄과 [RFID 확인] 이동.
  - [이상 있는 수급자만] 켬/끔에 따라 인쇄 섹션 수가 바뀐다.
  - RFID 자료 없는 달 → 재료 줄.
- [ ] **Step 5:** 테스트 PASS, `node tests/mobile-navigation-ui.mjs`, `node tests/top-navigation-ui.mjs` PASS
- [ ] **Step 6:** 커밋 `feat(청구): 청구 밑작업 화면과 수급자별 인쇄 묶음`

### Task 6: 검사, 문서, 티켓

- [ ] 모든 `tests/*-ui.mjs`를 하나씩 돌린다. Postgres smoke, 전체 `node --test tests/`, typecheck, build를 확인한다. 기준 스크린샷은 새 화면(청구 밑작업: 일반·재료 부족 × PC·모바일)만 추가한다.
- [ ] `docs/copay-management.md`에 묶음 출력과 이월 변동을 적는다. `docs/month-close.md`에 "청구 밑작업(9단계)" 절을 추가한다. 뒤로 미룬 과제: 급여계약통보 시각 저장, 개별 본인부담금 계산 보조 기능, 청구 후 지급자료 대조(보류).
- [ ] `development-tickets.json`에 "이번 달 마감 8~9(R6)"을 추가한다.
- [ ] 커밋 `docs(마감): R6 문서·검사`
