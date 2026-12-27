# R0 디자인 기반 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 토큰 v1, 공통 부품, 화면 비교·대비 검사, 슬라이드 안내 카드, 디자인 견본 화면을 만든다. 그래서 R1 이후의 모든 화면이 처음부터 같은 디자인으로 나오게 한다.

**Architecture:** 새 폴더 `src/design/`에 토큰 CSS(`tokens.css`), 부품(React), 순수 함수(`*.ts`)를 둔다. 토큰은 새 의미 이름(`--ink`, `--brand` 등)으로 정의한다. 기존 변수 이름은 새 토큰을 가리키는 별칭으로 남겨서 기존 화면이 깨지지 않게 한다. 공통 뼈대 CSS 4개는 토큰만 쓰도록 옮긴다. 개발자 메뉴의 "디자인 견본" 화면이 모든 부품을 가상 데이터로 보여주고, 이 화면이 스크린샷 비교 검사의 대상이 된다.

**Tech Stack:** React + TypeScript(Vite), CSS 변수, `node --test`(Node 25가 `.ts`를 직접 import), UI 검사는 기존 방식대로 `playwright-core` + vite 서버 스크립트(`tests/*-ui.mjs`, `WORK_UI_PLAYWRIGHT_MODULE`·`WORK_UI_CHROME_PATH`).

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§4, §5, §7.1, §8, §9, §12-1)

## Global Constraints

- 색 의미 고정: 빨강 = 늦음·오류, 노랑 = 재료 부족·확인, 초록 = 완료, 보라 = 누를 수 있는 것·선택·브랜드. 그 외에는 무채색만 쓴다.
- 글자·버튼에 쓰는 보라는 `#6f5a9f`다. `#9585bd`는 면과 테두리에만 쓴다. 본문 글자에는 보라를 쓰지 않는다.
- 글자 굵기는 400과 600 두 단계만 쓴다. 본문은 `--text-body: 16px`, 모든 글자 변수는 14px 이상이다(기존 테스트 유지).
- 글자와 배경의 대비는 4.5:1 이상이어야 한다.
- 색만으로 의미를 전달하지 않는다. 상태 칩에는 기호(● ○ ✓)와 글자를 함께 쓴다.
- 설명 문단은 쓰지 않는다. 안내는 `screen-guides.ts`의 한 줄 단계만 쓴다.
- 빈 값은 "미등록" 글자로 두지 않고 빈 서식과 출처 버튼으로 보여준다.
- 인쇄 서식(`paper|print` CSS, `@media print`)은 이번 변경에서 건드리지 않는다.
- 외부 디자인 서비스는 쓰지 않는다. 견본에는 가상 데이터만 쓴다(실명 금지).
- 시각 방향은 Task 1 시작 전에 `frontend-design:frontend-design` 스킬을, 상태 색과 격자는 `dataviz` 스킬을 읽고 정한다. 위 고정값은 바꾸지 않는다.

## Review Focus

1. **긴 한국어 글자가 칩이나 격자 칸을 넘치는 경우**: 줄임표로 자르고 `title`로 전체 글자를 보여줘야 한다. → Task 3 테스트
2. **휴대폰(390px) 화면의 오른쪽 패널**: 아래에서 올라오는 시트로 바뀌어야 하고, 왼쪽 판을 가리지 않고 닫을 수 있어야 한다. → Task 4 UI 검사
3. **패널을 Esc로 닫을 때**: 패널을 연 칸으로 포커스가 돌아와야 한다. → Task 4 UI 검사
4. **슬라이드 안내를 닫은 뒤 새로고침하거나 다른 사용자로 로그인할 때**: 같은 사용자에게는 다시 나오지 않고, 다른 사용자에게는 나와야 한다. → Task 6 테스트
5. **인쇄할 때**: 토큰이 바뀌어도 인쇄 서식 색과 크기는 그대로여야 한다. → Task 2 테스트(인쇄 CSS 제외 범위 유지)

---

## File Structure

