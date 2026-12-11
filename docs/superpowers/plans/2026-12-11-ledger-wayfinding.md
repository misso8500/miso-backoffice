# 장부 스타일·길 찾기 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 50대 직원이 PC·휴대폰에서 길을 잃지 않게: 장부 색·큰 글씨, 펼친 사이드바·휴대폰 아래쪽 탭, `그룹 › 화면` 위치 표시, 화면마다 '이 화면에서 하는 일', 뒤로 가기 = 이전 화면.

**Architecture:** `:root` 변수 값을 장부 팔레트·큰 글자로 바꾸고, 화면 CSS의 보라색 직접 값은 스크립트로 한 번에 변수로 바꾼다. 메뉴·위치·탭·안내의 이름은 `src/lib/navigation.ts` 한 표에서 나온다. App의 `setActiveView`가 유일한 이동 관문이고, 뒤로 가기와 휴대폰 탭도 그것을 거친다.

**Tech Stack:** React 18 + TypeScript + Vite, plain CSS, `lucide-react` 아이콘, `node --test`(Node 25, `.ts` 직접 import), Playwright(`playwright-core` + 로컬 Chrome) UI 스크립트.

> **2026-12-11 QA 후 변경:** Task 1~3(장부 색·공통 스타일·보라색 일괄 치환)은 QA에서 "색만 바뀌고 시인성은 개선되지 않음, 서비스 관리 표·버튼 깨짐"으로 판정되어 되돌렸다(`4702e4b`). **색은 지금 보라 팔레트를 유지한다.** 남은 순서: Task 4 → 11(되돌린 것 중 색 아닌 부분 다시) → 5 → 6 → 7 → 8 → 10(시범 화면 시인성) → 9. 아래 Task 1~3 본문은 기록으로만 남긴다.

**Spec:** `docs/superpowers/specs/2026-12-11-ledger-wayfinding-design.md` (설계서 6장 1~3단계와 5단계를 이 계획이 다룬다. 6장 4단계 '화면별 직접 쓴 색 정리'는 화면별로 따로 계획한다.)

## Global Constraints

- **색은 지금 `:root` 보라 팔레트 그대로 쓴다(QA 결정).** 새 색이 필요하면 `:root`에 역할 이름으로 더한다. 모든 화면에 걸리는 전역 버튼·표 규칙을 새로 만들지 않는다(Task 2 실패 원인).
- **화면 확인 단계(모든 Task):** 구현자는 바뀐 화면의 PC 1440·휴대폰 390 스크린샷을 남기고 보고서에 경로를 적는다. 컨트롤러는 스크린샷을 직접 보고, 깨진 화면·섞인 색·늘어난 버튼이 있으면 완료로 치지 않는다. 숫자 검사(글자 크기·대비)만으로 통과시키지 않는다.

- 업무 로직·API·DB·표의 열 구성은 바꾸지 않는다.
- 인쇄·A4 서식(`paper`·`print`가 이름에 든 CSS, `@media print` 블록, `StaffCounselingPaper.css`, `StaffRecordPrint.tsx`)은 바꾸지 않는다.
- 버튼 이름·자리를 바꾸지 않는다(제목·바 이름 변경은 설계서 4-3 목록만).
- 색은 `:root` 변수만 쓴다. `tests/design-tokens.test.mjs`의 `LIMITS`는 늘리지 않고, 줄어들면 새 개수로 낮춘다.
- 글자 최소 14px. 표 밖 버튼·단독 입력칸 높이 44px 이상(620px 이하 48px). 표 칸 안 체크박스 22px, 칸 안 버튼 32px 이상.
- 둥근 모서리 8px(시트만 16px). 그림자는 시트·대화상자에만.
- PC = 621px 이상, 휴대폰 = 620px 이하(기존 `wideScreen` 기준과 같음).
- 움직임은 짧게, `prefers-reduced-motion: reduce`에서는 없음.
- 커밋 메시지는 저장소 관례(`ADD`/`FIX`/`CHANGE` + 한국어 요약) + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**테스트 실행:**
- 단위: `node --test tests/<name>.test.mjs`
- UI: `WORK_UI_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/<name>-ui.mjs` (출력 끝 `PASS: …`)
- 전체 단위: `node --test tests/*.test.mjs` (기존 실패 1건: 본인부담금 테스트. 그 외 실패 0)
- 타입·빌드: `npm run build`

## Review Focus

1. **저장 안 한 입력이 있는 화면에서 휴대폰 탭·시트·뒤로 가기로 이동** → 메뉴 클릭과 똑같이 확인을 띄우고, 취소하면 화면·주소·기록이 그대로여야 한다. (Task 6·7 UI 테스트)
2. **긴 이름·넓은 표가 커진 글씨로 휴대폰 폭을 넘침** → 페이지 전체 가로 넘침 없이 표 영역만 가로로 밀리고 이름 열은 고정. (Task 2 UI 테스트의 `scrollWidth` 검사)
3. **휴대폰 아래쪽 탭이 고정 저장 바·마지막 입력칸을 가림** → 맨 아래까지 스크롤했을 때 저장 바와 마지막 행이 탭 위에 보인다. (Task 6 UI 테스트)
4. **주소에 모르는 `?view=` 값, 또는 새로고침** → 기본 화면(`recipients`)으로 열리고 오류가 없다. 아는 값이면 그 화면이 열린다. (Task 7 단위·UI 테스트)
5. **안내 상자를 접은 뒤 새로고침·다른 화면 다녀오기** → 그 화면만 접힌 채 유지, 다른 화면은 펼침. `localStorage` 막힌 브라우저에서도 오류 없이 펼친 상태. (Task 8 UI·단위 테스트)

---

### Task 1: 장부 색·글자 변수와 대비 검사 — ❌ 되돌림(4702e4b), 다시 하지 않음

**Files:**
- Modify: `src/styles.css` (`:root` 블록)
- Modify: `src/PageHeading.css` (직접 쓴 색 → 변수)
- Modify: `tests/design-tokens.test.mjs`

