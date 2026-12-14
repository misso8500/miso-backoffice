# 마감 놓침 방지 1단계 (받은 연락) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공용 네이버 메일(등록 발신처)과 공단 공지·고시를 매일 모아 저장하고, 사람이 마감일을 확인하면 이 달의 할 일 보드에 마감 포스트잇을 붙이며, 매일 아침 공용 메일함으로 요약 메일을 보낸다.

**Architecture:** 새 스토어 `createInboxStore(transaction)`를 기존 `createWorkStore`에 합쳐 SQLite(테스트)·Postgres(운영) 양쪽에서 같은 코드로 돈다. 외부 접속(IMAP·SMTP·공단 웹)은 각각 작은 어댑터 함수 뒤에 두고, 수집·요약 로직은 어댑터를 주입받아 가짜로 테스트한다. Vercel Cron이 인증 없이 `CRON_SECRET`으로만 열리는 `/api/cron/inbox-*` 세 경로를 부른다. 포스트잇에 마감일 열을 더해 보드·달력·요약이 같은 데이터를 본다.

**Tech Stack:** Node ESM(`server/*.mjs`), `node:test` + `node:sqlite`, React 19 + Vite, Playwright(`playwright-core`) UI 스크립트, 새 의존성 `imapflow`, `mailparser`, `nodemailer`.

**Spec:** `docs/superpowers/specs/2026-12-14-deadline-inbox-design.md`

## 진행 상황 (2026-12-14, 완료)

모든 Task 구현·검토 완료. 브랜치 전체 검토에서 나온 지적(공단 수집 실패 기록, 공단 14일 기준, 메일 발신처 우선 확인·40초 제한, 36시간 무성공 경고, 마지막 포스트잇 삭제 시 미확인 복귀, 지난 시행일 처리, 표시 이름 위조)을 고치고 재검토를 통과했다. 15MB 첨부가 Vercel 응답 한도(약 4.5MB)를 넘는지는 미리보기 배포에서 확인해야 한다(`docs/work-hub.md`).

| Task | 상태 | 커밋 |
|---|---|---|
| 1 한국 날짜·D-day | ✅ 완료 | 07cd9c1 |
| 2 포스트잇 마감일·이월 | ✅ 완료 | 22a9ec8 |
| 3 받은 연락 저장소 | ✅ 완료 | ace2e9e |
| 4 메일 수집 | ✅ 완료 (수정 1회) | b4bf7c7, 657174e |
| 5 공단 공지·고시 수집 | ✅ 완료 (수정 1회) | b599324, 3f42c10 |
| 6 요약 메일 | ✅ 완료 (수정 1회) | 1928e14, 5338722 |
| 7 API·Cron | ✅ 완료 (수정 2회) | 6bd5cec, 79cab41, df0ae7a |
| 8 달력 포스트잇 마감 | ✅ 완료 | c9aab2d, 4583e7b |
| 9 보드 마감 입력·딱지 | ✅ 완료 | 3e472b5 |
| 10 받은 연락 화면·메뉴 | ✅ 완료 | ede379c |
| 11 전체 확인 | ✅ 완료 | 0a9f540, 2d42d7d |
| 전체 검토 수정 | ✅ 완료 (재검토 통과) | 0b28631..c91c3c2 |

참고: `WorkCalendar`는 앱 어디에도 붙어 있지 않아(이 작업 전부터) Task 8의 달력 마감 표시는 화면에 보이지 않는다.

## Global Constraints

