# 미소 백오피스 로컬 백업 운영

이 Mac의 사용자 LaunchAgent `kr.miso.backoffice.backup`이 매일 오전 3시(시스템 시간)에 실행된다. 로그아웃 또는 전원 종료 중에는 실행을 보장하지 않는다. 프로젝트 경로, .env.local, node_modules, Homebrew PostgreSQL 17이 필요하다. 실행 파일은 설치 시 별도로 복사한다. 백업 코드나 인증서, 프로젝트 경로를 변경하면 기존 작업이 끝난 뒤 `python3 scripts/install-mac-backup.py`로 재설치한다. 설치 직후에도 한 번 실행한다.

## 백업 범위

Supabase 세션 풀러 5432에 인증서 검증으로 연결한다. 읽기 전용 스냅샷에서 public 스키마와 데이터를 추출한다. 백업은 AES-256-GCM으로 암호화한다. 계정, 역할, 권한 부여, Supabase Auth 설정, Drive 원본, 로컬 SQLite, 비밀 설정은 별도 관리한다. DB 전체의 재해 복구를 보장하지 않는다.

- 파일은 `~/Library/Application Support/MisoBackoffice/backups/`에 있다. 파일명 시간은 UTC다.
- 키는 `~/.config/miso-backoffice/backup.key`에 있다. 분실하면 기존 사본을 복호화할 수 없다. 키와 백업을 함께 공유하지 않는다.
- 최근 검증된 30건과 최근 12개 월별 마지막 검증본을 유지한다. 검증 실패 파일은 자동 삭제하지 않는다.
- 여유 공간이 300 MiB 이하이면 새 백업 또는 복원 검사를 중단한다. 최소 1GB 이상 여유를 권장한다. 실패 시 로컬 알림을 시도한다. 로그와 최근 성공 일시도 확인한다.

## 점검

```sh
base="$HOME/Library/Application Support/MisoBackoffice"
tail -20 "$base/backup.log"
cat "$base/last-success"
launchctl print "gui/$(id -u)/kr.miso.backoffice.backup"
node server/postgres/audit.mjs
```

수동 백업과 최근 성공 파일의 복구 검사는 다음 명령으로 각각 실행한다.

```sh
node server/postgres/backup.mjs
node server/postgres/backup.mjs "$(cat "$HOME/Library/Application Support/MisoBackoffice/last-success")"
```

복구 검사는 외부 TCP 접속을 끈 전용 임시 클러스터를 생성하고 인증 태그와 테이블별 행 수를 검증한 후 클러스터를 제거한다. 강제 종료 시 남은 임시 클러스터와 로그에 민감정보가 있을 수 있으므로 확인한다. 운영 장애 시 입력을 중단하고 별도 복구 대상에서 스키마, 권한, 인증 설정, 주요 업무 데이터와 문서 연결을 검증한 뒤 전환한다. 현재 스크립트는 운영 DB에 덮어쓰는 기능을 제공하지 않는다.