**Interfaces:**
- Produces: 아래 표의 `:root` 변수 값과 새 변수 `--surface-success`, `--surface-warning`, `--surface-danger`, `--radius: 8px`, `--radius-sheet: 16px`, `--control-height: 44px`, `--tabbar-height: 64px`. 이후 모든 Task가 이 이름을 쓴다.

`:root` 값 (기존 이름 유지, 값만 교체):

| 변수 | 값 | 변수 | 값 |
|---|---|---|---|
| `color` | `#1d232b` | `background` | `#fbfcfd` |
| `--border` | `#8fa1b5` | `--surface` | `#ffffff` |
| `--surface-blue` | `#f1f4f7` | `--surface-blue-strong` | `#e9eef4` |
| `--surface-yellow` | `#fff4d6` | `--muted` | `#4a5562` |
| `--accent` | `#1f4e8c` | `--accent-strong` | `#1f4e8c` |
| `--accent-soft` | `#e8eef6` | `--sub-accent` | `#1f4e8c` |
| `--sub-accent-strong` | `#1d232b` | `--shadow` | `0 12px 32px rgba(29,35,43,.14)` |
| `--text-strong` | `#1d232b` | `--text-accent` | `#1f4e8c` |
| `--text-secondary` `--text-quiet` `--text-tertiary` `--text-neutral` | `#4a5562` | `--on-accent` | `#ffffff` |
| `--accent-deep` | `#173b6b` | `--line-soft` | `#c9d3de` |
| `--line` | `#8fa1b5` | `--line-strong` | `#5f7186` |
| `--line-accent` | `#1f4e8c` | `--surface-tint` | `#f4f7fa` |
| `--surface-tint-strong` | `#e9eef4` | `--surface-selected` | `#dfe8f3` |
| `--success-text` | `#1e6b3a` | `--danger-text` | `#b3261e` |
| `--warning-text` | `#8a5a00` | `--surface-success` | `#e6f2ea` |
| `--surface-warning` | `#fff4d6` | `--surface-danger` | `#fbeaea` |

글자: `--text-caption 14px`, `--text-small 15px`, `--text-body 16px`, `--text-emphasis 17px`, `--text-subtitle 18px`, `--text-title 20px`, `--text-section 22px`, `--text-heading 26px`, `--text-display 30px`.

- [ ] **Step 1: 실패하는 테스트 추가** (`tests/design-tokens.test.mjs`)

```js
test('ledger text colors stay readable on paper and white', () => {
  const root = readRoot(); // parse `--name: value` pairs of the :root block in src/styles.css
  for (const name of ['--text-strong','--text-accent','--text-secondary','--text-quiet','--text-tertiary','--text-neutral','--muted','--accent','--success-text','--danger-text'])
    for (const bg of ['#ffffff','#fbfcfd','#e9eef4']) assert.ok(contrast(root[name], bg) >= 4.5, `${name} on ${bg}`);
  assert.ok(contrast(root['--warning-text'], root['--surface-warning']) >= 4.5);
  assert.ok(contrast(root['--success-text'], root['--surface-success']) >= 4.5);
  assert.ok(contrast(root['--danger-text'], root['--surface-danger']) >= 4.5);
});
test('screen type scale never goes below 14px', () => {
  const root = readRoot();
  for (const name of ['--text-caption','--text-small','--text-body','--text-emphasis']) assert.ok(parseFloat(root[name]) >= 14, name);
  assert.equal(root['--text-body'], '16px');
});
```
`contrast(a,b)`는 WCAG 상대휘도 공식(sRGB 선형화, `(L1+.05)/(L2+.05)`)으로 같은 파일에 둔다.

- [ ] **Step 2: 실패 확인** — `node --test tests/design-tokens.test.mjs` → FAIL (`--text-tertiary on #ffffff`, `--text-caption`)
- [ ] **Step 3: `:root`를 위 표대로 교체**, `PageHeading.css`의 `#39333f`·`#78717f`·`#e5dfed`·`#6f5a9f`를 `--text-strong`·`--text-secondary`·`--line`·`--accent`로 바꾼다. 제목 아래 선은 `2px solid var(--text-strong)`.
- [ ] **Step 4: 통과 확인** — `node --test tests/design-tokens.test.mjs` → PASS. 출력된 `hexColors`가 `LIMITS`보다 작으면 `LIMITS`를 그 값으로 낮춘다.
- [ ] **Step 5: 커밋** — `CHANGE 장부 색·큰 글씨 변수와 대비 검사`

---

### Task 2: 표·버튼 공통 스타일과 넓은 표 가로 스크롤 — ❌ 되돌림(4702e4b), 다시 하지 않음

**Files:**
- Modify: `src/styles.css` (공통 버튼·입력·표 규칙, 맨 끝 `/* ledger common */` 구역)
- Modify: `src/RecipientPeriodicChecks.tsx`, `src/StaffTraining.tsx`, `src/WorkVisits.tsx`(월간 명단), `src/Payroll.tsx`: 넓은 표를 `<div className="ledger-scroll">`로 감싼다
- Create: `tests/ledger-style-ui.mjs`

**Interfaces:**
- Consumes: Task 1 변수.
- Produces: 클래스 `.ledger-scroll`(가로 스크롤 + 안의 표 첫 열 `position: sticky; left: 0`). 공통 버튼 클래스 이름은 기존 것(`secondary-button`, `primary-button`, `danger-button`, `warning-button`) 유지.

규칙: `button, input, select, textarea`(표 밖) `min-height: var(--control-height)`, `border-radius: var(--radius)`; 620px 이하 `--control-height: 48px`. 주요 버튼 파랑 면 흰 글씨, 보조 흰 면 `1.5px solid var(--text-strong)`, 삭제 `var(--danger-text)` 테두리·글씨. `table` 바깥 `1.5px solid var(--text-strong)`, `th, td` 칸 선 `1px solid var(--line)`, `th` 면 `var(--surface-tint-strong)`, 행 높이 40px. `td input[type=checkbox]` 22px, `td button` `min-height: 32px`. 카드·패널의 `box-shadow`는 없애고 테두리 `1px solid var(--line)`로, 그림자는 대화상자(`dialog`)와 Task 6 시트에만 `var(--shadow)`. 인쇄용 선택자는 건드리지 않는다.