- 실제 네이버 계정 준비(IMAP 켜기, 앱 비밀번호, 실제 발신처)는 이번 범위 밖이다. 외부 접속은 환경변수 `NAVER_MAIL_USER`, `NAVER_MAIL_PASSWORD`, `CRON_SECRET`, `MISO_APP_URL` 뒤에 두고, 값이 없으면 해당 수집/발송은 "설정 안 됨" 실패로 기록한다(예외로 죽지 않는다). 테스트는 전부 가짜 어댑터로 한다.
- IMAP `imap.naver.com:993` TLS, SMTP `smtp.naver.com:465` TLS. 이 기능은 메일함을 **읽기만** 한다(플래그 변경·삭제·이동 금지, IMAP은 `readOnly`로 연다). 발송은 공용 계정 → 공용 계정 요약 메일 하나뿐.
- 처음 연결(커서 없음)은 **최근 14일** 메일·게시글만 가져온다.
- 한 번 실행에 메일 최대 **30통**. 남으면 커서를 저장하고 다음 실행이 이어 받는다.
- 첨부 파일당 **15MB** 초과는 내용 없이 이름·크기만 저장하고 `skipped_reason='too_large'`.
- Cron(UTC): `0 19 * * *` 메일, `20 19 * * *` 공단, `50 19 * * *` 요약 (= 한국 시간 04:00 / 04:20 / 04:50). Cron 요청은 `Authorization: Bearer ${CRON_SECRET}`이 맞을 때만 처리, 아니면 401.
- 모든 날짜·D-day는 한국 시간(`Asia/Seoul`) 날짜 기준.
- 마감 딱지 구간: 지난 마감·오늘 = `overdue`/`today`(빨강), D-1~D-3 `d3`(주황), D-4~D-7 `d7`(노랑), 그 밖 `later`(회색). 색과 함께 글자(`마감 지남`, `오늘 마감`, `D-3`)로 적는다.
- 요약 메일 제목 형식: `[미소] 미확인 {n} · 마감 D-3 {m} · 오늘 마감 {k}`. 알릴 것이 하나도 없으면(실패·지난·오늘·D-7 이내·미확인 모두 0) 보내지 않는다.
- 화면 글자·색은 기존 `:root` 변수만(`tests/design-tokens.test.mjs` 기준치를 늘리지 않는다). 상태는 색 + 글자.
- 공동 업무 허용 계정만 `/api/work/inbox/*`를 쓴다(기존 `handleWorkTasks` 인증 흐름 안).
- 새 테이블은 SQLite용 `server/inbox-schema.sql`과 Postgres용 `server/postgres/schema.sql` 양쪽에 같은 구조로 넣고, Postgres 쪽은 기존처럼 `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL ... FROM anon, authenticated`.
- 테스트 실행: 단위 `node --test tests/<file>.test.mjs`, UI `node tests/<file>-ui.mjs`. 타입·빌드 `npm run build`.
- 커밋 메시지 형식은 저장소 관례(`ADD …`, `CHANGE …`, `FIX …`, 한국어)를 따르고 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. 발신자 표시가 `"금천구청" <Kim@Geumcheon.go.kr>`처럼 이름·대문자를 섞어 와도, 도메인 규칙 `@geumcheon.go.kr`이 그 주소와 하위 도메인(`x@mail.geumcheon.go.kr`)에 맞아야 하고 `x@notgeumcheon.go.kr`에는 맞으면 안 된다. → Task 4 `senderMatches` 테스트.
2. EUC-KR·RFC 2047로 인코딩된 제목·첨부 파일명이 깨지지 않아야 한다. → Task 4에 EUC-KR `.eml` 픽스처 테스트.
3. 요약은 한국 시간 04:50(UTC 전날 19:50)에 돈다. D-day를 UTC 날짜로 세면 하루 어긋난다. → Task 1 `seoulToday` 테스트(UTC 19:50 → 다음 날 한국 날짜).
4. 같은 메일이 두 번 잡히거나(실행 겹침, 커서 재설정, UIDVALIDITY 변경) `Message-ID`가 없는 메일이 와도 한 번만 저장. → Task 3 `saveCollected` 중복 테스트(없으면 보낸이+제목+날짜 해시).
5. 공단 페이지 구조가 바뀌어 글이 0개로 읽히면 "새 글 없음"이 아니라 **실패**로 기록돼야 한다(조용한 누락 금지). → Task 5 빈 목록 = 실패 테스트.

---

## File Structure

| 파일 | 역할 |
|---|---|
| `shared/inbox-deadlines.mjs` (신규) | 한국 날짜, D-day, 딱지 구간·문구. 서버(요약)·화면(보드·받은 연락) 공용 |
| `server/inbox-schema.sql` (신규) | SQLite용 `inbox_*` 테이블 |
| `server/postgres/schema.sql` (수정) | Postgres용 같은 테이블 + `work_quick_memos` 열 추가 |
| `server/work-task-schema.sql`, `server/work-task-stores.mjs` (수정) | SQLite 포스트잇 열 추가 마이그레이션, 인박스 스토어 합치기 |
| `server/work-quick-memos.mjs` (수정) | 포스트잇 마감일·담당자·연결, 이번 달 이월, 마감 수정 |
| `server/inbox-store.mjs` (신규) | 발신처, 수집 저장, 목록·상세·첨부, 확인 결정, 실행 기록 |
| `server/inbox-mail.mjs` (신규) | 발신처 매칭, 메일 수집 로직, IMAP 어댑터 |
| `server/inbox-notices.mjs` (신규) | 공단 목록 해석, 수집 로직, fetch 어댑터 |
| `server/inbox-digest.mjs` (신규) | 요약 메일 내용 만들기, 발송 로직, SMTP 어댑터 |
| `server/inbox-routes.mjs` (신규) | `/api/work/inbox/*`(인증 후), `/api/cron/inbox-*`(Cron 비밀값) |
| `server/work-tasks.mjs`, `server/postgres/api.mjs` (수정) | 라우트 연결 |
| `server/work-journal.mjs`, `shared/work-calendar-entries.mjs` (수정) | 달력에 포스트잇 마감 |
| `src/WorkQuickMemos.tsx`, `src/WorkHub.css` (수정) | 보드의 마감 입력·딱지·이름표 |
| `src/Inbox.tsx`, `src/Inbox.css`, `src/lib/inbox.ts` (신규) | 받은 연락 화면 |
| `src/lib/navigation.ts`, `src/lib/screen-guides.ts`, `src/App.tsx` (수정) | 메뉴·안내·미확인 배지 |
| `vercel.json`, `.env.example`, `docs/work-hub.md` (수정) | Cron, 환경변수, 사용 안내 |

---

### Task 1: 한국 날짜·D-day 공용 함수

**Files:**
- Create: `shared/inbox-deadlines.mjs`
- Test: `tests/inbox-deadlines.test.mjs`

