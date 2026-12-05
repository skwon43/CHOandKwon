# WORLD-SOCIAL-03-A · 파트너 인수

발행 대상은 `codex/world-social-03`이다. 안정화 기준은 `47e37b818080908f6f9b0298a87dab271f7210c0`이다. 발행 비교의 원격 `main`은 `4f2917e64b7c50ee33754f72b0a0d86fe186b19d`이며, 상세 음악 프로필과 전체 채팅 IME 수정의 이력을 포함한다. 이 브랜치의 HUD 커밋 `1678c1f7ebb398d90cfe728eea3b09a07907c8e5`과 로컬 WORLD-UI-03 `883b077ba0ac8a933062caaae3b71c10fb66469b`는 `git range-diff`에서 같은 패치로 확인했다.

## 안정화와 발행 검사

접속 상태를 다시 받는 동안 간편 메뉴가 선택한 공개 프로필을 유지하도록 보완했다. 연결 상태가 회복된 다음에도 상대가 계속 목록에 없으면 메뉴를 닫는다. 인증 및 친구·신고 권한은 기존처럼 각 요청에서 서버가 검사한다.

최종 빌드의 Chrome `/venue`에서 한 번만 상대가 보이지 않는 접속 응답을 재현했다. 같은 간편 메뉴가 유지됐고, 이후 실제 친구 요청·수락, 상세 프로필에서 양방향 개인 메시지와 IME 전송, 신고 접수 및 차단을 한 시나리오로 확인했다. 차단 전 기록과 차단 후 상대의 새 공개 채팅은 차단한 계정의 기록에 표시되지 않았다. [연속 검증 원자료](ui/continuous-audit-final.json) · [브라우저 재현 스크립트](../../tests/world-social-ui.browser.mjs)

같은 빌드의 상세 음악 프로필 브라우저 회귀 6건이 통과했다. 공개 프로필 경계, 화면 전환과 터치, 전체 채팅에서 프로필 열기, WASD 이동과 공동 재생·개인 일시정지 및 재개를 확인했다. 공동 재생의 두 계정 간 차이는 한 번의 관측에서 244ms였다. [기존 기능 회귀 원자료](profile-audio-regression-03-a.json)

세 인증 계정의 HTTP 재검증에서 대화에 참여하지 않은 계정이 개인 메시지를 조회하는 요청과 신고 내역을 보는 권한 없는 요청이 거절됐다. 전체 Vitest는 38개 파일의 222건을 한 실행에서 통과했다. Webpack 프로덕션 빌드와 포함된 TypeScript 검사도 통과했다. [권한 경계 원자료](api-verification-03-a.json)

원격 `main` 이후의 발행 객체 전체를 파일 크기, 로컬 DB·환경 파일 경로 및 알려진 자격증명 패턴으로 검사했다. 증거 PNG는 합성 계정의 검증 화면이며, 이미 있는 초기 실패 원자료에 포함된 워크스테이션 경로는 최신 파일에서 가렸다. 이전 기준 커밋 이력은 보존했다. `.vercelignore`는 검증 문서·이미지와 로컬 DB를 배포 입력에서 제외한다.

## DB 마이그레이션

1. 반영 시점의 `main`과 별도 그래픽 브랜치를 다시 비교하고, 운영 DB의 승인된 복제본에서 `kc_migrations` 원장의 `name`, `checksum`, `applied_at`을 확인한다. `0017_world_chat_messages.sql`까지 원장과 저장소가 일치해야 한다. `0018` 또는 `0019`가 다른 내용으로 이미 등록되어 있으면 번호와 적용 순서를 먼저 조율한다.
2. 승인된 복제본을 백업하고 기존 DB 마이그레이션 명령으로 `0018_world_social.sql`, `0019_world_venue_reports.sql`을 순서대로 적용한다. `npm run db:migrate:supabase`의 연결 변수 우선순위는 `DATABASE_URL`, `POSTGRES_URL`, `SUPABASE_DATABASE_URL`이다. 연결 대상과 서버 역할, TLS 인증서를 작업 전에 확인한다. [기존 마이그레이션 명령](../../scripts/migrate-supabase-database.mjs)
3. 마이그레이션 원장에서 두 파일과 체크섬을 확인한다. 계정, 프로필, 음원, 공연 및 채팅의 기존 데이터와 제약이 보존됐는지 확인한 뒤, 복제 DB에서 앱을 시작해 친구·메시지·차단과 신고 권한을 검증한다. 앱을 이전 버전으로 되돌리는 경우에도 새 관계·신고 데이터의 복원 여부는 백업과 승인 절차에 따라 별도로 결정한다.

`0017` 기준을 복원한 격리 DB에서 기존 테이블 25개, 합성 행 26개, 기존 카탈로그 항목 594개와 원장 17건의 보존을 확인했다. 빈 DB 설치와 두 경로의 재실행도 통과했다. 기존 채팅 시퀀스의 숫자 변화는 마이그레이션 전 PGlite 스냅샷 복원에서 발생했고, 승격과 재실행 중에는 유지됐다. 실제 운영 PostgreSQL·Supabase의 접속 설정과 원장은 파트너가 승인된 복제본에서 확인한다. [DB 검증과 재현](DB_COMPATIBILITY_KO.md)

## 운영자 권한

신고 조회·검토·처리는 Better Auth 인증과 기존 `showcase_content_operators` 권한으로 제한한다. 권한 부여 대상의 내부 사용자 ID는 서버에서 확인하며, 배정과 회수는 파트너의 승인된 운영·감사 절차를 사용한다. 격리 복제본 검수에는 기존 오프라인 권한 CLI의 `--role content`를 사용할 수 있다. 공연 편성 역할은 별도다. [운영자 권한과 감사 절차](../service-03-d/SHOWCASE_CONTROLS.md) · [공연장 신고 구현](MODERATION_KO.md)

격리 프로덕션 브라우저에서 신고 접수, 검토 중, 처리 완료를 순서대로 표시했다. 운영자 UI의 두 상태 변경이 모두 성공했고, 저장된 감사 이벤트의 상태·행위자·역할·시간·메모가 조회와 일치했다. 신고 대상과 편성 운영자의 조회·처리 시도 16건은 모두 HTTP 403이었다. [운영 브라우저 원자료](moderation-browser-03-a.json)

## 파트너 배포 순서

1. GitHub 발행 브랜치와 최종 SHA를 대조하고, 최신 `main`과 PR 변경을 검토한다. `vercel.json`의 `git.deploymentEnabled["codex/world-social-03"]`가 `false`인지 확인한다. [Vercel Git 자동 배포 설정](https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled)
2. 승인된 DB 복제본과 스테이징에서 마이그레이션·권한·브라우저 검증을 완료한다. 운영 반영 승인 후 운영 백업과 마이그레이션을 먼저 마치고 앱이 새 테이블을 읽을 준비가 됐는지 확인한다.
3. `main` 병합으로 배포가 시작되는 프로젝트라면 Git 연동과 배포 시점을 먼저 확인한다. 파트너가 병합·배포를 진행하고 대상 도메인의 `/venue`와 `/showcases/manage`에서 인증, 기존 재생·이동, 소셜 차단과 운영 검토를 점검한다.

인수 시 설치된 의존성으로 `npm run build -- --webpack`과 `npm test -- --no-cache --configLoader runner --maxWorkers 2 --testTimeout 30000`을 실행할 수 있다. 브라우저 재현은 서로 다른 루프백 DB를 사용한다. [이전 구현과 로컬 실행](REPORT_KO.md)