- [ ] **Step 1: 실패하는 UI 테스트 작성** (`tests/ledger-style-ui.mjs`, `tests/top-navigation-ui.mjs`의 서버·인증 준비 방식 복사, fixture `tests/fixtures/center-practice-ui.html`)
  - 1440·390 폭에서 법정의무교육과 정기 평가 현황을 연다.
  - `getComputedStyle(document.body).fontSize === '16px'`
  - 표 밖 `저장` 버튼 높이 ≥ 44(390폭 ≥ 48)
  - 표 칸 체크박스 너비 ≥ 22
  - 390폭: `document.documentElement.scrollWidth <= innerWidth + 2`, `.ledger-scroll`의 `scrollWidth > clientWidth`, 가로 스크롤 후 첫 열 `getBoundingClientRect().left`가 스크롤 전과 같음
  - 끝에 `console.log('PASS: ledger common styles')`
- [ ] **Step 2: 실패 확인** — UI 명령 → FAIL(글자 14px 또는 체크박스 18px)
- [ ] **Step 3: 공통 규칙과 `.ledger-scroll` 구현, 네 화면 표 감싸기**
- [ ] **Step 4: 통과 확인** — UI 명령 → `PASS: ledger common styles`. 기존 `node tests/staff-training-ui.mjs`, `node tests/recipient-periodic-checks-ui.mjs`(인쇄 포함)도 PASS.
- [ ] **Step 5: 커밋** — `CHANGE 장부 표·버튼 공통 스타일, 넓은 표 가로 스크롤과 이름 열 고정`

---

### Task 3: 보라색 직접 값 한 번에 변수로 바꾸기 — ❌ 되돌림(4702e4b), 다시 하지 않음

**Files:**
- Create: `scripts/ledger-recolor.mjs` (함수 export + CLI)
- Create: `tests/ledger-recolor.test.mjs`
- Modify: 스크립트 실행 결과로 `src/*.css`(인쇄 파일 제외)

**Interfaces:**
- Produces: `export function recolorCss(css: string): { css: string; replaced: number }`. CLI `node scripts/ledger-recolor.mjs --write`는 `src/`의 화면 CSS(`/paper|print/i` 파일 제외)에 적용하고 파일별 개수를 출력한다.

알고리즘 (테스트가 정하지 않는 부분):
- 대상: `property: value` 선언 안의 `#rgb`/`#rrggbb` 중 **보라 계열**(HSL 색상 245°~330°, 채도 ≥ 8%). 회색·빨강·초록·노랑은 그대로 둔다. `:root` 블록, `--변수` 선언, `@media print { … }` 블록, 주석은 건드리지 않는다.
- 바꿀 변수는 속성과 밝기(HSL L)로 고른다.

| 속성 | L ≥ 90% | 70% ≤ L < 90% | L < 70% |
|---|---|---|---|
| `color`, `fill`, `stroke` | `var(--text-secondary)` | `var(--text-secondary)` | 채도 ≥ 25%면 `var(--text-accent)`, 아니면 L ≥ 40%는 `var(--text-secondary)`, L < 40%는 `var(--text-strong)` |
| `background*` | `var(--surface-tint)` | `var(--surface-tint-strong)` | `var(--accent)` |
| `border*`, `outline*` | `var(--line-soft)` | `var(--line)` | `var(--line-strong)` (채도 ≥ 25%면 `var(--line-accent)`) |
| `box-shadow`, 그 밖 | `var(--line-soft)` | `var(--line)` | `var(--line-strong)` |

- [ ] **Step 1: 실패하는 테스트** (`tests/ledger-recolor.test.mjs`)

```js
import {recolorCss} from '../scripts/ledger-recolor.mjs';
test('purple values become ledger variables by property and lightness', () => {
  const {css, replaced} = recolorCss('.a{color:#796a87;background:#f0ebf5;border:1px solid #ded5e8}.b{color:#9b4c58;background:#eaf5ee}');
  assert.equal(css, '.a{color:var(--text-secondary);background:var(--surface-tint);border:1px solid var(--line)}.b{color:#9b4c58;background:#eaf5ee}');
  assert.equal(replaced, 3);
});
test('dark saturated purple text becomes the accent, dark purple fill becomes the accent surface', () => {
  assert.equal(recolorCss('.x{color:#76549b;background:#6f5a9f}').css, '.x{color:var(--text-accent);background:var(--accent)}');
});
test(':root, custom properties, print blocks and comments are left alone', () => {
  const src = ':root{--a:#796a87}.y{--b:#796a87}/* #796a87 */@media print{.z{color:#796a87}}';
  assert.deepEqual(recolorCss(src), {css: src, replaced: 0});
});
```
- [ ] **Step 2: 실패 확인** — `node --test tests/ledger-recolor.test.mjs` → FAIL (모듈 없음)
- [ ] **Step 3: `recolorCss`와 CLI 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 적용** — `node scripts/ledger-recolor.mjs --write` 실행, `node --test tests/design-tokens.test.mjs`의 `hexColors`가 줄었는지 보고 `LIMITS.hexColors`를 새 값으로 낮춘다. `npm run build` 통과. `git diff --stat`에 인쇄 파일이 없어야 한다.
- [ ] **Step 6: 커밋** — `CHANGE 화면 CSS의 보라색 직접 값을 장부 변수로 일괄 치환`

---

### Task 4: 이름표 한 곳, 메뉴 이름 = 화면 제목, 위치 표시