**Interfaces:**
- Produces:
  - `seoulToday(now: Date = new Date()): string` → `'YYYY-MM-DD'`
  - `daysUntil(dueDate: string, today: string): number` (오늘 0, 어제 -1)
  - `deadlineBucket(dueDate: string, today: string): 'overdue'|'today'|'d3'|'d7'|'later'`
  - `deadlineLabel(dueDate: string, today: string, kind: 'deadline'|'effective' = 'deadline'): string`

- [ ] **Step 1: Write the failing test**

```js
test('seoulToday uses Korean date at the 04:50 cron time', () => {
  assert.equal(seoulToday(new Date('2026-12-14T19:50:00Z')), '2026-12-15');
  assert.equal(seoulToday(new Date('2026-12-14T14:59:59Z')), '2026-12-14');
});
test('buckets and labels', () => {
  const t = '2026-12-15';
  assert.deepEqual(['2026-12-14','2026-12-15','2026-12-16','2026-12-18','2026-12-19','2026-12-22','2026-12-23'].map(d => deadlineBucket(d, t)),
    ['overdue','today','d3','d3','d7','d7','later']);
  assert.equal(deadlineLabel('2026-12-14', t), '마감 지남');
  assert.equal(deadlineLabel('2026-12-15', t), '오늘 마감');
  assert.equal(deadlineLabel('2026-12-18', t), '마감 12/18 (D-3)');
  assert.equal(deadlineLabel('2026-12-18', t, 'effective'), '시행 12/18');
  assert.equal(daysUntil('2027-01-01', '2026-12-31'), 1);
});
```

- [ ] **Step 2: Run** `node --test tests/inbox-deadlines.test.mjs` → FAIL (module not found)
- [ ] **Step 3: Implement** in `shared/inbox-deadlines.mjs`. `seoulToday` uses `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })`. `daysUntil` parses both as UTC noon to avoid DST/offset drift. Effective dates never say 지남; past 시행일 label is `시행 12/14`.
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락: 한국 날짜와 마감 D-day 구간 공용 함수`

---

### Task 2: 포스트잇 마감일·담당자·연결, 이번 달 이월

**Files:**
- Modify: `server/work-task-schema.sql`, `server/postgres/schema.sql` (`work_quick_memos` 뒤 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`), `server/work-task-stores.mjs:271-281` (SQLite 열 추가 분기), `server/work-quick-memos.mjs`, `server/work-tasks.mjs:59-75` (memo 라우트)
- Test: `tests/work-quick-memo-due.test.mjs` (`tests/work-tasks.test.mjs`의 `database()`·`createSqliteWorkStore` 준비 방식을 따른다)

**Interfaces:**
- Consumes: `seoulToday`, `deadlineBucket` (Task 1)
- Produces:
  - 새 열: `due_date TEXT`, `due_kind TEXT` (`'deadline'|'effective'`, `due_date`가 있을 때만), `assignee_id TEXT` (고정 담당자 id, `shared/work-assignees.mjs`), `inbox_item_id TEXT`
  - 공개 메모 필드 추가: `dueDate: string|null, dueKind: 'deadline'|'effective'|null, assigneeId: string|null, inboxItemId: string|null, sourceLabel: string|null`(연결된 받은 연락의 이름표, JOIN으로)
  - `insertQuickMemo(q, fields: { id, title, relatedName, category, dueDate, dueKind, assigneeId, inboxItemId }, current): Promise<row>` — 같은 파일에서 export. `createQuickMemo`와 인박스 스토어(Task 3)가 함께 쓴다.
  - `createQuickMemo(body, current, categories)`가 `body.dueDate`(선택, `YYYY-MM-DD` 실재 날짜), `body.assigneeId`(선택, 고정 담당자 id)를 받는다. 일반 포스트잇의 `dueKind`는 `'deadline'`.
  - `updateQuickMemoDue(id, { dueDate, dueKind, assigneeId, title }, current)` → 공개 메모. 완료·삭제된 메모면 409. 라우트 `PUT /api/work/quick-memos/:id`.
  - `quickMemos(closed=false, before, month)`: `month`가 한국 시간 이번 달이면 `created_at`이 그 달이 아니어도 `due_date IS NOT NULL AND closed_at IS NULL`인 메모를 함께 돌려준다. 정렬은 지금처럼 `created_at DESC`(페이지 커서 유지).

- [ ] **Step 1: Write the failing tests**
  - `due date is validated`: `dueDate: '2026-02-30'` → 400, `assigneeId: 'invented'` → 400, 정상값 저장 후 `memo.dueDate === '2026-12-20'`, `memo.dueKind === 'deadline'`.
  - `open due memo carries into this month`: 11월 `created_at`으로 바꾼 마감 메모와 마감 없는 메모를 두고, 이번 달 조회에 마감 메모만 포함, 11월 조회에는 둘 다. 마감 메모를 도장(`closeQuickMemo`)으로 닫으면 이번 달 열린 목록에서 빠진다.
  - `due edit`: `updateQuickMemoDue`로 날짜·담당자 바뀜, 닫힌 메모는 409.
  - 이번 달 판정은 테스트에서 `created_at`을 `seoulToday()` 기준 지난달로 UPDATE해 만든다.
