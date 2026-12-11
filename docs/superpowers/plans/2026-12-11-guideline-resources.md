# 평가·고시 자료 탭 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기관 연락처·공문 서식 화면에 `평가·고시 자료` 탭을 추가해, 승인된 Drive 폴더의 평가매뉴얼 PDF를 앱 안에서 보고 내려받고, 고시 원문 링크를 연다.

**Architecture:** `server/institution-resources.mjs`의 공문 서식 폴더 로직을 종류별 설정(`official` / `guidelines`)으로 일반화하고, `work-tasks.mjs`에 `guideline-settings`·`guidelines` 경로를 더한다. 화면은 `InstitutionResources.tsx`에 세 번째 탭과 미리보기 대화상자를 추가한다. 스키마 변경 없음.

**Tech Stack:** Node HTTP 서버(.mjs), SQLite/PostgreSQL 공용 쿼리, React + TS, node:test, Playwright UI 테스트.

**Spec:** `docs/superpowers/specs/2026-12-11-guideline-resources-design.md`

## Global Constraints

- 설정 행: `work_institution_template_settings` `id='guidelines'`, payload `{folderId}`. 공문 서식(`id='official'`) 동작은 바뀌지 않는다(기존 테스트 그대로 통과).
- 승인 환경변수: `DRIVE_GUIDELINE_FOLDER_IDS`, `DRIVE_GUIDELINE_ROOT_IDS`. 공문 서식 변수와 섞지 않는다.
- 미승인 메시지: `평가·고시 자료 폴더가 승인되지 않았습니다. 서버의 평가·고시 자료 폴더 설정을 확인해 주세요.`
- 허용 파일: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`.
- API: `GET|PUT /api/work/institution/guideline-settings`, `GET /api/work/institution/guidelines`, `GET /api/work/institution/guidelines/:id/download`.
- 탭 이름 `평가·고시 자료`, 고시 링크 `https://www.nhis.or.kr/lm/lmxsrv/law/lawFullContent.do?SEQ=1637`(새 창, `noopener noreferrer`), 카드 제목 `장기요양급여 제공기준 고시`.
- 폴더 입력 라벨 `평가·고시 자료 폴더 링크`, 검색 라벨 `평가·고시 자료 검색`, 파일 버튼 aria-label `${name} 보기` / `${name} 다운로드`, 미리보기 dialog aria-label `평가·고시 자료 보기`.

## Review Focus

- 공문 서식 폴더 ID만 승인된 서버에서 그 ID를 자료 폴더로 저장 → 403 이어야 한다: Task 1 테스트.
- 자료 폴더에 HWP·Word 파일이 섞여 있음 → 목록에서 빠져야 한다: Task 1 reader 테스트.
- 미리보기를 연 채 탭 이동·닫기 → 임시 URL 해제, 오류 없음: Task 2 UI 테스트(닫기 후 dialog 사라짐, pageerror 없음).
- 폴더 미연결 상태 → 빈 목록과 "평가·고시 자료 폴더를 연결해 주세요." 안내, 고시 링크는 여전히 보임: Task 2 UI 테스트.
- 모바일 390px → 가로 넘침 없음: Task 2 UI 테스트의 기존 scrollWidth 검사.

---

### Task 1: 서버 — 자료 폴더 설정·목록·다운로드

**Files:**
- Modify: `server/institution-resources.mjs`
- Modify: `server/work-tasks.mjs:87-104`
- Test: `tests/institution-resources.test.mjs`

**Interfaces:**
- Produces:
  - `export function institutionGuidelineReader(folderId: string, env?, dependencies?)` → `{tree(), file(id)}` (공문 서식 reader와 같은 모양)
  - store: `institutionGuidelineSettings()`, `institutionGuidelines()`, `saveInstitutionGuidelineSettings(body, current)`, `downloadInstitutionGuideline(id)` — 반환 모양은 각각 template 짝과 같다.
  - `createInstitutionStore(transaction, {reader, guidelineReader, env})` — `guidelineReader` 기본값 `institutionGuidelineReader`.

- [ ] **Step 1: Write failing tests** in `tests/institution-resources.test.mjs`
  - `setup()`에 `guidelineReader`를 추가: `guideline_folder_12345`만 허용, 파일 `guideline_file_12345` (`2026 평가매뉴얼.pdf`, `application/pdf`, bytes `PDF`).
  - 새 테스트 `${mode}: guideline folder settings are separate from official templates` (sqlite·postgres-adapter 둘 다):
    - `institutionGuidelines()` 초기 `files.length === 0`
    - `saveInstitutionGuidelineSettings({folderId:'https://drive.google.com/drive/folders/guideline_folder_12345',version:0})` → `folderId==='guideline_folder_12345'`, `version===1`
    - `institutionGuidelines()` 파일명 `2026 평가매뉴얼.pdf`, `downloadInstitutionGuideline('guideline_file_12345').bytes.toString()==='PDF'`
    - `institutionTemplateSettings().folderId === ''` (공문 서식 설정은 그대로)
    - 공문 서식 폴더 ID `official_templates_12345`로 자료 설정 저장 → `{status:403}`
    - 버전 0으로 재저장 → `{status:409}`; 빈 폴더로 저장 후 다운로드 → `{status:404}`
  - 새 테스트 `guideline reader uses its own approvals and lists only PDF and images`: `institutionGuidelineReader(folder,{DRIVE_GUIDELINE_ROOT_IDS:root},deps)`의 목록에 `.pdf`, `.png`만 있고 `.hwp`는 없다; `institutionGuidelineReader(folder,{DRIVE_OFFICIAL_TEMPLATE_FOLDER_IDS:folder},deps)` → throws `{status:403}` 이고 메시지에 `평가·고시 자료 폴더가 승인되지 않았습니다`.
  - API 테스트에 추가: `guideline-settings` PUT 200, `guidelines/guideline_file_12345/download` 200 + bytes `PDF`, 로그인 없으면 401.