**Files:**
- Create: `src/lib/navigation.ts`
- Create: `tests/navigation.test.mjs`
- Modify: `src/App.tsx`(현재 화면 바), `src/WorkHub.tsx`(바), `src/StaffRecords.tsx`(바), `src/WorkVisits.tsx`·`src/WorkRfid.tsx`·`src/WorkQuickMemos.tsx`·`src/App.tsx`(근로계약)의 `PageHeading title`, `src/CopayManagement.tsx`(제목 치환), `src/RecipientServiceMonth.tsx`(제목), `src/Payroll.tsx`(`PageHeading` 추가), `src/NavigationTabs.css`(바 색)
- Modify: 바 이름을 찾는 기존 UI 테스트의 문자열(`tests/*-ui.mjs`에서 `'라운딩 관리'`, `'RFID 업무 관리'`, `'근로계약 관리'`, `'방문요양 서비스 관리'`, `'본인부담금 관리'` 검색)

**Interfaces:**
- Produces:
```ts
export type ViewId = 'work'|'recipientServices'|'staffServiceConnections'|'visits'|'rfid'|'copay'|'recipients'|'prospects'|'periodicChecks'|'staffDirectory'|'employmentContracts'|'records'|'staffCounseling'|'training'|'payroll'|'institution';
export type NavGroup = { id: 'work'|'month'|'recipient'|'staff'|'docs'; title: string; tabLabel: string; icon: 'House'|'CalendarDays'|'UserRound'|'Users'|'FolderOpen'; views: ViewId[] };
export const navGroups: NavGroup[];
export const viewTitles: Record<ViewId, string>;
export function groupOf(view: ViewId): NavGroup;
export function locationLabel(view: ViewId): { group: string; screen: string };
export function isViewId(value: unknown): value is ViewId;
```
값: 그룹·순서·탭 이름은 설계서 4-3 표 그대로(`센터 업무/센터업무`, `이번 달 방문요양/이번 달`, `수급자/수급자`, `직원/직원`, `기관 서류/서류`). `viewTitles`: work `센터 업무`, recipientServices `서비스 관리`, staffServiceConnections `서비스 매칭`, visits `라운딩`, rfid `RFID 확인`, copay `본인부담금`, recipients `수급자 기초정보`, prospects `잠재고객 관리`, periodicChecks `정기 평가 현황`, staffDirectory `직원 기초정보`, employmentContracts `근로계약서`, records `상근 근로자 관리`, staffCounseling `직원 상담일지`, training `법정의무교육`, payroll `급여대장`, institution `기관 연락처·공문 서식`.

- [ ] **Step 1: 실패하는 테스트** (`tests/navigation.test.mjs`)
```js
test('every view belongs to exactly one group, in menu order', () => {
  assert.deepEqual(navGroups.map(g=>g.tabLabel), ['센터업무','이번 달','수급자','직원','서류']);
  assert.deepEqual(navGroups[1].views, ['recipientServices','staffServiceConnections','visits','rfid','copay']);
  assert.deepEqual(navGroups.flatMap(g=>g.views).sort(), Object.keys(viewTitles).sort());
});
test('location label is group › screen with menu names', () => {
  assert.deepEqual(locationLabel('training'), {group:'직원', screen:'법정의무교육'});
  assert.deepEqual(locationLabel('visits'), {group:'이번 달 방문요양', screen:'라운딩'});
});
test('isViewId rejects unknown values', () => { assert.equal(isViewId('training'), true); assert.equal(isViewId('admin'), false); assert.equal(isViewId(undefined), false); });
```
- [ ] **Step 2: 실패 확인** — `node --test tests/navigation.test.mjs` → FAIL
- [ ] **Step 3: `navigation.ts` 구현.** App의 `activeView` 타입을 `ViewId`로 바꾼다.
- [ ] **Step 4: 위치 표시.** `LocationBar({ view, children? })` 컴포넌트를 `src/LocationBar.tsx`에 만든다: `<div className="app-navigation-bar" role="region" aria-label="현재 화면"><p className="location-label"><span>{group}</span> › <strong>{screen}</strong></p>{children}</div>`. App의 바, WorkHub·StaffRecords의 바를 이것으로 바꾸고 기존 하위 탭·날짜 버튼은 `children`으로 그대로 넣는다. 이제 `work`·`records`에서도 바가 나오되 App은 그 두 화면에서 자기 바를 그리지 않는다(지금처럼). 바 색은 지금 보라 바를 그대로 두고, 그룹은 `var(--text-secondary)`, 화면은 `var(--text-strong)` 굵게만 구분한다.
- [ ] **Step 5: 제목 맞추기** — 위 Files 목록의 제목을 `viewTitles` 값으로 바꾼다(`PageHeading title={viewTitles.visits}`처럼). 본인부담금은 iframe 안 `<h1>본인부담금 관리</h1>` 치환을 `본인부담금`으로. 포스트잇 보드의 `PageHeading` 제목 `이 달의 할 일`은 `센터 업무`로 하고 보드 영역 위 소제목 `<h2>이 달의 할 일</h2>`을 둔다.
- [ ] **Step 6: 통과 확인** — `node --test tests/navigation.test.mjs` PASS, `npm run build` PASS, 이름을 고친 기존 UI 테스트(`work-visits-ui`, `work-rfid-ui`, `center-work-ui`, `staff-records-ui`, `copay-ui`, `recipient-service-month-ui`) PASS.
- [ ] **Step 7: 커밋** — `CHANGE 메뉴 이름과 화면 제목 통일, 현재 화면 바를 그룹 › 화면 위치 표시로`

---

### Task 5: PC 사이드바 항상 펼침, 메뉴를 이름표에서 그리기

**Files:**
- Modify: `src/App.tsx` (사이드바 nav 영역, 약 1288~1405행), `src/SidebarGroup.tsx`, `src/dev-sidebar.css`, `src/TopNavigation.css`
- Modify: `tests/top-navigation-ui.mjs`

