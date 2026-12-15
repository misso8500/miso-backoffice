# 급여대장 일원화 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 귀속월 근무시간만 입력하면 센터 급여대장(33칸)과 확정·잠금, 사람별 명세서 PNG까지 한 화면에서 끝내고, 2026년 1~10월 지급 내역을 송금 금액 그대로 가져온다.

**Architecture:** 계산 규칙은 `shared/payroll-rules.mjs` 순수 함수(브라우저 미리보기·서버 확정 공용). 월 데이터는 기존 `payroll_months` JSON 스냅샷을 schema 2로 바꾸고(옛 payload는 `legacy`로 보존), 연도 설정·근로자 급여 정보는 새 테이블 두 개. 계약 값은 근무시간 행에 함께 저장해 서버가 계약 테이블 없이 다시 계산한다. 화면은 `Payroll.tsx`를 3단계(근무시간 → 급여대장 → 명세서)로 다시 짠다.

**Tech Stack:** React + TypeScript (Vite), Node 24 `node:test`(.ts 직접 import), `node:sqlite` / `pg`, exceljs, jszip(이미 의존성), Canvas 2D.

**Spec:** `docs/superpowers/specs/2026-12-15-payroll-unification-design.md`

## Global Constraints

- 테스트·픽스처에 실명·주민번호 금지. `tmp/salary_management/`는 커밋하지 않는다. 픽스처는 exceljs로 코드에서 만든 가명 데이터.
- 2026 설정 초기값: 최저시급 10,320 · 기준시간 160 · 연차단가 633 · 장기근속 단가 50,000 · 국민연금 0.0475 · 건강 0.03595 · 장기요양(건강보험료 대비) 0.1314 · 고용 0.009 · 사업주 고용 0.0115 · 산재 0(사용자 입력 필요 표시).
- 단수: 원 단위 반올림(지급 행 금액), 공제 항목·실지급·퇴직금은 10원 미만 절사(`floor10`).
- 연도 설정은 **귀속월의 연도**로 찾는다.
- 확정(`confirmed`)·가져옴(`imported`) 달의 저장은 확정 해제 외에는 409로 거절. 해제는 사유 필수, 이력 기록.
- 모든 저장은 한 요청·한 트랜잭션·버전 검사(기존 패턴). SQLite와 Postgres 둘 다(`server/payroll-schema.sql`, `server/postgres/schema.sql` + RLS/REVOKE).
- 명세서 이미지는 브라우저에서 생성, 서버 저장·영속 캐시 없음. Blob URL은 사용 후 해제.
- 화면 문구·스타일은 `docs/ui-style-conventions.md`를 따른다.

## Review Focus

1. 한 근로자가 여러 수급자·요양구분 행(방문+가족)을 가진 경우 — 공제는 사람 단위 합계로 한 번만, 본인부담금은 가족 행 수급자만. (Task 1 테스트)
2. 계약 금액을 못 찾은 행(계약 미연결·근로조건 중복) — 급여대장에 0원으로 섞이지 않고 "계약 확인 필요" 이슈로 확정을 막는다. (Task 1, Task 2 테스트)
3. 확정 후 근로계약·연도 설정을 바꿔도 확정한 달의 스냅샷 숫자가 그대로. (Task 2 테스트)
4. 운영 DB에 이미 있는 옛 payload(`entries`/`workRows`/`reviews`)를 열어도 깨지지 않고 `legacy`가 보존되며, `workRows`의 연결·분 단위 시간이 새 행으로 옮겨진다. (Task 2, Task 4 테스트)
5. 지난 급여 가져오기에서 같은 달을 두 번 올리거나, 이미 확정한 11월 이후 달 시트가 섞여 있을 때 — 기존 확정 달을 덮어쓰지 않고 미리보기에서 막는다. (Task 3 테스트)

---

### Task 1: 계산 규칙 (`shared/payroll-rules.mjs`)

**Files:**
- Create: `shared/payroll-rules.mjs`, `shared/payroll-rules.d.mts`
- Test: `tests/payroll-rules.test.mjs`