| 파일 | 책임 |
|---|---|
| `src/design/tokens.css` (신규) | 토큰 v1. `/* design-version: 1 */` 주석과 `--design-version: "1"`을 둔다 |
| `src/design/contrast.ts` (신규) | `contrastRatio(hexA, hexB): number`, `parseTokens(css): Record<string,string>` |
| `src/design/status.ts` (신규) | 상태 이름과 기호·글자·색 대응 |
| `src/design/StatusChip.tsx`, `MaterialLine.tsx`, `EmptyForm.tsx` (신규) | 표시 부품 |
| `src/design/SidePanel.tsx`, `GridBoard.tsx`, `CalendarBoard.tsx`, `calendar.ts` (신규) | 판과 패널 |
| `src/design/PostitCard.tsx` (신규) | 포스트잇 카드(기존 보드 모양 그대로) |
| `src/design/GuideSlide.tsx`, `guide-dismiss.ts` (신규) | 슬라이드 안내 카드 |
| `src/design/design.css` (신규) | 위 부품의 스타일. 토큰만 사용 |
| `src/DesignGallery.tsx` (신규) | 개발자 메뉴 "디자인 견본" 화면 |
| `src/main.tsx` | `./design/tokens.css`를 `./styles.css`보다 먼저 import |
| `src/styles.css` | `:root` 색 변수를 새 토큰의 별칭으로 바꾼다 |
| `src/NavigationTabs.css`, `PageHeading.css`, `MobileTabBar.css`, `dev-sidebar.css` | 토큰만 쓰도록 옮긴다 |
| `src/lib/navigation.ts`, `src/lib/screen-guides.ts`, `src/App.tsx` | `designGallery` 화면 등록 |
| `tests/design-tokens.test.mjs` | 토큰 전용 파일 목록(`TOKEN_ONLY`), 굵기 검사, `LIMITS` 낮추기 |
| `tests/design-contrast.test.mjs` (신규) | 토큰 대비 검사 |
| `tests/design-parts.test.mjs` (신규) | `status.ts`, `calendar.ts`, `guide-dismiss.ts` 단위 검사 |
| `tests/design-visual-ui.mjs` (신규), `tests/visual-baseline/*.png` | 견본 화면 스크린샷 비교 |
| `docs/ui-style-conventions.md`, `docs/design-changelog.md` (신규) | v1 규칙과 변경 이력 |

PrintBundle과 CopyButton(§7.1)은 처음 쓰는 묶음(R6, R7)에서 만든다. 지금 만들면 쓰는 곳 없이 모양만 정하게 되기 때문이다.

---

### Task 1: 토큰 v1과 대비 검사

**Files:**
- Create: `src/design/tokens.css`, `src/design/contrast.ts`, `tests/design-contrast.test.mjs`
- Modify: `src/main.tsx:4`, `src/styles.css` (`:root`와 `@media screen :root` 색 변수)

**Interfaces:**
- Produces: CSS 변수
  - 글자: `--ink #1f2328`, `--ink-muted #57606a`
  - 면: `--surface #ffffff`, `--canvas #f7f7f8`, `--surface-sunken #f1f2f4`
  - 선: `--line #e5e7eb`, `--line-strong #d0d4da`
  - 브랜드: `--brand #6f5a9f`, `--brand-soft #f2eefa`, `--brand-line #9585bd`, `--brand-bar #f6f3fb`(사이드바·상단 바 면), `--on-brand #ffffff`, `--focus #6f5a9f`
  - 상태: `--state-danger #b42318`, `--state-danger-surface #fef3f2`, `--state-warning #8a5a00`, `--state-warning-surface #fff8e6`, `--state-success #1a7f37`, `--state-success-surface #edf7ef`
  - 굵기: `--weight-regular 400`, `--weight-strong 600`
  - 이름표: `--design-version "1"`
- Produces: `contrastRatio(a: string, b: string): number`(WCAG 상대 휘도 공식), `parseTokens(css: string): Record<string, string>`(`:root { --x: v; }` 블록 하나를 파싱)

