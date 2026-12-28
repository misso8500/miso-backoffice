# R6b RFID 확인 흐름 재정리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사용자 실사용 테스트(2026-12-28)에서 나온 다섯 가지 문제를 고친다. RFID 확인을 "① 전송내역 → ② 달력 → ③ 대조 결과" 한 흐름으로 만들고, 저장된 대조 결과를 수급자 달력에 칠하며, 달력 등록을 찾기 쉽고 눈으로 확인할 수 있게 한다.

| # | 사용자 소감 | 원인(코드) | 해결 작업 |
|---|---|---|---|
| 1 | 상자별 글이 길고 쓰기 어려움 | `WorkRfid.tsx`에 상자 4개 + 4문장 설명 문단 | Task 1 |
| 2 | 월 전체 파일을 넣었는데 바로 못 씀 | 달력이 없다는 안내·이동 버튼 없음 | Task 1 |
| 3 | 달력 일괄 등록을 찾기 어려움 | 흰 `<details>` 한 줄 | Task 4 |
| 4 | 올린 달력이 맞는지 눈으로 확인 불가 | 날짜 목록(`Schedule`)만 보여줌 | Task 4 |
| 5 | 돌아와도 전송 완료 등을 볼 수 없음, 수급자를 눌러도 아무것도 없음 | 수급자 달력 태그는 저장 안 하는 "파일 하나로 검사"에서만 생김. 대조 목록은 `RfidImport` 상자 안에 묻혀 있음 | Task 2, 3 |

**Architecture:** 새 서버 코드는 없다. 대조 결과는 R6의 `GET /api/work/claim-prep?month=`(수급자별 날짜·계획·실제·표시·사유)를 그대로 쓴다. 처리 기록은 기존 `CalendarComparison`/`calendar-reviews`를 쓴다. 화면 조립만 바꾼다.

**Tech Stack:** React + TypeScript(Vite), `node --test`, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§2 반목표, §4 화면 원칙 1·3·5·6, §7.5 2단계)