**Interfaces:**
- Produces:
  - `defaultPayrollSettings(year: number): PayrollSettings` — 2026 초기값(Global Constraints), `taxTable: []`, `slipNotes: string`(명세서 안내문 기본 문구, 휴일수당 문장은 "휴일수당: 일요일·공휴일 근무 시간에 최저시급의 50%를 더해 지급합니다.").
  - `floor10(n: number): number`
  - `incomeTax(taxable: number, dependents: number, table: TaxRow[]): number | null` — `TaxRow = {from:number,to:number,amounts:number[]}`(천원 단위, `amounts[i]` = 공제가족 i+1명). `taxable/1000 < 770` → 0. 표 범위를 넘으면 `null`. 가족 수는 1..amounts.length로 자름.
  - `HourRow` 타입: `{id, workerKey, workerName, birth, contractId, recipientId, recipientName, care, fixed:boolean, hours:number|null, holidayHours:number, laborDayHours:number, visits:number|null, expectedVisits:number|null, fullAttendance:boolean|null, vehicleTrips:number, longevityRatio:number, educationPay:number, terms: RowTerms|null}`
  - `RowTerms`: `{wage:number, taxableExtra:number, meal:number, otherNonTaxable:number, travel:number, vehiclePerVisit:number}` (`fixed`면 wage=월급)
  - `WorkerProfile`: `{dependents:number, longevity:boolean, severe:Record<recipientId, number>, insured:{pension:boolean, health:boolean, employment:boolean}, severance:boolean|null, fixedDeductions:Partial<Record<'pension'|'health'|'care'|'employment', number>>, position:string}`; `defaultWorkerProfile(): WorkerProfile` (dependents 1, 모두 false, severance null).
  - `payRow(row: HourRow, profile: WorkerProfile, s: PayrollSettings): RowPay | {issue: string}` — `RowPay = {base, weeklyHoliday, weeklyHolidayHours, annualLeave, holiday, laborDay, longevity, severe, education, vehicle, meal, otherNonTaxable}`.
  - `workerLedger(rows: HourRow[], profile, s, copays: Record<recipientId, number>, overrides: Record<string, number>): LedgerLine`
  - `LedgerLine = {workerKey, workerName, birth, position, care, recipients:string[], hours, items: RowPay (행별 RowPay의 항목별 합, weeklyHolidayHours도 합), gross, nonTaxable, taxable, deductions:{incomeTax, localTax, pension, health, care, employment}, deductionTotal, copay, net, severance, employer:{employment, accident}, overridden:string[], computed: Record<string, number>, issues:string[]}` — `overrides` 키는 `items.*`/`deductions.*`/`copay` 경로 문자열(예 `'deductions.pension'`), `computed`에 덮기 전 값.
  - `ledgerColumns: {key:string,label:string}[]` — 센터 급여대장 10월 33칸 순서와 이름(번호, 성명, 생년월일, 구분, 근무시간, 기본급, 서비스 수급자, 계약 시급, 주휴 시간, 주휴수당, 휴일수당, 요양보호사 보수교육, 근로자의날 수당, 장기근속장려금, 연차수당, 중증 수급자 가산, 비과세 차량수당, 비과세 식대, 비과세 기타수당, 지급총액, 비과세 제외(4대보험 신고금액), 갑근세, 주민세, 국민연금, 건강보험, 장기요양, 고용보험, 공제액, 본인부담금, 실지급액, 퇴직금, 고용(회사), 산재(회사)). 주민번호 칸 대신 생년월일.

