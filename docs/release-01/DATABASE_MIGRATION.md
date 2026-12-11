# RELEASE-01 데이터베이스 인수

대상은 Supabase PostgreSQL의 KC 스키마다. Better Auth 계정도 이 스키마에 저장된다. 2026-12-06에 `.env.local` 대상 DB에서 0001~0020의 체크섬 원장, 예상 테이블과 RLS, 브라우저 역할 권한을 확인했다. 이 결과는 Vercel Preview·Production이 같은 DB를 사용한다는 증거가 아니며, 백업 복원 실습은 아직 `NOT_RUN`이다.

## 적용 순서

| 순서 | 스키마 변경과 의존성 |
| --- | --- |
| 0001 | Better Auth 계정·세션·검증 테이블과 `profiles`, `artist_profiles` 생성 |
| 0002 | 0001의 계정을 참조하는 `tracks` 생성, 저장 키·포맷·권리·활성 상태 기록 |
| 0003 | 0002의 트랙 재생 길이를 `numeric(10,3)`으로 변경 |
| 0004 | 트랙 재생 길이를 `double precision`으로 변경 |
| 0005 | 인증·프로필·트랙 테이블에 RLS 활성화 |
| 0006 | 0001 계정에 종속되는 Supabase 직접 업로드 의도 `track_upload_intents`와 RLS |
| 0007 | `audio_sessions`와 데모 `demo-room` 기본 행, RLS |
| 0008 | 계정·트랙을 참조하는 `showcases`, `performances`, 기본 `community` 쇼케이스 및 RLS |
| 0009 | 0008의 아티스트 중복 제한을 `scheduled`·`live`에만 적용하고 트랙 외래 키를 `ON DELETE CASCADE`로 변경 |
| 0010 | 계정·프로필·트랙을 참조하는 `artist_follows`, `saved_tracks`, 복합 키·조회 인덱스·RLS·클라이언트 권한 회수 |
| 0011 | 트랙 소유자 인덱스, `media_assets`, `media_upload_intents`, `media_cleanup_jobs`, 교체·삭제 트리거, RLS 및 클라이언트 권한 회수 |
| 0012 | 공연 완료 이력 보존을 위한 트랙 참조와 스냅샷 계약 보강 |
| 0013 | 쇼케이스 회차·슬롯·운영자·감사 기록과 RLS |
| 0014 | 공연 예약과 상태 전환 제약, RLS 및 클라이언트 권한 회수 |
| 0015 | 쇼케이스 운영 제어·콘텐츠 운영자·감사 액션과 권한 경계 |
| 0016 | 공유 월드 Preview 룸 상태와 RLS |
| 0017 | 인증 월드 채팅 메시지, 요청 제한용 인덱스와 직접 권한 회수 |
| 0018 | 친구·차단·개인 대화·공개 위치 선호와 직접 권한 회수 |
| 0019 | 공연장 신고·상태 이벤트·증거 스냅샷과 직접 권한 회수 |
| 0020 | `kc_migrations` 원장 RLS와 `anon`·`authenticated` 직접 접근 차단 |

SERVICE-01은 기존 프로필과 트랙을 조회한다. UI-01·02와 PLAYER-01에는 신규 마이그레이션이 없다. 0010과 0011은 기존 계정·트랙을 채우거나 재작성하는 작업 없이 관계와 미디어 자료를 추가한다. 새 앱이 이 테이블을 조회하므로 스키마와 비공개 버킷을 먼저 준비한다. 0009부터 트랙을 실제로 삭제하면 연관 공연 행도 삭제된다. 0010의 저장 관계와 0011의 트랙 아트워크 참조도 외래 키에 따라 정리되며, 0011 트리거는 제거된 미디어 객체를 별도 정리 대기열에 넣는다. 기존 공연 이력을 보존하는 변경은 별도 계약이다. [Phase 05 이력 보존 계약](../stabilize-01/phase05-history-contract.md)

## 적용 전 읽기 전용 확인

승인된 운영 담당자가 Production 대시보드에서 프로젝트 참조와 연결 목적지를 확인하고, SQL Editor 또는 읽기 전용 PostgreSQL 세션에서 다음을 조회한다. 결과 공유는 마이그레이션 이름, 체크섬, 적용 시각과 집계로 제한한다.

```sql
SELECT to_regclass('public.kc_migrations') AS ledger;
-- 원장이 존재하는 경우 실행
SELECT name, checksum, applied_at
FROM public.kc_migrations
ORDER BY name;
```

`kc_migrations` 행을 대상 Git SHA의 `src/db/migrations/*.sql` 파일 이름과 비교한다. 기록된 SHA-256은 원본 바이트 또는 전체 파일의 LF/CRLF를 일관되게 바꾼 동일 SQL과 일치해야 한다. 누락된 번호 뒤에 후속 행이 있거나, 0008~0011의 테이블·제약이 이미 있는데 대응하는 원장 행이 없거나, 실제 SQL 체크섬이 다를 경우 적용을 보류하고 운영 이력으로 원인을 대조한다. SQL Editor에서 파일을 한 줄씩 적용하거나 원장 체크섬을 수정하면 검증 증거가 사라진다.

```sql
SELECT to_regclass('public.showcases') AS showcases,
       to_regclass('public.performances') AS performances,
       to_regclass('public.artist_follows') AS artist_follows,
       to_regclass('public.saved_tracks') AS saved_tracks,
       to_regclass('public.media_assets') AS media_assets,
       to_regclass('public.media_upload_intents') AS media_upload_intents,
       to_regclass('public.media_cleanup_jobs') AS media_cleanup_jobs;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = to_regclass('public.performances')
  AND conname = 'performances_track_id_fkey';

SELECT indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND indexname = 'performances_active_artist_unique';
```

