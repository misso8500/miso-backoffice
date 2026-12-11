# 법정의무교육 수료 현황 인쇄 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 법정의무교육 화면에서 지금 표에 보이는 요양보호사의 그해 교육별 수료일·이수 방법을 A4 가로 표로 인쇄한다.

**Architecture:** 칸 판정(수료/미수료/생년 확인/—)과 진행률은 순수 함수로 `src/lib/staff-training-print.ts`에 두고 node:test로 검증한다. `StaffTraining.tsx`는 이 데이터로 `renderToStaticMarkup` → 숨은 iframe `print()`를 하는 기존 `printAccounts` 방식을 그대로 따른다. 서버·DB 변경 없음.

**Tech Stack:** React + TypeScript (Vite), node:test(.ts 직접 import), Playwright UI 테스트.

**Spec:** `docs/superpowers/specs/2026-12-11-training-completion-print-design.md`

## Global Constraints

- 서버 API·DB를 바꾸지 않는다. 데이터는 `GET /api/work/training/:year` 응답(`YearData`)만 쓴다.
- 저장하지 않은 수료 입력(`pendingCount > 0`)이 있으면 인쇄 버튼을 비활성화하고 title을 `저장 후 인쇄해 주세요.`로 둔다.
- 인쇄 대상은 표에 보이는 `workers`(대상 선택·이름 검색 적용), 순서도 같다.
- 열: `No`, `이름`, `생년`, 그해 `items` 전부(선택 항목 포함), `수료`.
- 칸 문구: 수료 `MM.DD 온라인|센터 대면|기타`, 대상인데 미수료 `미수료`, `required === null` → `생년 확인`, 그 외 `—`.
- `수료` 열은 `done/due` — `required === true` 항목만 센다(표의 진행률과 같음).
- 제목 `{year}년 법정의무교육 수료 현황`. 부제: `출력일 {YYYY-MM-DD} · {대상 범위} {N}명` (+ 검색어가 있으면 ` · 검색 ‘{query}’`). 대상 범위 문구: `12월 근무자` / `올해 서비스 제공 전체`.
- A4 가로, `thead{display:table-header-group}`, `tr{break-inside:avoid}`. 열람 비밀번호·인쇄 기록 없음. 인쇄 후 iframe 제거.
- 버튼 문구 `수료 현황 인쇄`(아이콘 `Printer`), 계정 일괄 인쇄 버튼 앞에 둔다.

## Review Focus

- 교육 항목을 저장하지 않은 연도(기본 13개) — 13개 항목 열이 A4 가로에서 가로로 넘치지 않아야 한다: Task 2 CSS에서 `table-layout:fixed`, 항목 열 글씨 9–10px, 항목명 줄바꿈.
- 생년월일 없는 사람 + 보수교육(`birthYear`) — `생년 확인`이 찍히고 진행률 분모에 안 들어가야 한다: Task 1 테스트.
- 이름·비고에 `<`, `&` 같은 문자 — 마크업이 깨지지 않아야 한다: `renderToStaticMarkup`이 이스케이프하므로 문자열로 HTML을 조립하지 말 것(Task 2).
- 저장 전 입력이 있는 상태 — 버튼이 비활성이어야 한다: Task 2 UI 테스트.
- 센터 대면 교육으로 입력된 수료(`method: 'center'`) — `센터 대면`으로 찍혀야 한다: Task 1 테스트.

---

### Task 1: 칸 판정·진행률 순수 함수

**Files:**
- Create: `src/lib/staff-training-print.ts`
- Test: `tests/staff-training-print.test.mjs`

**Interfaces:**
- Produces:
  - `export type CompletionMethod = 'online' | 'center' | 'other'`
  - `export type CompletionEntry = { date: string; method: CompletionMethod }`
  - `export type CompletionCell = { kind: 'done' | 'missing' | 'unknown' | 'none'; text: string }`
  - `export function completionCell(entry: CompletionEntry | null, required: boolean | null | undefined): CompletionCell`
  - `export function completionProgress(itemIds: string[], required: Record<string, boolean | null>, entryOf: (itemId: string) => CompletionEntry | null): { done: number; due: number }`

- [ ] **Step 1: Write the failing test** (`tests/staff-training-print.test.mjs`, `node:test` + `assert/strict`, import from `../src/lib/staff-training-print.ts`)

```js
test('a completed item shows month.day and the method', () => {
  assert.deepEqual(completionCell({date:'2026-03-02',method:'online'}, true), {kind:'done',text:'03.02 온라인'});
  assert.deepEqual(completionCell({date:'2026-11-20',method:'center'}, false), {kind:'done',text:'11.20 센터 대면'});
  assert.deepEqual(completionCell({date:'2026-04-05',method:'other'}, null), {kind:'done',text:'04.05 기타'});
});
test('without a completion: required → 미수료, unknown birth year → 생년 확인, otherwise —', () => {
  assert.deepEqual(completionCell(null, true), {kind:'missing',text:'미수료'});
  assert.deepEqual(completionCell(null, null), {kind:'unknown',text:'생년 확인'});
  assert.deepEqual(completionCell(null, false), {kind:'none',text:'—'});
  assert.deepEqual(completionCell(null, undefined), {kind:'none',text:'—'});
});
test('progress counts only required items', () => {
  const entries = {a:{date:'2026-01-02',method:'online'}, c:{date:'2026-01-03',method:'online'}};
  assert.deepEqual(completionProgress(['a','b','c','d'], {a:true,b:true,c:false,d:null}, id => entries[id] ?? null), {done:1,due:2});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/staff-training-print.test.mjs`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement both functions in `src/lib/staff-training-print.ts`** — method labels `{online:'온라인',center:'센터 대면',other:'기타'}`, date text `date.slice(5).replace('-', '.')`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/staff-training-print.test.mjs`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/staff-training-print.ts tests/staff-training-print.test.mjs
git commit -m "ADD 법정의무교육 수료 현황 인쇄용 칸 판정·진행률 함수"
```

