# R1 포스트잇 이관 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 포스트잇 한 장을 왼쪽 보드에서 고르고, 오른쪽 이관 패널에서 **할 일 / 업무일지 / RFID 사유** 중 하나로 옮긴다. 옮긴 결과는 그 기능에 남고, 보드에서는 사라지며, 되돌릴 수 있다.

**Architecture:**
- 서버에 이관 기록 테이블 `work_memo_transfers`와 store `createMemoTransferStore`를 추가한다. 기존 경로를 재사용한다.
  - 할 일: 기존 `convert`
  - 일지: 기존 도장 기록(`work_plans` + `work_executions`)
  - RFID 사유: 기존 `work_rfid_months.payload.records[date].note`
- 종류 추천은 `shared/memo-suggest.mjs`의 순수 규칙 함수가 맡는다.
- 화면은 센터 업무 묶음의 새 화면 "포스트잇 정리"(`memoSort`)다. R0 부품 `PanelLayout`, `SidePanel`, `PostitCard`, `StatusChip`, `GuideSlide`, `EmptyForm`으로 만든다.

**Tech Stack:** React + TS(Vite), Node 서버(`server/*.mjs`), SQLite(로컬·테스트)와 Supabase Postgres(운영), `node --test`(Node 25에서 `.ts` 직접 import), UI 검사는 `tests/*-ui.mjs`(playwright-core + vite).

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§7.3, §4, §5, §12-1, R1 행)

## Global Constraints

- 디자인 v1 규칙을 따른다. 새 CSS는 `TOKEN_ONLY`이고 `src/design/*.css`이거나 목록에 추가한다(`tests/design-tokens.test.mjs`). 상태 색은 의미를 고정해서 쓴다. 보라는 행동·선택에만 쓴다.
- 설명 문단은 쓰지 않는다. 안내는 `GuideSlide`(`screen-guides.ts`의 한 줄 단계 2~4개)로 한다.
- 빈 값은 "미등록"으로 쓰지 않고 `EmptyForm`의 빈 칸과 출처 버튼으로 둔다.
- 포털(롱텀케어 등)에 들어가는 내용을 다시 입력하게 하지 않는다.
- 외부 AI 서비스로 포스트잇 내용을 보내지 않는다. 추천은 로컬 규칙으로만 한다.
- 모든 저장은 SQLite와 Postgres 두 경로에서 동작해야 한다. 여러 행을 쓰는 저장은 한 트랜잭션으로 묶는다. 같은 요청을 다시 보내도 중복이 생기지 않아야 한다(`requestId` = 포스트잇 id 기준 멱등).
- 이번 R1의 보낼 곳은 할 일, 업무일지, RFID 사유 세 가지다. 급여 적용 요청, 라운딩 준비물, 신규 문의, 직원 상담(수시)은 회색 "준비 중" 칩으로만 보여주고 누를 수 없게 둔다.
- 테스트 데이터에는 가상 이름만 쓴다. `tmp/`와 `data/`는 읽지도 커밋하지도 않는다.

## Rulings (계획 단계 결정, 설계 §12-1 보완)

- **할 일로 옮길 때는 일지 줄을 만들지 않는다.** 아직 한 일이 아니기 때문이다. 업무일지와 RFID 사유로 옮길 때는 그날 일지에 한 줄을 남긴다. 업무일지로 옮기는 것 자체가 일지 기록이다.
- **RFID 사유**는 고른 수급자의 그 달 RFID 기록에서 해당 날짜 비고(`records[date].note`) 끝에 `[포스트잇] <내용>`을 한 줄 덧붙인다. 체크 여부(`checked`)는 바꾸지 않는다.
- **되돌리기**는 이관 기록 단위로 한다.
  - 할 일: 그 할 일을 `cancelled`로 바꾼다.
  - 일지: plan을 `cancelled`, execution을 `voided`로 바꾼다.
  - RFID: 덧붙인 그 줄만 지운다.
  - 공통: 포스트잇을 다시 연다(`closed_at`, `task_id`를 null로).
  - 이번 R1에서 되돌리기 버튼은 "포스트잇 정리" 화면의 "방금 옮긴 것" 목록에만 둔다. 받는 쪽 화면의 버튼은 각 묶음(R2·R4)에서 붙인다.