- [ ] **Step 2: Run** `node --test tests/work-quick-memo-due.test.mjs` → FAIL
- [ ] **Step 3: Implement** 열 추가(양쪽 스키마), `insertQuickMemo` 추출, 검증(날짜는 `server/work-journal.mjs`의 `workDate`, 담당자는 `fixedWorkAssignees`), 이월 조건, PUT 라우트.
- [ ] **Step 4: Run** 새 테스트와 기존 `node --test tests/work-tasks.test.mjs tests/work-tasks-api.test.mjs` → PASS
- [ ] **Step 5: Commit** `ADD 포스트잇 마감일·담당자, 마감 있는 미완료 포스트잇은 이번 달 보드에 이월`

---

### Task 3: 받은 연락 저장소

**Files:**
- Create: `server/inbox-schema.sql`, `server/inbox-store.mjs`
- Modify: `server/postgres/schema.sql` (같은 테이블), `server/work-task-stores.mjs` (SQLite에서 `inbox-schema.sql` 실행, `...createInboxStore(transaction)` 합치기)
- Test: `tests/inbox-store.test.mjs`

**Interfaces:**
- Consumes: `insertQuickMemo` (Task 2)
- Produces — tables:
  - `inbox_senders(id TEXT PK, pattern TEXT NOT NULL UNIQUE, label TEXT NOT NULL, created_at TEXT NOT NULL)` — `pattern`은 소문자 주소 또는 `@도메인`
  - `inbox_items(id TEXT PK, kind TEXT CHECK IN ('mail','notice'), source_key TEXT NOT NULL UNIQUE, label TEXT NOT NULL, sender TEXT NOT NULL, subject TEXT NOT NULL, body_text TEXT NOT NULL, link_url TEXT, received_at TEXT NOT NULL, status TEXT CHECK IN ('unreviewed','no_deadline','scheduled') DEFAULT 'unreviewed', reviewed_by TEXT, reviewed_at TEXT, version INTEGER NOT NULL, created_at TEXT NOT NULL)`
  - `inbox_attachments(id TEXT PK, item_id TEXT REFERENCES inbox_items(id), filename TEXT, mime_type TEXT, size INTEGER, content BYTEA/BLOB NULL, skipped_reason TEXT)`
  - `inbox_runs(source TEXT PK CHECK IN ('mail','notices','digest'), cursor TEXT, last_success_at TEXT, last_failure_at TEXT, last_error TEXT)`
- Produces — store methods:
  - `inboxSenders()`, `saveInboxSender({ pattern, label })` (패턴 소문자화, 주소 또는 `@도메인` 형식만, 400), `deleteInboxSender(id)`
  - `saveCollected(items: CollectedItem[]): Promise<{ saved: number }>` — `CollectedItem = { kind, sourceKey, label, sender, subject, bodyText, linkUrl, receivedAt, attachments: { filename, mimeType, size, content: Buffer|null, skippedReason: string|null }[] }`; `source_key` 충돌은 건너뜀
  - `inboxRun(source)`, `recordInboxRun(source, { ok: boolean, cursor?: string, error?: string })`
  - `inboxList({ status: 'unreviewed'|'scheduled'|'no_deadline'|'all', label?: string })` → 항목 + `attachmentCount` + 연결 메모 요약(`{ id, dueDate, dueKind, assigneeId, closedAt, closedByName }[]`), `received_at DESC`
  - `inboxItem(id)` → 본문·첨부 목록(내용 제외)·연결 메모
  - `inboxAttachment(id)` → `{ filename, mimeType, content }` (내용 없으면 404)
  - `reviewInboxItem(id, body, current)` — `body = { version, decision: 'schedule'|'none'|'reopen', memos?: { title, dueDate, dueKind, assigneeId }[] }`
    - `schedule`: 메모 1개 이상 필수, 각 메모를 `insertQuickMemo`로 만들고(`category: 'unclassified'`, `inboxItemId`) 상태 `scheduled`. 이미 `scheduled`이면 메모를 **추가**(포스트잇 더 만들기).
    - `none`: `unreviewed`에서만, 상태 `no_deadline`.
    - `reopen`: `no_deadline`에서만, `unreviewed`로.
    - 버전 불일치 409, 매 결정마다 `version+1`, `reviewed_by/at` 기록.
  - `inboxSummary()` → `{ unreviewed: number, failures: { source, lastFailureAt, lastSuccessAt, error }[] }` (실패 = `last_failure_at > last_success_at` 또는 성공 기록 없음 + 실패 있음)
  - `digestData(today)` → `{ failures, overdue, today, d3, d7, unreviewed }` — 메모는 `due_date IS NOT NULL AND closed_at IS NULL AND deleted_at IS NULL`, 구간은 Task 1 `deadlineBucket`; 미확인은 `received_at ASC`

