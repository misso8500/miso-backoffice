# Supabase 서울 리전 이전 절차

## 왜
현재 DB는 뭄바이(ap-south-1)에 있고 한국에서 DB 왕복이 약 130ms다(2026-12 측정).
화면 하나가 쿼리 여러 개를 순서대로 보내면 이 지연이 그대로 곱해진다.
서울(ap-northeast-2)로 옮기면 왕복이 수 ms~20ms대로 줄어 체감 대기 시간이 가장 크게 줄어든다.
Vercel 함수 리전도 서울(icn1)로 맞춰야 효과가 난다.

Supabase는 기존 프로젝트의 리전을 바꿀 수 없으므로 **새 프로젝트를 만들어 데이터를 옮긴다.**

## 준비 (사용자 작업)
1. Supabase에서 새 프로젝트 생성 — Region: Northeast Asia (Seoul).
2. 새 프로젝트 Authentication → Google 제공자를 기존과 같은 Client ID/Secret으로 설정하고,
   Google Cloud 콘솔의 승인된 리디렉션 URI에 새 프로젝트 콜백 URL을 추가.
3. 작업 시간대를 정해 사용자에게 공지(이전 중에는 입력 중지).

## 이전
```sh
# 1) 기존 DB 덤프 (public 스키마 데이터)
pg_dump "$OLD_DATABASE_URL" --schema=public --no-owner --no-privileges -Fc -f miso.dump
# 2) 새 DB에 스키마 생성
DATABASE_URL="$NEW_DATABASE_URL" node server/postgres/init.mjs
# 3) 데이터 복원
pg_restore -d "$NEW_DATABASE_URL" --data-only --no-owner --disable-triggers miso.dump
```
- Auth 사용자 목록은 이전하지 않아도 된다. 로그인은 Google 계정 + 허용 목록(이메일) 기준이므로 첫 로그인 시 새로 생긴다.
- Storage를 쓰지 않으므로 파일 이전은 없다(문서 파일은 Google Drive).

## 전환
1. Vercel 환경변수 교체: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`.
   연결 문자열은 Supavisor **transaction 모드(포트 6543)** 를 사용.
2. `vercel.json`에 `"regions": ["icn1"]` 추가 후 재배포.
3. 확인: 로그인 → 수급자 목록 → RFID 저장 → 본인부담금 화면. 기존 프로젝트는 1~2주 일시정지 상태로 보관 후 삭제.

## 되돌리기
환경변수를 기존 값으로 되돌리고 재배포하면 된다. 전환 후 새 DB에 입력된 내용은 수동으로 옮겨야 하므로
전환 직후 확인을 마친 뒤 입력을 재개한다.