- **진입점**: 기존 보드(`WorkQuickMemos`) 상단에 "포스트잇 정리"로 가는 버튼 하나를 둔다. 기존 도장·완료 흐름은 그대로 둔다.

## Review Focus

1. **같은 포스트잇을 두 사람이 동시에 옮기는 경우**: 먼저 옮긴 쪽만 성공해야 한다. 늦은 쪽은 409와 함께 "동료가 이미 옮긴 포스트잇입니다." 안내를 받고, 보드를 다시 불러온다. → Task 2 테스트
2. **이관 요청을 다시 보내는 경우(네트워크 재시도)**: 같은 포스트잇을 같은 보낼 곳으로 다시 보내면 기존 결과를 그대로 돌려준다. 중복 할 일·일지·RFID 줄을 만들지 않는다. → Task 2 테스트
3. **RFID 사유인데 수급자나 날짜를 못 읽은 경우**: 빈 칸(`EmptyForm`)으로 보여주고 [옮기기]를 비활성으로 둔다. 서버도 400을 돌려준다. → Task 2·5 테스트
4. **되돌리기 전에 받는 쪽에서 이미 고친 경우**: 할 일이 완료됐거나, RFID 비고에서 그 줄이 지워졌거나 바뀐 경우다. 이때는 되돌리지 않고 409 "이미 처리되어 되돌릴 수 없습니다."를 돌려준다. → Task 3 테스트
5. **휴대폰(390px)**: 이관 패널이 아래 시트로 열리고, [옮기기] 뒤 다음 포스트잇으로 넘어간다. 시트 안 포커스가 유지돼야 한다. → Task 6 UI 검사

---

## File Structure

| 파일 | 책임 |
|---|---|
| `shared/memo-suggest.mjs` (신규) | `suggestMemo(title, relatedName, today)` 순수 규칙. 추천 보낼 곳, 읽어낸 날짜, 이름 |
| `server/work-memo-transfer-schema.sql` (신규) | SQLite용 `work_memo_transfers` |
| `server/postgres/schema.sql` | 같은 테이블의 Postgres 정의와 RLS·권한 |
| `server/work-memo-transfers.mjs` (신규) | `createMemoTransferStore(transaction, createTask)`: transfer, undo, recent |
| `server/work-quick-memos.mjs` | 도장 기록 부분을 `recordExecution(q, row, assignee, current, now)`로 빼서 재사용(동작 동일) |
| `server/work-task-stores.mjs` | 새 store 연결, SQLite 스키마 로드 |
| `server/work-tasks.mjs` | 라우트 `POST /api/work/quick-memos/:id/transfer`, `GET /api/work/memo-transfers`, `POST /api/work/memo-transfers/:id/undo` |
| `src/lib/memo-transfer.ts` (신규) | 클라이언트 타입과 API 호출 함수 |
| `src/MemoSort.tsx`, `src/design/memo-sort.css` (신규) | "포스트잇 정리" 화면 |
| `src/lib/navigation.ts`, `src/lib/screen-guides.ts`, `src/App.tsx`, `src/WorkQuickMemos.tsx` | 화면 등록과 진입 버튼 |
| `tests/memo-suggest.test.mjs`, `tests/memo-transfer.test.mjs`, `tests/memo-sort-ui.mjs` (신규) | 검사 |

---

### Task 1: 종류 추천 규칙

**Files:** Create `shared/memo-suggest.mjs`, `tests/memo-suggest.test.mjs`

**Interfaces:**
- Produces:
  - `suggestMemo(title: string, relatedName: string, today: 'YYYY-MM-DD'): { destination: 'task'|'journal'|'rfid'|'payroll'|'visitPrep'|'none'; date: string|null; names: string[] }`
  - `payroll`와 `visitPrep`은 추천만 한다(화면에서는 "준비 중"). R5·R8에서 쓴다.