- [ ] **Step 1: 스킬 읽기.** `frontend-design:frontend-design`과 `dataviz`를 읽는다. 위 값 중 Global Constraints가 고정하지 않은 값(`--brand-bar`, 상태 면 색)만 조정할 수 있다. 조정한 값은 Interfaces에 고쳐 적는다.
- [ ] **Step 2: 실패하는 테스트 작성** `tests/design-contrast.test.mjs`

```js
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { contrastRatio, parseTokens } from '../src/design/contrast.ts';
const t = parseTokens(readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8'));
test('contrastRatio matches WCAG', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
  assert.ok(Math.abs(contrastRatio('#6f5a9f', '#ffffff') - 5.8) < 0.2);
  assert.ok(contrastRatio('#9585bd', '#ffffff') < 4.5);
});
test('text tokens reach 4.5:1 on their surfaces', () => {
  const pairs = [['--ink','--surface'],['--ink','--canvas'],['--ink-muted','--surface'],['--ink-muted','--canvas'],
    ['--brand','--surface'],['--brand','--brand-soft'],['--on-brand','--brand'],
    ['--state-danger','--state-danger-surface'],['--state-warning','--state-warning-surface'],['--state-success','--state-success-surface'],
    ['--ink','--brand-bar']];
  for (const [fg,bg] of pairs) assert.ok(contrastRatio(t[fg], t[bg]) >= 4.5, `${fg} on ${bg}`);
});
test('tokens carry a design version and two weights', () => {
  assert.equal(t['--design-version'], '"1"');
  assert.deepEqual([t['--weight-regular'], t['--weight-strong']], ['400','600']);
});
```

- [ ] **Step 3: 실행해서 실패 확인.** `node --test tests/design-contrast.test.mjs` → 모듈이 없어서 FAIL
- [ ] **Step 4: `contrast.ts`와 `tokens.css`를 작성한다.** `main.tsx`에서 `import "./design/tokens.css";`를 `./styles.css`보다 먼저 둔다. `styles.css`의 기존 색 변수(`--text-strong`, `--text-secondary`, `--muted`, `--accent`, `--accent-strong`, `--accent-soft`, `--text-accent`, `--text-quiet`, `--text-tertiary`, `--line`, `--border`, `--surface-selected`, `--success-text`, `--warning-text`, `--danger-text` 등)를 `var(--새토큰)` 별칭으로 바꾼다. 매핑 규칙:
  - 글자 계열 → `--ink` 또는 `--ink-muted`(보라 글자 변수도 전부 무채색으로 바꾼다)
  - `--accent*` → `--brand` 계열
  - 상태 글자·면 → `--state-*`
- [ ] **Step 5: 실행해서 통과 확인.** `node --test tests/design-contrast.test.mjs tests/design-tokens.test.mjs` → PASS. `npm run typecheck` → 오류 0
- [ ] **Step 6: 커밋** `feat(디자인): 토큰 v1과 대비 검사`

### Task 2: 공통 뼈대를 토큰 전용으로 옮기고 검사 강화

**Files:**
- Modify: `tests/design-tokens.test.mjs`, `src/NavigationTabs.css`, `src/PageHeading.css`, `src/MobileTabBar.css`, `src/dev-sidebar.css`, `src/styles.css`(버튼·표·입력 공통 규칙)

**Interfaces:**
- Consumes: Task 1 토큰
- Produces: `TOKEN_ONLY` 목록. 이 목록의 파일은 hex 색, px 글자 크기, 400·600이 아닌 굵기, 토큰이 아닌 `font-weight` 숫자를 하나도 쓰지 않는다. R1 이후 새로 만드는 CSS는 이 목록에 추가한다.