0010~0020의 RLS와 `anon`·`authenticated` 직접 읽기·쓰기 금지를 현재 대상의 실제 권한으로 확인한다. `0020`은 러너가 먼저 만드는 `kc_migrations` 원장에도 같은 경계를 적용한다. 아래 읽기 전용 명령은 체크섬, 테이블, RLS, 직접 권한과 Storage 제한을 한 번에 검사한다.

```sh
npm run release:check:supabase
```

## 백업과 적용

1. 배포 대상 SHA, 현재 서비스 배포, 원장 상태, 백업 시각, 쓰기 중단 또는 변경 동결 구간을 기록한다. 운영 플랜에서 사용 가능한 일일 백업 또는 PITR 복구점을 확인한다. 별도 논리 백업이 필요하면 승인된 대상에서 Supabase CLI 또는 PostgreSQL 백업 도구로 스키마·데이터와 필요한 역할 및 정책을 보관한다. 보호된 저장소에 저장하고, 프리뷰나 공유 로그에는 넣지 않는다. [Supabase 백업](https://supabase.com/docs/guides/platform/backups) · [Supabase CLI 백업·복구](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
2. Storage 파일은 DB 백업에 포함되지 않는다. 같은 복구 구간에 비공개 `tracks`·`artwork` 객체와 버킷·권한 설정, 객체 키·크기·체크섬 또는 검증 가능한 인벤토리를 별도로 보관한다. 접근이 제한된 복원 환경에서 DB 원장, 사용자·트랙·공연·팔로우·저장·미디어의 집계와 파일 참조 정합성, 대표 원본·커버 재생을 확인한다. 일반 기능 테스트는 합성 데이터가 있는 격리 Preview를 사용한다. [Storage와 환경 설정](STORAGE_AND_ENV.md) · [Supabase 백업 범위](https://supabase.com/docs/guides/platform/backups)
3. 격리된 신규 DB와 승인된 복원 복사본에서 적용과 재실행을 먼저 확인한다. 파일별 실행은 `BEGIN` → SQL → 체크섬 원장 등록 → `COMMIT`이며 해당 파일 오류 시 `ROLLBACK`한다. 실행 전체에 걸친 트랜잭션은 없으므로 이전 파일의 성공분은 남는다. 재실행은 먼저 등록 파일의 체크섬을 확인하고 이후 미등록 파일을 적용한다. 작업자는 한 번에 한 실행만 시작한다. [적용 러너](../../scripts/migrate-supabase-database.mjs) · [트랜잭션 및 체크섬](../../scripts/migration-utils.mjs)
4. 운영 변경이 별도로 승인된 후 검증한 Git SHA에서 아래 명령을 실행한다. 운영 배포 프로세스와 구분된 운영 담당자 환경을 사용한다. 전용 마이그레이션 연결에는 TLS 검증이 적용된 Direct 연결을 우선 사용하며, IPv4 전용 환경에서는 Session Pooler를 확인한다. `DATABASE_URL`이 우선하고 `POSTGRES_URL`, `SUPABASE_DATABASE_URL`도 지원한다. 스크립트는 `.env.local`을 읽을 수 있으므로 대상이 다른 환경의 기존 파일이나 상속 변수가 없는 관리 환경에서 연결 대상을 확인한다. [Supabase 연결 모드와 TLS](https://supabase.com/docs/guides/database/connecting-to-postgres)

```sh
npm run db:migrate:supabase
```

적용 직후 번호 0001~0020, 0009의 부분 고유 인덱스 및 외래 키, 서버 전용 테이블의 RLS와 권한을 다시 확인한다. 운영 검증이 승인되면 기존 로그인, 트랙·공연, 채팅·친구·개인 대화·차단·신고와 업로드 객체 연결을 검증한다. `npm run build`는 이 마이그레이션 명령을 실행하지 않는다. 운영 DB에서 `npm run db:migrate`를 사용할 경우 로컬 PGlite용 스크립트가 실행된다.

## 장애 시 복구

1. 운영 쓰기를 중단하고 적용 SHA, 마지막 성공 파일, 처음 실패한 파일, 백업·객체 인벤토리를 확보한다. 오류 파일이 커밋되지 않았다면 스키마 및 원장을 대조해 원인을 수정하고, 검증된 동일 파일로 재실행한다. 이미 성공한 SQL을 수정하지 않는다.
2. 스키마와 이전 애플리케이션의 호환성이 확인되고 장애가 앱에 국한되면 승인된 절차로 마지막 정상 Vercel 배포를 복구한다. Vercel 롤백의 이전 환경 변수와 도메인 범위도 확인한다. DB와 Storage는 이 조치와 별도로 관리한다. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
3. DB나 Storage의 정합성이 깨졌다면 먼저 제한된 복구 대상으로 DB 백업 또는 PITR을 복원하고 같은 복구 시점의 객체를 대조한다. 복구점 이후 쓰기 손실과 이미 삭제된 객체의 범위를 평가하고 적용 책임자의 승인을 받은 뒤 운영 전환한다. 전환 뒤 인증, DB 권한, 비공개 버킷, 기존 곡·아트워크 연결을 다시 확인한다. [Supabase 복원 절차](https://supabase.com/docs/guides/platform/backups)
