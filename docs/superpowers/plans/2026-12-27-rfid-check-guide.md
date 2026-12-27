# RFID 확인 점검용 설명서 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사용자가 RFID 확인 업무를 단계별 미리보기로 따라가며 통과/안내 필요/막힘/미검증을 직접 판정하는 비공개 설명서 페이지를 게시한다.

**Architecture:** 기존 UI 테스트 방식(Vite 개발 서버 + Playwright + API route mock)을 재사용한 캡처 스크립트가 가상 자료로 RFID 화면을 촬영한다. 정적 HTML 한 장이 단계 데이터(`id → image`) 배열로 카드를 그리고, 판정은 브라우저에 저장한다. 앱 소스(`src/`)는 수정하지 않는다.

**Tech Stack:** Node ESM, vite `createServer`, playwright-core, exceljs(기존 의존성), 정적 HTML/CSS/JS, Artifact 게시.

**Spec:** `docs/superpowers/specs/2026-12-27-rfid-check-guide-design.md`

## Global Constraints

- 앱 코드(`src/`, `server/`, `shared/`) 수정 금지.
- 실명·실제 인정번호 금지. 가상 수급자 `김미소`, 인정번호 `L1234567890`처럼 기존 테스트의 가상 값만 쓴다.
- 롱텀케어 경로는 도식으로만 그린다(실제 캡처 아님). 경로 문구는 스펙 표의 문구 그대로.
- 판정 값은 정확히 `통과` / `안내 필요` / `막힘` / `미검증`.
- 단계마다 이미지 한 장: 단계 데이터는 `{id, title, image, ...}` 구조로, 나중에 `image`만 실제 캡처로 바꿀 수 있게 한다.
- 산출물 위치: `docs/guides/rfid-check/` (페이지·이미지·가상 엑셀). 커밋한다.

## Review Focus

1. 판정 저장 후 새로고침 → 같은 판정·메모가 그대로 보여야 한다 (Task 2 테스트).
2. ②번 파일을 ① 칸에 넣었을 때의 실제 오류 문구가 캡처에 찍혀야 한다 — 캡처 전에 문구를 assert (Task 1).
3. 이미지가 없는 단계(캡처 실패)는 깨진 이미지 대신 "미리보기 없음"을 보여야 한다 (Task 2 테스트).
4. 좁은 화면(390px)에서 ①/② 비교표와 카드가 가로로 넘치지 않아야 한다 (Task 2 테스트: `scrollWidth <= clientWidth`).
5. 요약 영역은 `막힘`·`안내 필요` 항목만 모아야 하고, 판정을 바꾸면 즉시 갱신되어야 한다 (Task 2 테스트).

---

### Task 1: 가상 자료와 RFID 화면 캡처 스크립트

**Files:**
- Create: `scripts/capture-rfid-guide.mjs`
- Create(생성물): `docs/guides/rfid-check/files/monthly-sample.xlsx`, `docs/guides/rfid-check/files/contract-compare-sample.xlsx`, `docs/guides/rfid-check/shots/*.png`

**Interfaces:**
- Produces: PNG 파일명(Task 2가 그대로 참조):
  - `monthly-before.png` — 월 전체 등록 칸, 파일 선택 전
  - `monthly-diff.png` — ① 파일 선택 후 "등록 전 확인 · 신규 N건 · 동일 N건 · 정정 후보 N건"
  - `monthly-done.png` — 등록 후 "… 전체 전송내용을 등록했습니다" 안내
  - `monthly-wrong-file.png` — ② 파일을 ① 칸에 넣은 오류
  - `check-result.png` — ② 파일을 "수급자 전송파일 (.xlsx)" 칸에 넣은 결과(판정 제외 건 포함)
- Produces: `node scripts/capture-rfid-guide.mjs` 실행 시 위 파일을 덮어쓴다. `WORK_UI_CHROME_PATH` 기본값은 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

- [ ] **Step 1: 가상 엑셀 생성 함수 작성** — exceljs로
  - ①: 시트 1개, 1행 머리글 `구분,수급자성명,인정번호,요양요원,급여종류,총시간,시작시간,종료시간,사용여부`, 2026-11-01~03 09:00~10:00 `방문요양` 3행 `사용`.
  - ②: 머리글 2줄, `수급자성명(서명)`·`인정관리번호`·`급여계약통보시작`·`급여계약통보종료` 포함, 같은 3일 + 형식이 틀린 1행(판정 제외 표시용).
  - 형식은 `src/lib/rfid-import.ts`·`src/lib/rfid-check.ts` 파서와 `tests/rfid-import.test.mjs`·`tests/rfid-check.test.mjs` 픽스처를 따른다.