- [ ] **Step 1: 테스트 추가.**
  - `TOKEN_ONLY = ['design/tokens.css'를 제외한 design/*.css, 'NavigationTabs.css','PageHeading.css','MobileTabBar.css','dev-sidebar.css']`
  - 각 파일의 hexColors, pixelFontSizes, 그리고 `font-weight`가 `var(--weight-regular|strong)`이 아닌 값의 수가 0이어야 한다.
  - 스캔 대상에 `src/design/`을 추가한다(현재는 `src/` 바로 아래만 본다).
  - 전체 파일에 `fontWeights` 상한을 새로 두고, 현재 개수를 상한으로 기록한다.
  - 인쇄 제외 규칙(`paper|print`, `@media print`)은 그대로 둔다.
- [ ] **Step 2: 실행해서 실패 확인.** `node --test tests/design-tokens.test.mjs` → 뼈대 4파일에서 FAIL
- [ ] **Step 3: 4개 파일과 `styles.css`의 버튼·표·입력 공통 규칙을 토큰으로 바꾼다.**
  - 선택된 메뉴: `--brand` 배경 + `--on-brand` 글자(디자인원칙서 "현재 화면은 보라 배경 흰 글자" 유지)
  - 사이드바 면: `--brand-bar`
  - 주 버튼: `--brand`
  - 보조 버튼: 흰 바탕 + `--line-strong` 테두리 + `--brand` 글자
  - 굵기 650·700·800은 모두 600으로 바꾼다.
- [ ] **Step 4: 실행해서 통과 확인.** `node --test tests/design-tokens.test.mjs`가 출력하는 새 개수로 `LIMITS`를 낮추고 PASS를 확인한다. `npm run build`도 성공해야 한다.
- [ ] **Step 5: 기존 UI 검사 확인.** `node tests/mobile-navigation-ui.mjs`와 `node tests/center-work-ui.mjs`를 실행한다(Playwright 환경변수 필요). 둘 다 성공해야 한다. 환경이 없으면 건너뛰었다고 기록한다.
- [ ] **Step 6: 커밋** `refactor(디자인): 공통 뼈대를 토큰 전용으로`

### Task 3: 상태 칩 · 재료 줄 · 빈 서식

**Files:**
- Create: `src/design/status.ts`, `src/design/StatusChip.tsx`, `src/design/MaterialLine.tsx`, `src/design/EmptyForm.tsx`, `src/design/design.css`, `tests/design-parts.test.mjs`

**Interfaces:**
- Produces:
  - `type StatusTone = 'late' | 'warn' | 'done' | 'todo' | 'pending'`
  - `statusMeta(tone): { symbol: '●'|'○'|'✓'|'·'; colorVar: string; defaultLabel: string }`. 대응:
    - late → ●, `--state-danger`, "늦음"
    - warn → ●, `--state-warning`, "확인 필요"
    - done → ✓, `--state-success`, "완료"
    - todo → ○, `--ink-muted`, "할 일"
    - pending → ·, `--ink-muted`, "준비 중"
  - `<StatusChip tone label? title? />`: 항상 기호와 글자를 함께 보여준다. 넘치면 줄임표로 자르고 `title`에 전체 글자를 넣는다.
  - `<MaterialLine missing: string; enables: string; action?: { label: string; onClick(): void } />`: "{missing} 없음 → {enables} [action]" 한 줄. 노랑 톤이고 `role="status"`
  - `<EmptyForm fields: { label: string; value?: string; source?: { label: string; onClick(): void } }[] />`: 값이 없는 칸은 빈 입력 모양 + 출처 버튼. "미등록"이라는 글자는 절대 쓰지 않는다.

- [ ] **Step 1: 실패하는 테스트 작성.**
  - `statusMeta('late').symbol === '●'`
  - `statusMeta('done').colorVar === '--state-success'`
  - 다섯 tone의 `defaultLabel`이 모두 비어 있지 않다.
  - `grep`으로 `src/design/*.tsx`에 문자열 `미등록`이 0회
