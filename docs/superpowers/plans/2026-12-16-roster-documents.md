# 연도별 근무자 명단 서류 확인 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 연도별 근무자 명단을 직원별 필수 서류(자격증·건강검진·범죄조회·근로계약서) 확인 표로 바꾸고, 칸을 눌러 드라이브 폴더와 이미지를 보며, 같은 표를 인쇄·엑셀로 낸다.

**Architecture:** 판단 규칙은 `shared/roster-documents.mjs` 순수 함수(재직여부·직종 표시·연도 폴더·칸 기준). 서버는 기존 명단 행에 `status`·`jobLabel`을 더하고, 새 엔드포인트가 직원별 드라이브 트리를 4개씩 동시에 읽어 10분 메모리 캐시와 함께 칸 결과를 돌려준다. 화면은 `StaffYearRoster.tsx`의 `명단` 탭 표와 상단 인쇄·엑셀만 바꾸고, `공문 미리보기` 탭은 그대로 둔다.

**Tech Stack:** React + TypeScript (Vite), Node 24 `node:test`, Google Drive API(읽기 전용, 기존 `server/drive.mjs`), exceljs.

**Spec:** `docs/superpowers/specs/2026-12-16-roster-documents-design.md`

## Global Constraints

- 시스템은 드라이브를 읽기만 한다. 폴더 생성·파일 이동 없음.
- 직종 표시: 그해 직종에 `요양보호사`가 들어 있으면 `요양보호사 1급`. 저장값·정렬(`compareRosterRows`, `jobRank`)은 바꾸지 않는다.
- 재직여부: `end`가 비었거나 `end >= Y-12-31` → `재직중`; 아니고 `start >= Y-01-01` → `입사`; 나머지 → `재직중`.
- 연도 폴더: 경로 조각 이름이 `^(19|20)\d{2}(년)?$`(앞뒤 공백 무시)인 가장 가까운 폴더. 연도 서류는 Y 폴더 안 파일만 센다. 전년 폴더 불인정. 연도 없는 연도 서류는 `unassigned`로 센다.
- 칸 기준: 자격증 ≥1(위치 무관) / 건강검진 1~4 / 범죄조회 `criminal`·`disabilityAbuse`·`elderAbuse` 각 ≥1 / 근로계약서 정확히 3. 라벨: `✓`, `없음`, `5장(최대 4)`, `1/3`, `4장(3장 기준)`, 범죄조회는 `노인학대 없음`, `범죄경력·장애인학대 없음` 식(순서: 범죄경력, 장애인학대, 노인학대). `unassigned > 0`이면 라벨 뒤 ` · 연도 미지정 N개`.
- 직원 상태: `no-folder`(profileId 없음, 폴더 미연결·자동 연결 실패) → 네 칸 합쳐 `폴더 없음`; `error` → `읽기 실패`. 종류 판단 못 한 파일 수는 `unclassified`.
- 동시 읽기 4개, 직원별 캐시 10분, `?refresh=1`이면 다시 읽기. 브라우저 영속 저장 금지, Blob URL 해제.
- 응답에 주민등록번호·계좌·임금·주소 금지.
- 인쇄: A4 가로, 제목 `{Y}년 근무자 서류 확인`, 출력일과 `서류 확인 시각`, 같은 열, 맨 아래 요약. 엑셀 `근무자서류확인_{Y}.xlsx`. `공문 미리보기` 탭 안 인쇄·엑셀은 기존 공문 그대로.
- 테스트는 가명 데이터와 가짜 드라이브 reader만. `tmp/`를 열지 않는다.

## Review Focus

1. 같은 직원 폴더에 `2026/` 아래 하위 폴더(`2026/범죄조회/…`)가 있는 경우 — 가장 가까운 연도 폴더 판단으로 2026에 센다. (Task 1 테스트)
2. 한 직원의 드라이브 읽기가 실패해도 나머지 직원 결과는 나온다. (Task 2 테스트)
3. 연도를 바꾸거나 [새로 확인]을 빠르게 눌러도 이전 연도 응답이 새 화면을 덮지 않는다. (Task 3 UI 테스트)
4. 서류 결과가 아직 없을 때 [명단 인쇄]를 누르면 먼저 읽고 인쇄한다(빈 칸 인쇄 금지). (Task 4 UI 테스트)
5. 계약만 있고 기초정보 프로필이 없는 사람은 `폴더 없음`으로 보이고 오류를 내지 않는다. (Task 2 테스트)

