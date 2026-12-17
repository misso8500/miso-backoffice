# 오류지정일 등록과 업무 큰 달력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 고시 확인과 달력에서 오류지정일을 등록·수정·삭제하고, 업무 화면의 "달력 보기"에서 오류지정일·고시 마감·서비스(RFID 전송 확인)·라운딩·할 일 마감을 탭으로 골라 한 달 큰 달력으로 본다.

**Architecture:** 오류지정일은 새 표 `work_error_days`와 전용 저장소(`server/work-error-days.mjs`)에 둔다. 달력 한 달치는 `GET /api/work/month-calendar` 하나로 주고, 서비스 일별 집계는 순수 함수(`shared/month-calendar.mjs`)로 만들어 서버가 RFID·일시정지 저장 자료에 적용한다. 화면은 새 컴포넌트 `WorkMonthCalendar`가 탭을 화면 안에서만 거르고, RFID·라운딩·고시로 이동은 App의 `goTo(view, focus)`와 공유 월(`setServiceMonth`)을 쓴다.

**Tech Stack:** Node ESM 서버(SQLite `node:sqlite` / Postgres), React 19 + TypeScript + Vite, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-17-error-days-calendar-design.md`

## Global Constraints

- 달력은 RFID·라운딩의 저장 자료(`work_rfid_months`, `recipient_service_rounding`)만 읽는다. 손 입력·엑셀 업로드를 구분하지 않는다.
- 서비스 집계 대상: 그 달 서비스 대상(`recipient_service_months.recipient_ids`)이면서 그 달 `work_rfid_months` 줄이 있는 수급자. 자료 없는 대상자는 `rfidMissing`으로만 알린다.
- 예정 = `rfidScheduled(date, settings, recipient)` 이고 그날이 일시정지 기간(`start_date` ≤ date, `returned_date`가 없거나 date < `returned_date`)에 들지 않음. 공휴일은 빼지 않는다.
- `unchecked`는 서울 기준 **어제까지**만 채운다.
- 오류지정일: 허용된 계정이면 누구나 추가·수정·삭제. 메모 200자. 날짜는 실제 달력 날짜. 한 번에 1~31개. 같은 근거(같은 `inbox_item_id`, 또는 둘 다 없음)와 같은 날은 지우지 않은 줄 하나만.
- 이름은 운영명이 있으면 운영명, 없으면 이름.
- 모든 새 요청은 기존 `/api/work/*`와 같은 로그인·허용 계정 확인을 거친다(`handleWorkTasks` 안에 둔다).
- 화면 문구는 한국어, 기존 화면 톤(해요체 대신 "~합니다"·짧은 명사형)을 따른다. 색·글자 크기는 CSS 변수만(하드코딩 색·px 글자 금지 — `tests`의 CSS 검사).

## Review Focus

1. 서비스 시작일이 달 중간이거나 종료일이 달 중간인 수급자 → 기간 밖 날짜는 예정·미확인 어디에도 세지 않는다. (Task 2 테스트)
2. 일시정지 중(아직 복귀 안 함)인 수급자 → 정지 시작일부터 달 끝까지 예정에서 빠진다. 복귀일 당일은 다시 예정. (Task 2 테스트)
3. 오류지정일을 지운 뒤 같은 날을 다시 등록 → 새 줄이 생기고 달력에 한 번만 보인다. (Task 1 테스트)
4. 근거 공지를 정리(dismiss)해도 오류지정일은 달력에 남는다. (Task 1 테스트)
5. 다른 사람이 등록한 오류지정일을 다른 계정이 수정·삭제할 수 있다. (Task 1 테스트)

---

### Task 1: 오류지정일 저장과 요청

**Files:**
- Create: `server/work-error-days-schema.sql` (SQLite)
- Modify: `server/postgres/schema.sql` (같은 표 + `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL … FROM anon, authenticated`, 기존 work 표와 같게)
- Create: `server/work-error-days.mjs`
- Modify: `server/work-task-stores.mjs` (SQLite에서 schema 읽기 — `work-task-schema.sql` 다음 줄; `createWorkStore` 반환에 `...createErrorDayStore(transaction)`)
- Modify: `server/work-tasks.mjs` (라우트, `/api/work/rfid` 라우트 근처)
- Modify: `server/inbox-store.mjs` (`detail()`에 `errorDays`)
- Test: `tests/work-error-days.test.mjs`

**Interfaces:**
- Produces (store):
  - `errorDays(from: string, to: string) → Promise<ErrorDay[]>` (지우지 않은 것, 날짜순)
  - `addErrorDays(body: { inboxItemId?: string|null, dates: string[], note?: string }, current) → Promise<ErrorDay[]>`
  - `updateErrorDay(id: string, body: { date: string, note: string }, current) → Promise<ErrorDay>`
  - `deleteErrorDay(id: string, current) → Promise<{ id: string }>`
  - `ErrorDay = { id, date, note, inboxItemId: string|null, subject: string|null, createdByName, createdAt, updatedByName: string|null, updatedAt: string|null }` (`subject`는 연결된 연락 제목, LEFT JOIN)
- Produces (HTTP): `POST /api/work/error-days` → 201 `ErrorDay[]`; `PUT /api/work/error-days/:id` → 200 `ErrorDay`; `DELETE /api/work/error-days/:id` → 200 `{ id }`
- Produces: `GET /api/work/inbox/:id` 응답에 `errorDays: ErrorDay[]` (그 연락 것만)
- 표: `work_error_days(id TEXT PK, error_date TEXT NOT NULL, inbox_item_id TEXT REFERENCES inbox_items(id), note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL, updated_by_name TEXT, updated_at TEXT, deleted_at TEXT, deleted_by TEXT)` + 인덱스 `(error_date) WHERE deleted_at IS NULL`. 중복 막기는 코드에서(같은 근거·같은 날 지우지 않은 줄이 있으면 그 줄을 돌려준다; `inbox_item_id IS NULL`끼리도 같은 근거로 본다).

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/work-error-days.test.mjs`. 설정은 `tests/inbox-api.test.mjs`의 `setup`·`call`(handleWorkTasks) 방식을 따른다. 사용자 둘: `a@example.com`(등록), `b@example.com`(수정·삭제) — `AUTH_ALLOWED_EMAILS='a@example.com,b@example.com'`.

```js
test('register from a notice, again is the same row, other user edits and deletes', async t => {
  // 연락 하나 저장: store.saveCollected([{ kind:'notice', sourceKey:'portal:2026-12-07:앱 오류 지정일 안내', label:'오류지정일', sender:'장기요양정보시스템', subject:'앱 오류 지정일 안내', bodyText:'', linkUrl:null, receivedAt:'2026-12-06T15:00:00.000Z', attachments:[] }])
  const first = await call(store, 'POST', '/api/work/error-days', { inboxItemId: itemId, dates: ['2026-12-07', '2026-12-08'], note: '  앱 전송 장애 09~11시 ' }, userA);
  assert.equal(first.status, 201);
  assert.deepEqual(first.body.map(d => [d.date, d.note, d.subject]), [['2026-12-07', '앱 전송 장애 09~11시', '앱 오류 지정일 안내'], ['2026-12-08', '앱 전송 장애 09~11시', '앱 오류 지정일 안내']]);
  const again = await call(store, 'POST', '/api/work/error-days', { inboxItemId: itemId, dates: ['2026-12-07'] }, userA);
  assert.equal(again.body[0].id, first.body[0].id);
  const edited = await call(store, 'PUT', `/api/work/error-days/${first.body[1].id}`, { date: '2026-12-09', note: '오후 장애' }, userB);
  assert.deepEqual([edited.body.date, edited.body.note, edited.body.updatedByName], ['2026-12-09', '오후 장애', 'B']);
  assert.equal((await call(store, 'PUT', `/api/work/error-days/${first.body[1].id}`, { date: '2026-12-07', note: '' }, userB)).status, 409);
  assert.equal((await call(store, 'DELETE', `/api/work/error-days/${first.body[0].id}`, undefined, userB)).status, 200);
  assert.deepEqual((await store.errorDays('2026-12-01', '2026-12-31')).map(d => d.date), ['2026-12-09']);
  const reAdded = await call(store, 'POST', '/api/work/error-days', { inboxItemId: itemId, dates: ['2026-12-07'] }, userA);
  assert.notEqual(reAdded.body[0].id, first.body[0].id);
  assert.deepEqual((await call(store, 'GET', `/api/work/inbox/${itemId}`)).body.errorDays.map(d => d.date), ['2026-12-07', '2026-12-09']);
});

test('without a notice, after the notice is dismissed, and bad input', async t => {
  const direct = await call(store, 'POST', '/api/work/error-days', { dates: ['2026-12-10'], note: '전화 안내' }, userA);
  assert.equal(direct.body[0].inboxItemId, null);
  assert.equal((await call(store, 'POST', '/api/work/error-days', { dates: ['2026-12-10'] }, userA)).body[0].id, direct.body[0].id);
  // 근거 공지를 정리해도 남는다: store.dismissInboxItems({ items:[{ id:itemId, version }] }, current) 후 errorDays에 그대로
  for (const bad of [{ dates: [] }, { dates: ['2026-02-30'] }, { dates: Array(32).fill('2026-12-01') }, { dates: ['2026-12-01'], note: 'x'.repeat(201) }])
    assert.equal((await call(store, 'POST', '/api/work/error-days', bad, userA)).status, 400);
  assert.equal((await call(store, 'POST', '/api/work/error-days', { inboxItemId: 'nope', dates: ['2026-12-01'] }, userA)).status, 404);
  assert.equal((await call(store, 'POST', '/api/work/error-days', { dates: ['2026-12-01'] }, null)).status, 401);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/work-error-days.test.mjs` / Expected: FAIL (`404 업무 API를 찾을 수 없습니다` 또는 `store.errorDays is not a function`)

- [ ] **Step 3: 구현** — `createErrorDayStore(transaction)`를 `server/work-error-days.mjs`에 만들고, 위 Interfaces대로 라우트 3개를 `handleWorkTasks`에 연결한다. 날짜 검사는 `inbox-portal.mjs`의 `validDate`와 같은 방식(`YYYY-MM-DD` + 왕복 비교), 메모는 앞뒤 공백 제거 후 200자 넘으면 400. `current.me.name`을 이름으로 저장. Postgres schema에도 같은 표를 넣고 `migrate` 대상 파일이 schema.sql 하나임을 확인. `inbox-store.mjs`의 `detail()`에서 `SELECT … FROM work_error_days WHERE inbox_item_id=$1 AND deleted_at IS NULL ORDER BY error_date`.

- [ ] **Step 4: 통과 확인** — Run: `node --test tests/work-error-days.test.mjs tests/inbox-*.test.mjs` / Expected: 모두 PASS

- [ ] **Step 5: 커밋** — `git add server/work-error-days.mjs server/work-error-days-schema.sql server/postgres/schema.sql server/work-task-stores.mjs server/work-tasks.mjs server/inbox-store.mjs tests/work-error-days.test.mjs` / `git commit -m "ADD 오류지정일 저장: 공지에서·직접 등록, 누구나 수정·삭제, 같은 근거·같은 날은 하나"`

### Task 2: 달력 한 달치 요청과 서비스 일별 집계

**Files:**
- Create: `shared/month-calendar.mjs`, `shared/month-calendar.d.mts`
- Create: `server/work-month-calendar.mjs`
- Modify: `server/work-task-stores.mjs` (`...createMonthCalendarStore(transaction)`), `server/work-tasks.mjs` (라우트)
- Test: `tests/work-month-calendar.test.mjs`

**Interfaces:**
- Consumes: Task 1 `errorDays(from, to)`; `rfidScheduled`, `rfidMonthDates`, `emptyRfidSettings` (`shared/work-rfid.mjs`); `roundingValue` (`server/recipient-service-rounding.mjs`)
- Produces (shared, 순수):
  - `serviceDays(month: string, people: ServicePerson[], today: string) → Record<string, { scheduled: number, checked: number, unchecked: { recipientId: string, name: string }[] }>`
  - `ServicePerson = { recipientId, name, serviceStartDate, serviceEndDate, settings, records: Record<date, { checked: boolean }>, pauses: { startDate: string, returnedDate: string|null }[] }`
  - 그 달 모든 날짜 키를 만든다(예정 0인 날도 `{ scheduled: 0, checked: 0, unchecked: [] }`).
- Produces (store): `monthCalendar(month: string, today?: string) → Promise<MonthCalendar>`
  - `MonthCalendar = { month, errorDays: ErrorDay[], noticeDues: Due[], memoDues: Due[], services: ReturnType<serviceDays>, rfidMissing: { recipientId, name }[], roundings: { recipientId, name, date, planned: boolean, status, assigneeName: string }[] }`
  - `Due = { memoId, date, dueKind: 'deadline'|'effective', title, assigneeId: string|null, inboxItemId: string|null }` — `work_quick_memos`에서 `closed_at IS NULL AND deleted_at IS NULL AND due_date` 그 달 안. `inbox_item_id` 있으면 `noticeDues`, 없으면 `memoDues`.
  - 라운딩: 그 달 `recipient_service_rounding` 줄마다 `roundingValue(row, task)`로 값을 얻어 `date`가 있으면 `{ date, planned:false }`, 없고 `plannedDate`가 그 달이면 `{ date: plannedDate, planned:true }`. 담당자 이름은 `work_assignees`에서.
- Produces (HTTP): `GET /api/work/month-calendar?month=YYYY-MM` → 200 `MonthCalendar`; 잘못된 월 400.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/work-month-calendar.test.mjs`

```js
test('service days: only scheduled days, bounds, pauses, and unchecked only up to yesterday', () => {
  const people = [
    { recipientId: 'a', name: '가', serviceStartDate: '2026-12-03', serviceEndDate: '', settings: { ...emptyRfidSettings(), pattern: 'weekdays' },
      records: { '2026-12-03': { checked: true } }, pauses: [] },
    { recipientId: 'b', name: '나', serviceStartDate: '', serviceEndDate: '2026-12-09', settings: { ...emptyRfidSettings(), pattern: 'monSat' },
      records: {}, pauses: [{ startDate: '2026-12-04', returnedDate: '2026-12-07' }] },
  ];
  const days = serviceDays('2026-12', people, '2026-12-09');
  assert.equal(Object.keys(days).length, 31);
  assert.deepEqual(days['2026-12-02'], { scheduled: 1, checked: 0, unchecked: [{ recipientId: 'b', name: '나' }] });   // a는 시작 전
  assert.deepEqual(days['2026-12-03'], { scheduled: 2, checked: 1, unchecked: [{ recipientId: 'b', name: '나' }] });
  assert.equal(days['2026-12-05'].scheduled, 0);   // 토: a는 평일만, b는 정지 중
  assert.equal(days['2026-12-07'].scheduled, 2);   // 복귀일 당일은 다시 예정
  assert.deepEqual(days['2026-12-09'], { scheduled: 2, checked: 0, unchecked: [] });   // 오늘은 경고 없음
  assert.equal(days['2026-12-10'].scheduled, 1);   // b는 종료 후
});

for (const mode of ['sqlite', 'postgres-adapter']) test(`${mode}: month calendar gathers error days, dues, services, missing RFID and roundings`, async t => {
  // tests/work-rfid.test.mjs의 bridge 설정을 따른다. 수급자 a(운영명 '가A'), b, c를 만들고
  // recipient_service_months('2026-12', ['a','b','c']), work_rfid_months는 a·b만 저장(c는 자료 없음),
  // 포스트잇 둘(하나는 inbox_item_id 있음, due 2026-12-15 / 하나는 없음, due 2026-12-20, 하나는 닫힘),
  // 오류지정일 2026-12-07, 라운딩 a: date 2026-12-11 status visited / b: plannedDate 2026-12-18.
  const cal = await store.monthCalendar('2026-12', '2026-12-17');
  assert.deepEqual(cal.errorDays.map(d => d.date), ['2026-12-07']);
  assert.deepEqual(cal.noticeDues.map(d => d.date), ['2026-12-15']);
  assert.deepEqual(cal.memoDues.map(d => d.date), ['2026-12-20']);
  assert.deepEqual(cal.rfidMissing, [{ recipientId: 'c', name: 'C' }]);
  assert.equal(cal.services['2026-12-07'].unchecked[0].name, '가A');
  assert.deepEqual(cal.roundings.map(r => [r.date, r.planned]), [['2026-12-11', false], ['2026-12-18', true]]);
  assert.equal((await call('GET', '/api/work/month-calendar?month=2026-13')).status, 400);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/work-month-calendar.test.mjs` / Expected: FAIL (모듈 없음)

- [ ] **Step 3: 구현** — `serviceDays`(순수)와 `createMonthCalendarStore(transaction)`. 수급자·RFID 문서는 `work-rfid.mjs`와 같은 쿼리 모양으로 읽고(삭제 제외 `recipientNotDeleted()`), 일시정지는 `recipient_service_pauses`에서 그 달과 겹치는 줄만(`start_date <= 말일 AND (returned_date IS NULL OR returned_date > 1일)`). `today` 기본값은 서울 날짜(`seoulToday`).

- [ ] **Step 4: 통과 확인** — Run: `node --test tests/work-month-calendar.test.mjs tests/work-rfid.test.mjs` / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "ADD 업무 달력 한 달치: 오류지정일·고시/할 일 마감·서비스 일별 예정·전송 확인(일시정지 제외, 어제까지 미확인)·RFID 자료 없는 대상·라운딩"`

### Task 3: 고시 확인 — 오류지정일 등록 칸

**Files:**
- Create: `src/lib/error-days.ts`
- Create: `src/ErrorDayEditor.tsx` (고시 상세와 달력 모아보기에서 같이 쓰는 등록·수정·삭제 칸)
- Modify: `src/lib/inbox.ts` (`InboxDetail`에 `errorDays: ErrorDay[]`), `src/Inbox.tsx` (`Detail` 안, 첨부 아래)
- Modify: `src/Inbox.css` 또는 새 `src/ErrorDayEditor.css`
- Test: `tests/inbox-ui.mjs`에 이어 쓰기(기존 UI 검사 방식) 또는 타입 검사 + 수동 확인

**Interfaces:**
- Consumes: Task 1 HTTP
- Produces: `src/lib/error-days.ts` — `type ErrorDay`(Task 1과 같은 모양), `addErrorDays(input: { inboxItemId?: string; dates: string[]; note: string }) → Promise<ErrorDay[]>`, `updateErrorDay(id, { date, note }) → Promise<ErrorDay>`, `deleteErrorDay(id) → Promise<{ id: string }>`, `loadMonthCalendar(month: string) → Promise<MonthCalendar>`(Task 4가 씀; 타입 `MonthCalendar`도 여기서 내보냄)
- Produces: `<ErrorDayEditor days={ErrorDay[]} inboxItemId?={string} defaultDate?={string} open={boolean} onChanged={() => void} onOpenCalendar?={(month: string) => void}/>` — 날짜 고르기(`DateInput`)+[날짜 추가]로 여러 날을 담고, 메모 한 줄, [등록]; 이미 있는 날은 칩(날짜·메모·[고치기]·[지우기]); 고치기는 그 칩을 날짜·메모 입력으로 바꿔 [저장]/[취소].

- [ ] **Step 1:** `Inbox.tsx`의 `Detail`에서 `detail.label === '오류지정일'`이면 `open`, 아니면 접힌 `<details>`("달력에 오류지정일 등록")로 `ErrorDayEditor`를 놓는다. 등록·수정·삭제 뒤 `loadInboxItem`으로 상세를 다시 읽는다. 등록 성공 문구: `"{M/D} 오류지정일을 달력에 올렸습니다."` + [달력에서 보기](Task 4의 `onOpenCalendar`, 첫 날짜의 달).
- [ ] **Step 2:** Run: `npx tsc -b && npx vite build` / Expected: 오류 없음
- [ ] **Step 3:** Run: `node --test tests/*.test.mjs` / Expected: 새 실패 없음(기존 `copay.test.mjs` 로컬 엑셀 1건은 이전부터 실패)
- [ ] **Step 4: 커밋** — `git commit -m "ADD 고시 확인에서 오류지정일 등록·고치기·지우기"`

### Task 4: 업무 화면 "달력 보기"

**Files:**
- Create: `src/WorkMonthCalendar.tsx`, `src/WorkMonthCalendar.css`
- Modify: `src/WorkHub.tsx` (탭 "이 달의 할 일" / "달력 보기", 같은 `month` 공유, 받는 콜백 추가)
- Modify: `src/App.tsx` (`WorkHub`에 `onOpenRfid`, `onOpenVisits`, `initialTab`·`initialMonth` 전달; `WorkRfid`에 `initialRecipient`; `Inbox`에 `onOpenCalendar(month)` → 업무 화면 달력 탭·그 달로 이동)
- Modify: `src/WorkRfid.tsx` (`initialRecipient?: { id: string; name: string }` 받으면 그 수급자를 펼친 채 시작)
- Test: 타입 검사·빌드 + 수동 확인(아래 Step 4)

**Interfaces:**
- Consumes: Task 3 `loadMonthCalendar`, `MonthCalendar`, `<ErrorDayEditor/>`; `workCalendarRange`(`shared/work-calendar.mjs`); `setServiceMonth`(`src/lib/service-month.ts`); App의 `goTo(view, focus?)`
- Produces: `WorkHub` props 추가 `initialTab?: 'board' | 'calendar'`, `initialMonth?: string` (고시 확인의 [달력에서 보기]가 씀)
- Produces: `<WorkMonthCalendar month={string} onMonthChange={(m) => void} onOpenInbox={(id) => void} onOpenRfid={(recipient: {id,name}, month) => void} onOpenVisits={(recipient: {id,name}, month) => void}/>`
- 탭 id와 표시: `all` 전체 / `notice` 고시·오류지정일 / `service` 서비스·라운딩 / `memo` 할 일 마감. 탭마다 칸에 들어가는 것:
  - `notice`: 오류지정일 붉은 띠 "⚠ 오류지정일", 고시 마감(제목 + "고시")
  - `service`: "서비스 N · 확인 M"(scheduled 0이면 생략), unchecked 있으면 "⚠ K", "라운딩 K건"
  - `memo`: 할 일 마감 제목
  - `all`: 위 셋 모두
- 칸 표시 한도: 달력 칸당 3줄, 넘으면 "N개 더" → 모아보기. 그 달 밖 칸은 흐리게·비움.
- 모아보기 순서(스펙 그대로): 오류지정일(`ErrorDayEditor`, 그날을 `defaultDate`) → 전송 확인 안 된 수급자(이름 → `onOpenRfid`) → 예정·확인 수 → 라운딩(→ `onOpenVisits`) → 고시 마감(→ `onOpenInbox`) → 할 일 마감(→ "이 달의 할 일" 탭으로). 서비스 탭이나 전체에서 `rfidMissing`이 있으면 모아보기 끝에 "RFID 자료가 없는 서비스 대상 N명: 가, 나…".
- 이동할 때 `setServiceMonth(month)`를 먼저 부른다(RFID·라운딩 화면이 같은 달로 열림).

- [ ] **Step 1:** `WorkMonthCalendar` 작성. 칸 격자·오늘 강조·반응형은 `WorkCalendar.tsx`/`WorkHub.css`의 `work-calendar-*` 클래스를 재사용하고, 새 CSS는 띠·경고 표시만(CSS 변수만).
- [ ] **Step 2:** `WorkHub` 탭과 App 연결, `WorkRfid` `initialRecipient`.
- [ ] **Step 3:** Run: `npx tsc -b && npx vite build && node --test tests/*.test.mjs` / Expected: 빌드 성공, 새 실패 없음
- [ ] **Step 4: 수동 확인** — `npm run dev` + 로컬 API로: 오류지정일이 있는 날 칸에 띠가 보이고, 누르면 미확인 수급자가 맨 위, 이름을 누르면 RFID 화면이 그 달·그 수급자 펼침으로 열린다. 탭을 바꿔도 다시 불러오지 않는다(네트워크 1회). 달을 바꾸면 "이 달의 할 일"도 같은 달.
- [ ] **Step 5: 커밋** — `git commit -m "ADD 업무 화면 달력 보기: 탭(전체/고시·오류지정일/서비스·라운딩/할 일 마감), 그날 모아보기에서 전송 안 된 수급자·직접 등록"`