- [ ] **Step 1: Write the failing tests** (SQLite 저장소):
  - 같은 `sourceKey` 두 번 저장 → 1건 (Review Focus 4).
  - `schedule` 2개 메모 → 보드 `quickMemos(false)`에 둘 다, `inboxItemId` 연결, 상태 `scheduled`; 다시 `schedule` 1개 → 연결 3개.
  - `none` → `reopen` → `unreviewed`; `scheduled`에서 `reopen` → 409; 낡은 `version` → 409.
  - 15MB 초과로 저장된 첨부의 `inboxAttachment` → 404.
  - `inboxSummary`: 실패 기록 후 실패 1, 이후 성공 기록 → 0.
  - `digestData('2026-12-15')`: 지난·오늘·D-3·D-7 메모 각 1개 + 도장 찍힌 메모 1개 → 도장 찍힌 것 제외, 각 구간 1개.
- [ ] **Step 2: Run** `node --test tests/inbox-store.test.mjs` → FAIL
- [ ] **Step 3: Implement** 스키마(SQLite `BLOB`, Postgres `BYTEA`)와 스토어.
- [ ] **Step 4: Run** → PASS, 그리고 `node --test tests/schema-version.test.mjs` → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락 저장소: 발신처, 수집 저장, 확인 결정, 실행 기록`

---

### Task 4: 메일 수집

**Files:**
- Create: `server/inbox-mail.mjs`, `tests/fixtures/inbox-euckr.eml` (EUC-KR, RFC 2047 제목과 한글 첨부 파일명을 가진 작은 메일)
- Modify: `package.json` (`imapflow`, `mailparser` 추가)
- Test: `tests/inbox-mail.test.mjs`

**Interfaces:**
- Consumes: store `inboxSenders`, `inboxRun`, `recordInboxRun`, `saveCollected` (Task 3)
- Produces:
  - `senderMatches(address: string, senders: { pattern, label }[]): { label } | null` — 주소는 소문자화. `@도메인` 규칙은 정확히 그 도메인이거나 `.도메인`으로 끝나는 하위 도메인.
  - `parseMail(raw: Buffer): Promise<{ messageId, from, subject, text, date, attachments }>` (mailparser `simpleParser`; HTML만 있으면 글자로)
  - `collectMail({ store, client, now = new Date(), limit = 30 }): Promise<{ saved, remaining: boolean }>` — `client = { fetchSince(cursor: string|null, sinceDate: Date, limit): Promise<{ messages: { uid, raw: Buffer }[], cursor: string, remaining: boolean }> }`. 커서가 없으면 `sinceDate = now - 14일`. 발신처가 없으면 아무것도 저장하지 않고 성공 기록. `sourceKey = 'mail:' + messageId`, 없으면 `'mail:' + sha256(from|subject|date)`. 실패 시 `recordInboxRun('mail', { ok: false, error })`하고 예외를 다시 던지지 않는다.
  - `createNaverImapClient(env = process.env)` — `imapflow`로 `INBOX`를 `readOnly` 열기, 커서는 `"{uidValidity}:{lastUid}"`. UIDVALIDITY가 바뀌면 `sinceDate`로 다시 검색(중복은 `sourceKey`가 막는다). env 없으면 `fetchSince`가 `Error('네이버 메일 접속 정보가 설정되지 않았습니다.')`.

- [ ] **Step 1: Write the failing tests**
  - `senderMatches`: `'"금천구청" <Kim@Geumcheon.go.kr>'`에서 뽑은 주소가 `@geumcheon.go.kr`에 맞음, `x@mail.geumcheon.go.kr` 맞음, `x@notgeumcheon.go.kr` 안 맞음, 정확 주소 규칙 (Review Focus 1).
  - `parseMail(fixture)`: 제목·첨부 파일명이 한글로 바르게 나옴 (Review Focus 2).
  - `collectMail`(가짜 client + SQLite 저장소): 첫 실행 `sinceDate`가 14일 전, 등록 발신처 메일만 저장, 같은 메일 두 번 와도 1건, 15MB 초과 첨부는 `skippedReason: 'too_large'`, `remaining: true`면 커서 저장, client 예외 → 실패 기록·예외 없음.
- [ ] **Step 2: Run** `node --test tests/inbox-mail.test.mjs` → FAIL
- [ ] **Step 3: `npm install imapflow mailparser`, implement.**
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락: 공용 네이버 메일 수집 (등록 발신처, 첨부 포함, 읽기 전용)`

---

### Task 5: 공단 공지·고시 수집

**Files:**
- Create: `server/inbox-notices.mjs`, `tests/fixtures/nhis-notices.html` (빌더가 실제 목록 페이지를 한 번 받아 개인정보 없는지 확인 후 저장, 필요한 만큼만 잘라 둠)
- Test: `tests/inbox-notices.test.mjs`