---

### Task 1: 판단 규칙 (`shared/roster-documents.mjs`)

**Files:**
- Create: `shared/roster-documents.mjs`, `shared/roster-documents.d.mts`
- Test: `tests/roster-documents.test.mjs`

**Interfaces:**
- Produces:
  - `rosterStatus(row: {start: string; end: string}, year: number): '재직중' | '입사'`
  - `jobLabel(job: string): string`
  - `folderYear(path: string): number | null` — `path`는 `'2026/범죄조회/'` 형태(끝 `/`).
  - `type DocFile = {id: string; name: string; path: string; mimeType: string; kind: string}`
  - `type DocCell = {ok: boolean; label: string; files: DocFile[]; unassigned: number; counts?: Record<'criminal'|'disabilityAbuse'|'elderAbuse', number>}`
  - `checkDocuments(files: DocFile[], year: number): {certificate: DocCell; health: DocCell; criminal: DocCell; contract: DocCell; unclassified: number}` — `kind`은 이미 `classifyStaffDriveFile`로 채워져 들어온다. `files`에는 그 칸에서 센 파일(연도 서류는 Y 폴더 것만).
  - `documentsComplete(result): boolean` — 네 칸 모두 ok.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/roster-documents.test.mjs`

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import {rosterStatus,jobLabel,folderYear,checkDocuments,documentsComplete} from '../shared/roster-documents.mjs';
const f=(kind,path,n=1)=>Array.from({length:n},(_,i)=>({id:`${kind}${path}${i}`,name:`${kind}${i}.jpg`,path,mimeType:'image/jpeg',kind}));
test('status: through year end is 재직중, joined and left within year is 입사, earlier hire leaving mid-year is 재직중',()=>{
  assert.equal(rosterStatus({start:'2025-03-01',end:''},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-03-01',end:''},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-03-01',end:'2026-09-30'},2026),'입사');
  assert.equal(rosterStatus({start:'2024-01-01',end:'2026-05-31'},2026),'재직중');
  assert.equal(rosterStatus({start:'2026-01-01',end:'2026-12-31'},2026),'재직중');
});
test('job label always shows 요양보호사 1급',()=>{
  assert.equal(jobLabel('요양보호사'),'요양보호사 1급'); assert.equal(jobLabel('요양보호사(방문)'),'요양보호사 1급');
  assert.equal(jobLabel('사회복지사'),'사회복지사'); assert.equal(jobLabel(''),'');
});
test('folder year uses the nearest year-named folder',()=>{
  assert.equal(folderYear('2026/'),2026); assert.equal(folderYear(' 2026년 /'),2026); assert.equal(folderYear('2026/범죄조회/'),2026);
  assert.equal(folderYear('2025/2026/'),2026); assert.equal(folderYear('공통/'),null); assert.equal(folderYear(''),null); assert.equal(folderYear('계약2026/'),null);
});
test('complete set is all ok',()=>{
  const r=checkDocuments([...f('certificate','공통/'),...f('health','2026/',2),...f('criminal','2026/'),...f('disabilityAbuse','2026/'),...f('elderAbuse','2026/'),...f('contract','2026/',3)],2026);
  assert.deepEqual([r.certificate.label,r.health.label,r.criminal.label,r.contract.label],['✓','✓','✓','✓']); assert.equal(documentsComplete(r),true);
});
test('labels for missing and excess',()=>{
  const r=checkDocuments([...f('health','2026/',5),...f('criminal','2026/'),...f('contract','2026/',1)],2026);
  assert.equal(r.certificate.label,'없음'); assert.equal(r.health.label,'5장(최대 4)'); assert.equal(r.health.ok,false);
  assert.equal(r.criminal.label,'장애인학대·노인학대 없음'); assert.equal(r.contract.label,'1/3');
  assert.equal(checkDocuments(f('contract','2026/',4),2026).contract.label,'4장(3장 기준)');
});
test('other years do not count; unassigned yearly files are reported',()=>{
  const r=checkDocuments([...f('contract','2025/',3),...f('contract','',2),...f('health','',1),...f('certificate','')],2026);
  assert.equal(r.contract.label,'없음 · 연도 미지정 2개'); assert.equal(r.contract.unassigned,2); assert.equal(r.contract.files.length,0);
  assert.equal(r.health.label,'없음 · 연도 미지정 1개'); assert.equal(r.certificate.label,'✓');
});
test('unclassified files are counted',()=>{
  assert.equal(checkDocuments([...f('','2026/',2)],2026).unclassified,2);
});
```