- [ ] **Step 2: 실행해서 실패 확인.** `node --test tests/design-parts.test.mjs` → FAIL
- [ ] **Step 3: 구현한다.** 스타일은 `design.css`에 두고 토큰만 쓴다. 칩은 `max-inline-size: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`
- [ ] **Step 4: 실행해서 통과 확인.** `node --test tests/design-parts.test.mjs tests/design-tokens.test.mjs` → PASS. typecheck → 오류 0
- [ ] **Step 5: 커밋** `feat(디자인): 상태 칩·재료 줄·빈 서식`

### Task 4: 오른쪽 패널 · 격자판 · 달력판

**Files:**
- Create: `src/design/SidePanel.tsx`, `src/design/GridBoard.tsx`, `src/design/CalendarBoard.tsx`, `src/design/calendar.ts`
- Modify: `src/design/design.css`, `tests/design-parts.test.mjs`

**Interfaces:**
- Consumes: `StatusChip`, `StatusTone`
- Produces:
  - `monthWeeks(month: 'YYYY-MM'): (string | null)[][]`: 월요일 시작 주 배열. 날짜는 `'YYYY-MM-DD'`, 앞뒤 빈 칸은 `null`
  - `<SidePanel open title onClose children />`
    - PC(≥ 768px)에서는 오른쪽 고정 패널(너비 `min(440px, 40vw)`)이고 왼쪽 판을 가리지 않는다.
    - 768px 미만에서는 아래에서 올라오는 시트가 된다.
    - Esc와 닫기 버튼으로 닫힌다. 닫으면 열기 직전 포커스 요소로 돌아간다.
  - `<GridBoard rows: {id; label}[]; columns: {id; label}[]; cell(rowId, colId): { tone: StatusTone; text?: string } | null; onCellClick?(rowId, colId) />`: 칸은 `button`이고 화살표 키로 이동할 수 있다.
  - `<CalendarBoard month; day(date): { text?: string; tone?: StatusTone } | null; selected?: string[]; onSelect(dates: string[]) />`: 클릭하면 날짜 하나, 끌거나 Shift+클릭하면 여러 날짜를 고른다.

- [ ] **Step 1: 실패하는 테스트 작성.**
  - `monthWeeks('2026-12')[0]`가 `[null,'2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']`다(12/1은 화요일).
  - 마지막 주에 `'2026-12-31'`이 있다.
  - `monthWeeks('2027-02')`의 날짜 수가 28이다.
- [ ] **Step 2: 실행해서 실패 확인.** → FAIL
- [ ] **Step 3: 구현한다.**
- [ ] **Step 4: 실행해서 통과 확인.** 단위 테스트 PASS, typecheck 오류 0
- [ ] **Step 5: 커밋** `feat(디자인): 오른쪽 패널·격자판·달력판`

(패널 포커스 복귀와 휴대폰 시트는 Task 7의 UI 검사에서 확인한다.)

### Task 5: 포스트잇 카드

**Files:**
- Create: `src/design/PostitCard.tsx`
- Modify: `src/design/design.css`

**Interfaces:**
- Produces: `<PostitCard title meta selected? dimmed? badge? onClick? />`
  - 모양은 기존 보드 카드와 같다. 노란 면은 새 토큰 `--postit #fff6b0`(tokens.css에 추가, 글자 `--ink`와 대비 4.5 이상)을 쓴다.
  - 선택하면 `--brand` 3px 외곽선이 생긴다.
  - `dimmed`이면 투명도 0.45가 되고 `badge`(예: "→ 급여 요청")가 표시된다.

- [ ] **Step 1: `design-contrast` 테스트의 쌍에 `['--ink','--postit']`를 추가해서 실패를 확인한다.**
- [ ] **Step 2: 토큰과 부품을 구현하고 테스트 PASS를 확인한다.**
- [ ] **Step 3: 커밋** `feat(디자인): 포스트잇 카드`

### Task 6: 슬라이드 안내 카드

**Files:**
- Create: `src/design/GuideSlide.tsx`, `src/design/guide-dismiss.ts`
- Modify: `tests/design-parts.test.mjs`, `src/design/design.css`