규칙. 위에서부터 먼저 맞는 규칙을 적용한다.
1. `미전송|전송|태그|외박|응급실|입원|시작 변경|종료 변경|\d{1,2}시 ?시작|\d{4}시작` → `rfid`
2. `급여|수당|퇴직금|공제|차량동행|포상금|시급` → `payroll`
3. `달력|제공기록지|본부금|본인부담금 \d|서명|영수증` → `visitPrep`
4. 과거를 나타내는 말(`했|함$|완료|다녀옴|어제|전달함|입금`) → `journal`
5. 날짜가 있거나 `작성|확인|받기|제출|준비|요청` → `task`
6. 나머지 → `none`

- `date`는 제목 안의 날짜를 읽는다. 형식은 `YYYYMMDD`, `YY-MM-DD`, `M월 D일`, `D일`이다. `D일`만 있으면 `today`의 달로 본다. 읽은 날짜가 `today`보다 15일 이상 뒤이면 전달로 본다. 날짜가 없으면 `null`이다.
- `names`는 `relatedName`을 `,` 또는 공백으로 나눈 값이다.

- [ ] **Step 1: 실패하는 테스트 작성** (실제 포스트잇 유형을 가상 이름으로 바꾼 예)

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { suggestMemo } from '../shared/memo-suggest.mjs';
const T = '2026-12-27';
test('rfid reasons', () => {
  assert.deepEqual(suggestMemo('가나다 11일 미전송(응급실)', '가나다', T), { destination: 'rfid', date: '2026-12-11', names: ['가나다'] });
  assert.equal(suggestMemo('라마바 님 26-12-19(토) 0500시작 변경', '라마바', T).date, '2026-12-19');
  assert.equal(suggestMemo('20261207 사아자-차카타 종료미전송', '사아자, 차카타', T).date, '2026-12-07');
});
test('payroll and visit prep are suggested but not R1 destinations', () => {
  assert.equal(suggestMemo('11월 가나다-라마바 차량동행 2회 이용(12월 급여 지급시 적용)', '', T).destination, 'payroll');
  assert.equal(suggestMemo('가나다 님 달력 9.10월 / 제공기록지 9.10월', '가나다', T).destination, 'visitPrep');
});
test('journal, task, none', () => {
  assert.equal(suggestMemo('어제 차량 사용 120 → 1977', '', T).destination, 'journal');
  assert.equal(suggestMemo('직원상담일지 4건 작성', '', T).destination, 'task');
  assert.equal(suggestMemo('456', '', T).destination, 'none');
});
test('day-only date before today+15 stays in this month, otherwise previous month', () => {
  assert.equal(suggestMemo('가나다 3일 미전송', '', '2026-12-27').date, '2026-12-03');
  assert.equal(suggestMemo('가나다 30일 미전송', '', '2026-12-02').date, '2026-11-30');
});
```

- [ ] **Step 2: 실행해서 실패 확인.** `node --test tests/memo-suggest.test.mjs` → FAIL(모듈 없음)
- [ ] **Step 3: 구현한다.** 정규식 상수는 파일 위에 이름을 붙여 모은다. 잘못된 날짜(예: 2월 30일)는 `null`로 둔다.
- [ ] **Step 4: 실행해서 통과 확인.** → PASS
- [ ] **Step 5: 커밋** `feat(포스트잇): 이관 종류 추천 규칙`

### Task 2: 이관 기록과 이관 저장

**Files:**
- Create: `server/work-memo-transfer-schema.sql`, `server/work-memo-transfers.mjs`, `tests/memo-transfer.test.mjs`
- Modify: `server/postgres/schema.sql`(끝에 추가), `server/work-task-stores.mjs`(SQLite 스키마 로드 + store 연결), `server/work-quick-memos.mjs`(도장 기록을 `recordExecution`으로 분리)

**Interfaces:**
- 테이블 `work_memo_transfers`:
  - 컬럼: `id TEXT PK`(= memo id, 포스트잇당 살아 있는 이관 1건), `memo_id TEXT NOT NULL REFERENCES work_quick_memos(id)`, `destination TEXT NOT NULL CHECK(destination IN ('task','journal','rfid'))`, `target TEXT NOT NULL`(JSON: `{taskId}` | `{planId, executionId}` | `{month, recipientId, date, line}`), `created_by TEXT NOT NULL`, `created_at TEXT NOT NULL`, `undone_at TEXT`, `undone_by TEXT`
  - 되돌린 뒤 다시 옮길 수 있어야 한다. 그래서 PK는 `id`(랜덤 UUID)로 두고, `memo_id`에 `WHERE undone_at IS NULL` 부분 유니크 인덱스를 건다.
  - Postgres에는 `ENABLE ROW LEVEL SECURITY`와 `REVOKE ALL ... FROM anon, authenticated`를 기존 테이블과 같게 둔다.
- `recordExecution(q, row, assignee, current, now): Promise<{ plan, execution }>`: `closeQuickMemo`의 비전환 분기 본문을 옮긴 것이다. 동작은 바꾸지 않는다.
- `createMemoTransferStore(transaction, createTask)` 반환 함수:
  - `transferQuickMemo(memoId: string, body: TransferBody, current): Promise<{ memo, transfer: PublicTransfer }>`
  - `TransferBody` = `{ destination: 'task', assigneeId?: string, dueDate?: string }` | `{ destination: 'journal', assigneeId: string }` | `{ destination: 'rfid', recipientId: string, date: 'YYYY-MM-DD', assigneeId: string }`
  - `PublicTransfer` = `{ id, memoId, memoTitle, destination, target, createdAt, createdBy, undoneAt: string|null }`
- 할 일 이관은 기존 `closeQuickMemo(id, body, current, true)`와 같은 규칙(담당자 또는 기한 필수)을 따르고 같은 store 안에서 그 로직을 재사용한다.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/memo-transfer.test.mjs`. `tests/work-quick-memo-due.test.mjs`의 `setup`(SQLite in-memory + `createSqliteWorkStore`)을 따른다. RFID 검사용으로 recipients에 가상 수급자 1명(`r1`, 이름 '가나다', `enabled=1`)을 넣는다.
  - `task`: 이관하면 `memo.closedAt`이 있고 `taskId`가 채워진다. 열린 포스트잇 목록에서 빠진다. `transfer.destination==='task'`다.
  - `journal`: `work_executions`에 `status='recorded'`인 행 1개가 생기고 `content`는 포스트잇 제목이다.
  - `rfid`: `work_rfid_months`의 해당 `(month,recipient)` payload에서 `records['2026-12-11'].note`가 `[포스트잇] 가나다 11일 미전송(응급실)`로 끝난다. 그날 일지 execution도 1개 생긴다.
  - **멱등**: 같은 memo·같은 body로 두 번 부르면 두 번째도 같은 `transfer.id`를 돌려준다. 할 일·execution·RFID 줄은 1개뿐이다.
  - **충돌**: 다른 destination으로 두 번째 이관을 하면 409이고 메시지는 `'동료가 이미 옮긴 포스트잇입니다.'`다.
  - **검증**: `rfid`에 `date`가 없거나 형식이 틀리면 400, 없는 `recipientId`이면 404, 삭제된 포스트잇이면 404다.
