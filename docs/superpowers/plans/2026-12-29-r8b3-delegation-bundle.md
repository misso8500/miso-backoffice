# R8b-3 위임장·신규 파일 묶음 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⑥ 탭을 수급자용 17줄·센터용 11줄 묶음 체크리스트와 목차 표지 인쇄로 바꾸고, ④ 탭에 공단 위임장 작성·인쇄를 더한다.

**Architecture:** 묶음 줄은 R8b-2의 `newRecipientTasks` 할 일로 정의해 저장·남은 칸·오늘 탭을 그대로 쓴다(`monthly` 플래그만 추가). 한글 서식은 개인정보 검사를 통과한 원본을 `public/templates/new-recipient/`에서 내려받는다. 위임장은 R8b-1 신청서와 같은 브라우저 PDF 찍기 방식이다.

**Tech Stack:** React+TS(Vite), Node ESM `.mjs`, `node:test`, `pdf-lib`+`@pdf-lib/fontkit`+나눔고딕, Playwright UI 스크립트.

**Spec:** `docs/superpowers/specs/2026-12-29-r8b3-delegation-bundle-design.md`

## Global Constraints
- 묶음 줄의 칸은 "넣음"(`done`) 하나. `filed:false, file:null`. drive 연결은 화면 표시만, 빠짐 계산 제외.
- `monthly` 줄은 남은 칸·단계 완료·오늘 탭·묶음 머리 "남은 n" 어디에도 세지 않는다.
- ⑦ 이상·complete·전환된 카드, 또는 `bundlePrint`가 끝난 카드는 묶음 줄 전부 legacy.
- 공개 저장소: 개인정보 검사 통과 파일만 `public/templates/`에. 휴대전화·주민번호·인정번호(`L\d{10}`) 패턴 0건.
- 위임장 대리인 = 센터 직원(기본 담당 사회복지사), 관계 "기타(장기요양기관 직원)", 주소·전화 = 센터 주소·`062-952-8500`, 휴대전화 비움. payload에 주민번호·직원 생년월일 저장 금지.
- 위임장 PDF는 브라우저에서 만들고 서버에 저장하지 않는다.
- 화면은 시안 먼저(사용자 확인), 구현 후 스크린샷을 시안과 비교. 서류철 느낌 유지.
- SQLite·PostgreSQL 어댑터 양쪽 테스트. 테스트는 가상 값만.

## Review Focus
1. 진행 중인 ⑤ 단계 고객 → 새 28줄이 생겨도 ⑥ 전에 오늘 탭 "남은 n"이 갑자기 튀지 않음(⑥ 줄은 ⑥이 현재 단계일 때만 셈). (Task 1 테스트)
2. 모든 줄을 해당 없음 → ⑥ 완료로 넘어감. 목차 표지 인쇄는 줄이 하나도 없으면 "넣을 서류가 없습니다" 안내를 보이고 빈 쪽을 인쇄하지 않는다. (Task 1·4 테스트)
3. 계약서 대표번호 판이 아직 없음 → 계약서 줄 [서식 받기] 비활성 "서식 준비 중", 다른 줄은 정상. (Task 4 테스트)
4. 담당 직원이 지정 안 된 고객의 위임장 → 대리인 직원 선택 전 인쇄 시 빈 칸 경고(인쇄는 막지 않음). (Task 3 테스트)
5. 위임장 저장 후 고객 주소를 고침 → 위임장 미리보기 수급자 주소도 바뀜(같은 값). (Task 3 테스트)

---

### Task 0: 시안 확인 (코드 없음)
- [ ] ⑥ 탭(수급자용·센터용 목차 줄, 출처 버튼, 넣음, 해당 없음, 월별 "꽂을 자리", [목차 표지 인쇄])과 위임장 화면, 목차 표지 인쇄물(A4 2쪽) 시안을 `tmp/mockups/r8b3.html`로 만들어 사용자 확인. R8b-2 시안(`docs/superpowers/specs/assets/r8b2-mockup.html`) 스타일을 잇는다. 확인되면 `docs/superpowers/specs/assets/r8b3-mockup.{html,png}` 커밋.

### Task 1: 묶음 할 일 정의와 진행 계산

**Files:** Modify `shared/new-recipient-steps.mjs`, `.d.mts`, `shared/prospect-details.mjs`; Test `tests/new-recipient-steps.test.mjs`