**Interfaces:**
- Consumes: `screenGuides` (`src/lib/screen-guides.ts`), `AuthUser.id` (`src/auth.ts`)
- Produces:
  - `guideKey(userId: string, view: ViewId, item?: string): string` → `miso:guide-dismissed:${userId}:${view}${item ? ':' + item : ''}`
  - `isGuideDismissed(storage: Pick<Storage,'getItem'>, key): boolean`, `dismissGuide(storage: Pick<Storage,'setItem'>, key): void`
  - `<GuideSlide view item? userId anchor? />`
    - 화면 오른쪽 여백에서 옆으로 미끄러져 들어오는 작은 카드다(`prefers-reduced-motion`이면 애니메이션 없이 나타난다).
    - 내용은 `screenGuides[view].steps`(최대 3줄)와 `notHere`다.
    - [닫기]를 누르면 `dismissGuide`가 호출되고 다시 나오지 않는다.
    - 768px 미만에서는 하단 탭 바 위에 가로로 꽉 찬 카드가 되고, `--tabbar-height`만큼 띄운다.
    - 끝에 [사용설명서에서 보기] 링크를 둔다(`userManual` 화면으로 이동).

- [ ] **Step 1: 실패하는 테스트 작성.**
  - 가짜 저장소 Map으로 `dismissGuide(s, guideKey('u1','work'))` 다음에 `isGuideDismissed(s, guideKey('u1','work')) === true`
  - `isGuideDismissed(s, guideKey('u2','work')) === false`
  - `guideKey('u1','work','postit')`가 `'miso:guide-dismissed:u1:work:postit'`
- [ ] **Step 2: 실행해서 실패 확인.** → FAIL
- [ ] **Step 3: 구현한다.** 기존 `PageHeading`의 `ScreenGuide` 상자는 이번에 바꾸지 않는다. 화면을 새로 만드는 묶음에서 `GuideSlide`로 교체한다.
- [ ] **Step 4: 실행해서 통과 확인.** → PASS, typecheck 오류 0
- [ ] **Step 5: 커밋** `feat(디자인): 슬라이드 안내 카드`

### Task 7: 디자인 견본 화면과 화면 비교 검사

**Files:**
- Create: `src/DesignGallery.tsx`, `tests/design-visual-ui.mjs`, `tests/visual-baseline/design-gallery-1440.png`, `tests/visual-baseline/design-gallery-390.png`
- Modify: `src/lib/navigation.ts`(`ViewId`에 `'designGallery'` 추가, dev 그룹 views에 추가, `viewTitles.designGallery = '디자인 견본'`), `src/lib/screen-guides.ts`(`designGallery` 항목 추가: 단계 한 줄 "부품을 바꾸면 이 화면과 기준 스크린샷을 함께 확인합니다."), `src/App.tsx`(`viewIcons`에 아이콘 추가, 화면 렌더 분기)

**Interfaces:**
- Consumes: Task 3~6의 모든 부품
- Produces: `#design-gallery` 화면
  - 구역은 토큰 견본(색·글자), 상태 칩 5종, 재료 줄, 빈 서식, 격자판(가상 직원 3명 × 4분기), 달력판(2026-12), 포스트잇(보통·선택·흐림), 슬라이드 안내 순서로 둔다.
  - 버튼 [패널 열기]가 SidePanel을 연다.
  - 모든 이름은 가상 이름(예: "가나다", "라마바")을 쓴다.

