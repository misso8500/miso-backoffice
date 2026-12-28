# R7a 수급자 카드와 구인 복사 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 수급자 상세 팝업(`RecipientOverviewPanel`, 탭 5개)을 "열어본 이유별" 수급자 카드로 바꾼다. 위에는 요약판, 아래에는 접고 펼치는 영역 다섯 개가 오고, 카드 아래에는 관련 포스트잇·할 일이 붙는다. 구인 영역에서는 고용24 칸별 복사, 당근 공고문 복사, 구인 이력 자동 기록, "채용됨" 자동 접기를 한다.

**Architecture:** 카드는 기존 편집기(`renderProfile`, `renderPlan`, `renderDocuments`, 이력·관리)를 영역 안에 그대로 넣고, 탭 대신 아코디언으로 조립한다. 구인은 새 테이블 두 개(`recruit_profiles`, `recruit_copies`)와 순수 함수(`shared/recruit-copy.mjs`)로 만든다. "채용됨"은 저장된 RFID 전송내역(`work_rfid_imports`)에서 읽을 때 계산한다.

**Tech Stack:** React + TypeScript(Vite), Node 서버, SQLite/Postgres, `node --test`, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-27-service-restructure-design.md` (§7.1 복사 버튼, §7.6 사람 카드 중 수급자, §7.7 구인, §4, §2 반목표)

**Base:** `main`(#69 포함). PR은 `main`을 대상으로 한다. R7b(직원 카드)는 이 PR이 합쳐진 뒤 main에서 새 브랜치로 시작한다.

## 사용자 결정 (2026-12-28)

- 구인 견본은 아직 없다. **일반 양식으로 시작**하고, 나중에 실제 게시글을 받아 칸 순서와 문구만 맞춘다(칸 정의를 한 곳에 모아 둔다).
- 근로계약서 이미지 읽기는 **이번에 하지 않는다.** 빈 칸은 빈 서식과 출처 버튼으로만 보여준다.
- R7은 **수급자 카드(R7a) → 직원 카드(R7b)** 순서로 나눈다.

## Global Constraints

- 반목표를 지킨다. 설명 문단을 쓰지 않고, 빈 값을 "미등록" 글자로 두지 않으며(빈 서식 `EmptyForm`), 반쯤 동작하는 기능은 회색 "준비 중" 칩 하나로만 둔다.
- 포털 입력을 다시 시키지 않는다. 구인 조건 외의 새 입력 칸을 만들지 않는다.
- 디자인 v1을 따른다. TOKEN_ONLY, 상태 색 의미 고정, 기호 병기, 새 CSS는 `src/design/`에 둔다.
- **개인정보**
  - 구인 복사 글에는 수급자 이름, 인정번호, 생년월일, 연락처, 번지까지의 주소를 넣지 않는다. 지역은 시·군·구와 읍·면·동까지만, 나이는 "80대"처럼 연령대로만 쓴다.
  - 주민번호는 화면과 응답 어디에도 내보내지 않는다. 테스트는 가상 이름만 쓴다. `tmp/`, `data/`, 운영 DB는 건드리지 않는다.
- 새 SQL은 SQLite와 Postgres 양쪽에서 돌아가야 한다. `server/postgres/schema.sql`에 RLS와 REVOKE를 걸고, `tests/postgres-smoke.mjs`에 단계를 추가한다.
- 기존 저장 형식과 편집 흐름(기초정보 저장, 계획 작성, 서류 연결, 해지·복구)을 바꾸지 않는다. 위치만 옮긴다.
- 화면 문구는 unslop을 거친다.

## Rulings

- **A. 카드 구성** (`RecipientOverviewPanel` → 같은 파일을 고쳐 쓴다. 이름과 props는 유지)
  - **요약판(칩 한 줄)**: 주소 [복사] [지도], 계약 상태(계약 중 / 종료 임박 30일 / 종료 / 기간 없음), 이번 달 미해결 N·사유 N(청구 밑작업 `claim-prep` 자료), 담당 요양요원(이번 달 전송 기록이 가장 많은 요양요원, 없으면 급여제공 달력의 요양요원), 담당 사회복지사.
  - **영역(접고 펼침, `<details>`)**, 순서와 내용:
    1. `visit` 방문: 주소, 본인·보호자 연락처, 가족·돌봄 협조, 기초정보 편집기(`renderProfile`).
    2. `contract` 계약·계획: 이용계약 기간, 인정기간 목록, 현재 제공계획, [급여제공계획서 작성](= `renderPlan`), 관련 서류(`renderDocuments`, 영역 안 접힘).
    3. `health` 건강·등급: 등급, 병력·건강, 관련 병원. [등급상향 신청서 초안]은 "준비 중" 칩.
    4. `recruit` 구인 조건: Ruling C.
    5. `history` 제공내역: 기존 `RecipientMonthHistory`.
    6. `admin` 이력·관리(맨 아래, 작게): 기존 등록 이력과 해지·복구.
  - **열어본 이유**: `initialSection` 값을 영역으로 바꾼다. `basic→visit`, `plan→contract`, `documents→contract`(서류 펼침), `months→history`, `admin→admin`. 새 값 `recruit`, `health`도 받는다. 열 때 그 영역만 펼치고 스크롤한다.
  - 저장 안 한 입력이 있는 영역을 접거나 다른 영역을 펼칠 때는 지금 탭 전환과 같은 확인(`canLeave`)을 거친다.
  - 탭 안 설명 문단(`recipient-directory-help`)과 `facts()`의 '미등록'을 없앤다. 빈 값은 `EmptyForm` 행으로, 출처 버튼은 [기초정보에서 입력](방문 영역 편집기로 스크롤)이다.
- **B. 카드 아래 관련 항목**: 이 수급자 이름(또는 운영상 표기)과 `related_name`이 같은 열린 포스트잇, `related`가 같은 열린 할 일. 새 라우트 `GET /api/work/person-related?name=`가 `{ memos: [{id,title,createdAt}], tasks: [{id,title,due}] }`를 돌려준다(최대 각 20개). 없으면 영역을 그리지 않는다.
- **C. 구인**
  - **구인 조건(저장)** `recruit_profiles(recipient_id PK, payload TEXT, version INT, updated_by, updated_at)`. payload = `{ days: string, hours: string, wage: number|null, transport: string, requirements: string, contact: string, note: string }`. 처음 열 때 `requirements` 기본값은 수급자의 `caregiverRequirements`, `days`·`hours` 기본값은 이번 달 급여제공 달력에서 뽑은 요일·시간(가장 흔한 시작–종료). 버전 검사로 저장한다.
  - **칸 정의 한 곳**: `shared/recruit-copy.mjs`
    - `recruitFacts(recipient, profile)` → `{ region, ageBand, grade, days, hours, wage, transport, requirements, contact, note }`. region은 주소에서 시·군·구 + 읍·면·동만(`regionOf(address)`), 번지·건물명은 버린다.
    - `GOYONG24_FIELDS` = `[['모집직종','요양보호사'],['근무지역',region],['근무요일',days],['근무시간',hours],['임금','시급 N원'],['교통비',transport],['자격·우대',requirements],['수급자',`${ageBand} · ${grade}`],['문의',contact]]` 순서. 견본을 받으면 이 배열만 고친다.
    - `daangnText(facts)` → 제목 한 줄 + 본문 여러 줄(빈 값 줄은 생략).
  - **복사 버튼 부품(§7.1)** `src/design/CopyButton.tsx`: `CopyButton({ text, label, onCopied }: { text: string; label: string; onCopied?: () => void })`. 클립보드에 쓰고 "✓ 복사됨"을 2초 보인다. 실패하면 텍스트를 선택 상태로 보여준다.
  - **구인 이력** `recruit_copies(id PK, recipient_id, site 'goyong24'|'daangn', day TEXT, copied_at, copied_by)`. 같은 수급자·사이트·날짜는 한 줄만 남기고 `copied_at`만 갱신한다(고용24 칸을 여러 번 눌러도 한 줄). 라우트 `POST /api/work/recruit/:recipientId/copies {site}`.
  - **채용됨 판정(읽을 때 계산)**: 이 수급자의 저장된 전송내역(복사 월부터 이번 달까지 각 월 최신 회차)에서, 가장 이른 복사일 이후 처음 나타난 요양요원(복사일 전 같은 월·직전 월 전송에 없던 이름)이 있으면 그 복사 묶음을 `{ hired: { worker, firstDate } }`로 표시한다. 순수 함수 `hiredAfter(copies, transfers)`(`shared/recruit-copy.mjs`).
  - 라우트 `GET /api/work/recruit/:recipientId` → `{ profile, version, defaults, history: [{ site, day, copiedAt, copiedBy }], hired: { worker, firstDate } | null }`. `PUT …` 저장.
  - **화면(구인 조건 영역)**: 조건 폼(요일, 시간, 시급, 교통비, 자격·우대, 문의, 메모) + [저장] → 고용24 칸 목록(칸 이름 · 값 · [복사], 정의 순서) → 당근: 고칠 수 있는 미리보기 textarea + [공고문 전체 복사] → 이력. 채용됨이면 이력은 "✓ 채용됨 · 요양요원 · 날짜" 한 줄로 접히고 펼치면 이전 줄들이 보인다.

## Review Focus

1. **구인 복사 글의 개인정보**: 이름·인정번호·생년월일·연락처·번지가 어떤 입력에서도 섞여 나오지 않는다(주소에 번지·아파트 동호수가 있는 경우, 요구 조건 메모에 이름이 들어간 경우는 메모라서 그대로 나간다 — 미리보기에서 사용자가 본다).
2. **주소 형식 다양성**: "전남 함평군 함평읍 …", "광주광역시 북구 용봉동 …", 도로명 주소, 빈 주소 → region이 시·군·구(+읍·면·동)까지만, 빈 주소면 빈 값.
3. **같은 날 여러 번 복사**: 이력 한 줄, 다른 날이면 새 줄. 다른 사이트는 따로.
4. **채용 판정 경계**: 복사 전부터 오던 요양요원은 채용으로 보지 않는다. 복사 다음 달 첫 전송도 잡힌다. 전송내역이 없으면 null.
5. **열어본 이유**: 서비스 관리·본인부담금·RFID 등 기존 진입점(`initialSection` 옛 값)에서 열어도 맞는 영역이 펼쳐지고, 저장 안 한 입력이 있으면 다른 영역으로 갈 때 묻는다.

---

### Task 1: 구인 순수 함수
**Files:** Create `shared/recruit-copy.mjs`, `shared/recruit-copy.d.mts` · Test `tests/recruit-copy.test.mjs`
- [ ] 실패 테스트: `regionOf`(Review Focus 2의 네 형식), `recruitFacts`(나이대, 빈 값), `GOYONG24_FIELDS` 순서와 값, `daangnText`(빈 줄 생략, 이름·번호·생년월일·연락처 문자열이 결과에 없음), `hiredAfter`(Review Focus 4).
- [ ] 구현, PASS. 커밋 `feat(구인): 구인 복사 칸 정의와 채용 판정`

### Task 2: 구인 저장과 라우트, 관련 항목 라우트
**Files:** Create `server/recruit.mjs`, `server/recruit-schema.sql` · Modify `server/work-task-stores.mjs`, `server/work-tasks.mjs`(라우트), `server/postgres/schema.sql`, `tests/postgres-smoke.mjs` · Test `tests/recruit.test.mjs`
- [ ] 실패 테스트(임시 SQLite): 처음 조회 defaults(요구 조건·달력 요일·시간), 저장·버전 충돌 409, 같은 날 복사 한 줄·다른 날 두 줄, 전송내역 기반 hired, `person-related`가 이름 일치 열린 항목만, 응답에 주민번호·생년월일 없음.
- [ ] 구현(스키마 SQLite+PG, RLS/REVOKE), PASS, Postgres smoke 단계 추가·통과. 커밋 `feat(구인): 구인 조건·복사 이력 저장과 관련 항목 조회`

### Task 3: 수급자 카드 구조
**Files:** Modify `src/RecipientOverviewPanel.tsx`, `src/RecipientDirectory.css`(또는 새 `src/design/person-card.css`), `src/App.tsx`(initialSection 값) · Create `src/lib/person-card.ts`(`contractState`, `mainCaregiver`, `areaOf(initialSection)`) · Test `tests/person-card.test.mjs`, 수급자 상세를 여는 UI 테스트(`recipient-directory-ui`, `copay-ui`, `recipient-service-month-ui` 등에서 탭 이름을 누르던 단계)
- [ ] 실패 테스트(순수): 계약 상태 네 경우, 담당 요양요원(전송 우선·달력 다음), 옛 initialSection 매핑.
- [ ] UI 실패 테스트: 요약판 칩, 영역 6개, 옛 진입점으로 열면 맞는 영역 펼침, 설명 문단·'미등록' 없음, 저장 안 한 입력에서 영역 이동 시 확인.
- [ ] 구현. 기존 UI 테스트의 탭 클릭을 영역 펼치기로 바꾼다(Ruling 기록). PASS. 커밋 `feat(사람 카드): 수급자 카드 요약판과 이유별 영역`

### Task 4: 구인 영역과 복사 버튼
**Files:** Create `src/design/CopyButton.tsx`, `src/RecruitArea.tsx`, `src/design/recruit.css` · Modify `src/RecipientOverviewPanel.tsx`, `src/DesignGallery.tsx`(복사 버튼 견본; 기준 그림 갱신과 design-changelog) · Test `tests/recruit-ui.mjs`
- [ ] UI 실패 테스트: 기본값 채움 → 시급 입력·저장 → 고용24 칸 순서 → [복사] 클립보드 내용(개인정보 없음) → 이력 1줄 → 같은 날 다시 복사해도 1줄 → 당근 미리보기 고친 뒤 전체 복사가 고친 글 → 채용됨 응답이면 접힌 한 줄.
- [ ] 구현, PASS. 커밋 `feat(구인): 고용24 칸별·당근 전체 복사와 구인 이력`

### Task 5: 관련 항목과 요약판 마무리, 문서·검사
**Files:** Modify `src/RecipientOverviewPanel.tsx` · Create `docs/person-card.md` · Modify `development-tickets.json`, `src/lib/screen-guides.ts`(해당 시)
- [ ] UI: 카드 아래 포스트잇·할 일 목록(가상 응답), 없으면 영역 없음.
- [ ] 관련 UI 전부와 전체 node 테스트, typecheck, build, Postgres smoke.
- [ ] `docs/person-card.md`(카드 구성, 열어본 이유 매핑, 구인 칸 정의를 고치는 곳, 채용 판정, 뒤로 미룬 것: 견본 맞추기, 계약서 읽기, 등급상향 초안, 라운딩 준비물). 티켓 "사람 카드 · 수급자(R7a)".
- [ ] 커밋 `docs(사람 카드): R7a 문서·검사`
