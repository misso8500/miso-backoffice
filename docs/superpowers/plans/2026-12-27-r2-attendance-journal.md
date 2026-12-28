# R2 출근부·업무일지 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사회복지사 본인의 출근부와 업무일지를 **한 화면**에서 끝낸다. 왼쪽 달력에서 날짜(여러 날 가능)를 고르고, 버튼 하나로 근무 형태를 넣는다. 오른쪽 패널에서는 그날의 근거(라운딩 RFID, 수행 기록, 포스트잇 출처)를 보면서 차이를 바로잡고, 업무일지 내용을 같은 자리에서 고친다.

**Architecture:**
- 서버와 저장 구조는 이미 있어서 그대로 쓴다.
  - API: `GET/PUT /api/work/records/{attendance|journal}/{month}?staffId=`
  - `shared/staff-records.mjs`의 `attendanceDraft`, `visitTagIssues`, `appendExecutionCandidates`
  - 확정·재열기·버전 검사·인쇄(`StaffRecordPrint`)
- 새로 만드는 것은 세 가지다.
  - 순수 함수 `shared/attendance-board.mjs`: 근무 형태 프리셋, 월 요약, 근거 묶음, 일지 초안 줄
  - 화면 `src/StaffAttendanceBoard.tsx`: R0의 `CalendarBoard`, `PanelLayout`, `SidePanel`, `StatusChip`, `MaterialLine`, `EmptyForm`, `GuideSlide`로 만든다.
  - 이 화면을 기존 `StaffRecords`의 출근부 탭 본문으로 바꿔 넣는다. 업무일지 탭, 연차대장 탭, 롱텀 가져오기, 인쇄는 그대로 둔다.

**Tech Stack:** React + TS(Vite), Node `node --test`(`.ts`·`.mjs` 직접 import), UI 검사 `tests/*-ui.mjs`(playwright-core + vite).

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§7.4, §4, §5, R2 행)

## Global Constraints

- 대상은 **사회복지사 본인 출근부**다(요양보호사 근로시간은 R5). 작성 대상 직원 선택은 기존 방식을 그대로 쓴다.
- 방문 업무수행일지(스마트장기요양 앱)는 다른 서류다. 이 화면에서는 다루지 않는다.
- 디자인 v1을 따른다.
  - 새 CSS는 `src/design/` 아래에 두며 `TOKEN_ONLY`를 지킨다.
  - 상태 색은 의미를 고정해서 쓴다. ⚠ 확인 필요는 `warn`, 늦음·결근은 `late`, 연차·휴무는 무채색에 기호와 글자를 붙인다.
  - 설명 문단은 쓰지 않는다. 안내는 `GuideSlide`가 맡는다.
  - 빈 값은 "미등록"으로 쓰지 않고 빈 서식으로 둔다.
- 기존 규칙은 바꾸지 않는다.
  - 확정 문서는 잠긴다.
  - 업무일지 **확정**은 출근부 확정 뒤에만 할 수 있다(서버 검사 유지).
  - 미래 날짜의 출근·연차는 확정할 수 없다.
  - 버전 충돌은 409로 막는다.
- 시간대 칸을 하나씩 누르는 입력은 없앤다. 근무 형태 버튼 하나와 직접 입력만 둔다.
- 테스트와 픽스처에는 가상 이름만 쓴다. `tmp/`, `data/`, 운영 DB에는 손대지 않는다.

## Rulings (계획 단계 결정)

- **근무 형태 프리셋**은 `full`(기본 출퇴근), `amHalf`(오전 반차), `pmHalf`(오후 반차), `leave`(연차), `off`(휴무), `custom`(직접 입력)이다.
  - 반차는 기본 근무시간의 절반을 인정하고 `leaveDays: 0.5`로 둔다.
  - 오전 반차는 출근 시각을 기본 시작 + 절반으로, 오후 반차는 퇴근 시각을 기본 종료 − 절반으로 계산한다.
  - 기존 `kind` 값(`work`/`leave`/`off`)으로 저장한다. 새 kind는 만들지 않는다.
- **업무일지는 출근부와 같은 화면에서 언제든 초안을 고칠 수 있다.** 서버는 일지 *저장*에 출근부 확정을 요구하지 않는다. 확정 순서(출근부 → 일지)는 그대로다.
- **근거**는 서버가 이미 주는 것만 쓴다.
  - `visits`: 라운딩 RFID 태그 시각
  - `executions`: 수행 기록. 포스트잇 도장과 R1 이관이 만든 일지 줄이 포함되고, `stamped`가 붙은 것은 "포스트잇에서"로 표시한다.
  - 포스트잇 원문을 따로 불러오는 서버 변경은 이번에 하지 않는다.