규칙(스펙 "계산 규칙" 표 그대로): 시급제 계약총액 `wage×hours`, 월급제 `wage+taxableExtra`; 기본급 `minimumWage×(fixed?baseHours:hours)`; 연차 `annualLeaveRate×같은 시간`; 주휴 = 계약총액−기본급−연차(나머지, 원 단위 정확히); 주휴 시간 `시간/4/5`; 휴일 `minimumWage×holidayHours×0.5`; 근로자의날 `minimumWage×laborDayHours`; 장기근속 `profile.longevity ? longevityRatio×longevityUnit : 0`; 중증 `profile.severe[recipientId] ? visits×그 값 : 0`; 차량 `vehicleTrips×vehiclePerVisit`; 식대·기타(기타 = otherNonTaxable+travel) 만근이 아니고(`fullAttendance===false`) 기준·실제 횟수가 있으면 `round(x/expected×visits, -1)`. 공제: 4대보험은 `insured`만, `fixedDeductions`가 있으면 그 값, 장기요양은 절사된 건강보험료×비율; 퇴직금 대상 `profile.severance ?? (rows.some(fixed) || hours>=60)`; 회사 고용 `floor10(taxable×employerEmployment)`, 산재 `floor10(taxable×accident)`. `terms===null` → issue `'계약 확인 필요'`, `hours===null && !fixed` → `'근무시간 미입력'`, incomeTax `null` → `'간이세액표 범위 밖'`. issue가 있어도 계산 가능한 금액은 채운다.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/payroll-rules.test.mjs`

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import {defaultPayrollSettings,floor10,incomeTax,payRow,workerLedger,defaultWorkerProfile} from '../shared/payroll-rules.mjs';
const s=defaultPayrollSettings(2026);
const terms=(t={})=>({wage:13000,taxableExtra:0,meal:0,otherNonTaxable:0,travel:0,vehiclePerVisit:0,...t});
const row=(r={})=>({id:'a',workerKey:'k',workerName:'가명',birth:'1970-01-01',contractId:'c',recipientId:'r1',recipientName:'수급자',care:'방문',fixed:false,hours:54,holidayHours:0,laborDayHours:0,visits:null,expectedVisits:null,fullAttendance:null,vehicleTrips:0,longevityRatio:0,educationPay:0,terms:terms(),...r});
const insured={...defaultWorkerProfile(),insured:{pension:true,health:true,employment:true}};

test('hourly row splits contract total into base, annual leave, weekly holiday',()=>{
  const p=payRow(row(),defaultWorkerProfile(),s);
  assert.deepEqual([p.base,p.annualLeave,p.weeklyHoliday,p.weeklyHolidayHours],[557280,34182,110538,2.7]);
});
test('half hours round per item but contract total stays exact',()=>{
  const p=payRow(row({hours:38.5,terms:terms({wage:14000})}),defaultWorkerProfile(),s);
  assert.equal(p.base+p.annualLeave+p.weeklyHoliday,539000);
});
test('monthly contract uses base hours and includes taxable extra',()=>{
  const p=payRow(row({fixed:true,hours:null,terms:terms({wage:2156880,taxableExtra:200000})}),defaultWorkerProfile(),s);
  assert.deepEqual([p.base,p.annualLeave,p.weeklyHoliday],[1651200,101280,604400]);
});
test('holiday and labor day hours add premiums only',()=>{
  const p=payRow(row({hours:62,holidayHours:4,laborDayHours:2}),defaultWorkerProfile(),s);
  assert.equal(p.holiday,20640); assert.equal(p.laborDay,20640);
  assert.equal(p.base+p.annualLeave+p.weeklyHoliday,806000);
});
test('non-taxable prorated when not full attendance',()=>{
  const p=payRow(row({fullAttendance:false,expectedVisits:20,visits:17,terms:terms({meal:30000,travel:20000})}),defaultWorkerProfile(),s);
  assert.equal(p.meal,25500); assert.equal(p.otherNonTaxable,17000);
});
test('severe and longevity follow worker profile',()=>{
  const prof={...defaultWorkerProfile(),longevity:true,severe:{r1:10000}};
  const p=payRow(row({visits:15,longevityRatio:1}),prof,s);
  assert.equal(p.severe,150000); assert.equal(p.longevity,50000);
});
test('worker ledger: 2026 rates, floor10 per deduction, severance',()=>{
  const l=workerLedger([row()],insured,s,{},{});
  assert.deepEqual(l.deductions,{incomeTax:0,localTax:0,pension:33340,health:25230,care:3310,employment:6310});
  assert.equal(l.net,633810); assert.equal(l.severance,0);
  assert.equal(workerLedger([row({hours:62})],insured,s,{},{}).severance,floor10(806000/12));
});
test('income tax uses taxable pay, not gross',()=>{
  const table=[{from:2400,to:2410,amounts:[37840,24410]},{from:2760,to:2770,amounts:[54240,37840]}];
  assert.equal(incomeTax(2406880,2,table),24410); assert.equal(incomeTax(5000000,1,table),null); assert.equal(incomeTax(700000,1,table),0);
  const l=workerLedger([row({fixed:true,hours:null,terms:terms({wage:2406880,meal:360000})})],{...insured,dependents:2},{...s,taxTable:table},{},{});
  assert.equal(l.taxable,2406880); assert.equal(l.deductions.incomeTax,24410); assert.equal(l.deductions.localTax,2440);
});
test('multi-recipient worker: one deduction set, copay only for family rows',()=>{
  const l=workerLedger([row(),row({id:'b',recipientId:'r2',care:'가족',hours:46.5,terms:terms({wage:20000})})],insured,s,{r1:9999,r2:158650},{});
  assert.equal(l.gross,702000+930000); assert.equal(l.copay,158650); assert.equal(l.recipients.length,2);
});
test('missing terms and missing hours become issues',()=>{
  assert.deepEqual(workerLedger([row({terms:null})],insured,s,{},{}).issues,['계약 확인 필요']);
  assert.deepEqual(workerLedger([row({hours:null})],insured,s,{},{}).issues,['근무시간 미입력']);
});
test('overrides replace values and are listed',()=>{
  const l=workerLedger([row()],insured,s,{},{'deductions.pension':121790});
  assert.equal(l.deductions.pension,121790); assert.deepEqual(l.overridden,['deductions.pension']); assert.equal(l.computed['deductions.pension'],33340);
  assert.equal(workerLedger([row()],{...insured,fixedDeductions:{pension:121790}},s,{},{}).deductions.pension,121790);
});
```

- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/payroll-rules.test.mjs` → FAIL (모듈 없음)
- [ ] **Step 3: `shared/payroll-rules.mjs`와 `.d.mts` 구현** (위 Interfaces 시그니처 그대로)
- [ ] **Step 4: 통과 확인** — `node --test tests/payroll-rules.test.mjs` → PASS, `npm run typecheck` → 오류 없음
- [ ] **Step 5: 커밋** — `git commit -m "ADD 급여 계산 규칙: 계약 시급 분해, 수당, 2026 요율 공제, 간이세액표, 덮어쓰기"`

---

### Task 2: 월 저장소 schema 2, 연도 설정, 근로자 급여 정보, 확정·해제 (서버)

**Files:**
- Modify: `server/payroll.mjs` (전면 재작성), `server/payroll-schema.sql`, `server/postgres/schema.sql` (payroll 블록 옆), `server/work-tasks.mjs:177-181` (라우트)
- Test: `tests/payroll.test.mjs`

**Interfaces:**
- Consumes: Task 1 `workerLedger`, `defaultPayrollSettings`, `defaultWorkerProfile`, `HourRow`.
- Produces (store 메서드, `createPayrollStore(transaction)`에 추가):
  - `payrollMonth(month) → PayrollMonthV2` = `{version, status:'draft'|'confirmed'|'imported', rows:HourRow[], overrides:Record<workerKey,Record<string,number>>, snapshot:{settings, lines:LedgerLine[], confirmedAt, confirmedBy}|null, corrections:Correction[], history:{at,by,action:'confirm'|'reopen'|'import',reason?}[], legacy:object|null, updatedAt}`. 옛 payload(배열 또는 `entries` 키)는 `{status:'draft', rows:[], legacy:<원본>}`으로 읽는다.
  - `savePayrollMonth(month, {version, rows, overrides}, current)` — draft만. 행 검증: `hours`는 0~744, 0.5 단위; 같은 `workerKey+recipientId+care` 중복 400; `contractId`가 있으면 `employment_contracts` 존재 확인(현행 쿼리 재사용).
  - `confirmPayrollMonth(month, {version}, current)` — 연도 설정·프로필·`copay_months`(같은 월, `rows[].recipientId → copay`)를 읽어 `workerLedger`로 서버에서 다시 계산. 어떤 줄이든 `issues`가 있으면 400(`'확인 필요 N명'`). 성공 시 status `confirmed`, snapshot 저장, history 추가.
  - `reopenPayrollMonth(month, {version, reason}, current)` — reason 1~500자 필수, status `draft`, snapshot 제거, history 추가. `imported` 달도 같은 방식.
  - `payrollSettings(year) → {version, settings}` (없으면 `defaultPayrollSettings`, version 0), `savePayrollSettings(year, {version, settings}, current)` — 요율 0~1, 금액 0 이상 정수, taxTable 행 `from<to`·오름차순.
  - `payrollProfiles() → {profiles: Record<workerKey,{version, profile}>}`, `savePayrollProfile(workerKey, {version, profile}, current)`.
- 테이블: `payroll_settings(year INTEGER PRIMARY KEY, version, payload, updated_by, updated_at)`, `payroll_worker_profiles(worker_key TEXT PRIMARY KEY, version, payload, updated_by, updated_at)`. Postgres는 `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL ... FROM anon, authenticated` (주변 테이블과 동일).
- 라우트(`server/work-tasks.mjs`): `GET/PUT /api/work/payroll?month=`, `POST /api/work/payroll/confirm?month=`, `POST /api/work/payroll/reopen?month=`, `GET/PUT /api/work/payroll/settings?year=`, `GET /api/work/payroll/profiles`, `PUT /api/work/payroll/profiles?key=`.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/payroll.test.mjs`, `tests/copay.test.mjs`의 `setup()`·sqlite/postgres-adapter 반복 패턴을 따른다. 테스트 이름과 단언:
  - `legacy payload is preserved and month opens as draft` — `payroll_months`에 `{"entries":[],"workRows":[{"id":"w"}],"reviews":[]}`를 직접 넣고 조회 → `status==='draft'`, `legacy.workRows[0].id==='w'`; 저장 후에도 `legacy` 유지.
  - `confirm recomputes on the server and locks the month` — 설정 2026 + 프로필(insured) + 행 1개(54h@13000) 저장 → confirm → `snapshot.lines[0].net===633810`; 이어서 `savePayrollMonth` → 409; `savePayrollSettings(2026, 연금 0.05)` 후 다시 조회해도 `snapshot.lines[0].deductions.pension===33340`.
  - `confirm is refused while any line has issues` — `terms:null` 행 → 400, status 그대로 `draft`.
  - `copay of the same service month is deducted for family rows` — `copay_months` 2026-11에 `{rows:[{recipientId:'r2',copay:158650}]}` → 가족 행 줄의 `copay===158650`.
  - `reopen needs a reason and records history` — 빈 reason 400; 성공 시 `status==='draft'`, `history.map(h=>h.action)` = `['confirm','reopen']`.
  - `settings and profiles use versions` — 같은 version 두 번 저장 → 두 번째 409.
  - `duplicate worker/recipient/care rows and bad hours are rejected` — 400, 행 수 변화 없음.
- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/payroll.test.mjs` → FAIL
- [ ] **Step 3: 스키마 두 파일에 테이블 추가, `server/payroll.mjs` 재작성, 라우트 연결**
- [ ] **Step 4: 통과 확인** — `node --test tests/payroll.test.mjs tests/schema-version.test.mjs` → PASS (schema-version이 스키마 변경을 요구하면 그 테스트의 규칙대로 버전 갱신)
- [ ] **Step 5: 커밋** — `git commit -m "CHANGE 급여 월 저장 구조 2: 확정·해제, 연도 설정, 근로자 급여 정보, 옛 자료 보존"`

---

### Task 3: 지난 급여 가져오기 (급여대장 모음 xlsx)

**Files:**
- Create: `server/payroll-history-import.mjs`
- Modify: `server/payroll.mjs` (store 메서드), `server/work-tasks.mjs` (라우트)
- Test: `tests/payroll-history-import.test.mjs`

**Interfaces:**
- Consumes: Task 2 저장소·테이블, Task 1 `LedgerLine`, `TaxRow`.
- Produces:
  - `parsePayrollLedgerWorkbook(buffer: Buffer): Promise<{months: {month, sheet, lines: LedgerLine[], totals:{gross, net, count}, sourceTotals:{gross, net}}[], corrections: Correction[], taxTable: TaxRow[] | null, skipped: string[], warnings: string[]}>`
  - `Correction = {month, workerName, birth, before:{gross,net}, after:{gross,net}, paid:number}`
  - store `importPayrollHistory({file(base64), filename, apply?:boolean, acknowledged?:boolean, upTo:'2026-10'}, current)` — `apply` 없으면 미리보기(쓰기 없음). `apply`면 `upTo` 이하 달만, 이미 `confirmed`/`imported`인 달은 건너뛰고 `skipped`에 사유. `taxTable`이 있으면 그 해 설정의 `taxTable`이 비어 있을 때만 채운다. 각 달 `status:'imported'`, `snapshot.lines` = 가져온 줄, history `import`.
  - 라우트: `POST /api/work/payroll/history-import` (본문 크기는 copay import와 같은 제한)

파싱 규칙(스펙 "지난 급여 가져오기"): 시트명 `/^(\d{4})년 (\d{1,2})월$/`; 7·8·9행 머리글을 줄바꿈·공백 제거 후 합쳐 칸 이름 → 열 위치(이름 사전: `비과세급여등`→nonTaxable 합계로 meal에, `근로자의날수당`·`요양보호사보수교육` 구분, `퇴직금`/`차액지급` 등); 10행부터 성명 비면 위 이름 이어 쓰기; 성명이 `합계|총계|소계|N명|총 N명` 또는 번호·성명 모두 빈 행은 제외; 값은 `cell.result ?? cell.value`; 생년월일은 주민번호 칸 앞 6자리(YYMMDD → 1900/2000 판정: 뒤 첫 자리 1·2→19, 3·4→20, 없으면 >현재연도 두 자리면 19) 또는 Date. 같은 사람 여러 행은 지급 항목 합산, 공제·실지급은 값이 있는 행 기준. `갑근세` 시트 7행부터 A·B·C~M 숫자 행 → taxTable. `급여 착오분` 시트: A열 `N월` 다음 `N월(수정)` 쌍 → Correction. 시트 합계 행(성명 칸 `합계`)이 있으면 `sourceTotals`로 쓰고 없으면 줄 합.

- [ ] **Step 1: 실패하는 테스트 작성** — exceljs로 가명 통합문서를 만드는 `fixture()`: `2026년 1월`(30칸 배치, `비과세 급여등` 칸), `2026년 10월`(33칸 배치, 한 사람이 두 행 병합 이름), `2026년 11월`, `갑근세`(2행), `2026년 급여 착오분`(`4월`/`4월(수정)`), `(참조) 근로자개인정보`. 테스트:
  - `columns are mapped by header name across layouts` — 1월 줄의 `nonTaxable`과 10월 줄의 `items.education` 값이 원본 칸 값과 같다.
  - `merged names combine rows and totals rows are skipped` — 10월 `lines.length===2`, 병합 근로자의 `gross`는 두 행 합.
  - `imported amounts equal source cells to the won` — 각 줄의 `gross`, `deductionTotal`, `net`이 픽스처 값과 같다.
  - `tax table and corrections are read` — `taxTable.length===2`, `corrections[0].paid===29750`.
  - `preview writes nothing; apply imports up to October and skips confirmed months` — 미리보기 후 `payroll_months` 0행; 2026-03을 먼저 confirmed로 만들어 두고 apply → 3월 `skipped`, 1·10월 `imported`, 11월은 가져오지 않음; 다시 apply → 모두 skipped.
- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/payroll-history-import.test.mjs` → FAIL
- [ ] **Step 3: `parsePayrollLedgerWorkbook`와 store 메서드·라우트 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `git commit -m "ADD 지난 급여 가져오기: 급여대장 모음 엑셀을 송금 금액 그대로, 착오분·간이세액표 포함"`

---

### Task 4: 화면용 급여 라이브러리 (행 준비·계약 값 찾기·옛 자료 옮기기)

**Files:**
- Modify: `src/lib/payroll.ts` (전면 재작성), `src/lib/payroll-work.ts` (재사용 함수만 남김: `coversWorkPeriod`, `contractWorkTypes`, `sameWorkType`, `payrollBirth`, `careGroup`; `readPayrollWizard`·`reviewWorkRows` 등 삭제)
- Delete: `src/lib/payroll-review.ts`
- Test: `tests/payroll-lib.test.mjs`

