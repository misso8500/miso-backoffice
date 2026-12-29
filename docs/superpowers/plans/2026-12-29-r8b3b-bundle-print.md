# R8b-3b 신규 파일 묶음 일괄 인쇄 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⑥ 탭 [묶음 인쇄] 한 번으로 목차 표지 + 값을 찍은 서식 PDF를 수급자용·센터용 순서로 한 묶음 만들어 인쇄하고, 요일별 이용시간을 저장한다.

**Architecture:** 서식별 칸 정의(데이터)와 값 모음(순수 함수)을 `shared/`에 두고, 브라우저에서 pdf-lib로 서식 쪽을 복사·스탬프·목차 표지 그리기·이어 붙이기 한다. 이용시간은 고객 payload에 저장하고 카드 발급 때 수급자 새 열로 넘긴다.

**Tech Stack:** pdf-lib + @pdf-lib/fontkit + 나눔고딕(기존), React/TS, Node `node:test`, SQLite/PostgreSQL, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-r8b3b-bundle-print-design.md`

## Global Constraints
- PDF는 브라우저에서만 만든다. 서버에 만들거나 저장하지 않는다.
- 서명·도장 칸은 비운다. 칸보다 긴 글은 줄이고 최소 크기에서 넘치면 화면에 알린다(`src/lib/pdf-stamp.ts` 규칙).
- 이번 묶음의 채움 서식은 4종(계약서, 11종 자료, 욕구사정·CIST, RFID 동의서). 서식 목록은 데이터라 PDF만 추가하면 늘어난다.
- 월별 줄·해당 없음 줄·드라이브(공단) 서류·paper 줄은 묶음 PDF에서 빠지고 "빠지는 서류"로 보인다.
- 대표 연락처 기본 `062-952-8500`, 저장 안 함. 이용시간은 저장.
- 양면 선택: "빈 쪽 없음(단면)" / "부마다 새 종이(양면)" / "서류마다 새 종이(양면)", 기본 단면, localStorage 기억.
- 공개 저장소: 서식 PDF는 `scripts/check-template-privacy.mjs` 0건 + 쪽 그림 직접 확인 뒤에만 넣는다. 테스트는 가상 값만.
- SQLite·PostgreSQL 양쪽.
- 화면은 시안 먼저, 구현 후 스크린샷을 시안과 비교.

## Review Focus
1. 연결 수급자가 없는 고객 → 고객 정보로 채우고 등급·인정번호·계약기간은 빈 칸 목록에. 오류 없이 인쇄. (Task 2 테스트)
2. 모든 줄이 해당 없음/빠짐 → [묶음 인쇄]가 "넣을 서류가 없습니다"를 보이고 PDF를 만들지 않음. (Task 3 테스트)
3. 아주 긴 주소(80자) → 칸 안에서 줄고, 넘치면 알림 목록에 서식·칸 이름. (Task 3 테스트)
4. 카드 발급 때 수급자에게 이미 이용시간이 있음 → 덮지 않고 알림. (Task 4 테스트)
5. 양면 "서류마다 새 종이" → 각 서류·표지가 홀수 쪽에서 시작(전체 쪽 계산). (Task 3 테스트)

---

### Task 0: 시안·서식 PDF 준비 (코드 없음 + 파일)
- [ ] 인쇄 창 시안(왼쪽 입력·빈 칸·빠지는 서류·양면 선택, 오른쪽 PDF 미리보기) `tmp/mockups/r8b3b.html` → 사용자 확인 → `docs/superpowers/specs/assets/r8b3b-mockup.{html,png}` 커밋. R8b-3 시안 스타일을 잇는다.
- [ ] `tmp/_신규수급자(파일) sample/`의 PDF 4종을 `public/templates/new-recipient/pdf/{contract,care-guide-11,needs-assessment,rfid-consent}.pdf`로 복사하기 전에 검사 스크립트 0건 + 쪽마다 그림으로 직접 확인. 미리 찍힌 날짜·등급 위치를 목록으로 남긴다(`docs/superpowers/specs/assets/r8b3b-prefilled.md`). 커밋.

### Task 1: 서식 칸 정의와 값 모음

**Files:** Create `shared/bundle-forms.mjs` + `.d.mts`; Test `tests/bundle-forms.test.mjs`
**Interfaces — Produces:**
- `bundleForms: Record<itemId, {pdf:string, pages:number|null, fields:{page:number, key:FieldKey, at:[x,y], width:number, size?:number, mark?:boolean}[], cover?:{page:number, at:[x,y], w:number, h:number}[]}>` — itemId는 `bundleItems[].id`(공통 id, 부와 무관). 좌표는 924칸 그리드(`pdf-stamp.ts`와 같음). 4종만, 좌표는 Task 2에서 측정해 채운다(이 Task는 빈 배열 허용 형태와 키 목록).
- `FieldKey` = `'name'|'birth'|'address'|'phone'|'grade'|'number'|'reduction.general'|'reduction.reduced'|'reduction.basic'|'guardian.name'|'guardian.relation'|'guardian.phone'|'guardian.address'|'guardian.birth'|'period.start.y'|'period.start.m'|'period.start.d'|'period.end.y'|'period.end.m'|'period.end.d'|'schedule.<row>.<day>'|'centerPhone'|'caregiver'|'date.y'|'date.m'|'date.d'`.
- `bundleValues(prospect, recipient|null, opts:{date:string, centerPhone:string, schedule:Schedule, caregiver:string|null}) → {values:Record<FieldKey,string>, blanks:{key,label}[], differs:{key,label,prospect,recipient}[]}` — 출처 규칙은 스펙 "채우는 값"·"값이 다를 때".
- `Schedule = {rows:[{label:'이용시간1'|'이용시간2', days:Record<'mon'|'tue'|'wed'|'thu'|'fri'|'sat'|'sun',string>}], note:string}`; `blankSchedule()`, `normalizeSchedule(x) → Schedule`(셀 40자).
- `bundlePlan(person, progress, available:Set<itemId>) → {copies:{copy:'r'|'c', items:{id,label,group}[]}[], excluded:{id,label,copy,reason:'na'|'monthly'|'drive'|'paper'|'no-pdf'}[]}` — 순서 `bundleItems`.
- [ ] **Step 1: 테스트**: `연결 수급자 값이 우선이고 다르면 differs에 남는다`, `수급자 없으면 등급·인정번호·계약기간이 blanks에`(Review Focus 1), `경감 구분은 하나만 표시된다`, `생년월일은 주민번호에서 날짜만`, `normalizeSchedule는 40자로 자르고 모르는 요일을 버린다`, `bundlePlan은 na·monthly·drive·paper·PDF 없음을 excluded로 나눈다`, `bundlePlan 순서는 목차 순서`.
- [ ] **Step 2:** FAIL 확인. **Step 3:** 구현. **Step 4:** PASS + 전체. **Step 5:** 커밋 `feat(신규 카드): 묶음 서식 칸 정의와 값 모음`.

### Task 2: 서식 좌표 측정과 견본

**Files:** Modify `shared/bundle-forms.mjs`(4종 fields·cover 채움); Create `scripts/bundle-sample.mjs`(가상 값으로 서식별 견본 PNG를 `tmp/r8b3b-sample-<id>-p<n>.png`로); Test `tests/bundle-forms.test.mjs`
- 칸: 스펙 "설계 점검 후 정한 것 — 채우는 쪽" 그대로. `cover`는 Task 0의 미리 찍힌 값 목록 위치.
- [ ] **Step 1:** 테스트 `4종 서식은 모두 fields가 있고 page는 PDF 쪽 수 안이다`, `cover 칸은 미리 찍힌 값 목록과 개수가 같다`.
- [ ] **Step 2:** 측정 → 견본 생성 → **견본 그림을 직접 보고** 모든 값이 칸 안에 들어갈 때까지 반복.
- [ ] **Step 3:** PASS. 커밋 `feat(신규 카드): 묶음 서식 좌표`.

### Task 3: 묶음 PDF 만들기(목차 표지·이어 붙이기·양면)

**Files:** Create `src/lib/bundle-pdf.ts`; Test `tests/bundle-pdf.test.mjs`(node에서 pdf-lib로 직접 실행 가능한 부분은 `shared/bundle-pdf-core.mjs`로 분리)
**Interfaces — Produces:**
- `buildBundlePdf({plan, values, forms, duplex:'none'|'copy'|'item', cover:{center,recipient,birth,grade}}, load:(path)=>Promise<Uint8Array>, font:Uint8Array) → Promise<{bytes:Uint8Array, overflow:{item,key}[], pages:number}>` — 서식 PDF는 한 번만 불러와 부마다 복사. 목차 표지는 R8b-3a HTML 표지와 같은 내용·순서(해당 없음 빼고 번호 재매김, 빈 구분 머리 제거, 월별 줄 "매월" 표시).
- `padForDuplex(pages, mode) → 빈 쪽 넣을 위치`.
- [ ] **Step 1: 테스트**: `수급자용 표지가 1쪽이고 센터용 표지가 그다음 부의 첫 쪽`, `같은 서식은 한 번만 load한다`, `duplex copy면 센터용 표지가 홀수 쪽에서 시작`, `duplex item이면 모든 서류가 홀수 쪽에서 시작`(Review Focus 5), `빈 plan이면 에러 'empty'`(Review Focus 2), `80자 주소는 overflow에 contract·address`(Review Focus 3), 실제 4종 PDF로 쪽 수 합 검사.
- [ ] **Step 2:** FAIL. **Step 3:** 구현(`pdf-stamp.ts` 재사용). **Step 4:** PASS. **Step 5:** 커밋 `feat(신규 카드): 묶음 PDF 만들기`.

### Task 4: 이용시간 저장·카드 발급 때 넘기기

**Files:** Modify `server/prospects.mjs`(payload `contractSchedule`, convert 때 넘김), `server/postgres/schema.sql` + SQLite 스키마(기존 열 추가 방식 따름, `recipients.contract_schedule TEXT NOT NULL DEFAULT ''`); Test `tests/prospect-stages.test.mjs`
- [ ] **Step 1: 테스트(두 어댑터)**: `contractSchedule 저장 왕복`, `카드 발급 때 수급자 contract_schedule이 비어 있으면 넘긴다`, `이미 있으면 덮지 않고 응답에 notice`(Review Focus 4), `기존 DB에 열이 없어도 시작 시 추가된다`.
- [ ] **Step 2-4:** FAIL → 구현 → PASS. **Step 5:** 커밋 `feat(신규 카드): 요일별 이용시간 저장`.

### Task 5: 인쇄 창 화면

**Files:** Create `src/BundlePrint.tsx`(+css); Modify `src/ProspectBundle.tsx`([묶음 인쇄]); Test `tests/prospects-ui.mjs`
- 왼쪽: 작성일, 대표 연락처, 이용시간 표 2×7, 양면 선택(localStorage `bundlePrint.duplex`), 확인할 것(blanks·differs·overflow), 빠지는 서류. 오른쪽: PDF 미리보기(`pdf-view.ts`). [저장](이용시간) [인쇄](`printPdf(bytes,'인쇄할 신규 파일 묶음')`). 담당 요양보호사: 연결 수급자 현재 유효 배정이 정확히 1명일 때만(서버 응답에 이름 추가가 필요하면 상세 응답에 `caregiverName`).
- [ ] **Step 1:** UI 시나리오: 열기→이용시간 입력→저장→다시 열면 값 유지, 양면 선택 기억, 빈 칸 목록 표시, 인쇄 버튼이 PDF 프레임 생성, 390px.
- [ ] **Step 2-4:** FAIL → 구현 → PASS, 빌드·전체 테스트. **Step 5:** 스크린샷을 시안과 비교. **Step 6:** 커밋 `feat(신규 카드): 묶음 인쇄 창`.

### Task 6: 마무리
- [ ] 전체 빌드·테스트, 설계 문서 "구현됨", 메모리 갱신, 브랜치 전체 검토, PR(병합은 사용자). 사용자에게 실제 인쇄 1회 확인 요청.