- **⚠ 차이 처리 버튼**
  - [시간을 RFID에 맞추기]: 출근은 min(시작, 첫 태그 시작), 퇴근은 max(종료, 마지막 태그 종료)로 바꾸고 인정시간을 다시 계산한다.
  - [그대로 두고 사유 남기기]: 그날 `note`에 사유 한 줄을 붙인다.
- **화면 위치**: 이번에는 기존 메뉴 위치(직원 › 상근 근로자 관리 › 출근부 탭)에 둔다. "내 기록·서류철" 탭으로 옮기는 일은 R10에서 한다.
- **월말 흐름 표시**: 요약 줄 아래에 단계 칩 네 개를 둔다.
  1. 출근부 확정
  2. 업무일지 확정
  3. 인쇄
  4. 롱텀 출근부 확정·제출기록 올리기

  4는 사람이 체크하는 칸이다. 저장 위치는 문서 payload의 `submittedAt`이다. 새 필드라서 서버 `validateDocument` 허용 목록에 추가한다.

## Review Focus

1. **여러 날짜에 프리셋을 한 번에 넣을 때**: 연차 계획이 있는 날, 미래 날짜, 확정 문서는 건너뛰고 몇 개를 건너뛰었는지 한 줄로 알려야 한다. → Task 1·3 테스트
2. **월 요약의 인정시간 합계**: 반차는 0.5, 연차는 0으로 계산하고, `other`는 입력된 시간을 그대로 더한다. → Task 1 테스트
3. **RFID 태그가 자정을 넘거나 시작만 있는 경우**: 진행 중 태그는 "종료 미전송"으로 표시하고, [RFID에 맞추기]를 비활성으로 둔다. → Task 1·3 테스트
4. **저장하지 않은 수정이 있는데 직원·월·탭을 바꿀 때**: 기존과 같이 확인 창으로 묻는다. → Task 3 UI 검사
5. **휴대폰(390px)**: 달력은 주 단위로 스크롤되고, 패널은 아래에서 올라오는 시트로 열린다. 프리셋 버튼은 줄바꿈되어야 하고 잘리면 안 된다. → Task 4 UI 검사

---

## File Structure

| 파일 | 책임 |
|---|---|
| `shared/attendance-board.mjs` + `.d.mts` (신규) | `applyPreset`, `applyPresetToDates`, `monthSummary`, `dayEvidence`, `fitToVisits`, `journalLine` |
| `server/staff-records.mjs` | payload에 `submittedAt` 허용(검증만) |
| `src/StaffAttendanceBoard.tsx` (신규) | 달력, 요약, 단계 칩, 그날 패널 |
| `src/design/attendance-board.css` (신규) | 화면 스타일(TOKEN_ONLY) |
| `src/StaffRecords.tsx` | 출근부 탭 본문을 새 화면으로 교체, 업무일지 문서도 함께 불러와 전달 |
| `src/lib/screen-guides.ts` | `records` 안내 단계 갱신(2~4줄) |
| `tests/attendance-board.test.mjs`, `tests/attendance-board-ui.mjs` (신규) | 검사 |
| `docs/staff-records.md` | 새 입력 방식 반영 |

---

### Task 1: 출근부 보드 순수 함수

**Files:** Create `shared/attendance-board.mjs`, `shared/attendance-board.d.mts`, `tests/attendance-board.test.mjs`

**Interfaces** (타입은 `src/lib/staff-records.ts`의 `StaffRow`, `StaffProfile`, `VisitEvidence`, `RecordSource`와 맞춘다):
- `type Preset = 'full'|'amHalf'|'pmHalf'|'leave'|'off'|{ custom: { start: string; end: string } }`
- `applyPreset(row: StaffRow, preset: Preset, profile: Pick<StaffProfile,'startTime'|'endTime'|'hours'>): StaffRow`
  - `reviewed: false`로 둔다.
  - `full` → `{kind:'work', start, end, hours, leaveDays:0}`
  - `amHalf` → `{kind:'work', start: start+half, end, hours: hours/2, leaveDays:0.5}`. `half`는 `(end−start)/2`를 분 단위로 계산한다.
  - `pmHalf` → `{kind:'work', start, end: end−half, hours: hours/2, leaveDays:0.5}`
  - `leave` → `{kind:'leave', start:'', end:'', hours:0, leaveDays:1}`
  - `off` → `{kind:'off', start:'', end:'', hours:0, leaveDays:0}`
  - `custom` → `{kind:'work', start, end, hours: 분 차이/60을 0.5 단위로 내림, leaveDays:0}`. `start >= end`이면 예외를 던진다.