**Interfaces:**
- Consumes: store `inboxRun`, `recordInboxRun`, `saveCollected`
- Produces:
  - `noticeSources: { key: string, label: '고시', listUrl: string, parse(html: string, baseUrl: string): { title, postedAt: 'YYYY-MM-DD', url }[] }[]` — 노인장기요양보험 홈페이지(로그인 없는) 공지사항 목록과 공단 법령 페이지 고시 개정 목록. 빌더가 실제 주소와 선택자를 정한다(스펙이 빌더에게 맡김).
  - `collectNotices({ store, fetchText = url => fetch(url).then(r => r.text()), now = new Date() }): Promise<{ saved }>` — 출처별로 목록을 읽어 최근 14일(첫 실행) 또는 커서(마지막으로 본 게시일) 이후 글을 `kind: 'notice'`, `sourceKey: 'notice:' + url`, `sender: '국민건강보험공단'`, `bodyText: ''`, `linkUrl: url`로 저장. **목록을 해석해 0건이면 실패**로 기록(`'공단 목록을 읽지 못했습니다(구조 변경 가능)'`). 한 출처 실패가 다른 출처를 막지 않는다. 결과는 `inbox_runs`의 `'notices'` 한 줄(실패한 출처 이름을 `last_error`에).

- [ ] **Step 1: Write the failing tests** — 픽스처 해석 결과 제목·날짜·절대 URL; 같은 글 두 번 수집 시 1건; 빈 HTML → 실패 기록 (Review Focus 5); fetch 예외 → 실패 기록·예외 없음.
- [ ] **Step 2: Run** `node --test tests/inbox-notices.test.mjs` → FAIL
- [ ] **Step 3: Implement** (정규식 또는 가벼운 해석. 새 HTML 파서 의존성은 정규식으로 안 될 때만 추가)
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락: 공단 공지·고시 목록 수집`

---

### Task 6: 매일 아침 요약 메일

**Files:**
- Create: `server/inbox-digest.mjs`
- Modify: `package.json` (`nodemailer`)
- Test: `tests/inbox-digest.test.mjs`

**Interfaces:**
- Consumes: store `digestData`, `recordInboxRun`; Task 1 `deadlineLabel`, `daysUntil`, `seoulToday`
- Produces:
  - `buildDigest(data, today: string, appUrl: string): { subject: string, text: string, html: string } | null`
  - `sendDigest({ store, transport, now = new Date(), appUrl = process.env.MISO_APP_URL ?? '' }): Promise<{ sent: boolean }>` — `transport = { send({ subject, text, html }): Promise<void> }`; 실패도 `recordInboxRun('digest', …)`
  - `createNaverSmtpTransport(env = process.env)` — nodemailer, from/to 모두 `NAVER_MAIL_USER`

- [ ] **Step 1: Write the failing tests**
  - 순서: 수집 실패 경고 → 지난 마감 → 오늘 마감 → D-3 → D-7 → 미확인. 본문 텍스트에서 각 제목의 `indexOf`가 이 순서.
  - 제목 정확히 `'[미소] 미확인 2 · 마감 D-3 1 · 오늘 마감 0'`.
  - 미확인 줄에 `3일째 미확인`(받은 날 한국 날짜 기준), 각 줄에 `${appUrl}/?view=inbox&item=${id}` 링크(메모는 연결된 받은 연락이 있으면 그 링크, 없으면 `?view=work`).
  - 모두 비면 `null`, `sendDigest`는 `transport.send`를 부르지 않고 `{ sent: false }`.
  - HTML에 제목 등 사용자 글자는 이스케이프(`<script>` 제목 → `&lt;script&gt;`).
- [ ] **Step 2: Run** `node --test tests/inbox-digest.test.mjs` → FAIL
- [ ] **Step 3: `npm install nodemailer`, implement.** 앱 내부 화면 주소 형식은 `src/lib/view-history.ts`가 읽는 쿼리와 맞춘다(빌더가 확인; 다르면 그 형식으로).
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락: 매일 아침 공용 메일함 요약 메일`

---

### Task 7: API 경로와 Cron

**Files:**
- Create: `server/inbox-routes.mjs`
- Modify: `server/work-tasks.mjs` (`handleWorkTasks` 안 `current` 계산 뒤 `handleInboxRequest` 호출), `server/postgres/api.mjs:825` 앞 (`handleInboxCron`을 `handleAuthRequest`보다 먼저), `vercel.json` (`crons`, `functions["api/index.mjs"].maxDuration: 60`), `.env.example` (`NAVER_MAIL_USER`, `NAVER_MAIL_PASSWORD`, `CRON_SECRET`, `MISO_APP_URL` 설명)
- Test: `tests/inbox-api.test.mjs` (`tests/work-tasks-api.test.mjs`의 요청 흉내 방식을 따른다)

**Interfaces:**
- Consumes: Tasks 3–6
- Produces:
  - `handleInboxRequest(path, request, response, sendJson, store, current, deps): Promise<boolean>`
    - `GET /api/work/inbox?status=&label=` → `inboxList`
    - `GET /api/work/inbox/summary` → `inboxSummary` (+ 각 수집의 `lastSuccessAt`)
    - `GET /api/work/inbox/:id` → `inboxItem`
    - `GET /api/work/inbox/attachments/:id` → 파일(`Content-Disposition: attachment; filename*=UTF-8''…`, PDF·이미지는 `?inline=1`이면 `inline`), `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`
    - `POST /api/work/inbox/:id/review` → `reviewInboxItem`
    - `GET/POST /api/work/inbox/senders`, `DELETE /api/work/inbox/senders/:id`
    - `POST /api/work/inbox/collect` → 메일·공단 수집을 차례로 실행하고 `{ mail, notices }` 결과
  - `handleInboxCron(request, response, sendJson, { store, env, deps }): Promise<boolean>` — `/api/cron/inbox-mail|inbox-notices|inbox-digest`, `GET`만, `Authorization`이 `Bearer ${env.CRON_SECRET}`과 같고 `CRON_SECRET`이 비어 있지 않을 때만(비교는 `timingSafeEqual`), 아니면 401.
  - `deps = { mailClient, fetchText, transport }` — 운영 기본값은 Task 4–6 어댑터, 테스트는 가짜.
  - `vercel.json` `crons`: `{ "path": "/api/cron/inbox-mail", "schedule": "0 19 * * *" }`, `inbox-notices` `20 19 * * *`, `inbox-digest` `50 19 * * *`.