**Interfaces:**
- Consumes: `navGroups`, `viewTitles`, `ViewId` (Task 4).
- Produces: App 안 `function goTo(view: ViewId): boolean` — 기존 메뉴 버튼들이 하던 정리(`setSelectedRecipientId(null)`, `setSelectedEmploymentContractId(null)`, 생성 패널 닫기 등)와 `records` 저장 전 확인을 모두 `setActiveView` 앞뒤로 모은다. `setActiveView`는 이동했으면 `true`, 막혔으면 `false`를 돌려주게 바꾼다. Task 6·7이 `goTo`를 쓴다.

- [ ] **Step 1: 테스트 수정** (`tests/top-navigation-ui.mjs`) — 사이드바(기본) 모드 1440폭에서: 그룹 제목이 `button`이 아니고(`menu.getByRole('button',{name:'직원',exact:true})` 개수 0), `법정의무교육`·`라운딩`·`급여대장` 버튼이 클릭 없이 보임; 메뉴로 법정의무교육을 누르면 그 버튼이 `aria-current="page"`이고 위치 바 글이 `직원 › 법정의무교육`. 상단 탭 모드 기존 검사는 유지. 휴대폰 분기는 Task 6에서 바꾸므로 이 Task에서는 건드리지 않는다.
- [ ] **Step 2: 실패 확인** — `node tests/top-navigation-ui.mjs` → FAIL(그룹 버튼 존재)
- [ ] **Step 3: 구현** — 메뉴 버튼을 `navGroups.map`으로 그린다. 버튼마다 기존 onClick의 화면별 추가 동작(예: 수급자 화면의 필터 초기화)을 빠짐없이 `goTo` 안 `switch`로 옮긴다(옮기기 전 기존 onClick을 하나씩 대조). `SidebarGroup`은 상단 탭 모드가 아니면 제목을 `<h2 className="sidebar-group-title">`로 그리고 항목을 늘 보이게 한다. **위계(QA 지적):** 그룹 제목은 `--text-section` 굵기 800 + 위 여백·구분선으로 하위 메뉴와 확실히 다르게, 하위 메뉴는 들여쓰기 + 보통 굵기. 따로 떠 있는 `센터 운영` 라벨은 없앤다. 지금 화면 버튼: `var(--accent-strong)` 면, `var(--on-accent)` 글씨, `box-shadow: inset 4px 0 0 var(--accent-deep)`. 1440 스크린샷을 남긴다.
- [ ] **Step 4: 통과 확인** — `node tests/top-navigation-ui.mjs` PASS, `node tests/center-work-ui.mjs`·`node tests/recipient-directory-ui.mjs` PASS(메뉴 이동 회귀)
- [ ] **Step 5: 커밋** — `CHANGE PC 사이드바 그룹을 항상 펼치고 메뉴를 이름표에서 그림`

---

### Task 6: 휴대폰 아래쪽 탭과 화면 목록 시트

**Files:**
- Create: `src/MobileTabBar.tsx`, `src/MobileTabBar.css`
- Modify: `src/App.tsx`(휴대폰에서 `app-header` 숨김, `MobileTabBar` 그리기), `src/styles.css`(620px 이하 `.app-header{display:none}`, `.main-content{padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom))}`), 아래쪽 고정 저장 바(`src/WorkHub.css`의 `.work-detail-savebar` 등 `position: sticky; bottom: 0`인 것) 620px 이하에서 `bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom))`
- Create: `tests/mobile-navigation-ui.mjs`
- Modify: `tests/top-navigation-ui.mjs`(휴대폰 분기: 쌓인 메뉴 대신 `app-header` 숨김 확인으로)

**Interfaces:**
- Consumes: `navGroups`, `viewTitles`, `groupOf` (Task 4), `goTo` (Task 5).
- Produces:
```ts
export default function MobileTabBar(props: {
  active: ViewId;
  sheetGroup: NavGroup['id'] | null;          // App이 상태를 가진다(Task 7이 뒤로 가기와 묶는다)
  onOpenSheet: (group: NavGroup['id'] | null) => void;
  onGo: (view: ViewId) => boolean;             // = goTo
  account: { name: string; email: string; onSignOut: () => void };
}): JSX.Element
```
동작: `nav aria-label="아래쪽 메뉴"`에 탭 버튼 5개(아이콘 `lucide-react` 이름은 `NavGroup.icon`, 글씨 `tabLabel`, 지금 그룹은 `aria-current="true"` + `var(--accent-strong)` 면·`var(--on-accent)` 글씨). 화면이 하나인 그룹은 `onGo` 바로. 그 밖은 `onOpenSheet(id)` → `role="dialog" aria-label="{title} 화면 목록"` 시트: 화면 버튼들(지금 화면은 `✓ {이름} (지금 화면)`), 맨 아래 계정 이름·`로그아웃`. 화면 버튼 → `onGo(view)`가 `true`면 `onOpenSheet(null)`. 바깥 덮개 클릭·Esc → 닫힘. 621px 이상에서는 그리지 않는다(`wideScreen`).

- [ ] **Step 1: 실패하는 UI 테스트** (`tests/mobile-navigation-ui.mjs`, 390×844)
  - 첫 화면 `PageHeading` 제목의 `boundingBox().y + height <= 844 - 64`(스크롤 없이 보임), `.app-header` 안 보임
  - `아래쪽 메뉴`의 `직원` 탭 → 시트 → `법정의무교육` → 시트 사라짐, 위치 바 `직원 › 법정의무교육`, `직원` 탭 `aria-current="true"`
  - `센터업무` 탭 → 시트 없이 `센터 업무` 화면
  - 시트의 `로그아웃` 버튼이 보임
  - 법정의무교육에서 칸 하나를 바꿔 저장 전 상태로 만들고 `이번 달` 탭 → `라운딩`: `page.once('dialog', d => d.dismiss())` → 위치 바 그대로 `직원 › 법정의무교육`, 시트는 열린 채
  - 저장 바 화면(센터 업무 상세 저장 바)을 맨 아래로 스크롤했을 때 저장 바 `bottom <= 아래쪽 메뉴 top`
  - `scrollWidth <= innerWidth + 2`
  - `PASS: mobile bottom tabs`
