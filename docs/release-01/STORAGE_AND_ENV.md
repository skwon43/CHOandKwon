# RELEASE-01 Storage 및 환경 변수 인수

2026-12-06에 `.env.local` 대상 Supabase의 `tracks`와 `artwork`가 비공개이고 아래 크기·MIME 제한과 일치함을 읽기 전용 점검으로 확인했다. Vercel Preview·Production 환경 변수의 실제 대상 일치와 Storage 객체 권한의 브라우저 종단 검증은 아직 별도 확인 대상이다.

## 버킷과 요청 권한

| 버킷 | 저장과 제한 | 서비스 접근 |
| --- | --- | --- |
| `tracks` | 비공개, 50MiB, `audio/mpeg`·`audio/wav` | 인증된 소유자에게 업로드 의도와 객체별 서명 업로드 토큰을 발급한다. 완료 요청에서 서버가 파일을 검사한다. 공개 탐색은 메타데이터를 제공한다. 음원 URL은 소유자 미리 듣기 또는 서버가 현재 라이브로 판정한 공연에서만 발급한다. |
| `artwork` | 별도 비공개 버킷, 10MiB, `image/jpeg`·`image/png`·`image/webp` | 소유권과 권리를 확인한 뒤 서명 업로드로 원본을 받는다. 서버는 크롭·재인코딩된 WebP만 서비스 API로 반환한다. 아바타 512×512, 배너 1600×600, 곡 커버 1024×1024를 사용한다. |