- [ ] **Step 2: 실패 확인** — `node --test tests/roster-documents.test.mjs` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** (위 시그니처, `.d.mts` 포함)
- [ ] **Step 4: 통과 확인** — 같은 명령 PASS, `npm run typecheck` 오류 없음
- [ ] **Step 5: 커밋** — `git commit -m "ADD 근무자 명단 서류 판단 규칙: 재직여부, 요양보호사 1급, 연도 폴더, 칸 기준"`

---

### Task 2: 서버 — 명단 행 표시값과 서류 확인 API

**Files:**
- Modify: `server/drive.mjs:97-118` (`tree()`가 `folderId`와 `folders: [{id, name, path}]`도 반환), `server/staff-directory.mjs:218-235` (`staffDriveDocuments`가 `folderId`·`folders`도 반환), `server/staff-year-roster.mjs:146-149` (행에 `status`, `jobLabel`), `server/work-tasks.mjs:213-217` (라우트), `server/work-task-stores.mjs:147-149` (주입 — `createStaffTrainingStore`처럼 `id => createStaffDirectoryStore(transaction).staffDriveDocuments(id)` 전달)
- Create: `server/staff-year-documents.mjs`
- Test: `tests/staff-year-roster.test.mjs` (행 필드), `tests/staff-year-documents.test.mjs`, `tests/drive.test.mjs` 또는 `tests/staff-drive-documents.test.mjs` (tree folders — 기존 가짜 Drive 패턴 사용)

**Interfaces:**
- Consumes: Task 1 `rosterStatus`, `jobLabel`, `checkDocuments`.
- Produces:
  - 명단 행에 `status: '재직중'|'입사'`, `jobLabel: string` 추가(기존 필드 유지).
  - `createStaffYearDocumentsStore(transaction, readStaffDocuments: (profileId: string) => Promise<{folderId?: string; folderName: string; folders?: {id,name,path}[]; files: DocFile[]}>, {now = Date.now, ttlMs = 600000, concurrency = 4} = {})` → `{ staffYearDocuments(year: string, {refresh: boolean}): Promise<YearDocuments> }`
  - `YearDocuments = {year: number, checkedAt: string, people: Record<rowKey, PersonDocs>}`; `PersonDocs = {status:'ok', folderUrl: string, yearFolderUrl: string|null, unclassified: number, certificate: DocCell, health: DocCell, criminal: DocCell, contract: DocCell} | {status:'no-folder'} | {status:'error', message: string}`. `checkedAt`는 사람별 캐시 중 가장 오래된 읽은 시각.
  - 폴더 URL: `https://drive.google.com/drive/folders/${id}`; `yearFolderUrl`은 `folders` 중 `folderYear(path + name + '/') === year`이고 경로가 가장 얕은 것.
  - 라우트: `GET /api/work/staff-year-roster/:year/documents[?refresh=1]` (읽기 전용, 연도 검증은 기존 명단과 같음).
  - `readStaffDocuments`가 '폴더 없음'을 뜻하는 결과(`folderName:''` 그리고 `files:[]`이고 folderId 없음)면 `no-folder`; throw면 `error`(메시지는 DriveError의 메시지, 그 밖은 `'드라이브를 읽지 못했습니다.'`).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tests/staff-year-roster.test.mjs`: `rows carry status and jobLabel` — 기존 픽스처에 2026 중간 입사·퇴사 직원, 요양보호사 직원 추가 → `status==='입사'`, `jobLabel==='요양보호사 1급'`.
  - `tests/staff-year-documents.test.mjs` (임시 SQLite, 기존 명단 테스트 setup 재사용, 가짜 `readStaffDocuments`):
    - `people get cells from their year folder` — 완비 직원 → 네 칸 ok, `yearFolderUrl`이 2026 폴더 링크.
    - `contract-only people are no-folder` — profileId 없는 행 → `{status:'no-folder'}`, reader 호출 안 됨.
    - `one failing folder does not break others` — 한 사람 reader throw → 그 사람 `error`, 나머지 `ok`.
    - `results are cached for 10 minutes and refresh rereads` — 같은 연도 두 번 → reader 호출 수 그대로; `now` +601000 → 다시 읽음; `{refresh:true}` → 다시 읽음.
    - `no more than 4 reads at once` — reader가 동시 실행 수를 기록, 최대 4.
    - `no sensitive fields` — 응답 JSON에 픽스처 주민번호 문자열 없음.
  - tree 테스트: `tree returns folder ids and paths`.
- [ ] **Step 2: 실패 확인** — `node --test tests/staff-year-roster.test.mjs tests/staff-year-documents.test.mjs tests/staff-drive-documents.test.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 PASS, `npm run typecheck`
- [ ] **Step 5: 커밋** — `git commit -m "ADD 근무자 명단 서류 확인 API: 직원별 드라이브 연도 폴더 판단, 동시 4개·10분 캐시"`