- [ ] **Step 2: 화면 촬영 작성** — `tests/work-rfid-ui.mjs`의 route mock(auth, recipients, work/rfid, rfid-imports, rfid-coverage 등)과 `openScreen`을 재사용해 1440×1000에서 RFID 확인을 연다. 각 촬영 직전에 assert:
  - wrong-file: `role=alert`에 `첫 행에 인정번호와 사용여부가 있는 전체 RFID 실시간전송내용을 선택해 주세요.`
  - diff: `등록 전 확인 · 신규 3건`
  - done: `전체 전송내용을 등록했습니다`
  - check-result: `판정 제외 1건`
  - 촬영은 해당 섹션 locator 기준(`locator.screenshot`), `animations:'disabled'`.
- [ ] **Step 3: 실행** — `node scripts/capture-rfid-guide.mjs` → 종료코드 0, PNG 5장 + xlsx 2개 생성. PNG를 Read로 열어 가상 이름만 보이는지 눈으로 확인.
- [ ] **Step 4: Commit**

```bash
git add scripts/capture-rfid-guide.mjs docs/guides/rfid-check/files docs/guides/rfid-check/shots
git commit -m "chore(설명서): RFID 점검용 가상 자료와 화면 캡처 스크립트"
```

### Task 2: 점검용 설명서 페이지

**Files:**
- Create: `docs/guides/rfid-check/index.html` (CSS·JS 인라인)
- Test: `tests/rfid-guide-page-ui.mjs`

**Interfaces:**
- Consumes: Task 1의 `shots/*.png` 파일명.
- Produces: 페이지 안 `const steps=[{id,title,body,image,alt}]` 배열과 `const verdicts=['통과','안내 필요','막힘','미검증']`. 판정 저장 키 `rfid-guide:<step id>` → `{verdict, note}`. 저장소는 구현 시 `artifact-capabilities` 스킬을 먼저 읽고, 게시된 페이지에서 방문 사이에 유지되는 방식을 고른다(불가하면 `localStorage`).

- [ ] **Step 1: 실패하는 테스트 작성** — playwright로 `file://…/index.html`을 연다.
  - `persists verdict`: 단계 `prepare`에서 `막힘` 선택 + 메모 입력 → reload → 같은 값.
  - `summary lists blockers`: `prepare`=`막힘`, `result`=`통과` → 요약에 `prepare` 제목만.
  - `missing image fallback`: 한 단계의 이미지 경로를 존재하지 않게 route → "미리보기 없음" 텍스트.
  - `no horizontal overflow`: 390px에서 `document.documentElement.scrollWidth <= clientWidth`.
- [ ] **Step 2: 실행해 실패 확인** — `node tests/rfid-guide-page-ui.mjs` → 파일 없음으로 FAIL.
- [ ] **Step 3: 페이지 작성** — 먼저 `artifact-design`, `artifact-diagramming` 스킬을 읽는다. 구성(스펙 "페이지 구성" 그대로):
  - 머리: 업무 설명 한 문단 + ①/② 비교표(받는 곳·모양·범위, 스펙 표 문구).
  - 단계 카드 4개 — id `prepare`(준비: 경로 도식 SVG 2개 + 가상 파일 머리글 표 + `files/*.xlsx` 내려받기), `upload`(올리기·결과: `monthly-before`, `monthly-diff`, `monthly-done`), `failure`(안 될 때: `monthly-wrong-file`, `check-result`), `recommend`(권고 가능: 이미지 없이 질문만). 한 단계에 이미지가 여럿이면 카드 안에서 탭으로 하나씩 보여 준다.
  - 카드마다 판정 버튼 4개 + 메모.
  - 끝: 막힘·안내 필요 요약("개발 티켓 후보").
  - 이미지 클릭 시 크게 보기.
- [ ] **Step 4: 테스트 통과 확인** — `node tests/rfid-guide-page-ui.mjs` → 4건 PASS.
- [ ] **Step 5: Commit**

```bash
git add docs/guides/rfid-check/index.html tests/rfid-guide-page-ui.mjs
git commit -m "docs(설명서): RFID 확인 점검용 설명서 페이지"
```

### Task 3: 게시

- [ ] **Step 1:** Artifact `quickstart`(intent `other`) 호출 후, `file_path: docs/guides/rfid-check/index.html`, `files`에 `shots/*.png`·`files/*.xlsx`를 같은 상대 경로로 매핑해 게시. 아이콘 `checklist`.
- [ ] **Step 2:** 게시된 페이지에서 이미지 5장 표시와 판정 저장 후 재방문 유지 확인.
- [ ] **Step 3:** 사용자에게 링크와 "판정은 대표님이 직접" 안내를 전달. 커밋 없음.