**Base:** `feature/r6-copay-claim-prep`(PR #67) 위에 쌓는다. #67이 합쳐지면 이 PR의 대상을 `main`으로 바꾼다.

## Global Constraints

- 저장 형식, 라우트, 판정 규칙(`compareCalendar`, `reviewCases`)을 바꾸지 않는다.
- 설명 문단을 쓰지 않는다. 안내는 진행 줄, 재료 줄, 슬라이드 안내 카드(`screen-guides.ts`, 한 줄 3개 안팎)로만 한다. 문구는 unslop을 거친다.
- 디자인 v1을 따른다. TOKEN_ONLY, 상태 색 의미 고정, 기호 병기. 새 CSS는 `src/design/`에 둔다.
- 개인정보: 테스트는 가상 이름만 쓴다. `tmp/`, `data/`, 운영 DB는 건드리지 않는다.
- 디스크 여유가 적다. 스크린샷과 임시 파일은 쓰고 바로 지운다.

## Rulings

- **A. "파일 하나로 검사"(`RfidCheck`)를 RFID 화면에서 뺀다(사용자 결정: 써 본 적 없음, 찾기도 어려웠음).** 컴포넌트 파일은 R10 옛 화면 정리 때 지운다. 그 결과로 생기던 수급자 달력 태그(`tags`)는 Task 2의 저장된 대조 결과로 대체한다. 이미 저장된 `tags`와 체크·비고 데이터는 그대로 읽힌다.
- **B. 진행 줄** — 순수 함수 `src/lib/rfid-steps.ts`
  - `rfidSteps(input: { transferVersion: number; calendarCount: number; open: number; reviewed: number }): { id: 'transfer'|'calendar'|'compare'; label: string; tone: StatusTone; text: string }[]`
  - ① 전송내역: version 0 → todo "올리지 않음", 아니면 done "등록됨".
  - ② 달력: 0명 → warn "등록 0명", 아니면 done "N명 등록".
  - ③ 대조 결과: ①·② 중 하나라도 없으면 pending "앞 단계 필요"; open>0 → late "미해결 N건"; 아니면 done "미해결 없음".
  - 화면 맨 위에 세 칸 가로 줄. 빠진 첫 단계 아래에 재료 줄 하나만: 전송 없음 → "RFID 전송내역 없음 → 대조 시작 [월 전체 파일 올리기]"(파일 선택 열기), 달력 없음 → "급여제공 달력 없음 → 전송내역과 대조 [서비스 관리에서 달력 올리기]"(`navigate('recipientServices')`).
- **C. 수급자 달력 칠하기**
  - `WorkRfid`가 `claim-prep` 자료를 함께 불러온다(전송 등록·달력 저장·처리 기록 저장 뒤 다시 불러온다).
  - 순수 함수 `src/lib/rfid-day-marks.ts`: `dayMarks(r: ClaimRecipient | undefined): Map<string, { tone: StatusTone; text: string }>` — 같은 날 여러 방문이면 가장 심한 것: open → late "미해결", reason → warn "사유", 실제 있음 → done "전송", 계획만(미래 포함) → todo "예정".
  - 수급자 줄에 칩: 미해결 N(late) / 사유 N(warn) / 전송 N일(done). 수급자를 펼친 달력 칸은 이 표시를 기존 체크 표시와 함께 보여준다.
  - 날짜를 누르면 기존 오른쪽 편집 패널 위쪽에 "그날 대조" 묶음: 방문마다 계획 · 실제 · 확인 사항 · 사유. 미해결이면 [대조 결과에서 처리] 버튼 → ③ 목록으로 스크롤하고 그 수급자·날짜로 거른다.
- **D. 대조 결과 목록을 상자 밖으로**
  - `CalendarComparison`을 `RfidImport` 안에서 꺼내 RFID 화면의 ③ 섹션(제목 "대조 결과")으로 옮긴다. 거르기 props `focus?: { name: string; date?: string }`를 더한다(맞는 행만, "전체 보기" 버튼으로 해제).
  - `RfidImport`는 ① 상자(파일 올리기 + 최근 등록)만 남긴다. 등록 결과 문구의 "서비스 매칭에서 확인하세요"는 그대로 두되, 진행 줄이 다음 단계를 안내한다.
- **E. 서비스 관리 달력 등록**
  - 이달 달력 등록 0명이면 화면 위에 재료 줄 "급여제공 달력 없음 → RFID 대조·한도 점검 [달력 올리기]"(누르면 등록 상자를 열고 파일 선택을 연다). 등록 상자 `summary`는 보라 테두리 버튼 모양(`ds-` 토큰)으로 바꾼다.
  - 미리보기와 등록 결과의 `Schedule` 목록을 `CalendarBoard`로 바꾼다. 칸 text = "09:00–10:00"(같은 날 여러 건이면 "2건"), tone todo. 교체일 때는 기존/새 달력 두 개를 나란히(모바일은 위아래).
  - 등록을 마치면 "N명 등록됨" 아래에 방금 등록한 수급자 목록, 각 이름을 누르면 그 수급자 달력판이 펼쳐진다.

## Review Focus

1. **전송만 있고 달력 0명인 달**: 진행 줄 ③은 pending, 재료 줄은 달력 쪽 하나만, 수급자 달력은 "전송" 칸만 칠해진다.
2. **같은 날 두 번 방문, 하나는 미해결**: 칸은 "미해결"(late), 패널에는 두 방문이 모두 나온다.
3. **처리 기록을 저장한 직후**: 수급자 칩과 달력 칸, 진행 줄 숫자가 새로고침 없이 바뀐다.
4. **예전에 "파일 하나로 검사"로 저장된 `tags`가 있는 날**: 화면이 깨지지 않고, 체크·비고는 그대로 보인다.
5. **휴대폰 폭**: 진행 줄 세 칸이 줄바꿈되어도 읽히고, 패널과 달력판이 가로로 넘치지 않는다.

---

### Task 1: 진행 줄과 RFID 화면 정리
**Files:** Create `src/lib/rfid-steps.ts`, `src/design/rfid-flow.css` · Modify `src/WorkRfid.tsx`, `src/RfidImport.tsx`(파일 선택 열기 ref 노출), `src/App.tsx`(WorkRfid에 `navigate`), `src/lib/screen-guides.ts`(rfid 3줄) · Test `tests/rfid-steps.test.mjs`, `tests/work-rfid-ui.mjs`
- [ ] 실패 테스트(순수): Ruling B의 네 경우(전송 없음 / 달력 없음 / 미해결 3 / 모두 끝) 각각 세 칸의 tone과 text.
- [ ] `node --test tests/rfid-steps.test.mjs` → FAIL, 구현, PASS
- [ ] UI: `rfid-guidance` 문단 없음, `RfidCheck` 상자 없음, 진행 줄 세 칸, 전송 없는 달 재료 줄 → 파일 선택, 달력 없는 달 재료 줄 → 서비스 관리 이동. 기존 work-rfid-ui 흐름 중 RfidCheck에 기대던 단계는 저장 전송내역으로 바꾼다(Ruling 기록).
- [ ] 커밋 `feat(RFID): 전송내역·달력·대조 진행 줄, 설명 문단과 파일 하나 검사 정리`

### Task 2: 수급자 달력에 저장된 대조 결과
**Files:** Create `src/lib/rfid-day-marks.ts` · Modify `src/WorkRfid.tsx` · Test `tests/rfid-day-marks.test.mjs`, `tests/work-rfid-ui.mjs`
- [ ] 실패 테스트(순수): open+done 같은 날 → late "미해결"; reason → warn; actual만 → done "전송"; plan만 → todo "예정"; undefined → 빈 Map.
- [ ] 구현: claim-prep 불러오기, 수급자 칩, 달력 칸 표시, 날짜 패널 "그날 대조".
- [ ] UI: 가상 수급자 2명(전송 완료 1, 미해결 1) → 칩 숫자, 칸 tone, 패널 계획·실제.
- [ ] 커밋 `feat(RFID): 수급자 달력에 전송·미해결·사유 표시`

### Task 3: 대조 결과 섹션과 날짜에서 바로 처리
**Files:** Modify `src/CalendarComparison.tsx`(`focus` props), `src/RfidImport.tsx`(목록 제거), `src/WorkRfid.tsx` · Test `tests/work-rfid-ui.mjs`
- [ ] UI 실패 테스트: 날짜 패널 [대조 결과에서 처리] → ③ 섹션이 그 수급자·날짜 행만 보임 → 사유 저장 → 칸이 "사유"로, 진행 줄 미해결 수가 줄어듦 → [전체 보기].
- [ ] 구현, PASS
- [ ] 커밋 `feat(RFID): 대조 결과를 별도 섹션으로, 달력 날짜에서 바로 처리`

### Task 4: 서비스 관리 달력 등록 찾기·확인
**Files:** Modify `src/ServiceCalendarImport.tsx`, `src/RecipientServiceMonth.tsx`, CSS는 `src/design/rfid-flow.css` 또는 새 `src/design/service-calendar.css` · Test `tests/recipient-service-month-ui.mjs`(또는 달력 등록을 다루는 기존 UI 테스트)
- [ ] UI 실패 테스트: 달력 0명 달 재료 줄 → [달력 올리기] → 파일 선택; 미리보기에 달력판(칸 "09:00–10:00"); 교체 시 기존/새 두 판; 등록 후 이름 누르면 달력판.
- [ ] 구현, PASS. `LimitChip`은 그대로 둔다.
- [ ] 커밋 `feat(서비스 관리): 달력 등록 재료 줄과 달력판 미리보기`

### Task 5: 검사, 문서
- [ ] 관련 UI 전부(`work-rfid-ui`, `recipient-service-month-ui`, `service-worker-matching-ui`, `mobile-navigation-ui`, `screen-guide-ui`, `claim-prep-ui`)를 하나씩, 그 뒤 전체 node 테스트, typecheck, build.
- [ ] `docs/month-close.md`의 "RFID 확인" 절을 새 흐름으로 고친다(파일 하나로 검사 제거 포함). 사용자 테스트 소감 다섯 줄과 해결 대응표를 남긴다.
- [ ] 커밋 `docs(RFID): 흐름 재정리 문서·검사`