- [ ] **Step 2: 실행해서 실패 확인.** `node --test tests/memo-transfer.test.mjs` → FAIL
- [ ] **Step 3: 구현한다.**
  - `recordExecution`을 분리한 뒤 `node --test tests/work-quick-memo-due.test.mjs tests/work-journal.test.mjs`가 그대로 통과하는지 먼저 확인한다.
  - RFID 쪽은 `work-rfid.mjs`의 행 잠금과 버전 증가 방식(`INSERT … ON CONFLICT DO NOTHING` → `SELECT … FOR UPDATE` → payload 수정 → `version+1`)을 따른다.
  - 수정·생성은 모두 한 `transaction` 안에서 한다.
- [ ] **Step 4: 실행해서 통과 확인.** `node --test tests/memo-transfer.test.mjs tests/work-quick-memo-due.test.mjs tests/work-journal.test.mjs tests/work-rfid.test.mjs` → PASS
- [ ] **Step 5: Postgres 스키마를 확인한다.** `server/postgres/schema.sql`에 추가한 DDL이 `IF NOT EXISTS`로 재실행해도 안전한지 눈으로 확인한다. 운영 DB에는 적용하지 않는다(사용자가 따로 적용).
- [ ] **Step 6: 커밋** `feat(포스트잇): 할 일·업무일지·RFID 사유로 이관 저장`

