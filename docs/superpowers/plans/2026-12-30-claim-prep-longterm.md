# 청구 밑작업 · 롱텀 청구 전 입력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 청구 밑작업 맨 위에 출근부·배상책임보험·60시간·인건비 비율 네 칸을 보여 주고, 롱텀에서 처리했는지·날짜·메모를 기록한다.

**Architecture:** 순수 계산은 `shared/claim-longterm.mjs`(테스트 쉬움), DB 읽기는 `server/claim-longterm.mjs`의 `claimLongtermIn(q, month)`. `claimPrepIn` 응답에 `longterm`을 붙이고, 체크 저장은 새 표 `work_claim_prep_checks` + `PUT /api/work/claim-prep-checks`. 화면은 `src/ClaimPrepLongterm.tsx`.

**Tech Stack:** Node .mjs + SQLite(test)/PostgreSQL, React+TS(Vite), node:test, playwright UI test.

**Spec:** `docs/superpowers/specs/2026-12-30-claim-prep-longterm-checklist-design.md`

## Global Constraints

- 롱텀 숫자를 다시 입력받지 않는다. 저장은 `done_on`(날짜)·`note`(≤200자)뿐.
- 인건비 = 청구월 M의 **M−1** 급여대장 스냅샷(`confirmed`/`imported`). draft면 숫자 없이 `pending`.
- 60시간 = M 급여대장 근무시간, 방문+가족 합산, 월급제(`fixed`/`상근직`) 제외. 과거 달 수·장기근속은 `null`(화면 "데이터 없음").
- 직위: 그 달 수급자 매칭(줄의 `recipients` 비어 있지 않음) = 요양보호사, 아니면 근로자 급여 정보 `position` ∈ {센터장, 사회복지사, 사무원}, 그 밖은 미설정.
- 기관 사회보험부담금 = pension + health + care + employer.employment + employer.accident.
- 배상책임보험 사람 키 = `personKey(name, birth)`(shared/employment-events.mjs) — 계약 갱신에 흔들리지 않음.
- 공개 저장소: 테스트·문서에 실제 이름·번호 금지(가상 이름만).
- PostgreSQL 표에 RLS + `REVOKE ALL … FROM PUBLIC, anon, authenticated`.

## Review Focus

1. M−1 급여대장 자체가 없음 → 인건비 칸 "11월 급여대장 없음", 오류 아님. (Task 1 test)
2. 급여대장 M에 행이 없음(급여 화면을 아직 안 엶) → 60시간 "근무시간 없음" 안내. (Task 1 test)
3. 같은 사람이 방문·가족 두 행 → 한 사람으로 합산. (Task 1 test)
4. 상근 근로자 등록은 있으나 M 출근부 문서 없음 → "없음" 행으로 보임. (Task 1 test)
5. 체크 저장 키가 지금 계산에 없는 사람 → 409. (Task 2 test)

---

### Task 1: 순수 계산 `shared/claim-longterm.mjs`

**Files:** Create `shared/claim-longterm.mjs`, `shared/claim-longterm.d.mts`; Test `tests/claim-longterm.test.mjs`

**Interfaces — Produces:**
- `attendanceBoard(month, staff: {staffId,name,title,doc:{status,confirmedAt,payload:{rows,submittedAt?}}|null}[]) → {people:[{staffId,name,title,status:'none'|'draft'|'confirmed',submittedAt,days:{date,mark}[] ,workDays,leaveDays,hours,pending}], counts:{total,confirmed,submitted}}` — mark: 숫자 인정시간 / '연' / '½' / '' / '?'(pending).
- `insuranceChanges(month, prev:{name,birth,serviceType,recipient}[], cur:same[], ends:{name,birth,date}[]) → {join:[{key,name,reason}], leave:[...], keep:[{key,name}], counts}` — key = `personKey`. 방문만 센다.
- `over60(rows: {workerKey,workerName,care,fixed,hours}[], status) → {status:'none'|'draft'|'confirmed'|'imported', list:[{workerKey,name,hours,visit,family,monthsOver60:null,longevity:null}], near:[...] }` — 60 이상 list, 50 이상 60 미만 near, 시간 내림차순.
- `laborCost(month, payroll:{status,snapshot}|null, profiles: Map<workerKey,{position}>) → {month, status:'none'|'pending'|'ready', groups:{센터장,사회복지사,요양보호사,사무원:{count,gross,employer}}, unset:string[], accidentZero:boolean}`.
- `LONGTERM_POSITIONS = ['센터장','사회복지사','사무원']`, `checkKeys(longterm) → Set<string>`.

