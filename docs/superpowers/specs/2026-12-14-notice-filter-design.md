# 고시 확인 — 미리 걸러내기 · 한 번에 정리 · 정리됨에서 되돌리기 — 설계

## 목적
고시 확인(코드 이름 `inbox`)에 쌓이는 필요 없는 항목(광고 메일, 관계없는 공단 글)을 (1) 규칙으로 미리 걸러내고 (2) 메일함처럼 체크해서 한 번에 정리하며, (3) 걸러진 것 중 필요한 것을 쉽게 꺼낼 수 있게 한다.

## 목표 / 비목표
- 목표: 자동 제외 규칙, 목록 체크·일괄 정리, `정리됨` 탭(정리 이유 표시, 하나·여럿 되돌리기), 규칙 관리, 요약 메일에 자동 정리 건수 한 줄.
- 비목표: 항목을 DB에서 완전히 지우기(중복 판정 기록이 사라져 다시 들어올 수 있고, 되돌릴 수 없으므로), 네이버 메일함의 원본 변경(기능은 계속 읽기 전용), 기존에 쌓인 항목에 규칙을 소급 적용하기, 오래된 정리 항목 자동 비우기.
- 실패로 볼 것: 규칙에 걸린 항목이 정리됨에서도 보이지 않는 것, 지운 기본 규칙이 서버 재시작 뒤 되살아나는 것, 포스트잇이 이어진(`scheduled`) 항목이 정리되어 마감이 추적에서 빠지는 것.

## 상태와 데이터
- `inbox_items.status`에 `dismissed`(정리됨)를 더한다. 허용 값: `unreviewed`, `no_deadline`, `scheduled`, `dismissed`.
- `inbox_items`에 열 추가: `dismissed_reason TEXT`(`rule` | `manual` | NULL), `dismissed_rule TEXT`(정리 당시 규칙 설명 글, 예: `제목에 "(광고)"`; 규칙을 지워도 이유가 남도록 글로 저장), `dismissed_rule_id TEXT`(규칙 ID, 규칙 지우기 버튼용). 직접 정리는 기존 `reviewed_by`·`reviewed_at`에 누가·언제를 남긴다. 규칙 정리는 `reviewed_by` NULL, `reviewed_at` = 저장 시각.
- 새 표 `inbox_filters(id TEXT PK, field TEXT CHECK(field IN ('subject','sender')), pattern TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT)`, 살아 있는 규칙 사이에서 `(field, pattern)` 중복 금지(서버 검사). 지우기는 `deleted_at`을 채우는 소프트 삭제.
- 기본 규칙: `id='filter-ad'`, `field='subject'`, `pattern='(광고)'`를 스키마 적용 때 `INSERT … ON CONFLICT(id) DO NOTHING`으로 넣는다. 지운 기본 규칙은 행이 남아 있으므로 되살아나지 않는다.
- 스키마: SQLite `server/inbox-schema.sql`과 Postgres `server/postgres/schema.sql`에 같은 구조. 이미 만들어진 표는
  - Postgres: `ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS …`, `DROP CONSTRAINT IF EXISTS inbox_items_status_check` 후 새 CHECK 추가. 새 표는 기존처럼 RLS + `REVOKE ALL … FROM anon, authenticated`.
  - SQLite: 시작 시(`server/work-task-stores.mjs`의 inbox 스키마 적용 직후) `sqlite_master`의 `inbox_items` 정의에 `'dismissed'`가 없으면 표를 다시 만들어 옮긴다(외래키 끄고 한 트랜잭션: 새 표 생성 → 행 복사 → 옛 표 삭제 → 이름 바꾸기 → 색인 재생성 → 외래키 다시 켜고 `foreign_key_check`). 열 추가는 기존 `PRAGMA table_info` 방식.

## 규칙 맞추기
- `subject` 규칙: 제목(공백을 하나로 줄이고 앞뒤 공백 제거, 대소문자 무시)에 패턴이 들어 있으면. 메일·공단 글 모두에 적용.
- `sender` 규칙: 메일에만. 기존 발신처 규칙과 같은 맞추기(`senderMatches`: 주소 그대로, 또는 `@도메인`과 그 하위 도메인).
- 적용 시점: 수집해서 저장할 때(`saveCollected`)만. 맞으면 `status='dismissed'`, `dismissed_reason='rule'`, `dismissed_rule`·`dismissed_rule_id` 채움. 처음 맞은 규칙 하나만 기록.
- 패턴 검증: 1~100자, 앞뒤 공백 제거, 빈 값 금지. `sender`는 기존 발신처 패턴과 같은 형식 검사.

## API (`/api/work/inbox`, 기존 인증 흐름 안)
- `GET /api/work/inbox?status=dismissed` — 정리됨 목록. 행에 `dismissedReason`, `dismissedRule`, `dismissedRuleId`, `reviewedBy`(이름), `reviewedAt`. `status=all`은 **정리됨을 뺀** 전체.
- `POST /api/work/inbox/dismiss` — `{ items: [{ id, version }], rule?: { field, pattern } }`. 1~200건. `unreviewed`·`no_deadline`만 정리 가능, `scheduled`·`dismissed`가 섞이면 409(전부 취소). 버전이 다르면 409(전부 취소). `rule`이 있으면 같은 트랜잭션에서 규칙 추가(이미 같은 살아 있는 규칙이면 그대로 둠). 응답: `{ dismissed: n, rule?: filter }`.
- `POST /api/work/inbox/restore` — `{ items: [{ id, version }] }`. 1~200건. `dismissed`만, 아니면 409(전부 취소). `status='unreviewed'`, 정리 열 비움, 버전 +1.
- `GET /api/work/inbox/filters`(살아 있는 규칙), `POST /api/work/inbox/filters` `{ field, pattern }`, `DELETE /api/work/inbox/filters/:id`(소프트 삭제, 이미 지웠으면 그대로 200).
- 상세(`GET /api/work/inbox/:id`)에 정리 정보 포함. `dismissed` 항목에 `review` 결정은 409(`먼저 미확인으로 되돌려 주세요.`).
- `summary`의 `unreviewed`는 그대로(정리됨은 원래 미확인이 아니므로 빠짐). `summary`에 `dismissed`(정리됨 전체 건수) 추가.