- [ ] **Step 2: 실패 확인** — UI 명령 → FAIL(`아래쪽 메뉴` 없음)
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `node tests/mobile-navigation-ui.mjs`, `node tests/top-navigation-ui.mjs` PASS
- [ ] **Step 5: 커밋** — `ADD 휴대폰 아래쪽 탭과 화면 목록 시트, 머리 영역 숨김`

---

### Task 7: 뒤로 가기 = 이전 화면

**Files:**
- Create: `src/lib/view-history.ts`
- Create: `tests/view-history.test.mjs`
- Modify: `src/App.tsx`(초기 화면을 주소에서, 이동 시 기록, `popstate` 처리), `tests/mobile-navigation-ui.mjs`(뒤로 가기 검사 추가)

**Interfaces:**
- Consumes: `isViewId`, `ViewId` (Task 4), `setActiveView(): boolean` (Task 5), 시트 상태 (Task 6).
- Produces:
```ts
export type HistoryEntry = { view: ViewId; sheet?: NavGroup['id'] };
export function viewFromSearch(search: string, fallback: ViewId): ViewId;      // ?view=training → 'training', 모르는 값·없음 → fallback
export function searchForView(search: string, view: ViewId): string;          // 다른 쿼리는 보존, view만 교체
export function useViewHistory(args: { view: ViewId; sheet: NavGroup['id'] | null; go: (view: ViewId) => boolean; closeSheet: () => void }): void;
```
`useViewHistory` 규칙:
- 첫 렌더: `history.replaceState({view}, '', searchForView(...))`.
- `view`가 바뀌었고 그 변경이 `popstate`에서 온 것이 아니면 `pushState({view})`.
- 시트가 열리면 `pushState({view, sheet})`. 시트를 버튼·바깥·Esc로 닫으면 `history.back()`으로 그 항목을 걷는다(`popstate`가 와도 이미 닫혀 있으면 무시).
- `popstate`: 열린 시트가 있으면 `closeSheet()`만. 아니면 `go(state.view)`; `false`(저장 전 확인 취소)면 `pushState({view: 현재})`로 기록을 되돌린다.

- [ ] **Step 1: 실패하는 단위 테스트**
```js
test('view comes from ?view= only when known', () => {
  assert.equal(viewFromSearch('?view=training','recipients'),'training');
  assert.equal(viewFromSearch('?view=admin','recipients'),'recipients');
  assert.equal(viewFromSearch('','recipients'),'recipients');
});
test('searchForView keeps other query values', () => {
  assert.equal(searchForView('?key=1&view=work','training'),'?key=1&view=training');
  assert.equal(searchForView('','visits'),'?view=visits');
});
```
- [ ] **Step 2: 실패 확인** — `node --test tests/view-history.test.mjs` → FAIL
- [ ] **Step 3: 구현.** App 초기 `activeView`는 `viewFromSearch(location.search, 'recipients')`.
- [ ] **Step 4: UI 검사 추가** (`tests/mobile-navigation-ui.mjs`, 그리고 1440폭 한 번)
  - 메뉴로 법정의무교육 → 라운딩, `page.goBack()` → 위치 바 `직원 › 법정의무교육`, 주소 `view=training`
  - 시트 연 상태에서 `goBack()` → 시트만 닫힘, 위치 그대로
  - 저장 전 상태에서 `goBack()` + 확인 취소 → 화면·주소 그대로, 다시 `goBack()` + 확인 수락 → 이전 화면
  - `?view=admin`으로 열기 → 수급자 기초정보, `pageerror` 없음
  - 새로고침 → 같은 화면
- [ ] **Step 5: 통과 확인** — 단위·UI 둘 다 PASS
- [ ] **Step 6: 커밋** — `ADD 뒤로 가기로 이전 화면 이동, 주소에 화면 기억`

---

### Task 8: '이 화면에서 하는 일' 안내 상자와 모든 화면 문구

**Files:**
- Create: `src/lib/screen-guides.ts`, `src/ScreenGuide.tsx`, `src/ScreenGuide.css`
- Create: `tests/screen-guides.test.mjs`, `tests/screen-guide-ui.mjs`
- Modify: `src/PageHeading.tsx`(`guide` 속성), 16개 화면의 `PageHeading` 호출(Task 4 목록 + 나머지), 본인부담금은 `src/App.tsx`에서 iframe 위에 `ScreenGuide`

**Interfaces:**
- Consumes: `ViewId` (Task 4).
- Produces:
```ts
export type ScreenGuideText = { steps: string[]; notHere?: string };     // steps 2~4개
export const screenGuides: Record<ViewId, ScreenGuideText>;
export function guideFolded(view: ViewId): boolean;                      // localStorage `miso.guide.<view>` === 'folded', 예외 시 false
export function setGuideFolded(view: ViewId, folded: boolean): void;     // 예외 무시
// ScreenGuide.tsx
export default function ScreenGuide({ view }: { view: ViewId }): JSX.Element
// PageHeading: 새 선택 속성 guide?: ViewId → 제목 아래 <ScreenGuide view={guide}/>
```
모양: `section aria-label="이 화면에서 하는 일"`, `var(--surface)` 면, `border: 1.5px solid var(--accent); border-left-width: 6px`, 제목 `이 화면에서 하는 일`(굵게, `--text-accent`), `<ol>` 단계, `notHere`가 있으면 `이 화면에서 하지 않는 일: …` 한 줄(`--text-secondary`). 오른쪽 위 `접기` 버튼(`aria-expanded`). 접히면 한 줄 버튼 `이 화면에서 하는 일 보기`.

문구 규칙: 화면마다 그 컴포넌트에 실제 있는 버튼·탭 이름을 굵게 쓰지 않고 `[저장]`처럼 대괄호로 쓴다. 한 단계 한 문장, 40자 안팎. 포털(롱텀케어·희망이음·스마트 장기요양)에서 하는 일은 `notHere`로. 각 화면 파일(예: `StaffTraining.tsx`, `RecipientPeriodicChecks.tsx`, `WorkVisits.tsx` …)을 읽고 쓴다. `docs/service design/가산-사회복지사-지원-개발기능서.md` 3장 표가 `notHere`의 근거다. 법정의무교육 예: `['수료한 칸을 눌러 수료일과 방식을 넣습니다.', '[저장]을 누르면 끝입니다.', '점검 때는 [인쇄]로 한 장에 뽑습니다.']`.