### Task 3: 되돌리기와 최근 이관 목록

**Files:** Modify `server/work-memo-transfers.mjs`, `tests/memo-transfer.test.mjs`

**Interfaces:**
- `undoMemoTransfer(transferId: string, current): Promise<{ memo, transfer: PublicTransfer }>`
- `recentMemoTransfers(current, limit = 20): Promise<PublicTransfer[]>`: 최근에 만든 이관 순서로, 되돌린 것도 포함한다.

- [ ] **Step 1: 실패하는 테스트 추가**
  - `task` 되돌리기: 할 일 status가 `cancelled`, 포스트잇 `closedAt`과 `taskId`가 null이 되어 열린 목록에 다시 나온다. 같은 포스트잇을 다시 이관할 수 있다.
  - `journal` 되돌리기: execution이 `voided`, plan이 `cancelled`가 된다.
  - `rfid` 되돌리기: 덧붙인 줄만 사라지고, 앞에 있던 비고 글자는 그대로다.
  - **이미 처리됨**: 할 일이 완료(`completed_at` 있음)됐거나, RFID 비고에 그 줄이 없으면 409이고 메시지는 `'이미 처리되어 되돌릴 수 없습니다.'`다.
  - 두 번 되돌리면 두 번째는 같은 결과를 돌려준다(멱등).
  - `recentMemoTransfers`는 되돌린 것은 `undoneAt`이 채워진 채로 함께 돌려준다.
- [ ] **Step 2: 실행해서 실패 확인** → FAIL
- [ ] **Step 3: 구현한다.**
- [ ] **Step 4: 실행해서 통과 확인.** `node --test tests/memo-transfer.test.mjs` → PASS
- [ ] **Step 5: 커밋** `feat(포스트잇): 이관 되돌리기와 최근 목록`

### Task 4: API 라우트와 클라이언트 함수

**Files:**
- Modify: `server/work-tasks.mjs`
- Create: `src/lib/memo-transfer.ts`
- Test: `tests/memo-transfer.test.mjs`에 라우트 검사 추가. 기존 라우트 테스트 방식이 있으면 따르고, 없으면 `handleWorkRequest`를 가짜 request/response로 부른다(`tests/work-api-error.test.mjs` 참고).

**Interfaces:**
- 라우트(기존 `memoPath` 정규식 확장 또는 새 정규식):
  - `POST /api/work/quick-memos/:id/transfer` → `store.transferQuickMemo`
  - `GET /api/work/memo-transfers` → `{ items: PublicTransfer[] }`
  - `POST /api/work/memo-transfers/:id/undo` → `store.undoMemoTransfer`
- `src/lib/memo-transfer.ts`:
  - `type MemoDestination = 'task'|'journal'|'rfid'`
  - `transferMemo(memoId: string, body: TransferBody): Promise<{ memo; transfer }>`
  - `listRecentTransfers(): Promise<PublicTransfer[]>`
  - `undoTransfer(id: string): Promise<{ memo; transfer }>`
  - 인증 헤더와 오류 처리는 `src/WorkQuickMemos.tsx`의 fetch 방식(`getAuthHeaders`)을 따른다.

- [ ] **Step 1: 라우트 테스트 작성**
  - 이관, 최근 목록, 되돌리기 각각 200이다.
  - 잘못된 메서드는 405다.
  - 로그인하지 않으면 401이다.
- [ ] **Step 2: 실행해서 실패 확인** → FAIL
- [ ] **Step 3: 구현한다.**
- [ ] **Step 4: 실행해서 통과 확인.** 테스트 PASS, `npm run typecheck` 오류 0
- [ ] **Step 5: 커밋** `feat(포스트잇): 이관 API`