---

### Task 3: 명단 탭 — 서류 확인 표와 칸 보기 창

**Files:**
- Modify: `src/StaffYearRoster.tsx` (명단 탭 표·요약·새로 확인·안내), `src/lib/staff-year-roster.ts` (`RosterRow`에 `status`, `jobLabel`; 서류 응답 타입과 `loadYearDocuments(year, refresh)`), `src/StaffYearRoster.css`
- Create: `src/RosterDocumentDialog.tsx`; 이미지 보기는 `src/StaffDriveDocuments.tsx`의 미리보기(썸네일 목록 + 확대 창 + 이미지 캐시)를 `src/StaffDocumentViewer.tsx`로 뽑아 두 곳에서 쓴다(직원 상세 화면 동작은 그대로).
- Test: `tests/staff-year-roster-ui.mjs` (없으면 새로; 기존 UI 테스트 구조 — 임시 SQLite + 인증 모의 + Vite + Playwright, 드라이브는 서버 모듈 주입으로 가짜 reader)

**Interfaces:**
- Consumes: Task 2 API와 응답 타입, Task 1 `documentsComplete`(공유 모듈 import).
- Produces: `RosterDocumentDialog({ person: {name, profileId}, year, column: 'certificate'|'health'|'criminal'|'contract', docs: PersonDocs, onClose })`; `StaffDocumentViewer({ staffId, files })`.

동작: 표 열 연번·성명·직종(`jobLabel`)·재직여부·자격증·건강검진·범죄조회·근로계약서. 서류 칸 버튼: ok면 `✓`, 아니면 `label`; `no-folder`면 네 칸 합친 셀 `폴더 없음`, `error`면 `읽기 실패`. 서류 결과를 읽는 중이면 칸에 `확인 중…`. 위 요약 `재직중 N · 입사 N`, `서류 완비 N / 전체`, `폴더 없음 N`, `분류 안 됨 N개`(있을 때), `서류 확인 {checkedAt 시:분}`, [새로 확인](`refresh=1`). 직종 거르기 유지. 표 위 접힌 안내 "드라이브 정리 규칙"(스펙의 폴더 그림, 파일 이름 예 `근로계약서_1.jpg`, `범죄경력회보서.jpg`, `장애인학대회신서.jpg`, `노인학대회신서.jpg`, `건강검진_1.jpg`, `요양보호사자격증.jpg`). 칸 창: 이름·연도·서류 이름, 기준(예 `3장`)과 현재(`files.length`, 범죄조회는 종류별 개수), `드라이브 폴더 열기`(연도 서류는 `yearFolderUrl ?? folderUrl`, 새 탭 `rel="noopener noreferrer"`), 파일 썸네일 → 확대 보기; 파일이 없으면 `{직원 폴더}/{Y}/에 넣어 주세요`(자격증은 `공통/`). 연도 변경 시 이전 요청 무시(AbortController).

