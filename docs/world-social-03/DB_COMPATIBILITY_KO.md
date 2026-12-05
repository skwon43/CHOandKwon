# WORLD-SOCIAL-03-A · DB 호환성

## 마이그레이션 이력

| 검토 대상 | Git SHA | 최신 마이그레이션 |
| --- | --- | --- |
| 원격 `main` | `4f2917e64b7c50ee33754f72b0a0d86fe186b19d` | `0017_world_chat_messages.sql` |
| 원격 `codex/world-social-02-b` | `90c7cf255fd34b2164193fd0e358023f55f673ac` | 0017 |
| 로컬 `codex/world-ui-03` | `883b077ba0ac8a933062caaae3b71c10fb66469b` | 0017 |
| 로컬 `codex/world-art-03` | `4a15f1741b2e26bff897effeeba88e9f4483266d` | 0017 |
| 로컬 `codex/world-polish-01` | `2e1448a406d7d1f25776419b1bbf69bb883ffe11` | 0017 |
| 검증한 `codex/world-social-03` 후보 | `47e37b818080908f6f9b0298a87dab271f7210c0` | `0019_world_venue_reports.sql` |

0017까지의 SQL 파일 17개는 각 브랜치에서 같은 Git blob이다. 후보에는 `0018_world_social.sql`과 `0019_world_venue_reports.sql`이 순서대로 있다. 라이브 `git ls-remote`에서 `main`과 상세 프로필 SHA를 확인했고, 그래픽·폴리시·HUD·소셜 브랜치는 로컬 SHA를 사용했다.

## 검증 결과

| 검증 항목 | 관측 결과 |
| --- | --- |
| 데이터가 있는 0017에서 승격 | 0018·0019만 적용됐고 원장은 17건에서 19건으로 증가 |
| 기존 데이터와 스키마 | 기존 테이블 25개, 합성 행 26개의 정규 직렬화 바이트가 일치. 기존 카탈로그 항목 594개의 해시와 기존 원장 17건의 이름·체크섬·적용 시각이 일치 |
| 새 빈 DB와 재실행 | 새 DB는 19개를 적용. 승격 DB와 새 DB 모두 재실행에서 추가 적용 0건 |
| 권한 | 신규 테이블 5개에서 RLS 활성화, 브라우저 역할 정책 0개. `anon`·`authenticated`의 테이블·시퀀스 권한이 철회됐고, 실제 두 역할의 직접 조회·`nextval` 8건이 모두 `42501`로 거부됨 |
| 신규 쓰기 | 스키마 소유 연결에서 친구 관계, 공연장 공개 설정, 개인 메시지, 신고와 상태 이벤트를 저장. 공개 설정 기본값은 false |

PGlite 스냅샷을 다시 열 때 기존 채팅 시퀀스의 `last_value`가 2에서 33으로 이동했다. 이 이동은 마이그레이션 실행 전에 관측됐으며, 0018·0019 적용과 재실행을 거친 뒤에도 복원 직후의 값 33이 유지됐다. 기존 채팅의 두 행과 ID는 복원 전후 및 마이그레이션 후에 모두 일치했다. 전체 PostgreSQL 데이터 파일의 물리 바이트 대신 행의 정규 직렬화와 기존 카탈로그를 비교했다.

## 재현 및 검증 범위

```powershell
node --check docs/world-social-03/check-db-compatibility.mjs
node docs/world-social-03/check-db-compatibility.mjs --write-evidence
```

검증 스크립트는 운영 마이그레이션과 같은 `applyPostgresMigrations`를 호출한다. `pg.Pool`은 전용 메모리 PGlite 어댑터에 연결한다. 최신 원격 `main`의 고정 Git SHA에서 0017까지 읽고, 합성 계정·세션·프로필·음원 메타데이터·공연 예약·운영자 권한·플레이어 상태·채팅을 넣는다. 메모리 gzip 스냅샷으로 복원한 DB에서 후보를 적용하고 전후를 비교한다. 새 빈 DB에도 전체 마이그레이션을 적용한다. [검증 스크립트](check-db-compatibility.mjs) · [합성 SQL 데이터](db-compatibility-fixture.sql) · [해시와 원자료](db-compatibility-evidence.json)

PGlite의 `SHOW server_version` 값은 19.0이었다. 별도 PostgreSQL 실행 파일은 발견되지 않았고 Docker의 로컬 엔진은 실행 중이 아니었다. 라이브 Supabase 스키마·원장은 조회하지 않았다.

## 운영 적용 전 확인

운영 PostgreSQL의 실제 적용 원장, 서버 DB 계정 권한, 백업 복원 및 동시 세션 환경은 별도 검증 범위다. 적용 직전 기존 마이그레이션 이름·체크섬과 신규 번호를 다시 대조하고, 운영과 동일한 설정의 격리 환경에서 0018·0019를 먼저 적용한다. 브라우저 역할에는 직접 접근 권한을 부여하지 않으며, 기존 서버 DB 연결 역할이 신규 테이블과 시퀀스를 사용할 수 있는지 확인한다.

0018·0019는 기존 행의 백필 없이 신규 테이블·인덱스·권한을 추가한다. 기존 사용자 테이블을 참조하는 외래 키 생성 시 실제 운영 잠금 대기는 측정하지 않았다. 서버의 신규 API가 두 테이블군을 함께 사용하므로 스키마 원장에 두 단계가 기록된 뒤 앱을 배포하는 순서가 필요하다.
