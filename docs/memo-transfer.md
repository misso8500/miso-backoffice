# 포스트잇 이관

센터 업무 › 포스트잇 정리에서 열린 포스트잇을 다른 곳으로 옮긴다. 화면은 달과 상관없이 열린 포스트잇을 모두 불러온다. 담당자 기본값은 사용자마다 기억한다.

## 보낼 곳별로 생기는 것

| 보낼 곳 | 만들어지는 것 | 업무일지 한 줄 |
| --- | --- | --- |
| 할 일 | 할 일 한 건 | 없음 |
| 업무일지 | 계획과 실행 각 한 건 | 있음 |
| RFID 사유 | 고른 수급자의 해당 달 `records[날짜].note` 끝에 `[포스트잇] <제목>` 한 줄, 그리고 계획과 실행 각 한 건 | 있음 |

- 만들어진 행의 id는 이관 id(UUID)와 같다.
- RFID 사유로 보낼 때 그 달 행이 없으면 새로 만든다.

## 되돌리기

되돌리기 단추는 "포스트잇 정리 › 방금 옮긴 것"에 있다. 되돌리면 포스트잇은 다시 열린 상태가 된다.

| 보낸 곳 | 되돌릴 때 |
| --- | --- |
| 할 일 | 할 일을 취소 |
| 업무일지 | 계획을 취소하고 실행을 무효 처리. 이관이 만든 할 일이 있으면 그것도 취소 |
| RFID 사유 | 덧붙인 그 한 줄을 지우고, 계획을 취소하고 실행을 무효 처리한다. 이관이 만든 할 일이 있으면 그것도 취소 |

두 번 되돌려도 결과는 같다.

## 409 응답

| 메시지 | 언제 |
| --- | --- |
| 이미 처리되어 되돌릴 수 없습니다. | 할 일이 이미 완료됐거나 RFID 사유의 그 줄이 없어졌을 때 |
| 동료가 이미 옮긴 포스트잇입니다. | 다른 보낼 곳이 이 포스트잇을 갖고 있을 때, 같은 RFID 사유라도 수급자나 날짜가 다를 때, 예전 도장·변환 흐름으로 이미 닫혔을 때 |

같은 보낼 곳으로 다시 요청하면(RFID 사유는 수급자와 날짜까지 같을 때) 새로 만들지 않고 기존 이관을 돌려준다.

## 운영 DB(Postgres) 반영

`server/postgres/schema.sql`에 `work_memo_transfers` 표와 부분 유일 인덱스(`work_memo_transfers_live`)가 들어 있다. 포스트잇 한 건에 되돌리지 않은 이관은 하나만 있을 수 있다. 운영 DB에는 아래 명령으로 적용한다.

```
npm run supabase:init
```

배포 전에 한 번 실행해야 한다. 적용 전에는 이관 요청이 실패한다.

## 아직 안 되는 것

급여 적용 요청, 라운딩 준비물, 신규 문의, 직원 상담으로 보내기는 화면에 "준비 중"으로 표시되고 고를 수 없다.

## 디자인

새 CSS(`src/design/memo-sort.css`)는 `src/design/` 아래에 있어 `TOKEN_ONLY` 검사에 자동으로 들어간다.

## 미룬 과제 (R1 이후)

- Task 1: minor (deferred): dayOnlyDate tail simplify + 14/15-day boundary test; 4-digit YYYY-MM-DD not recognized.
- Task 2: minor (deferred → final): closed-memo list stampAssigneeId null for transferred memos (join via work_memo_transfers).
- Task 2: minor (deferred): retry with different assignee returns old transfer silently; RFID 409 copy on open RFID screens after a post-it line.
- Task 3: minor (deferred): journal undo silent if execution already edited (R2); recent-list test 5ms sleep; journal/rfid undo tests don't assert memo reopen; no Postgres undo test.
- Task 4: minor (deferred → final): decodeURIComponent on undo id can 500 on malformed %; route regression test only notEqual 405; mid-file import.
- Task 5: minor (deferred): PageHeading description sentence; `visible` alias; fade on children depends on PostitCard dimmed (check in T6).
- Task 5: minor (deferred → final): `me` read once at mount (pick doesn't carry within session); task-assignee pick overwrites remembered default.
- Task 6: minor (deferred → final): no-op waitForFunction + fixed sleeps in memo-sort-ui; GuideSlide 2–4 steps not asserted in screen-guide-ui.
- Postgres 경로 되돌리기 테스트 추가(잠금 순서 확인)
- 다른 담당자로 재요청 시 409로 바꾸기
- 같은 제목 RFID 줄 두 개일 때 되돌리기 대상 모호(lastIndexOf)