**Interfaces — Produces:**
- `bundleItems: {id:string, label:string, copy:'r'|'c', group:'plan'|'provided', source:'hwp'|'drive'|'service'|'paper', monthly?:boolean, template?:string, templateName?:string, kind?:ProspectDocumentKind, view?:string}[]` — 스펙 표 순서 그대로(수급자용 17, 센터용 11). group 경계: r 1~8 plan / 9~17 provided, c 1~6 / 7~11. `view`는 `recipientServices`·`copay`.
- 각 bundleItem은 `newRecipientTasks`에 `{id:'bundle.'+copy+'.'+itemId, step:'bundle', filed:false, file:null, monthly}`로 생성.
- 새 할 일 `welfareEquipment`(step `grade`, 철함·파일 `welfareEquipment`). `prospectDocumentKinds`에 `welfareEquipment:'복지용구 급여확인서'`, `delegation:'위임장'`.
- `bundlePrint` 삭제. `legacyBundle(checklist, prospect)` 규칙은 `newRecipientProgress` 안에서: `checklist.bundlePrint` 끝남 또는 진행상 firstVisit 이상/complete/stage `contracted` → 묶음 줄 legacy.
- `newRecipientProgress` 반환에 `bundle:{r:{missing:number}, c:{missing:number}}` 추가(monthly·na 제외).

- [ ] **Step 1: 실패하는 테스트**: `묶음 줄은 수급자용 17·센터용 11개다`, `monthly 줄은 missing과 complete에 영향이 없다`, `묶음 줄 na는 빠짐에서 빠진다`, `⑥이 현재 단계가 아니면 묶음 줄은 오늘 탭 missing에 안 잡힌다`(현재 단계 missing만 셈 — 기존 규칙 확인), `bundlePrint가 끝난 예전 기록은 묶음 줄이 legacy`, `firstVisit까지 간 예전 기록은 묶음 줄이 legacy`, `welfareEquipment는 ④ 할 일이고 na 가능`, `bundle.r.missing은 monthly를 세지 않는다`.
- [ ] **Step 2:** `node --test tests/new-recipient-steps.test.mjs` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** 같은 명령 PASS, 전체 `node --test tests/*.test.mjs` PASS(기존 테스트의 `bundlePrint` 참조는 새 줄로 고친다).
- [ ] **Step 5:** 커밋 `feat(신규 카드): ⑥ 묶음 할 일 정의`.

### Task 2: 한글 서식·위임장 서식 넣기와 개인정보 검사

**Files:** Create `scripts/check-template-privacy.mjs`, `public/templates/new-recipient/*`, `public/templates/delegation-form.pdf`; Test `tests/template-privacy.test.mjs`

**Interfaces — Produces:** `checkTemplatePrivacy(path:string) → {ok:boolean, hits:{pattern:string,text:string}[]}` — hwp(OLE: BodyText 압축 풀기·PrvText, PrvImage는 1×1 이하 또는 검사 불가 표시), hwpx/hml(zip/XML 글자). 패턴: 휴대전화 `01[0-9]-?\d{3,4}-?\d{4}`, 주민번호 `\d{6}-[1-4]\d{6}`, 인정번호 `L\d{10}`, 금지 이름 목록(`scripts/template-privacy-denylist.txt`, git 밖 `tmp/`에서 읽음 — 실제 이름을 저장소에 두지 않는다; 파일 없으면 이름 검사 건너뜀 경고).
- 파일 이름 매핑(영문 → 받을 때 한글 이름)은 Task 1의 `bundleItems[].template/templateName`과 일치: `emergency-guide.hwp`(5.응급상황 대응지침), `contract.hwp`(재가급여계약서), `location-consent.hwp`(위치동의서), `care-guide-11.hwp`(급여 제공자료 11종), `education-confirm.hwp`(교육 확인서), `rfid-consent.hwp`(RFID 태그정보 이용 동의서), `service-record.hwp`(급여제공기록지), `status-change.hwp`(상태변화 기록지), `needs-assessment.hwp`(욕구사정·CIST).
- 원본 위치: `tmp/_신규수급자(파일) sample/`. 계약서는 `4. 재가급여계약서_빈서식_대표번호.hwp`이며 **사용자가 한글로 확인했다고 알려 준 뒤에만** 넣는다. 아직이면 계약서 파일은 넣지 않는다. 11종은 `…_빈서식.hwp`. 상태변화는 `상태변화 기록지 예제.hwp`. 교육 확인서 원본은 `11.수급자자료제공 교육 확인서.hwpx.hwp`.
- 위임장: `tmp/customer_service_management/위임장(개정_2025.4.30.).pdf` → `delegation-form.pdf`.

- [ ] **Step 1:** 테스트 `public/templates/new-recipient의 모든 파일은 개인정보 패턴이 없다`, `가상 휴대전화가 든 hwpx는 걸린다`(테스트용 가상 hwpx를 메모리에서 생성).
- [ ] **Step 2:** FAIL 확인. **Step 3:** 스크립트 구현 → 파일 복사 → 스크립트로 확인. **Step 4:** PASS.
- [ ] **Step 5:** 커밋 `feat(신규 카드): 신규 파일 묶음 한글 서식과 개인정보 검사`.

### Task 3: 위임장 작성·인쇄