소유자 및 현재 공연의 Supabase 오디오 응답은 서명 URL로 `307` 리디렉션하며, 앱 응답은 `private, no-store`다. 서버는 새 요청마다 권한 또는 현재 공연을 확인한다. 이전에 전달된 URL은 15분 만료 또는 객체 제거 전까지 접근할 수 있으므로 즉시 접근 차단이 필요한 운영 정책의 검토 대상이다. Storage 서명 값과 토큰을 로그에 기록하지 않는다. [음원 응답](../../src/tracks/audio-response.ts) · [Storage 다운로드 권한](https://supabase.com/docs/guides/storage/serving/downloads)

아트워크는 `incoming/` 원본을 검증해 `normalized/` WebP를 만들고 DB의 활성 참조를 교체한다. 공개 API는 공개 가능한 대상의 정규화본을 서버가 직접 읽어 `private, no-store`로 제공한다. 이미지 교체 또는 삭제 시 DB 트리거가 폐기 객체를 대기열에 등록한다. 일부 쓰기 요청이 정리를 실행하며 별도 주기 작업은 없다. 앱의 아트워크 업로드 의도는 15분, 서명 업로드 원본은 3시간 뒤 정리 가능하도록 예약한다. 앱 의도 만료와 Storage 서명 만료는 별개다. [아트워크 처리](../../src/media/http.ts) · [정리 작업](../../src/media/cleanup.ts) · [Supabase 서명 업로드](https://supabase.com/docs/guides/storage/uploads/faq)

운영 점검 시 적용 대상 버킷의 `public=false`, MIME·크기 제한 및 `storage.objects` 정책을 확인한다. 비로그인·다른 계정이 원본 다운로드, 목록 열람, 임의 경로 업로드나 삭제를 할 수 없는지 확인한다. 서버 키는 Storage의 RLS를 우회하므로 앱의 권한 확인과 키 접근 통제가 필수다. 공개 UI에서 오는 파일 식별자·소유자 정보만으로 요청을 승인하지 않는다. [Supabase Storage 접근 제어](https://supabase.com/docs/guides/storage/security/access-control)

## 준비 명령과 확인 항목

격리 환경에서 먼저 실행한다. 승인된 운영 변경에서는 대상 프로젝트와 기존 버킷 정책·설정을 확인하고 실행한다. 음원 명령은 같은 이름의 기존 버킷 설정을 업데이트할 수 있다. 아트워크 명령은 기존 버킷이 요구 규격과 다르면 실패하며, 기존 버킷을 변경하려면 설정 차이를 별도로 검토한다.

```sh
npm run storage:setup:supabase
npm run storage:setup:media
```

명령 완료 후 등록과 소유자 미리 듣기의 `Range` 재생을 확인한다. 이어 공개 편집 제한, 쇼케이스 전후 접근, 비공개 공간의 버킷 직접 접근 거부, 이미지 업로드·교체·삭제와 정리 대기열을 확인한다. Supabase DB와 객체는 별도로 백업한다. 복원 시 `tracks.storage_key`와 `media_assets.storage_key`가 실제 객체와 대응하는지 대조하고, 정규화본·원본을 임의의 공개 버킷에 복사하지 않는다. [DB·객체 복원](DATABASE_MIGRATION.md) · [Supabase 비공개 버킷](https://supabase.com/docs/guides/storage/buckets/fundamentals)

## 환경 변수

| 이름 | 목적과 범위 |
| --- | --- |
| `DATABASE_URL` | 서버 전용 PostgreSQL 주소. Vercel 런타임은 Transaction Pooler를 사용하고, 배포 담당자 마이그레이션 환경은 Direct 또는 IPv4 Session Pooler를 사용한다. `POSTGRES_URL`, `SUPABASE_DATABASE_URL`은 대체 변수다. |
| `SUPABASE_DB_CA_CERT_BASE64` | 대상 DB의 PEM CA 인증서를 Base64로 지정한다. TLS 인증서 검증에 사용한다. |
| `KC_DB_POOL_MAX` | 선택적 프로세스별 DB 풀 상한. 기본 Vercel 1, 기타 환경 5다. |
| `BETTER_AUTH_SECRET` | `VERCEL`이 노출된 빌드와 런타임에 필요한 서버 전용 인증 비밀값. 각 환경에 독립적으로 생성한다. |
| `BETTER_AUTH_URL` | Production의 실제 HTTPS 서비스 기본 URL. 로컬은 실제 루프백 주소와 포트를 사용한다. |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Vercel 시스템 변수. Preview일 때 `VERCEL_URL`이 인증 기본 주소에 우선한다. Production은 명시한 `BETTER_AUTH_URL`을 우선한다. |
| `SUPABASE_URL` | 해당 환경의 Supabase URL. 클라이언트 기능에도 사용될 수 있는 값이다. |
| `SUPABASE_PUBLISHABLE_KEY` | 서명된 직접 업로드와 Realtime용 공개 키. `SUPABASE_ANON_KEY`는 레거시 대체 변수다. |
| `SUPABASE_SECRET_KEY` | 비공개 Storage 작업의 서버 전용 키. `SUPABASE_SERVICE_ROLE_KEY`는 레거시 대체 변수다. 브라우저 번들에 포함하지 않는다. |
| `SUPABASE_TRACK_BUCKET`, `SUPABASE_MEDIA_BUCKET` | 각각 음원과 아트워크의 서로 다른 버킷 이름. 기본값 `tracks`, `artwork`. |
| `WEBRTC_STUN_URLS` | 선택적 STUN 주소 목록. 쉼표로 구분하며 TURN 릴레이는 현재 구현 범위 밖이다. |
| `KC_DATABASE_FILE`, `KC_TRACK_STORAGE_DIR`, `KC_MEDIA_STORAGE_DIR` | 로컬 PGlite·음원·이미지 저장 경로. Vercel 환경은 Supabase의 영속 DB와 Storage가 필요하다. |
| `KC_SESSION_EXPIRES_IN` | 선택적 세션 수명 초 단위. 기본 604800초이며 만료 회귀에는 격리 환경에서만 단축값을 사용한다. |

Preview와 Production의 DB, Supabase 프로젝트·Storage 및 인증 비밀값을 각 대상에 따로 등록한다. 버킷 이름을 동일하게 쓰더라도 연결된 Supabase 프로젝트가 달라야 격리된다. Preview에는 승인된 테스트 데이터만 사용하고, 기능 점검 전에 Production 연결 여부를 배포 권한자가 확인한다. 로컬 검증은 별도의 테스트 DB 및 파일 경로를 사용한다. 프로젝트 설정의 값이나 토큰을 스크린샷, PR 또는 저장소에 남기지 않는다. [Vercel 배포 환경](https://vercel.com/docs/deployments/environments) · [Vercel 시스템 변수](https://vercel.com/docs/environment-variables/system-environment-variables) · [인증 오리진 계산](../../src/auth/origins.ts)