- `applyPresetToDates(rows, dates: string[], preset, ctx: { profile; today: string; leaveDates: {date,days}[] }): { rows: StaffRow[]; skipped: { date: string; reason: 'future'|'plannedLeave' }[] }`
  - `full`·`amHalf`·`pmHalf`·`custom`·`leave`를 미래 날짜에 넣으면 `future`로 건너뛴다.
  - 연차 계획이 있는 날에 `leave`가 아닌 프리셋을 넣으면 `plannedLeave`로 건너뛴다.
- `monthSummary(rows, visits): { workHours: number; workDays: number; leaveDays: number; offDays: number; pending: number; issues: number }`
  - `issues`는 `visitTagIssues`가 하나 이상인 날의 수다.
- `dayEvidence(date, { visits, executions }): { visits: VisitEvidence[]; executions: (RecordSource & { fromMemo: boolean })[]; openTag: boolean }`
  - 시작만 있고 종료가 없는 태그가 있으면 `openTag`이다.
- `fitToVisits(row, visits): StaffRow | null`: 그날 태그가 없거나 `openTag`이면 `null`이다.
- `journalLine(date, evidence): { morning: string; afternoon: string }`
  - 수행 기록의 `period`로 나눈다. `unknown`은 오전에 넣는다.
  - 방문은 "○○ 라운딩"으로 쓰고 태그 시작 시각 기준 12시 전이면 오전에 둔다.
  - 같은 글은 한 번만 쓰고 `, `로 잇는다.

- [ ] **Step 1: 실패하는 테스트 작성.** 가상 프로필 `{startTime:'09:00', endTime:'18:00', hours:8}`을 쓴다. 확인할 값은 아래와 같다.
  - `applyPreset(row,'amHalf')`가 `{start:'13:30', end:'18:00', hours:4, leaveDays:0.5, kind:'work'}`다.
  - `pmHalf`의 `end`가 `'13:30'`이다.
  - custom `09:00–15:20`의 hours가 `6`이다.
  - custom `18:00–09:00`은 예외를 던진다.
  - `applyPresetToDates`에 미래 날짜 1개와 계획 연차일 1개를 넣으면 `skipped`가 정확히 그 2개다.
  - `monthSummary`: full 2일, amHalf 1일, leave 1일, off 1일이면 `{workHours:20, workDays:3, leaveDays:1.5, offDays:1}`이다.
  - `fitToVisits`: 근무 09:00–18:00, 태그 17:50–19:40이면 end가 `'19:40'`이고 hours를 다시 계산한다(인정시간은 분 차이/60에서 휴게 1시간을 뺀다. 휴게 규칙은 기존 프로필 `hours` 계산 방식을 확인한 뒤 같게 쓰고, 방식을 테스트 이름에 적는다). 종료 없는 태그만 있으면 `null`이다.
  - `journalLine`: 오전 수행 1개, unknown 1개, 14시 방문 1개가 오전 2개·오후 1개로 나뉜다.
- [ ] **Step 2: 실행해서 실패 확인.** `node --test tests/attendance-board.test.mjs` → FAIL
- [ ] **Step 3: 구현한다.** `.d.mts`에 위 타입을 선언한다(`shared/staff-records.d.mts` 방식).
- [ ] **Step 4: 실행해서 통과 확인.** → PASS, `npm run typecheck` 오류 0
- [ ] **Step 5: 커밋** `feat(출근부): 프리셋·월 요약·근거 순수 함수`

### Task 2: 제출 체크 저장 허용

**Files:** Modify `server/staff-records.mjs`(`validateDocument`), `src/lib/staff-records.ts`(`StaffPayload.submittedAt?: string|null`). Test: 기존 staff-records 서버 테스트 파일에 추가(`ls tests | grep -i staff-record`로 찾고, 없으면 `tests/attendance-board.test.mjs`에 SQLite store로 추가).

- [ ] **Step 1: 실패하는 테스트 작성.**
  - 확정된 출근부를 `reopen` 없이 `{action:'save'}`로 `submittedAt`만 바꾸는 요청은 거부한다(확정 문서는 잠김).
  - 초안 상태에서 `submittedAt: '2027-01-05T09:00:00Z'`를 저장하면 그대로 돌려준다.
  - 형식이 틀린 값은 400이다.
  - **판단 지점:** 제출 체크는 출근부를 확정한 *뒤*에 하는 일이다. 그래서 확정 문서에서도 `submittedAt` **하나만** 바꾸는 전용 액션 `{action:'submit', submittedAt}`을 허용한다. 이 액션은 내용 해시와 버전 검사를 그대로 적용하고 이력(`staff_record_events`)을 남긴다. 테스트도 이 동작을 기준으로 쓴다.