## 화면 (`src/Inbox.tsx`)
- 탭: `미확인 N` / `마감 있음` / `마감 없음` / `전체` / `정리됨`. `전체`는 정리됨 제외.
- 목록 줄마다 체크칸(라벨 `{제목} 선택`). 목록 위에 `현재 목록 모두 선택` 체크칸. 하나 이상 고르면 목록 위 막대: `선택 N건` + 정리됨 탭이 아니면 `선택한 N건 정리`, 정리됨 탭이면 `선택한 N건 되돌리기`, `선택 풀기`. 정리할 수 없는 상태(`마감 있음`)의 줄은 체크칸을 막고 title로 이유(`포스트잇이 이어진 연락은 정리할 수 없습니다.`).
- `선택한 N건 정리`는 확인 대화상자(`ConfirmDialog`): `N건을 정리합니다. 정리됨 탭에서 언제든 되돌릴 수 있습니다.` + 선택 칸 `앞으로도 자동 정리` → 켜면 `제목에 들어간 말` / `보낸 주소·@도메인` 고르기와 패턴 입력(한 건만 골랐으면 메일은 보낸 주소의 `@도메인`, 제목이 `(광고)`로 시작하면 `(광고)`를 미리 채움).
- 정리됨 줄: 상태 자리에 이유 딱지 — `자동 · 제목 "(광고)"` / `자동 · 보낸 주소 "@x.kr"` / `직접 정리 · 12/14 박준규`. 상세에는 같은 이유 + `미확인으로 되돌리기`, 자동이고 그 규칙이 아직 살아 있으면 `이 규칙 지우기`(확인 대화상자, 지운 뒤에도 이미 정리된 항목은 그대로라고 안내).
- `자동 정리 규칙` 접기 영역(발신처 관리 옆, 같은 모양): 규칙 목록(`제목에 "(광고)"` 형식) + 각 `삭제`(확인 대화상자), 추가 폼(종류 고르기 + 패턴 + `추가`). 안내: `규칙에 맞는 새 연락은 미확인 대신 정리됨으로 들어갑니다. 이미 들어온 연락에는 적용하지 않습니다.`
- 제목 옆 물음표 안내에 한 줄: `자동 정리 규칙에 맞는 연락은 지우지 않고 정리됨 탭으로 보냅니다.`
- 색·글자 크기는 `:root` 변수만, `tests/design-tokens.test.mjs` 기준치를 늘리지 않는다. 상태는 색 + 글자.
- 화면 안내(`src/lib/screen-guides.ts` `inbox`)는 2~4문장, `다.`로 끝, `[이름]`은 화면의 버튼·탭 이름과 일치(`tests/screen-guides.test.mjs`), 휴대폰 폭 안내 상자 240px 이하(`tests/screen-guide-ui.mjs`).

## 요약 메일 (`server/inbox-digest.mjs`)
- 지난 24시간 안에 규칙으로 정리되어 저장된 건수가 있으면, 요약 메일이 보내질 때 맨 아래에 한 줄: `어제 자동 정리 {n}건 — 고시 확인 화면의 정리됨 탭에서 볼 수 있습니다.` 이 줄만으로는 메일을 보내지 않는다(기존 "알릴 것이 없으면 보내지 않음" 유지). 제목 형식은 바꾸지 않는다.

## 검증
- 단위: 규칙 맞추기(제목 공백·대소문자, sender 도메인/하위 도메인, 공단 글에는 sender 규칙 미적용), 저장 시 규칙 적용과 이유 기록, 기본 규칙 시드·소프트 삭제 후 재적용 시 되살아나지 않음, 정리·되돌리기의 버전·상태 검사와 전부 취소, scheduled 정리 거부, dismissed에 review 거부, `status=all`에서 정리됨 제외, summary `dismissed`, 요약 메일 한 줄과 "그 줄만으로는 안 보냄".
- SQLite 옛 표(`'dismissed'` 없는 CHECK, 행·첨부·연결 포스트잇 있음) → 시작 시 옮긴 뒤 행·첨부·연결이 그대로이고 `dismissed` 저장 가능.
- UI(`tests/inbox-ui.mjs`): 체크·모두 선택·일괄 정리(규칙 함께) → 요청 본문, 정리됨 탭 이유 딱지, 일괄 되돌리기, 상세의 되돌리기·규칙 지우기, 규칙 관리 추가·삭제, 데스크톱·모바일, 콘솔 에러 없음. 기존 UI 스크립트(center-work, screen-guide, top/mobile navigation)도 통과.
- `npm run build`. 알려진 기존 실패 단위 테스트 1개("local reference workbook reads both sheets without shifted columns")는 무관.