**Interfaces:**
- Consumes: Task 1 타입(`HourRow`, `RowTerms`, `WorkerProfile`, `PayrollSettings`, `LedgerLine`), Task 2 API 형태.
- Produces:
  - `workerKeyOf(name: string, birth: string): string` — `JSON.stringify([NFC·공백 제거 이름, payrollBirth(birth)])`(기존 `payroll-review.ts`의 키와 같은 값이어야 옛 검토 자료와 이어짐).
  - `resolveTerms(row: Pick<HourRow,'contractId'|'recipientId'|'care'|'fixed'>, contract: EmploymentContract|undefined, month: string): RowTerms | null` — 근로조건(`workConditions.conditions`)에서 수급자·요양구분·기간이 맞는 조건 하나 → 그 `termId`의 `contractTerms` 항목(`wageAmount`, `nonTaxableMealAllowance`, `otherNonTaxablePay`), 조건의 `vehicleSupportPerVisit`, 계약 `taxableExtraPay`, `workConditions.monthlyTravelAllowance`. 조건 없는 옛 계약은 `wageType/wageAmount`·계약 비과세 값. 둘 이상이거나 없으면 `null`.
  - `buildMonthRows(month, roster: ServiceRosterRow[], contracts, recipients, existing: HourRow[]): HourRow[]` — 서비스 대상 매칭(현행 `PayrollWork`의 candidates 로직) + 그달 유효한 월급제 계약 한 행씩; `existing`에 같은 `workerKey+recipientId+care`가 있으면 입력값 유지하고 `terms`만 새로 찾음.
  - `migrateLegacyRows(legacy: {workRows?: unknown[]}|null, month, contracts, recipients): HourRow[]` — `minutes/60`, `holiday/60`을 0.5 단위 반올림, `inputs.visits/expected/fullAttendance/vehicle/longevity` 이전.
  - `previousHours(rows: HourRow[]): Map<string, number|null>` — 키 `workerKey|recipientId|care`.
  - API 함수: `loadPayrollMonth`, `savePayrollMonth`, `confirmPayrollMonth`, `reopenPayrollMonth`, `loadPayrollSettings`, `savePayrollSettings`, `loadPayrollProfiles`, `savePayrollProfile`, `importPayrollHistory` (`requestJson` 사용).
- [ ] **Step 1: 실패하는 테스트 작성** — `tests/payroll-lib.test.mjs` (가명 `EmploymentContract` 객체 직접 구성):
  - `resolveTerms picks the condition for recipient, care and period` — 같은 계약에 수급자 두 명(13,000/13,500) → 각각 맞는 wage; 기간 밖 → null; 같은 수급자 조건 두 개 겹침 → null.
  - `monthly contract terms include taxable extra and travel` — `fixed:true` → `{wage:2156880,taxableExtra:200000,travel:...}`.
  - `buildMonthRows keeps typed hours and refreshes terms` — existing 행 hours 54 유지, 계약 시급 바꾼 뒤 `terms.wage` 갱신.
  - `legacy minutes become half-hour steps` — `minutes:3270` → `hours:54.5`.
  - `worker key matches the old review key` — `workerKeyOf(' 홍 길동','19700101')===JSON.stringify(['홍길동','1970-01-01'])`.
- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/payroll-lib.test.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `git commit -m "CHANGE 급여 화면 라이브러리: 근무시간 행 준비, 계약 값 찾기, 옛 자료 옮기기"`

---

### Task 5: 급여 화면 1단계 — 근무시간 입력

**Files:**
- Modify: `src/Payroll.tsx` (전면 재작성: 귀속월·지급일·상태 머리, 단계 탭 3개, 저장/다시 조회/이동 확인, 데이터 로드), `src/Payroll.css`
- Create: `src/PayrollHours.tsx` (현 `src/PayrollWork.tsx`의 상세 창 `WorkDetails`·페이지 넘김을 옮겨 재사용)
- Delete: `src/PayrollWork.tsx`, `src/PayrollReview.tsx`
- Test: `tests/payroll-ui.mjs` (copay-ui.mjs 구조: 임시 SQLite + 인증 모의 + Vite + Playwright; 실행은 기존 UI 테스트와 같은 `WORK_UI_PLAYWRIGHT_MODULE`)

**Interfaces:**
- Consumes: Task 4 `buildMonthRows`, `migrateLegacyRows`, `previousHours`, API 함수; Task 1 `workerLedger`(머리의 "확인 필요" 수 계산).
- Produces: `Payroll` 컴포넌트 props는 현행과 같음(`onDirty`, `onBusy`). 내부 상태 `rows`, `overrides`, `profiles`, `settings`를 하위 단계에 props로 넘긴다: `PayrollHours({month, rows, previous, locked, onChange})`.

동작: 작성 중인 달을 처음 열면(rows 비어 있고 legacy도 없으면) `buildMonthRows` 자동 실행, legacy가 있으면 `migrateLegacyRows`. 작성 중 달은 열 때마다 `terms` 갱신(입력값 유지). 표: 요양보호사 / 수급자 / 구분 / 근무시간(시간, step 0.5) / 지난달 / 더보기 ▸. 정렬 토글(요양보호사순 기본 ↔ 수급자순). 엔터 → 다음 행 근무시간 칸. 지난달과 25% 이상 차이 나면 행 표시, 머리에 "지난달과 차이 큰 행 N". 더보기: 휴일·근로자의날 시간, 만근 여부, (만근=아니요일 때) 기준·실제 횟수, 차량 횟수, 장기근속 연차비율, 보수교육 금액. "확인 필요만" 필터(issue 있는 행). 확정·가져옴 달은 읽기 전용. 머리의 지급일 표시 = 귀속월 다음 달 25일.