- [ ] **Step 2: Run to verify fail**
  Run: `node --test tests/institution-resources.test.mjs`
  Expected: FAIL (`saveInstitutionGuidelineSettings is not a function` 등)

- [ ] **Step 3: Implement**
  - 종류별 설정 객체 `{settingsId, folderIdsEnv, folderIdEnv?, rootIdsEnv, fileTypes, label}`로 reader와 settings/save/list/download 헬퍼를 일반화하고, 기존 `institutionTemplateReader`·template 메서드는 `official` 설정으로 그대로 노출한다. 기본 폴더 env(`DRIVE_OFFICIAL_TEMPLATE_FOLDER_ID`)는 official에만 있다.
  - 메시지의 '공문 서식'은 종류별 `label`로 바꾼다(공문 서식 문구는 그대로).
  - `work-tasks.mjs` 경로 정규식에 `guideline-settings|guidelines`를 추가하고 template 분기와 같은 규칙으로 연결한다.

- [ ] **Step 4: Verify**
  Run: `node --test tests/institution-resources.test.mjs`
  Expected: PASS (기존 4개 + 새 테스트 모두)

- [ ] **Step 5: Commit** — `ADD 평가·고시 자료 서버: 공문 서식과 분리된 Drive 자료 폴더 설정·목록·다운로드`

### Task 2: 화면 — 탭, 고시 링크, 미리보기

**Files:**
- Modify: `src/InstitutionResources.tsx`, `src/InstitutionResources.css`
- Modify: `tests/institution-resources-ui.mjs`
- Modify: `docs/institution-resources.md` (`## 평가·고시 자료` 절)

**Interfaces:**
- Consumes: Task 1 API 경로.
- Produces: 없음.

- [ ] **Step 1: Write failing UI test** — 공문 서식 확인 뒤(각 viewport):
  - 라우트 스텁: `guideline-settings` GET/PUT(버전 검사), `guidelines` 목록(`2026 평가매뉴얼.pdf` path `2026 평가`, `별지 24호.png`), `guidelines/*/download`(PDF는 `application/pdf` 본문 `%PDF-1.4`).
  - `평가·고시 자료` 탭 클릭 → 링크 `장기요양급여 제공기준 고시`의 `href`가 고시 URL, `target="_blank"`.
  - 미연결 상태에 `평가·고시 자료 폴더를 연결해 주세요.` 표시.
  - 폴더 링크 입력·저장 → `2026 평가매뉴얼.pdf`와 경로 `2026 평가` 표시; `평가·고시 자료 검색`에 `별지` → 1건.
  - `2026 평가매뉴얼.pdf 보기` → dialog `평가·고시 자료 보기`에 `object[type="application/pdf"]` 1개; `닫기` → dialog 사라짐.
  - 기존 scrollWidth·pageerror 검사가 이 탭까지 덮도록 순서 배치.
- [ ] **Step 2: Run to verify fail** — `WORK_UI_PLAYWRIGHT_MODULE=… WORK_UI_CHROME_PATH=… node tests/institution-resources-ui.mjs` → FAIL (탭 없음)
- [ ] **Step 3: Implement** — 탭 상태에 `'guidelines'` 추가; 공문 서식의 폴더 폼·목록을 `kind`(`templates`|`guidelines`)별 라벨·경로를 받는 부분으로 재사용; 고시 카드는 guidelines 탭 맨 위; `보기`는 `requestDocument`로 blob을 받아 object URL을 만들고 dialog에서 PDF(`<object>`) 또는 이미지(`<img>`)로 보여 주며 닫을 때 `URL.revokeObjectURL`. 문서 절 추가(설정 방법: Drive 공유 → `DRIVE_GUIDELINE_FOLDER_IDS` → 폴더 연결 저장).
- [ ] **Step 4: Verify** — `node --test tests/institution-resources.test.mjs && npm run typecheck && node tests/institution-resources-ui.mjs`(env 포함) → 모두 PASS
- [ ] **Step 5: Commit** — `ADD 평가·고시 자료 탭: 고시 원문 링크와 Drive 평가매뉴얼 목록·앱 안 미리보기`