- [ ] **Step 1: Write the failing tests** — 로그인 없이 `/api/work/inbox` → 401(기존 흐름); 허용 계정으로 목록·확인·첨부 다운로드 헤더; Cron 비밀값 틀림/빈 `CRON_SECRET` → 401, 맞으면 가짜 deps로 실행 200; 발신처 추가 잘못된 형식 400.
- [ ] **Step 2: Run** `node --test tests/inbox-api.test.mjs` → FAIL
- [ ] **Step 3: Implement**, `tests/vercel-route.test.mjs`가 `/api/cron/...` 경로를 통과시키는지 확인(경로 정규식은 이미 허용).
- [ ] **Step 4: Run** 새 테스트 + `node --test tests/vercel-route.test.mjs tests/work-tasks-api.test.mjs` → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락 API와 매일 새벽 Cron (메일 04:00, 공단 04:20, 요약 04:50)`

---

### Task 8: 달력에 포스트잇 마감

**Files:**
- Modify: `server/work-journal.mjs:60-80` (`calendar` 결과에 `memoDeadlines`), `shared/work-calendar-entries.mjs`, `src/lib/work-tasks.ts:42` (`WorkCalendarData`에 `memoDeadlines`), `src/WorkCalendar.tsx` (요약 건수 `마감`에 포함, 메모 항목은 체크박스 없이 제목만, 누르면 연결된 받은 연락 또는 보드로)
- Test: `tests/work-calendar-entries.test.mjs`, `tests/work-tasks.test.mjs`(calendar 조회 1건 추가), `tests/work-calendar-ui.mjs` 목업에 `memoDeadlines: []` 추가

**Interfaces:**
- Produces: `memoDeadlines: { id, title, dueDate, dueKind, assigneeId, inboxItemId }[]` — 기간 안 `due_date`, 미완료·미삭제, 담당자 필터는 `assignee_id`(미정은 `'unassigned'`일 때만). `calendarDayEntries`는 이를 `kinds: ['deadline']`, `taskId: null`, `memoId`, `inboxItemId`로 더한다. 계획·수행이 있어도 숨기지 않는다.

- [ ] **Step 1: Write the failing tests** — `calendarDayEntries`에 메모 마감이 같은 날 계획 있는 업무와 별개로 나옴; 저장소 `calendar` 조회가 닫힌 메모는 제외.
- [ ] **Step 2: Run** `node --test tests/work-calendar-entries.test.mjs tests/work-tasks.test.mjs` → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** 위 + `node tests/work-calendar-ui.mjs` → PASS
- [ ] **Step 5: Commit** `ADD 공동 업무 달력에 포스트잇 마감 표시 (도장 전까지 유지)`

---

### Task 9: 보드의 마감 입력과 딱지

**Files:**
- Modify: `src/WorkQuickMemos.tsx`, `src/WorkHub.css`
- Test: `tests/center-work-ui.mjs` (기존 보드 UI 스크립트에 시나리오 추가)

**Interfaces:**
- Consumes: Task 2 메모 필드, Task 1 `deadlineBucket`, `deadlineLabel`, `seoulToday`
- Produces: 화면 동작만

- 보드 입력 줄에 선택 입력 `마감일`(기존 `DateInput` 사용, 라벨 `마감일 (선택)`)과 담당자 선택(`담당자 (선택)`, 고정 담당자 3명 + `담당자 미정`). Draft 타입에 `dueDate`, `assigneeId` 추가, 저장 재시도 일치 판정(`matches`)에도 포함.
- 메모에 `sourceLabel`이 있으면 제목 앞 이름표(`구청`), `dueDate`가 있으면 아래에 딱지 `<span class="memo-due is-{bucket}">{deadlineLabel}</span>` + 담당자 이름.
- `inboxItemId`가 있으면 `원래 연락 보기` 버튼 → 받은 연락 화면의 그 항목(Task 10의 `onOpenInbox(id)`; `WorkHub`가 `App`에서 받은 이동 함수로 연결).
- 지난달에 붙은 이월 메모는 `11월에 붙임` 보조 글자.
- 색은 `:root` 변수만, 딱지 글자로 상태를 함께 적는다.

- [ ] **Step 1: Write the failing UI scenario** — 목업 `/quick-memos`가 `dueDate` 지난·D-3·없음 3개와 `sourceLabel: '구청'` 1개를 돌려줄 때: `마감 지남`, `D-3` 글자와 `구청` 이름표가 보임; 마감일 넣고 붙이기 → POST 본문에 `dueDate`; 데스크톱·모바일 뷰포트, 콘솔 에러 없음.
- [ ] **Step 2: Run** `node tests/center-work-ui.mjs` → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** 위 + `node --test tests/design-tokens.test.mjs tests/screen-guides.test.mjs` → PASS
- [ ] **Step 5: Commit** `ADD 보드 포스트잇에 마감일·담당자 입력과 D-day 딱지, 받은 연락 이름표`

---

### Task 10: 받은 연락 화면과 메뉴

**Files:**
- Create: `src/Inbox.tsx`, `src/Inbox.css`, `src/lib/inbox.ts`, `tests/fixtures/inbox-ui.html`, `tests/fixtures/inbox-ui.tsx`, `tests/inbox-ui.mjs`
- Modify: `src/lib/navigation.ts` (`ViewId`에 `'inbox'`, `work` 그룹 `views: ['work', 'inbox']`, 제목 `받은 연락`), `src/lib/screen-guides.ts` (`inbox` 안내 2~4문장, `다.`로 끝, 영어 없음), `tests/screen-guides.test.mjs` (`inbox: ['src/Inbox.tsx']`), `src/App.tsx` (lazy 로드, 화면 분기, 메뉴 배지: `/api/work/inbox/summary`를 앱 시작·창 복귀 때 불러 `미확인 N`), `docs/work-hub.md` (사용 안내 한 단락: 발신처 등록, 확인 세 가지, 요약 메일, 환경변수 준비는 아직)
- Test: `tests/inbox-ui.mjs`, `tests/navigation.test.mjs`

**Interfaces:**
- Consumes: Task 7 API, Task 1 함수
- Produces: `export default function Inbox({ initialItemId, onOpenBoard }: { initialItemId?: string; onOpenBoard: () => void })`; `src/lib/inbox.ts`에 API 타입(`InboxItem`, `InboxDetail`, `InboxSender`, `InboxSummary`)과 요청 함수.

화면(스펙 2장 스케치 그대로):
- 머리: `지금 가져오기` 버튼, `마지막 수집 12/14 05:00`. 수집 실패가 있으면 맨 위 경고 `메일 가져오기 실패 (마지막 성공: 12/12)`.
- 탭 `미확인 N` / `마감 있음` / `마감 없음` / `전체`, 이름표 선택, 검색(제목·보낸 사람).
- 행: 받은 날, 이름표, 보낸 사람, 제목, 첨부 수, 상태(`미확인` 또는 `마감 12/20 · 박준규` 또는 `완료 12/18 · 박준규`).
- 상세: 본문(글자), 첨부(`보기`는 PDF·이미지, 나머지는 `내려받기`), 공단 글은 `원문 열기`(새 창). 결정 영역: `마감일` / `시행일` / `마감 없음` 라디오, 날짜, `할 일 이름`(기본 제목, 200자 한 줄), `담당자`, `확인`. `scheduled` 상태면 연결된 포스트잇 목록과 각 `마감일·담당자 고치기`(PUT, Task 2), `포스트잇 더 만들기`. `no_deadline`이면 `미확인으로 되돌리기`.
- `발신처 관리` 접기 영역: 목록, `주소 또는 @도메인` + `이름표` 입력, `추가`, 각 `삭제`(확인 대화상자 `ConfirmDialog`).
- 저장 안 한 결정 입력이 있으면 기존 화면들처럼 이탈 확인(`onDirty` 패턴은 다른 화면을 따른다).

- [ ] **Step 1: Write the failing tests** — `navigation.test.mjs`가 새 화면을 포함해 통과하도록 기대값 갱신; `inbox-ui.mjs`: 목업 API로 미확인 목록 → 상세 → 마감일 확인 → POST `review` 본문 `{ decision: 'schedule', memos: [{ dueDate, dueKind: 'deadline', … }] }`; `마감 없음` → `미확인으로 되돌리기`; 실패 경고 표시; 데스크톱·모바일, 콘솔 에러 없음.
- [ ] **Step 2: Run** `node --test tests/navigation.test.mjs tests/screen-guides.test.mjs && node tests/inbox-ui.mjs` → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** 위 + `npm run build` → PASS
- [ ] **Step 5: Commit** `ADD 받은 연락 화면: 미확인 목록, 마감·시행일·마감 없음 확인, 발신처 관리, 메뉴 배지`

---

### Task 11: 전체 확인

- [ ] **Step 1: Run** `node --test tests/*.test.mjs` → 모두 PASS (실패하면 원인 수정 후 해당 Task 커밋 규칙대로 커밋)
- [ ] **Step 2: Run** 바뀐 화면의 UI 스크립트 `node tests/center-work-ui.mjs && node tests/work-calendar-ui.mjs && node tests/inbox-ui.mjs` → PASS
- [ ] **Step 3: Run** `npm run build` → 성공
- [ ] **Step 4:** 실제 네이버·공단 접속, 운영 DB 스키마 적용, 배포는 하지 않았음을 `docs/work-hub.md` 단락 끝에 한 줄로 남기고 커밋 `CHANGE 받은 연락 사용 안내에 미검증 범위 기록`