- [ ] **Step 2: 실행해서 실패 확인** → FAIL
- [ ] **Step 3: 구현한다.** `saveRecordMonth`의 action 목록에 `'submit'`을 추가한다. `submit`은 attendance에만 허용하고, payload의 다른 필드는 무시한다.
- [ ] **Step 4: 실행해서 통과 확인.** 관련 테스트와 기존 staff-records 테스트 PASS
- [ ] **Step 5: 커밋** `feat(출근부): 롱텀 제출 체크 저장`

### Task 3: 출근부 보드 화면

**Files:** Create `src/StaffAttendanceBoard.tsx`, `src/design/attendance-board.css`. Modify `src/StaffRecords.tsx`(출근부 탭 본문 교체, 업무일지 월 문서를 함께 불러오기), `src/lib/screen-guides.ts`(`records` 단계: "날짜를 누르거나 끌어서 고릅니다.", "근무 형태 버튼을 누릅니다.", "⚠ 날은 오른쪽 근거를 보고 고칩니다.")

**Interfaces:**
- Consumes: Task 1 함수 전부, Task 2 `submit` 액션, 기존 `StaffRecords`의 `recordRequest`·`saveMonth`·`act`·`onDirty` 흐름, R0 부품
- `<StaffAttendanceBoard month profile attendance: StaffMonth journal: StaffMonth|null editable busy onChangeAttendance(rows) onChangeJournal(rows) onSave() onConfirm() onReopen(reason) onSubmit(at) onPrint() userId onOpenManual />`
  - 상태와 저장은 부모(`StaffRecords`)가 가진다. 보드는 화면만 맡는다.

화면 구성:
- **맨 위 요약 한 줄**: `monthSummary`를 쓴다. 예: "근무 152h · 출근 19일 · 연차 1일 · 휴무 8일 · ⚠ 확인 필요 2일 · 미입력 3일". 0인 항목은 숨긴다.
- **단계 칩 4개**
  - 출근부 확정 ✓/○
  - 업무일지 확정 ✓/○
  - 인쇄 버튼
  - 롱텀 제출 체크박스. 출근부가 확정되지 않았으면 비활성이다. 체크하면 `onSubmit(now)`을 부른다.
- **왼쪽 `CalendarBoard`**
  - 날짜 칸에는 근무 시간(예: `09–18`), `연차`, `휴무`, `미입력` 중 하나를 표시한다.
  - tone은 다음과 같다: issues → `warn`, `absent` → `late`, `pending` → `todo`, 나머지 → 없음.
  - 여러 날짜를 고를 수 있다.
- **오른쪽 `SidePanel`**(`PanelLayout`)
  - 제목은 선택한 날짜이고, 여러 날이면 "3일 선택"이다.
  1. **프리셋 버튼 6개.** 누르면 `applyPresetToDates`를 실행한다. 건너뛴 날이 있으면 패널 위에 "2일은 건너뛰었습니다(미래 1, 연차 계획 1)." 한 줄을 띄운다. 직접 입력은 `EmptyForm` 두 칸(출근/퇴근)이다.
  2. **⚠ 확인 필요**(그날 `visitTagIssues`가 있을 때만): 이슈 문장, [시간을 RFID에 맞추기](`fitToVisits`가 null이면 비활성, 진행 중 태그면 "종료 미전송" 칩), [그대로 두고 사유 남기기](한 줄 입력 → note에 덧붙임)
  3. **이날의 근거**: 방문(수급자 · 시작–종료), 수행 기록(포스트잇 출처면 노란 칩 "포스트잇"). 하나도 없으면 빈 상태 한 줄 "근거 없음"
  4. **업무 내용(업무일지)**: 오전과 오후 두 칸이다. 비어 있으면 [근거로 채우기](`journalLine`) 버튼이 있다. 고치면 `onChangeJournal`을 부른다. 업무일지가 확정 상태면 읽기 전용이다.
- **확정·재열기 버튼**은 기존 문구와 흐름을 그대로 쓰고 화면 아래 고정 바에 둔다.
- `GuideSlide view="records"`를 둔다.

