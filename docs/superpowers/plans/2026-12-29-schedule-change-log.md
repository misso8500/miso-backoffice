# 일정 변경 기록·카톡용 변경 달력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RFID 확인 화면 달력에서 일정을 바꾸면 변경 기록이 쌓이고, 대조가 바뀐 일정으로 판정되며, 카톡용 변경 달력 이미지를 내려받는다.

**Architecture:** 변경은 새 표 `schedule_changes`에 추가만 한다. 실제 계획은 읽을 때 `effectivePlan(calendar, changes)`로 합쳐 기존 `compareCalendar`에 넘긴다. 이미지는 브라우저 canvas로 그린다.

**Tech Stack:** Node ESM, `node:test`, SQLite/PostgreSQL, React/TS, canvas + 나눔고딕, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-schedule-change-log-design.md`

## Global Constraints
- 변경 기록은 추가만(수정·삭제 없음). 되돌리기는 `kind:'revert'` 기록.
- 올린 달력 판은 바꾸지 않는다. 변경 기록이 새 판보다 우선, 다르면 "새 판과 다름" 경고.
- 모든 기록에 기록한 시각을 보인다. 지난 날짜 기록 허용.
- 이미지: 한 수급자 한 달 세로형 PNG, 이름·월만. 주소·전화·인정번호 금지.
- "이번 달 변경 n건"과 이미지는 되돌린 변경을 뺀 최종 상태.
- 대조 기대 결과 표(스펙 "설계 점검 후 정한 것") 그대로.
- request_id로 중복 저장 방지. SQLite·PostgreSQL 양쪽. 테스트는 가상 값만.
- 화면은 시안 먼저.

## Review Focus
1. 같은 날 방문 2건 중 하나만 바꾸기 → 다른 방문은 그대로. (Task 1 테스트)
2. 바꾼 방문을 다시 바꾸고 첫 변경을 되돌리기 → 두 번째 변경의 before가 첫 변경 after였으므로 되돌림 규칙: 되돌린 변경 뒤에 쌓인 같은 방문 변경이 있으면 되돌리기 거부(409, "나중 변경을 먼저 되돌리세요"). (Task 1·2 테스트)
3. 월 경계: 12/31 방문을 1/1로 옮기기 → 거부(날짜 이동은 취소+추가로), 안내 문구. (Task 2 테스트)
4. 새 달력 판에서 그 방문이 없어짐 → 변경 적용 유지 + 경고. (Task 1 테스트)
5. 이미지에 전화·인정번호·생년월일 패턴 0건. (Task 4 테스트)
6. 이미지는 지난번 보낸 뒤의 변경만 강조. (Task 4 테스트)

---

### Task 0: 시안 (코드 없음)
- [ ] R6c 화면 위 [일정 변경] 창(종류 4개, 시간, 대체 요원 선택, 사유 필수), 바뀐 칸 표시(원래 시간 줄 긋기, 새 시간, "변경" 표시, "기록 12/29 14:03"), 날짜 패널 이력(되돌리기 버튼), 수급자 머리 "변경 n건"·[카톡용 이미지], 카톡용 이미지(세로형, 빨간 테두리·형광, 아래 변경 내용) 시안 `tmp/mockups/schedule-change.html` → 사용자 확인 → `docs/superpowers/specs/assets/schedule-change-mockup.{html,png}` 커밋.

### Task 1: 합치기와 대조 판정
**Files:** Create `shared/schedule-changes.mjs` + `.d.mts`; Modify `shared/calendar-comparison.mjs`(필요한 플래그), `shared/rfid-compare-view.mjs`; Test `tests/schedule-changes.test.mjs`
**Produces:**
- `type Visit={date:string,start:string,end:string,worker?:{id?:string,name:string}}`
- `type Change={id,month,recipientId,date,kind:'time'|'cancel'|'add'|'substitute'|'revert',before:Visit|null,after:Visit|null,targetId?:string,reason,actorId,actorName?,createdAt}`
- `activeChanges(changes) → Change[]`(revert와 되돌려진 것 제외, 시간순)
- `effectivePlan(calendarVisits:Visit[], changes) → {visits:(Visit&{changeId?,original?:Visit,cancelled?:boolean})[], warnings:{changeId,kind:'calendar-differs'|'visit-missing'|'applied-in-calendar'}[]}` — 방문 찾기는 date+start+end(현재 시간).
- `canRevert(changes, id) → {ok:boolean, reason?:string}`
- 대조: 기존 `compareCalendar`에 effectivePlan의 visits를 넘기고, 취소된 방문은 "정상(취소됨)" 처리, 대체 방문은 요원 다르면 플래그 `요원 다름`.
- [ ] **Step 1: 테스트**: 스펙 대조 표 8줄 각각, Review Focus 1·2·4, `activeChanges`는 되돌린 변경을 뺀다, 새 판에 반영된 변경은 `applied-in-calendar`.
- [ ] **Step 2-4:** FAIL → 구현 → PASS + 전체. **Step 5:** 커밋 `feat(일정 변경): 변경 합치기와 대조 판정`.

### Task 2: 저장(표·API)
**Files:** Create `server/schedule-changes.mjs`; Modify `server/postgres/schema.sql` + SQLite 스키마(기존 방식), 라우터(RFID 라우트 옆); Test `tests/schedule-changes-store.test.mjs`
**Produces:** `GET /api/work/schedule-changes?month=YYYY-MM&recipientId=` → `{changes:Change[]}`; `POST /api/work/schedule-changes` body `{month,recipientId,date,kind,before,after,targetId?,reason,requestId}` → `{change}`. 검증: reason 필수(revert 제외), date는 month 안, time/add의 start<end, substitute는 직원 목록에 있는 id, revert는 `canRevert`. 같은 requestId 재요청은 같은 결과.
- RFID 대조 데이터를 내려주는 기존 응답에 그 달 변경 기록을 함께 싣거나 화면이 따로 부른다(빌더가 기존 흐름 보고 정함).
- [ ] **Step 1: 테스트(두 어댑터)**: 저장 왕복, 사유 없음 400, 월 밖 날짜 400(Review Focus 3), 같은 requestId 한 번만, 되돌리기 거부 409(Review Focus 2), 수정·삭제 경로 없음.
- [ ] **Step 2-4:** FAIL → 구현 → PASS. **Step 5:** 커밋 `feat(일정 변경): 변경 기록 저장`.

### Task 3: 화면 — 일정 변경 창·달력 표시·이력
**Files:** Create `src/ScheduleChangeDialog.tsx`; Modify R6c 화면 파일들(`src/RfidCompareView.tsx` 등), css; Test RFID UI 테스트(`tests/rfid-compare-ui.mjs`)
- 시안대로. 저장 후 대조 즉시 다시 계산. 기록 시각 항상 표시.
- [ ] UI 시나리오: 시간 변경 → 칸 줄 긋기+새 시간, 그날 판정이 새 시간 기준, 되돌리기, 사유 없으면 저장 막힘, 390px. 빌드·전체 테스트. 스크린샷 시안 비교. 커밋 `feat(일정 변경): 일정 변경 창과 달력 표시`.

### Task 4: 카톡용 변경 일정표 이미지 (2026-12-30 사용자 결정으로 바뀜)
**모양:** 직접 그린 세로 카드 대신 원본 포털 "서비스 일정표 (수급자)"(`tmp/급여달력이미지.png`) 가로형을 그대로 따른다. 시안 `docs/superpowers/specs/assets/schedule-change-image-mockup.{html,png}`.
- 머리 표: 수급자명·등급·본인부담율(최종). 생년월일·장기요양인정번호 칸은 뺀다. 출력일자 + "변경 반영".
- 칸: `날짜 (감경 구분)` / `[급여 구분/요양보호사]` / `시간`. 일요일·공휴일 빨강(+고정 공휴일 이름), 토요일 파랑. 공휴일은 `shared/care-rates.mjs` 기본값.
- **이번 변경분만 강조:** 지난번 이미지를 내려받거나 공유한 뒤 생긴 변경(되돌림 포함)만 빨간 테두리·형광·줄 긋기·아래 "변경 내용 n건" 목록. 달력은 모든 변경이 반영된 최종 일정, 예전 변경은 평범하게.
- 강조 계산: 기준판 = 이번 변경분을 뺀 기록으로 `effectivePlan`, 현재판 = 전체 기록. 강조 날짜에서 두 판을 방문별로 비교.
- 내려받기·공유(Web Share) 때 보낸 변경 id를 `schedule_change_shares`에 추가만 한다. 창에서 체크로 이번 변경분을 빼거나 더할 수 있다.

**Files:** Create `shared/schedule-change-image-layout.mjs`(+`.d.mts`), `src/lib/schedule-change-image.ts`, `src/ScheduleChangeImageDialog.tsx`; Modify `server/schedule-changes.mjs`(+스키마 두 곳, 라우트), `server/work-rfid.mjs`(등급·감경 구분), `src/RfidCompareView.tsx`; Test `tests/schedule-change-image.test.mjs`, `tests/schedule-changes-store.test.mjs`
- [x] 테스트: 기본 이번 변경분 = 보내지 않은 변경, 1일분만 바꾸면 1칸만 강조, 보낸 뒤 2일분을 더 바꾸면 그 2칸만 강조하고 예전 변경 날은 평범하게, 되돌림 강조, 이미지 글자에 전화·인정번호·생년월일 패턴 0건(Review Focus 5), 보냄 기록 저장·중복 방지(두 어댑터). 견본 PNG 직접 확인. 커밋 `feat(일정 변경): 카톡용 변경 일정표 이미지`.

### Task 5: 마무리
- [x] 전체 빌드·테스트, 설계 "구현됨", 메모리 갱신, 브랜치 전체 검토, PR(병합은 사용자).