- [ ] **Step 1: 실패하는 단위 테스트** (`tests/screen-guides.test.mjs`)
```js
test('every screen has 2 to 4 short steps', () => {
  assert.deepEqual(Object.keys(screenGuides).sort(), Object.keys(viewTitles).sort());
  for (const [view, g] of Object.entries(screenGuides)) {
    assert.ok(g.steps.length >= 2 && g.steps.length <= 4, view);
    for (const s of g.steps) assert.ok(s.length <= 60, `${view}: ${s}`);
  }
});
test('every [button] named in a guide exists in that screen\'s source', () => { /* 화면→소스 파일 표를 테스트 안에 두고, 단계 속 [이름]마다 그 파일 텍스트에 이름이 들어 있는지 */ });
test('fold state falls back to open when storage throws', () => { /* globalThis.localStorage를 throw하는 객체로 바꾼 뒤 guideFolded('training') === false, setGuideFolded가 throw하지 않음 */ });
```
- [ ] **Step 2: 실패 확인** — `node --test tests/screen-guides.test.mjs` → FAIL
- [ ] **Step 3: 구현과 16개 화면 문구 작성, 각 화면 `PageHeading`에 `guide` 연결**
- [ ] **Step 4: UI 테스트** (`tests/screen-guide-ui.mjs`, 1440·390): 메뉴의 모든 화면을 차례로 열어 `region '이 화면에서 하는 일'` 또는 같은 이름의 `section`이 1개 보임. 법정의무교육에서 `접기` → 새로고침 → 접힌 채, 정기 평가 현황은 펼친 채. `PASS: screen guides`.
- [ ] **Step 5: 통과 확인** — 단위·UI PASS, `npm run build` PASS
- [ ] **Step 6: 커밋** — `ADD 화면마다 '이 화면에서 하는 일' 안내 상자와 접기`

---

### Task 9: 디자인원칙서 갱신과 전체 확인

**Files:**
- Modify: `docs/ui-style-conventions.md`(메뉴 위계에 "PC 항상 펼침 / 휴대폰 아래쪽 탭·시트 / 위치 바 / 뒤로 가기 / 이름은 `src/lib/navigation.ts`" 추가, 새 구역 `화면 안내 상자`)
- Modify: `docs/service design/가산-사회복지사-지원-개발기능서.md` 9-4 표에 진행 상태(1~4 중 이번에 끝난 것 ✅)

- [ ] **Step 1: 문서 갱신**
- [ ] **Step 2: 전체 확인** — `node --test tests/*.test.mjs`(실패는 기존 본인부담금 1건뿐), `npm run build`, 이 계획의 UI 테스트 4개(`ledger-style`, `mobile-navigation`, `top-navigation`, `screen-guide`)와 기존 UI 테스트 전부 PASS
- [ ] **Step 3: 스크린샷** — `TOP_NAV_SHOTS`처럼 환경변수 `LEDGER_SHOTS=<scratchpad 경로>`를 `mobile-navigation-ui`·`screen-guide-ui`에 두어 화면별 1440·390 스크린샷을 저장, 센터 공유용으로 사용자에게 경로를 알린다
- [ ] **Step 4: 커밋** — `CHANGE 디자인원칙서를 길 찾기 규칙으로 갱신`

---

### Task 10: 시범 화면 시인성 (서비스 매칭) — 승인 뒤 확대

**Files:** `src/StaffServiceConnections.tsx`, 그 화면 CSS(`src/dev-workspace.css` 등 실제로 이 화면을 칠하는 파일만), 필요하면 `src/styles.css` `:root`에 역할 변수 추가. Test: `tests/service-worker-matching-ui.mjs`에 검사 추가.

**목표(QA 지적 기준):** 서비스 매칭 한 화면에서만, 보라 팔레트 안에서
- 표: 머리글과 본문, 바깥 테두리와 칸 선이 한 체계로 보이게(바깥·머리글 아래 선만 진하게, 칸 선은 옅게 하나로). 이름 열만 다른 바탕 금지.
- 글씨: 본문·표 16px, 보조 14px 이상(이 화면 선택자에서만).
- 상태: '처리 중'·비활성 버튼이 무엇인지 글자로 읽히게(색만으로 구분 금지).
- 작은 버튼(아이콘·연필)은 늘리지 않는다.

- [ ] **Step 1:** 바꾸기 전 PC 1440·휴대폰 390 스크린샷
- [ ] **Step 2:** UI 테스트에 이 화면 본문 글자 16px, 표 머리글 아래 선과 칸 선 색이 다른지, 연필 버튼 높이가 바뀌지 않았는지 추가 → 실패 확인
- [ ] **Step 3:** 구현 → 테스트 통과, 바꾼 뒤 스크린샷
- [ ] **Step 4:** 커밋 — `CHANGE 서비스 매칭 화면 시인성 시범 개선`
- [ ] **Step 5 (컨트롤러):** 전·후 스크린샷을 사용자에게 보여 주고 승인을 받는다. 승인 전에는 다른 화면으로 넓히지 않는다.

---

### Task 11: 되돌린 것 중 색이 아닌 부분 다시 적용 (글자 크기·누르는 크기·넓은 표)

사용자 결정(2026-12-11): 색은 되돌린 채로 두고, Task 1·2에서 색이 아닌 부분만 다시 한다. **이번에는 전역 규칙 없이**, 깨졌던 원인(작은 버튼까지 늘린 전역 `min-height`, 모든 표에 덧씌운 테두리·머리글)을 피한다.