- [ ] **Step 1: 목록·문구 테스트를 고친다.** 필요하면 `tests/screen-guides.test.mjs`에서 `records` 단계를 확인한다. → 실패 확인
- [ ] **Step 2: 화면을 구현하고 `StaffRecords`를 연결한다.** 업무일지 탭은 지금처럼 남겨서 일지 전체 편집과 확정을 계속 할 수 있게 한다. 출근부 탭에서 일지를 고치고 [저장]하면 출근부와 일지 두 문서를 차례로 저장한다. 둘 중 하나라도 실패하면 오류를 보여주고 입력은 그대로 둔다.
- [ ] **Step 3: 확인.** `node --test tests/attendance-board.test.mjs tests/screen-guides.test.mjs tests/design-tokens.test.mjs tests/navigation.test.mjs`, `npm run typecheck`, `npm run build`
- [ ] **Step 4: 커밋** `feat(출근부): 달력·그날 패널 출근부 보드`

### Task 4: 화면 검사

**Files:** Create `tests/attendance-board-ui.mjs`(`tests/memo-sort-ui.mjs` 방식, 환경변수가 없으면 SKIP)

- 가짜 응답을 준비한다.
  - `/api/work/records/attendance/2026-12`와 `/journal/2026-12`(가상 직원 "가나다")
  - visits: 12/22 17:50–19:40, 12/23 시작만 있음
  - executions: 12/22 오전 1개(stamped), 12/22 unknown 1개
  - 연차 계획: 12/12
  - 오늘 날짜: 2026-12-27로 고정
- 1440과 390에서 확인할 것
  - [ ] 요약 줄에 "⚠ 확인 필요 1일"이 있다(12/22).
  - [ ] 12/1~12/5를 끌어서 고르고 [09–18]을 누르면 다섯 칸 모두 `09–18`이 된다.
  - [ ] 12/12와 12/30을 함께 고르고 [09–18]을 누르면 "2일은 건너뛰었습니다" 줄이 뜨고, 두 날짜는 바뀌지 않는다.
  - [ ] 12/22를 열면 ⚠ 문장이 보인다. [시간을 RFID에 맞추기]를 누르면 칸이 `09–19:40`으로 바뀌고 ⚠가 사라진다.
  - [ ] 12/23을 열면 "종료 미전송" 칩이 보이고 [RFID에 맞추기]는 비활성이다.
  - [ ] 12/22 업무 내용에서 [근거로 채우기]를 누르면 오전에 2개, 오후에 "… 라운딩"이 들어간다. 근거의 stamped 수행 옆에 "포스트잇" 칩이 있다.
  - [ ] [저장] → PUT 요청이 attendance, journal 순서로 간다.
  - [ ] 롱텀 제출 체크박스는 확정 전에는 비활성이다. 가짜 응답을 확정 상태로 바꾼 뒤 체크하면 `{action:'submit'}` PUT이 간다.
  - [ ] 저장하지 않은 수정이 있을 때 월을 바꾸면 확인 창이 뜬다(dialog 핸들러에서 dismiss → 월이 바뀌지 않는다).
  - [ ] 390: 시트가 아래에서 열린다. 프리셋 버튼 6개가 모두 보이고 겹치지 않는다(bounding box로 확인).
  - [ ] `pageerror` 0건
- [ ] **실행.** `node tests/attendance-board-ui.mjs` PASS. 기존 `center-work-ui`, `mobile-navigation-ui`, `screen-guide-ui`, `design-visual-ui`, `memo-sort-ui`도 PASS
- [ ] **커밋** `test(출근부): 출근부 보드 화면 검사`

### Task 5: 문서와 티켓

**Files:** Modify `docs/staff-records.md`("화면과 작성 순서"의 1~2단계를 새 보드 기준으로 고쳐 쓴다), `development-tickets.json`(새 티켓 "출근부·업무일지(R2)", `진행 중`, view `records`)

- [ ] **Step 1: 문서를 고친다.** 프리셋, 여러 날짜 선택, ⚠ 처리, 그날 근거, 업무 내용, 롱텀 제출 체크, 월말 순서(달력 검토 → 출근부·일지 확정 → 인쇄 → 롱텀 확정 → 제출 체크)를 짧게 적는다. 새 문단은 `unslop:unslop`으로 다듬는다. 뒤로 미룬 과제 절을 끝에 둔다.
- [ ] **Step 2: 티켓을 추가하고 JSON이 깨지지 않았는지 확인한다.**
- [ ] **Step 3: 전체 검증.** `node --test tests/*.test.mjs`(기존 `drive-backup` 3건 외에는 실패가 없어야 한다), `npm run build`
- [ ] **Step 4: 커밋** `docs(출근부): 출근부 보드 사용 문서`