- [ ] **Step 1: 실패하는 UI 테스트 작성** — `tests/payroll-ui.mjs` 시나리오 1: 근로계약 2건(방문 1·월급 1)·서비스 대상 매칭이 있는 2026-11 열기 → 행 2개 자동 준비, 첫 근무시간 칸에 `54` 입력 후 Enter → 포커스가 다음 행 칸; 저장 → 새로 고침 후 54 유지; 지난달(2026-10 행 hours 40) 대비 표시 "지난달과 차이 큰 행 1".
- [ ] **Step 2: 실행해 실패 확인** — `node tests/payroll-ui.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `node tests/payroll-ui.mjs` → PASS, `npm run typecheck` → 오류 없음
- [ ] **Step 5: 커밋** — `git commit -m "CHANGE 급여 1단계: 근무시간 행 자동 준비, 시간만 입력, 지난달 비교"`

---

### Task 6: 급여 화면 2단계 — 급여대장, 근로자 급여 정보, 연도 설정, 확정

**Files:**
- Create: `src/PayrollLedger.tsx`, `src/PayrollWorkerProfile.tsx` (창), `src/PayrollSettings.tsx` (창), `src/lib/payroll-export.ts`
- Modify: `src/Payroll.tsx` (2단계 연결, 확정/해제 버튼)
- Test: `tests/payroll-ui.mjs` (시나리오 추가), `tests/payroll-lib.test.mjs` (내보내기)

**Interfaces:**
- Consumes: Task 1 `workerLedger`, `ledgerColumns`; Task 4 API·`workerKeyOf`.
- Produces: `exportLedgerWorkbook(month: string, lines: LedgerLine[]): Promise<Blob>` — 시트 `급여대장`, 1행 `ledgerColumns` 라벨, 사람당 한 줄 값만(수식 없음), 맨 아래 합계 줄. 파일명 `급여대장-YYYY-MM.xlsx`.

동작: 작성 중이면 브라우저에서 `workerLedger`로 즉시 계산, 확정·가져옴이면 `snapshot.lines` 표시. 사람당 한 줄, ▸로 행별 내역. 금액 칸 클릭 → 계산 근거(계약 시급·시간·요율·세액표 조회값)와 입력칸; 바꾸면 `overrides[workerKey][path]`, 칸에 "직접 입력" 표시와 원래 값, "계산값으로 되돌리기". 4대보험 칸의 입력에는 "다음 달에도 이 금액" 체크 → 프로필 `fixedDeductions`에 저장. 이름 클릭 → 근로자 급여 정보 창(공제가족 수, 국민연금·건강·고용 가입, 장기근속 대상, 수급자별 중증 회당 금액, 퇴직금 대상(자동/예/아니요), 고정 공제액, 직위; 계약의 `insuranceStatus` 참고 표시). 상단 "연도 설정" 창: 2026 값 편집, 간이세액표 행 수·범위 표시(비어 있으면 경고 "지난 급여 가져오기로 채우거나 직접 입력"), 산재 요율 0이면 경고. 확정: issue 0일 때만 활성, 서버 `confirm` 호출, 409/400 메시지 표시. 확정 해제: 사유 입력 창. "엑셀 내려받기".

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tests/payroll-lib.test.mjs`: `ledger export has center columns and values only` — `exportLedgerWorkbook` 결과를 exceljs로 다시 읽어 1행이 `ledgerColumns` 라벨, 수식 칸 0개, 합계 줄 `실지급액` = 줄 합.
  - `tests/payroll-ui.mjs` 시나리오 2: 1단계에서 이어서 2단계 → 방문 근로자 실지급 표시; 국민연금 칸을 121,790으로 고침 → "직접 입력" 표시, 저장·새로 고침 후 유지; 근로자 급여 정보에서 고용 가입 해제 → 고용보험 0; 계약 미연결 행이 있으면 확정 버튼 비활성, 연결 후 확정 → 상태 "확정", 1단계 입력칸 읽기 전용; 확정 해제는 사유 없이 불가.
- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/payroll-lib.test.mjs`, `node tests/payroll-ui.mjs` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 두 명령 PASS, `npm run typecheck`
- [ ] **Step 5: 커밋** — `git commit -m "ADD 급여 2단계: 센터 급여대장 표, 칸별 근거·직접 입력, 근로자 급여 정보, 연도 설정, 확정·해제"`

---

### Task 7: 급여 화면 3단계 — 명세서 이미지

**Files:**
- Create: `src/lib/payroll-slip.ts`, `src/PayrollSlips.tsx`
- Modify: `src/Payroll.tsx`, `server/payroll.mjs` (`payrollMonth` 응답에 `institution:{name}`)
- Test: `tests/payroll-lib.test.mjs` (명세서 데이터), `tests/payroll-ui.mjs` (내려받기)

**Interfaces:**
- Consumes: Task 1 `LedgerLine`, 설정 `slipNotes`; 기관 정보(`institutionInfo`와 같은 값 — `GET /api/work/payroll?month=` 응답에 `institution:{name}` 추가, Task 2 store에서 `institutionInfo(q)` 호출) ; 직인 `docs/prototypes/assets/copay-company-seal.png?url` (`src/CopayManagement.tsx`와 같은 import).
- Produces:
  - `slipData(month: string, line: LedgerLine, payDate: string, institution: string, notes: string): SlipData` — `{title:'YYYY년 M월 급여명세서', institution, worker:{name, position, recipients, hours}, pay:[label,amount][], deduct:[label,amount][], payTotal, deductTotal, net, notes, payDate}`. 지급 순서: 기본급, 주휴수당, 휴일수당, 연차수당, 장기근속장려금, 중증수급자 가산, 보수교육환급, 차량수당, 식대, 기타수당 (+ 근로자의 날 수당은 0이 아닐 때만 휴일수당 뒤). 공제: 소득세, 주민세, 국민연금, 건강보험, 장기요양, 고용보험, 본인부담금. 공제총액 = 공제 합 + 본인부담금.
  - `renderSlipPng(data: SlipData, seal: HTMLImageElement): Promise<Blob>` — Canvas 2D로 `example_payroll-receipt.png` 배치(머리 주황 띠, 근로자 정보 표, 지급·공제 2열, 실지급 띠, 안내문, 지급일·기관명·직인) 그리기, 가로 1240px.
  - `slipFileName(month, name) = 'YYYY-MM_성명_급여명세서.png'`.

동작: 확정·가져옴 달에서만 3단계 활성(작성 중이면 "확정 후 만들 수 있습니다"). 줄마다 [미리보기](창에 이미지) [이미지 내려받기], 상단 [전체 이미지 내려받기(zip)] — jszip으로 `급여명세서-YYYY-MM.zip`. 가져온 달도 같은 방식(가져온 줄 값 사용). 지급일 = 다음 달 25일.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `slip lists pay items in center order and hides zero labor-day` — 라벨 배열 비교; 근로자의날 0이면 없음, 20,640이면 휴일수당 다음.
  - `slip deduction total includes copay` — `deductTotal === deductionTotal + copay`, `net === line.net`.
  - `slip file name` — `slipFileName('2026-11','가명')==='2026-11_가명_급여명세서.png'`.
  - UI 시나리오 3: 확정한 달 3단계 → [이미지 내려받기] 다운로드 이벤트의 파일명·`image/png`; zip 다운로드 파일명.
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `node --test tests/payroll-lib.test.mjs`, `node tests/payroll-ui.mjs` PASS
- [ ] **Step 5: 커밋** — `git commit -m "ADD 급여 3단계: 사람별 명세서 이미지와 전체 zip 내려받기"`

---

### Task 8: 지난 급여 가져오기 화면, 안내·문서 정리

**Files:**
- Create: `src/PayrollHistoryImport.tsx`, `docs/payroll.md`
- Modify: `src/Payroll.tsx` (머리 "지난 급여 가져오기" 버튼 → 창), `src/lib/screen-guides.ts` (payroll 안내 문구를 3단계 흐름으로), `tests/screen-guides.test.mjs:27` (파일 목록을 `src/Payroll.tsx`, `src/PayrollHours.tsx`, `src/PayrollLedger.tsx`, `src/PayrollSlips.tsx`로), `tests/readable-size-ui.mjs:88-89` (새 화면에서 같은 단언 유지), `docs/학습기록.md` (검증 기록 연결)
- Test: `tests/payroll-ui.mjs` 시나리오 4

동작: xlsx 선택(10MB 이하) → 미리보기 표(월 / 인원 / 지급총액 / 실지급액 / 원본 합계 / 차이 / 상태: 가져올 예정·이미 확정이라 건너뜀·11월 이후라 제외) + 착오분 정정 N건 + 간이세액표 행 수 + 경고 → "확인했습니다" 체크 → 가져오기. 차이가 0이 아닌 달이 있으면 그 달 행을 강조하고 가져오기 전에 확인 체크 필수.

- [ ] **Step 1: 실패하는 UI 테스트 작성** — 시나리오 4: Task 3 픽스처를 업로드 → 미리보기에 1월·10월 "가져올 예정", 11월 "제외"; 체크 없이 가져오기 비활성; 가져온 뒤 귀속월 2026-10 열면 상태 "가져옴", 1단계 읽기 전용, 3단계 이미지 내려받기 가능.
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현 + `docs/payroll.md`** (사용 흐름 3단계, 확정·해제, 지난 급여 가져오기, 연도 설정 확인 항목: 요율·간이세액표·산재 요율, 저장 구조와 API, 검증 명령)
- [ ] **Step 4: 전체 검증** — `node --test tests/payroll-rules.test.mjs tests/payroll.test.mjs tests/payroll-history-import.test.mjs tests/payroll-lib.test.mjs tests/screen-guides.test.mjs tests/schema-version.test.mjs`, `node tests/payroll-ui.mjs`, `node tests/readable-size-ui.mjs`, `npm run build` → 모두 PASS
- [ ] **Step 5: 커밋** — `git commit -m "ADD 지난 급여 가져오기 화면, 급여 화면 안내와 기능 문서"`