- [ ] **Step 1: 실패하는 UI 테스트 작성** — 시나리오: 2026 명단 열기 → 표 머리 열 8개 텍스트 일치; 완비 직원 행 네 칸 `✓`; 미비 직원 근로계약서 칸 `1/3`; 프로필 없는 직원 `폴더 없음`; 근로계약서 칸 클릭 → 창에 `드라이브 폴더 열기` 링크 href가 2026 폴더 URL, 썸네일 1개, 누르면 확대 보기; [새로 확인] → 가짜 reader 호출 수 증가; 연도를 2025로 바꾸자마자 2026 응답이 늦게 와도 표는 2025 결과.
- [ ] **Step 2: 실패 확인** — `WORK_UI_PLAYWRIGHT_MODULE=… WORK_UI_CHROME_PATH=… node tests/staff-year-roster-ui.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — UI 테스트 PASS, 직원 상세 화면 서류 보기 회귀 확인용 기존 UI 테스트(`tests/staff-records-ui.mjs`) PASS, `npm run typecheck`, `npm run build`
- [ ] **Step 5: 커밋** — `git commit -m "CHANGE 근무자 명단 탭: 서류 확인 표, 칸별 드라이브 폴더·이미지 보기, 정리 규칙 안내"`

---

### Task 4: 서류 확인 표 인쇄·엑셀, 문서

**Files:**
- Modify: `src/lib/staff-year-roster.ts` (`documentsPaperMarkup`, `documentsWorkbook` 추가; 기존 `paperMarkup`·`rosterWorkbook`은 공문 탭용으로 유지), `src/StaffYearRoster.tsx` (상단 [명단 인쇄]·[엑셀 내려받기]를 서류 표로; 공문 탭 버튼은 기존 함수), `src/lib/screen-guides.ts` (staffYearRoster 안내), `docs/staff-year-roster.md`
- Test: `tests/staff-year-roster.test.mjs` (마크업·엑셀), `tests/staff-year-roster-ui.mjs` (시나리오 추가)

**Interfaces:**
- Consumes: Task 3 타입, 기존 `printSheet`, `paperCss` 테마.
- Produces: `documentsPaperMarkup(data: RosterData, docs: YearDocuments, rows: RosterRow[], issuedOn: string): string`; `documentsWorkbook(data, docs, rows): Promise<ArrayBuffer>`.

인쇄: A4 가로, 제목 `{Y}년 근무자 서류 확인`, 기관명 머리(기존 기관 정보), `출력일 YYYY-MM-DD · 서류 확인 시각 YYYY-MM-DD HH:mm`, 표(같은 8열; `폴더 없음`·`읽기 실패`는 네 칸 합침), 맨 아래 `재직중 N · 입사 N · 서류 완비 N/전체`, 장마다 머리줄 반복, 행 잘림 방지. 엑셀 시트 `서류 확인`, 같은 열과 요약 줄, 파일 `근무자서류확인_{Y}.xlsx`. 서류 결과가 없으면 먼저 읽고 출력.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `documents paper lists columns, marks and summary` — 마크업에 `2026년 근무자 서류 확인`, 열 이름 8개, `✓`, `1/3`, `폴더 없음`, `서류 확인 시각`; 주민번호 없음.
  - `documents workbook name and rows` — exceljs로 다시 읽어 1행 열 이름, 행 수 = 명단 수 + 요약.
  - UI: 서류 결과 도착 전 [명단 인쇄] → 인쇄 iframe `srcdoc`에 `확인 중`이 없고 `✓`가 있다; 공문 탭 [이대로 인쇄] → 기존 공문(`근무자 명단`, 생년월일 열).
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현 + `docs/staff-year-roster.md`에 드라이브 정리 규칙·표 열·재직여부·체크 기준·출력 변경 반영**
- [ ] **Step 4: 전체 검증** — `node --test tests/roster-documents.test.mjs tests/staff-year-roster.test.mjs tests/staff-year-documents.test.mjs tests/staff-drive-documents.test.mjs tests/screen-guides.test.mjs`, `node tests/staff-year-roster-ui.mjs`, `node tests/staff-records-ui.mjs`, `node tests/readable-size-ui.mjs`(같은 환경 변수), `npm run build` → PASS
- [ ] **Step 5: 커밋** — `git commit -m "CHANGE 근무자 명단 인쇄·엑셀을 서류 확인 표로, 사용 문서와 화면 안내"`