### Task 5: "포스트잇 정리" 화면

**Files:**
- Create: `src/MemoSort.tsx`, `src/design/memo-sort.css`
- Modify: `src/lib/navigation.ts`(`ViewId`에 `'memoSort'`, work 그룹 views에 `'work'` 다음으로 추가, `viewTitles.memoSort='포스트잇 정리'`), `src/lib/screen-guides.ts`(`memoSort` 단계 3개: "포스트잇을 누릅니다.", "오른쪽에서 보낼 곳과 내용을 확인합니다.", "[옮기기]를 누르면 다음 포스트잇으로 넘어갑니다."), `src/App.tsx`(아이콘 + 렌더 분기), `src/WorkQuickMemos.tsx`(상단에 [포스트잇 정리] 버튼, `goTo('memoSort')`), `tests/screen-guides.test.mjs`·`tests/navigation.test.mjs`의 화면 목록

**Interfaces:**
- Consumes: Task 1 `suggestMemo`, Task 4 클라이언트 함수, R0 부품 `PanelLayout`·`SidePanel`·`PostitCard`·`StatusChip`·`EmptyForm`·`GuideSlide`
- 화면 구성
  - **왼쪽**: 열린 포스트잇을 `PostitCard`로 보여준다(기존 `/api/work/quick-memos?month=` 사용). 이관된 카드는 `dimmed` + `badge`(예: "→ 할 일")로 1.2초 보여준 뒤 목록에서 빠진다(`prefers-reduced-motion`이면 바로 빠진다). 선택은 `selected`로 표시한다.
  - **오른쪽(`SidePanel`, 제목 = 포스트잇 제목)**
    1. **보낼 곳**: 버튼 묶음. 할 일 / 업무일지 / RFID 사유는 누를 수 있다. 급여 적용 요청 / 라운딩 준비물 / 신규 문의 / 직원 상담은 `StatusChip tone="pending"`이고 누를 수 없다. 추천된 곳에는 "★ 추천" 글자를 함께 붙인다.
    2. **읽어낸 값**(`EmptyForm`)
       - 할 일: 담당자 선택, 기한
       - 업무일지: 담당자(기본값은 나)
       - RFID 사유: 수급자 선택(`names`와 이름이 같은 사람이 먼저), 날짜(추천 날짜). 값이 없으면 빈 칸이다.
    3. **함께 생기는 것**(글자 목록, 체크박스 없음. Rulings 표에 정한 것만 보여준다)
       - 할 일: "할 일 목록에 1건"
       - 업무일지: "오늘 업무일지에 1줄"
       - RFID 사유: "가나다 12/11 RFID 비고에 1줄 · 오늘 업무일지에 1줄"
    4. [옮기기] 버튼. 필수 값이 비어 있으면 비활성이다. 성공하면 다음 포스트잇이 선택된다.
  - **아래쪽**: "방금 옮긴 것" 목록(`listRecentTransfers`, 최근 5개)과 각 줄의 [되돌리기]
  - **오류**: 409는 화면 위에 "동료가 이미 옮긴 포스트잇입니다." 같은 서버 메시지를 한 줄로 보여주고 목록을 다시 불러온다.
  - `GuideSlide view="memoSort" userId={authUser.id} onOpenManual={() => goTo('userManual')}`
- 직접 쓴 색 없이 토큰만 쓴다. `memo-sort.css`는 `src/design/`에 있으므로 `TOKEN_ONLY`에 자동으로 포함된다.

- [ ] **Step 1: 화면 목록 테스트를 고친다.** `tests/navigation.test.mjs`와 `tests/screen-guides.test.mjs`에 `memoSort`를 넣는다. `screen-guides`의 기존 실패(`userChecklist` 누락)도 이 기회에 목록에 `userChecklist`를 넣어 고친다. → `node --test tests/navigation.test.mjs tests/screen-guides.test.mjs` 실패 확인
- [ ] **Step 2: 화면을 등록하고 구현한다.**
- [ ] **Step 3: 실행해서 통과 확인.** `node --test tests/navigation.test.mjs tests/screen-guides.test.mjs tests/design-tokens.test.mjs`, `npm run typecheck`, `npm run build`
- [ ] **Step 4: 커밋** `feat(포스트잇): 포스트잇 정리 화면`