- [ ] **Step 1: UI 검사 스크립트 작성** `tests/design-visual-ui.mjs`. 기존 `tests/center-work-ui.mjs`의 vite·Playwright 실행, `auth.ts` 대체 방식을 따른다.
  - 뷰포트 `{1440,1000}`과 `{390,844}`에서 견본 화면을 연다.
  - 시계 고정: `2026-12-27T00:00:00Z`
  - `* { animation: none !important; transition: none !important; caret-color: transparent }`를 주입한다.
  - 다음을 확인한다.
    - `pageerror` 0건
    - [패널 열기] → 패널이 보인다. 1440px에서는 격자판의 bounding box와 겹치지 않는다. 390px에서는 시트의 top이 뷰포트 높이의 절반 이상이다.
    - Esc → 패널이 닫히고 `document.activeElement`가 [패널 열기] 버튼이다.
    - 긴 칩(가상 글자 40자)의 `scrollWidth > clientWidth`이고 `title`이 전체 글자다.
  - 스크린샷 비교: 전체 페이지를 찍어 `tests/visual-baseline/design-gallery-<w>.png`와 **바이트가 같은지** 비교한다. 다르면 `tmp/visual-diff/design-gallery-<w>.png`에 새 스크린샷을 저장하고 실패한다. `UPDATE_VISUAL=1`이면 기준 파일을 덮어쓴다.
- [ ] **Step 2: 실행해서 실패 확인.** `node tests/design-visual-ui.mjs` → 화면이 없어서 FAIL
- [ ] **Step 3: 화면을 등록하고 구현한다.**
- [ ] **Step 4: 기준 스크린샷을 만든다.** `UPDATE_VISUAL=1 node tests/design-visual-ui.mjs`. 만든 두 PNG를 열어 눈으로 확인한다. 가상 데이터인지, 겹침이 없는지 본다.
- [ ] **Step 5: 다시 실행해서 통과 확인.** `node tests/design-visual-ui.mjs` → PASS(바이트 일치). `npm run build` 성공
- [ ] **Step 6: 커밋** `feat(디자인): 디자인 견본 화면과 화면 비교 검사`

바이트 비교는 같은 기기와 같은 Chrome에서만 안정적이다. 다른 기기에서 실패하면 그 기기에서 `UPDATE_VISUAL=1`로 기준을 다시 만들지 말고, 먼저 사용자에게 알린다. 픽셀 허용 오차 비교는 필요해질 때 따로 정한다.

### Task 8: 규칙 문서와 기준 페이지

**Files:**
- Modify: `docs/ui-style-conventions.md`(§색, §글자 크기, §점검 갱신 + "디자인 v1" 절)
- Create: `docs/design-changelog.md`

- [ ] **Step 1: `ui-style-conventions.md`를 갱신한다.**
  - 토큰 표(이름, 값, 쓰임)와 색 의미 고정 규칙을 넣는다.
  - `TOKEN_ONLY` 규칙: 새 CSS는 목록에 추가한다.
  - 부품 목록과 "화면은 부품 조합으로만 만든다" 규칙을 넣는다.
  - 견본 화면과 기준 스크린샷 갱신 규칙: 디자인 버전을 올리는 변경에서만 기준을 바꾼다.
  - 디자인 단계별 스킬 사용 표(설계 §9-6)를 옮겨 적는다.
  - 기존 "보라 글자" 관련 문장을 정리한다.
- [ ] **Step 2: `design-changelog.md`에 `## v1 · 2026-12-27` 항목을 쓴다.** 무엇이 바뀌었는지(보라 글자 제거, 굵기 두 단계, 상태 색 고정, 공통 뼈대 토큰화)를 적는다.
- [ ] **Step 3: 문구를 다듬는다.** 두 문서의 새 문단에 `unslop:unslop` 스킬을 한 번 적용한다.
- [ ] **Step 4: 기준 페이지를 만든다.** Artifact `quickstart`(intent `other`)로 Design System 타입을 확인하고, 토큰 표와 Task 7 견본 스크린샷(가상 데이터)으로 비공개 아티팩트를 만든다. 링크를 `design-changelog.md` v1 항목에 적는다. 아티팩트를 만들 수 없는 환경이면 건너뛰었다고 기록한다.
- [ ] **Step 5: 전체 검증.** `node --test tests/design-*.test.mjs`, `npm run build`, `node tests/design-visual-ui.mjs` → 모두 성공
- [ ] **Step 6: 커밋** `docs(디자인): 디자인 v1 규칙과 변경 이력`