**Files:** `src/styles.css`(`:root` 글자 변수만), 넓은 표 4곳(`src/RecipientPeriodicChecks.tsx`, `src/StaffTraining.tsx`, `src/Payroll.tsx`, 서비스 관리 `src/RecipientServiceMonth.tsx`)과 그 화면 CSS, `tests/design-tokens.test.mjs`, Create `tests/readable-size-ui.mjs`.

**내용**
1. 글자: `:root` 글자 변수만 바꾼다 — `--text-caption 14px`, `--text-small 15px`, `--text-body 16px`, `--text-emphasis 17px`, `--text-subtitle 18px`, `--text-title 20px`, `--text-section 22px`, `--text-heading 26px`, `--text-display 30px`. 색 변수는 건드리지 않는다. `design-tokens` 테스트에 "글자 변수 최소 14px, 본문 16px" 검사.
2. 넓은 표: 위 4개 표만 `<div className="wide-table-scroll">`로 감싸 가로 스크롤 + 첫 열(이름) `position: sticky; left: 0`. 선택자는 `:where()`로 낮게, 첫 열 바탕은 `inherit`(행 상태 색 유지). 표의 테두리·머리글·칸 선 모양은 바꾸지 않는다.
3. 누르는 크기: 화면 주요 행동 버튼(`PageHeading` 안 버튼, 각 화면의 저장·인쇄 버튼)만 `min-height: 44px`(620px 이하 48px). **아이콘 버튼·연필 버튼·라운딩 계획 동그라미 등 작은 버튼은 바꾸지 않는다.** 표 칸 체크박스는 정기 평가·법정의무교육 화면에서만 22px.

**검증**
- `tests/readable-size-ui.mjs`(1440·390): 본문 16px; 법정의무교육·정기 평가 저장 버튼 높이 ≥44(390은 ≥48); 체크박스 22px; 390에서 페이지 가로 넘침 없음 + 표 영역만 가로 스크롤 + 본문 행 첫 칸 고정; **서비스 관리의 라운딩 계획 동그라미 버튼과 연필 버튼 크기가 바뀌기 전과 같음**(바꾸기 전 값을 테스트에 적는다).
- 기존 UI 테스트 전부(특히 `recipient-service-month-ui`, `service-worker-matching-ui`, `staff-training-ui`, `recipient-periodic-checks-ui` 인쇄 포함, `top-navigation-ui`) PASS.
- 16개 화면 전부 1440·390 스크린샷(`shots/task-11/`). 컨트롤러가 보고, 넘치거나 겹치거나 늘어난 곳이 있으면 완료 아님.
- 커밋: `CHANGE 글자 크기 키움, 넓은 표 가로 스크롤과 이름 열 고정, 주요 버튼 누르는 크기 (색 변경 없음)`

---

## 시범 승인 후 확대 (사용자 승인 2026-12-11: "이대로 승인, 확대" — 버튼 묶기·자리 이동 포함)

공통 원칙(모든 확대 Task):
- **켜는 방식(opt-in):** 시범 규칙을 화면 클래스에 묶인 공통 스타일시트 `src/ReadableScreen.css`로 옮기고, 각 화면 루트에 `readable-screen` 클래스를 붙여서만 적용한다. 전역 규칙 금지.
- 보라 팔레트 유지, 기존 `:root` 변수만(필요하면 역할 이름으로 추가). LIMITS 증가 금지.
- 표: 바깥 진한 테두리 하나 + 머리글 아래 2px 선(`--line-rule`), 안쪽 칸 선 옅게 하나, 이름 열 별도 바탕 금지, 본문 16px·보조 14px 이상, 체크박스 22px.
- 도구 줄: 같은 모양 버튼이 다투면 `조회`(기간·거르기·검색) / `한꺼번에 …`(일괄 행동) / 제목 줄 오른쪽(새로고침·이동) 묶음으로 나눈다. 버튼 이름·동작은 그대로.
- 처리 중·로딩: 흰 덮개 + 진한 글씨. 누를 수 없는 버튼: 불투명, 점선 테두리, 글씨 대비 4.5 이상.
- 작은 아이콘·연필·라운딩 동그라미 버튼은 키우지 않는다(테스트로 크기 고정).
- Task마다 전·후 1440·390 스크린샷, 컨트롤러가 직접 본다. 인쇄 결과 불변.

### Task 12: 공통 스타일시트로 옮기기 + 법정의무교육·정기 평가 현황
- 시범 규칙을 `src/ReadableScreen.css`로 옮기고 서비스 매칭이 그 클래스를 쓰게 한다(서비스 매칭 화면이 바뀌지 않음을 전·후 스크린샷으로 확인).
- 법정의무교육, 정기 평가 현황에 적용(표·일괄 저장 바·도구 줄). 기존 UI 테스트 + 각 화면 크기 검사 추가. 인쇄 테스트 통과.
- 커밋: `CHANGE 시인성 공통 스타일로 정리, 법정의무교육·정기 평가 현황 적용`

### Task 13: 라운딩·서비스 관리
- 라운딩 동그라미·연필 버튼 크기 불변(테스트). 서비스 관리 표·라운딩 계획 칸이 깨지지 않음(QA 지적 화면).
- 커밋: `CHANGE 라운딩·서비스 관리 시인성 개선`

### Task 14: 수급자 기초정보·센터 업무
- 수급자 카드·요약 버튼, 센터 업무 포스트잇 보드 가독성(본문 크기·구분). 
- 커밋: `CHANGE 수급자 기초정보·센터 업무 시인성 개선`

### Task 15: 나머지 화면 (RFID 확인, 잠재고객 관리, 직원 기초정보, 근로계약서, 상근 근로자 관리, 직원 상담일지, 급여대장, 기관 연락처·공문 서식)
- 본인부담금 iframe 안쪽은 제외. 직원 상담일지 서식(종이 모양)은 인쇄 모양 불변.
- 커밋: `CHANGE 나머지 화면 시인성 개선`

순서: 12 → 13 → 14 → 15 → 9(문서) → 최종 전체 검토.