### Task 2: 화면 버튼과 인쇄 시트

**Files:**
- Modify: `src/StaffTraining.tsx` (PageHeading 버튼 줄 ~131, `status()` ~117, 파일 끝 `printAccounts` 옆에 새 함수)
- Modify: `tests/staff-training-ui.mjs` (계정 일괄 인쇄 블록 ~107 앞)
- Modify: `docs/staff-training.md` (`## 수료 입력` 다음에 `## 수료 현황 인쇄` 절)

**Interfaces:**
- Consumes: `completionCell`, `completionProgress` (Task 1)
- Produces: `async function printCompletions(year: number, scopeLabel: string, query: string, items: Item[], rows: { worker: Worker; entryOf: (itemId: string) => CompletionEntry | null }[]): Promise<void>` (파일 내부 함수)

- [ ] **Step 1: Write the failing UI test** — `2건 한 번에 저장` 직전(저장 전 입력이 있는 상태)에 버튼 비활성을 확인하고, 계정 일괄 인쇄 블록 바로 앞(iframe 가로채기 MutationObserver 설치 직후)에 인쇄 내용을 확인한다:

```js
// pending 상태 (bar가 보이는 동안)
assert(await page.getByRole('button',{name:'수료 현황 인쇄',exact:true}).isDisabled(),'blocked while unsaved');
// 저장·센터 교육 이후
await page.getByRole('button',{name:'수료 현황 인쇄',exact:true}).click();
const status=(await page.evaluate(()=>window.__printed)).join('');
for(const text of [`${year}년 법정의무교육 수료 현황`,worker,'03.02 온라인','04.05 기타','미수료','12월 근무자 1명'])assert(status.includes(text),`completion sheet has ${text}`);
await page.evaluate(()=>{window.__printed=[];});
```
(계정 인쇄 검사 `sheet`가 이 시트를 섞어 읽지 않도록 위처럼 비운다. 모바일(390px) 반복에서는 성희롱 항목이 1440 회차에 이미 저장돼 있으므로 텍스트 검사는 데스크톱 회차에서만 하거나, 두 회차 모두 참인 항목만 쓴다.)

- [ ] **Step 2: Run to verify it fails**

Run: `WORK_UI_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/staff-training-ui.mjs`
Expected: FAIL — `수료 현황 인쇄` 버튼을 찾지 못함

- [ ] **Step 3: Implement**
  - `status()`를 `completionProgress(items.map(i => i.id), worker.required, id => entryOf(worker, id))`로 바꾼다(같은 결과, 한 기준).
  - PageHeading에 버튼: `disabled={busy || loading || !workers.length || pendingCount > 0}`, `title={pendingCount ? '저장 후 인쇄해 주세요.' : undefined}`, 클릭 → `printCompletions(year, scope === 'december' ? '12월 근무자' : '올해 서비스 제공 전체', query.trim(), items, workers.map(w => ({ worker: w, entryOf: id => entryOf(w, id) })))`.
  - `printCompletions`: `renderToStaticMarkup`으로 제목·부제·표를 만들고, 칸은 `<td className={cell.kind}>{cell.text}</td>`, `생년`은 `worker.birthDate.slice(0, 4)`. iframe 생성·`onload`에서 print·`afterprint`와 5분 타임아웃에 제거하는 부분은 `printAccounts`와 같으니, 둘이 공유하는 `printSheet(title: string, css: string, markup: string)` 헬퍼로 뽑아 `printAccounts`도 그걸 쓰게 한다.
  - 시트 CSS(`completionPaperCss`): `accountPaperCss` 톤(남색 #1f2d4d 제목, #e8ecf4 헤더) + `@page{size:A4 landscape;margin:8mm}`, `table-layout:fixed`, 항목 칸 10px 가운데 정렬·`word-break:keep-all`, `.missing{color:#a3261b;font-weight:700;background:#fbe1de}`, `.unknown{color:#7a5200}`, `.none{color:#999}`, `thead{display:table-header-group}`, `tr{break-inside:avoid}`, No 4% · 이름 8% · 생년 5% · 수료 5%.
  - `docs/staff-training.md`에 절 추가: 표에 보이는 사람의 교육별 수료일·방법을 A4 가로로 인쇄, 칸 문구 규칙, 저장 전 입력이 있으면 막힘.

- [ ] **Step 4: Verify**

Run: `node --test tests/staff-training-print.test.mjs tests/staff-training.test.mjs && npm run typecheck && WORK_UI_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/staff-training-ui.mjs`
Expected: 모든 node 테스트 PASS, typecheck 오류 없음, UI 테스트 `PASS: ...` 출력(기존 계정 일괄 인쇄 검사 포함).

- [ ] **Step 5: Commit**

```bash
git add src/StaffTraining.tsx tests/staff-training-ui.mjs docs/staff-training.md
git commit -m "ADD 법정의무교육 수료 현황 인쇄: 표에 보이는 요양보호사의 교육별 수료일·방법을 A4 가로 표로 인쇄"
```