- [ ] Step 1: tests — attendance marks/totals, doc 없음 row; insurance join(신규·가족→방문)/leave(매칭 없음·계약 종료)/keep, renewal 같은 사람; over60 합산·near·fixed 제외·빈 rows → status 'none'; laborCost 직위 구분·부담금 합·draft→pending·없음→none·미설정 이름·산재 0 경고. 사무원은 `groups.사무원`으로 따로 집계(있을 때만 화면에 한 줄).
- [ ] Step 2: run `node --test tests/claim-longterm.test.mjs` → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS. Commit.

### Task 2: 서버 읽기·저장

**Files:** Create `server/claim-longterm.mjs`; Modify `server/manager-rfid-schema.sql` (+`work_claim_prep_checks`), `server/postgres/schema.sql`, `server/calendar-exceptions.mjs` (claimPrepIn에 `longterm`, `saveClaimCheck`), `server/work-tasks.mjs` (route); Test `tests/claim-prep.test.mjs`.

**Interfaces:** `claimLongtermIn(q, month) → {attendance, insurance, over60, laborCost, checks: Record<key,{doneOn,note,updatedBy,updatedAt}>}`; store `saveClaimCheck(month, {key, done:boolean, doneOn?:'YYYY-MM-DD', note?:string}, current)` → claimPrepIn 결과. Route `PUT /api/work/claim-prep-checks?month=`.

- [ ] Step 1: tests (SQLite store) — longterm 붙음; 체크 저장·해제; 없는 키 409; 잘못된 날짜 400.
- [ ] Step 2–4: implement, run `node --test tests/claim-prep.test.mjs` → PASS. Commit.

### Task 3: 직위 고르기

**Files:** Modify `src/PayrollWorkerProfile.tsx:63` — 자유 입력 → select(빈값·센터장·사회복지사·사무원, 기존 다른 값이면 그 값도 옵션으로 유지).

- [ ] `npx tsc -b` clean. Commit.

### Task 4: 화면·인쇄

**Files:** Create `src/ClaimPrepLongterm.tsx`; Modify `src/ClaimPrep.tsx` (맨 위에 렌더, 저장 후 data 갱신), `src/lib/claim-prep-print.ts` (`longtermSection(longterm, month): BundleSection`, 묶음 첫 장), `src/design/claim-prep.css`; Test `tests/claim-prep-ui.mjs` (네 칸 보임, 칸 펼침, 배상보험 처리함 체크 저장), `tests/claim-prep-print.test.mjs`(longtermSection).

- [ ] 시안 `tmp/mockups/claim-prep-longterm.html` 모양. 칸 누르면 해당 표 펼침(한 번에 하나). 휴대폰 출근부 가로 스크롤·이름 고정.
- [ ] UI test 1440/390, 스크린샷 대조. Commit.

### Task 5: 문서·전체 검증

- [ ] `docs/month-close.md` 청구 밑작업 절에 네 칸 설명. 화면 안내(`src/lib/screen-guides.ts`) 한 줄(≤60자).
- [ ] `node --test tests/*.test.mjs`, `npx tsc -b`, `npm run build` 통과. 개인정보 검사. Commit, push, PR(base `feature/manager-rfid-check`).
