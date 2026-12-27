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

## Drive 원본 독립 백업 (티켓 19)

이 기능은 위의 DB 백업과 별도다. 백업 Mac의 프로젝트 루트에서 실행한다. 설치 전에는 자동 실행되지 않는다. 기본 연결은 기존 DB 백업과 같은 Supabase 세션 풀러(5432)다. SQLite를 사용하는 경우에만 `MISO_DRIVE_BACKUP_SQLITE`에 해당 DB 절대 경로를 설정한다. 소스 DB는 읽기 전용으로 열고 Drive 조회 전에 연결을 닫는다. Google 서비스 계정과 기존 Drive 승인 폴더 설정이 필요하다.

| 명령 | 동작 |
| --- | --- |
| `npm run drive:backup` | 연결 폴더 읽기, 새 내용 암호화, 이번 목록의 모든 파일 복호화 및 대조 |
| `npm run drive:verify` | 네트워크 없이 최근 성공본의 암호화 인증, 바이트 수와 SHA-256 검사 |
| `npm run drive:restore` | 최근 성공본을 새 로컬 폴더에 복원하고 디스크에서 다시 읽어 검증 |
| `npm run drive:verify -- <실행ID>` | 지정한 과거 사본 검사 |
| `npm run drive:restore -- <실행ID>` | 지정한 사본 복원. 실행 ID는 로그 또는 snapshots 안의 파일명에서 .miso를 뺀 값 |

- 수급자·잠재고객의 연결 폴더, 직원 기초정보 폴더(이름 자동 연결 포함), 공문 서식과 평가·고시 자료 폴더를 읽는다. 하위 폴더를 포함하여 각 화면의 Drive 리더가 지원하는 파일만 보관한다. 수급자 사진, 직원 사진·PDF 등 유형과 파일당 20MiB, 폴더 트리당 300개 제한이 적용된다. 개별 외부 링크, Google 문서 편집기 전용 파일, 공유 권한과 Drive 버전 이력은 포함하지 않는다.
- 전체 원본을 읽되 같은 내용은 한 번만 저장한다. 파일별로 AES-256-GCM을 적용하며 원래 파일명과 경로, 대상 ID, Drive ID, 바이트 수, 해시가 들어 있는 실행 목록도 암호화한다. 파일 누락과 읽기 실패가 있는 부분 사본은 별도 ID로 남기고 최근 성공본을 유지한다. 부분 사본 검증·복원은 남은 파일을 처리하고 종료 코드 1을 반환한다. 대상 파일이 전혀 없으면 실패한다. 이전 성공본에서 사라진 파일 수는 의도한 삭제인지 별도 확인한다.
- 암호화 저장소는 `~/Library/Application Support/MisoBackoffice/drive-backups/`다. 다른 장소에 사본을 보관할 때에는 **저장소 전체**를 복사한다. 여러 시점이 같은 objects 파일을 참조하므로 개별 폴더나 파일을 삭제하지 않는다. 자동 정리 기능은 없으며 여유 공간이 300MiB 이하이면 새 파일을 기록하지 않는다.
- 별도 키는 `~/.config/miso-backoffice/drive-backup.key`에 첫 실행 시 생성된다. 키는 별도 안전한 장소에 보존한다. 복원 Mac에서도 같은 위치와 소유자 전용 권한(폴더 700, 키 600)을 유지한다. 키가 없으면 보관된 파일을 복구할 수 없다.
- 복원 위치는 `~/Library/Application Support/MisoBackoffice/drive-restores/restore-*`이다. 번호가 붙은 원본 파일과 `index.json`의 대상·폴더·파일명 대응표를 확인한다. Drive나 운영 DB로 자동 재업로드하지 않는다. **복원 결과물은 평문**이므로 작업이 끝나면 기관 보관 절차에 따라 격리하거나 정리한다.
- 백업 결과는 기관 운영 → 통합 문서대장 → Drive 독립 백업과 복원 검증에서 확인한다. 앱 서버가 동일한 Mac과 사용자 계정에서 실행될 때만 해당 기록을 읽을 수 있다. 원격 서버에서 사용할 때는 백업 Mac의 로그를 확인한다.

최초 수동 백업과 검증 성공 후 자동화를 원하는 Mac에서 아래 명령으로 별도 LaunchAgent를 등록한다. 매일 시스템 시간 04시 실행되며 등록 직후에는 실행하지 않는다. 이 작업은 프로젝트의 현재 코드를 사용하므로 운영용으로 고정된 경로와 브랜치에서 설치한다. 로그인 상태 및 전원에 따라 실행이 누락될 수 있다.

```sh
python3 scripts/install-mac-drive-backup.py
launchctl print "gui/$(id -u)/kr.miso.backoffice.drive-backup"
tail -20 "$HOME/Library/Application Support/MisoBackoffice/drive-backup.log"
```