### Task 6: 화면 검사

**Files:** Create `tests/memo-sort-ui.mjs`(필요하면 `tests/fixtures/memo-sort-ui.*`)

- 실행 환경
  - 환경변수: `WORK_UI_PLAYWRIGHT_MODULE=/Users/migdracios/overmind/apps/migdot/node_modules/playwright-core/index.mjs`, `WORK_UI_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`. 둘 중 하나라도 없으면 SKIP하고 exit 0
  - `tests/center-work-ui.mjs`처럼 vite를 띄우고 `/api/**`를 가짜 응답으로 바꾼다.
  - 가상 포스트잇 3장을 둔다: "가나다 11일 미전송(응급실)", "어제 차량 사용 120 → 1977", "직원상담일지 4건 작성".
- 1440과 390에서 확인할 것
  - [ ] 첫 카드를 누르면 패널이 열리고, 보낼 곳에서 "RFID 사유"에 "★ 추천"이 붙어 있다. 날짜 칸에 `2026-12-11`이 들어 있다.
  - [ ] 수급자 칸이 비어 있으면 [옮기기]가 비활성이다. 수급자를 고르면 활성이 된다.
  - [ ] [옮기기] → transfer 요청 body가 `{destination:'rfid', recipientId, date:'2026-12-11', assigneeId}`이다. 카드에 "→ RFID 사유" 딱지가 붙은 뒤 사라지고, 두 번째 카드가 선택된다.
  - [ ] "방금 옮긴 것"에서 [되돌리기] → undo 요청이 가고, 카드가 보드에 다시 나타난다.
  - [ ] 가짜 응답을 409로 바꾸면 서버 메시지가 한 줄로 보이고 목록 요청이 다시 간다.
  - [ ] 390: 시트가 아래에 열린다. [옮기기]까지 Tab으로 갈 수 있고, 포커스가 시트 밖으로 나가지 않는다.
  - [ ] `pageerror` 0건
- [ ] **실행.** `node tests/memo-sort-ui.mjs` PASS. 기존 `node tests/center-work-ui.mjs`, `node tests/mobile-navigation-ui.mjs`, `node tests/screen-guide-ui.mjs`, `node tests/design-visual-ui.mjs`도 PASS(견본 화면은 바뀌지 않아야 한다)
- [ ] **커밋** `test(포스트잇): 포스트잇 정리 화면 검사`

### Task 7: 문서와 운영 반영 안내

**Files:** Create `docs/memo-transfer.md`. Modify `docs/design-changelog.md`(R1 항목은 쓰지 않고, 새 CSS가 `TOKEN_ONLY`에 들어갔다는 사실만 확인), `development-tickets.json`(새 티켓 "포스트잇 이관(R1)" 추가, 기존 티켓 형식 그대로)

- [ ] **Step 1: `docs/memo-transfer.md`를 쓴다.** 보낼 곳별로 무엇이 생기는지, 되돌리기 규칙, 409 경우, Postgres에 적용할 DDL 위치(`server/postgres/schema.sql`의 `work_memo_transfers`)와 적용 명령(`npm run supabase:init`)을 표와 짧은 문장으로 적는다. 새 문단은 `unslop:unslop`으로 다듬는다.
- [ ] **Step 2: 티켓을 추가한다.** `development-tickets.json`에 기존 항목 형식(`title`, `status`, `description`, `view` 등)을 따라 `status: '진행 중'`으로 추가한다.
- [ ] **Step 3: 전체 검증.** `node --test tests/*.test.mjs`를 실행한다. 실패는 기존의 `drive-backup` 3건만 남아야 한다. `npm run build`도 성공해야 한다.
- [ ] **Step 4: 커밋** `docs(포스트잇): 이관 사용·운영 문서`