**Files:** Create `shared/delegation.mjs` + `.d.mts`, `src/lib/delegation-pdf.ts`, `src/Delegation.tsx`(+css); Modify `server/prospects.mjs`(payload `delegation` 정규화·저장, 기존 saveProspect 경로 또는 `POST /api/work/prospects/:id/delegation` — 기존 패턴 따름); Test `tests/delegation.test.mjs`, `tests/prospect-stages.test.mjs`

**Interfaces — Produces:**
- `blankDelegation() → {staffId:'', reason:'', scopes:{certificate:true, carePlanUse:true, welfareEquipment:false}, date:''}`
- `normalizeDelegation(body) → Delegation` (reason 200자, date YYYY-MM-DD, staffId 문자열)
- `delegationPrint(prospect, delegation, staff:{name,birthDate}|null, center:{address,phone:'062-952-8500'}) → {recipient:{name,birthDate,address,phone,mobile,reason}, agent:{name,birthDate,relation:'other',relationText:'장기요양기관 직원',address,phone,mobile:''}, scopes, date}`
- `src/lib/delegation-pdf.ts: fillDelegationPdf(print) → Promise<Uint8Array>` — 좌표는 `care-application-pdf.ts`의 924칸 그리드 방식, 서식에서 측정.
- 기본 scopes.welfareEquipment = ④ `welfareEquipment` 할 일이 na가 아니면 true(화면에서 처음 열 때).
- 직원 목록·생년월일: 기존 직원 기초정보 API에서 읽는다(빌더가 위치 확인). 생년월일 없으면 직접 입력칸(저장 안 함).

- [ ] **Step 1: 실패하는 테스트**: `위임장에는 주민번호가 없다`(payload·이력 raw에 '1000001' 없음), `대리인 관계는 기타(장기요양기관 직원)이고 휴대전화는 비어 있다`, `센터 전화는 062-952-8500`, `수급자 주소는 고객 정보와 같은 값`(Review Focus 5), `복지용구가 해당 없음이면 기본 체크가 꺼진다`, `직원 미지정이면 agent.name이 비고 빈칸 경고 목록에 대리인이 있다`(Review Focus 4), 두 어댑터 저장 왕복.
- [ ] **Step 2:** FAIL. **Step 3:** 구현(화면: 신청서 화면 구성 그대로, 왼쪽 입력·오른쪽 미리보기·[저장][인쇄]). **Step 4:** PASS, `npm run build`.
- [ ] **Step 5:** 커밋 `feat(신규 카드): 위임장 작성·인쇄`.

### Task 4: ⑥ 묶음 화면·목차 표지 인쇄·[위임장] 버튼

**Files:** Create `src/ProspectBundle.tsx`, `src/ProspectBundlePrint.tsx`; Modify `src/ProspectSteps.tsx`(⑥ 탭에 묶음, ④ 인정서 카드에 [위임장]), `src/ProspectManagement.css`, `src/ProspectManagement.tsx`(필요 시); Test `tests/prospects-ui.mjs`
**Interfaces:** Consumes Task 1 `bundleItems`, progress `bundle`, Task 2 템플릿 경로, Task 3 `Delegation`.
- 줄 동작: hwp → `<a href="/templates/new-recipient/{template}" download="{templateName}">서식 받기</a>`(파일 없으면 비활성 "서식 준비 중"; 존재 여부는 HEAD 요청 또는 빌드 때 목록 — 빌더 선택), drive → 연결됨/파일 없음 + 해당 탭으로 이동, service → 화면 이동 버튼, paper → 체크만. monthly 줄은 "매월 · 꽂을 자리".
- 목차 표지: 2쪽(수급자용·센터용), 해당 없음 제외 후 1부터 번호, 빈 구분 머리 제거, 센터 로고(`/brand/miso-logo.jpg`)·이름, 수급자 이름·생년월일·등급.

- [ ] **Step 1:** UI 시나리오: ⑥ 줄 넣음 → 머리 "남은 n" 감소, 해당 없음 → 목차 표지에서 빠지고 번호 재매김, 계약서 서식 없음 → 비활성(Review Focus 3), 모든 줄 해당 없음 → ⑥ 완료(Review Focus 2), ④ [위임장] 열림·인쇄 버튼, 390px.
- [ ] **Step 2:** FAIL. **Step 3:** 구현. **Step 4:** PASS, `npm run build`, 전체 테스트.
- [ ] **Step 5:** PC·390 스크린샷을 Task 0 시안과 비교·수정.
- [ ] **Step 6:** 커밋 `feat(신규 카드): ⑥ 묶음 화면과 목차 표지 인쇄`.

### Task 5: 마무리
- [ ] 전체 빌드·테스트, 설계 문서 "구현됨", 메모리 갱신, 브랜치 전체 검토 후 PR.
