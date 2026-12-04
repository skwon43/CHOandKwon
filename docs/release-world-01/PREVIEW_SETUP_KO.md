# RELEASE-WORLD-01 비공개 Preview 준비

이 문서는 개발자와 파트너 두 명이 별도의 테스트 계정으로 같은 공연장에 입장하기 위한 준비 기록이다. 이번 확인에서 GitHub Push, Vercel 배포, Supabase 외부 정책 적용은 실행하지 않았다.

## 확인한 설정과 미확인 항목

| 항목 | 상태 |
| --- | --- |
| GitHub `main` | 읽기 전용 원격 조회 당시 `f3f887aabcfd966138054d71513b14e4d8765d86`. 이 커밋의 Vercel 체크가 성공했다. [기존 배포 체크](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/6vrcdpXoPWSXvyTocqV2mKuziQS6) |
| GitHub `release-02` | 같은 조회에서 `b29c5afe718e8e849a5d20e578f8f9a630d79f8b`. |
| `world-multiplayer-preview` | 로컬 통합 브랜치. 원격 조사에서는 이 브랜치가 발견되지 않았다. 현재 저장소 설정은 이 브랜치와 `release-02`의 Git 자동 배포를 비활성화한다. [저장소 설정](../../vercel.json) · [Vercel Git 배포 규칙](https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled) |
| Vercel Git 연결과 Production Branch | 현재 로그인된 브라우저에서 `kc-first-stage` Git 설정이 `404 / Log In as a Different User`를 반환했다. 프로젝트 설정에는 연결 저장소, Root Directory, Production Branch와 Ignored Build Step이 포함된다. |
| Supabase GitHub 연동 | 원격 `main`의 커밋에 별도 `Supabase Preview` 체크가 있다. GitHub 통합의 `Automatic branching`과 `Supabase changes only` 적용 상태는 확인 대기다. [Supabase GitHub 통합](https://supabase.com/docs/guides/deployment/branching/github-integration#syncing-github-branches) |
| 접근 보호와 운영 격리 | Preview의 실제 접근 보호, 파트너 권한, 비운영 데이터베이스·Storage·Realtime 연결을 확인할 수 없었다. 아래 항목을 프로젝트 권한자가 확인하기 전까지 외부 공동 검수는 대기한다. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) |

## GitHub Push 전 확인

1. Vercel에서 Git 연결 저장소가 `skwon43/CHOandKwon`인지 확인한다. Root Directory가 Push 후보의 `vercel.json`을 읽는 위치인지, 해당 브랜치가 Production Branch로 지정되지 않았는지, 이 저장소에 연결된 다른 프로젝트나 별도 배포 연동도 첫 Push를 배포 트리거로 사용하지 않는지 확인한다. [Vercel Git 배포 규칙](https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled) · [Vercel 프로젝트 연결](https://vercel.com/docs/projects)
2. Supabase의 GitHub 통합에서 이 브랜치가 운영 프로젝트에 동기화되거나 별도 과금 브랜치를 자동 생성하지 않는지 확인한다. 현재 Push 후보에는 `supabase/` 또는 `.github/workflows/` 변경이 없다. [Supabase GitHub 통합](https://supabase.com/docs/guides/deployment/branching/github-integration#syncing-github-branches)
3. 위 확인이 끝나면 `git push -u origin world-multiplayer-preview`로 해당 브랜치만 올린다. Preview 배포는 별도 승인 후 수동으로 실행한다.

## Preview 배포 전 확인

1. Vercel에서 Preview에 Standard Protection과 Vercel Authentication이 적용되는지 확인한다. 배포 담당자는 프로젝트에서 수동 배포할 권한이 필요하다. 파트너에게는 보호된 Preview 배포에 대한 개인 접근 권한만 부여한다. Vercel 인증을 통과한 뒤 두 사람은 공연장에서 서로 다른 테스트 서비스 계정으로 로그인한다. [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) · [배포 접근 공유](https://vercel.com/docs/deployments/sharing-deployments)
2. 아래 DB, Storage, Realtime 격리와 두 계정 등록을 확인한다. 환경 변수는 `world-multiplayer-preview`에 한정한다. [Preview 환경 변수 범위](https://vercel.com/docs/environment-variables#preview-environment-variables)
3. 별도 배포 승인 후 Vercel의 Deployments에서 Push로 검증한 커밋 SHA를 선택해 수동으로 Preview를 만든다. 브랜치와 환경을 확인하고 생성된 보호 URL을 두 PC에서 공통으로 사용한다. [Git 커밋으로 수동 배포](https://vercel.com/docs/git#creating-a-deployment-from-a-git-reference)

### 예상 비용

2026-12-04 확인 기준 미국 달러 월 요금이며, 세금과 사용량 초과 비용은 별도다. 연결 프로젝트의 현재 요금제는 프로젝트 열람 권한이 필요하다.

| 구성 | 월 기본 예상 비용 | 적용 조건 |
| --- | ---: | --- |
| Vercel Hobby + Supabase Free | $0 | Hobby의 개인·비상업 용도 조건과 별도 Supabase Free 프로젝트 한도를 충족한다. |
| Vercel Pro + Supabase Free | $20 | Vercel 배포 담당자 한 명과 비공개 Preview에 이름으로 초대한 파트너 한 명을 기준으로 한다. |
| Vercel Pro + 별도 Supabase Pro 조직 | $45 | Vercel Pro $20, Supabase Pro $25 및 해당 조직의 Micro 프로젝트 한 개를 기준으로 한다. 기존 Supabase Pro 조직에 독립 Micro 프로젝트를 하나 더 둘 경우, 크레딧을 이미 쓰고 있다면 일반적으로 월 $10의 추가 컴퓨트 비용이 든다. |

Free 프로젝트는 비활성 상태에서 일시 정지될 수 있다. 테스트 직전에 DB와 Realtime 상태를 확인한다. 검수용 3D 초기 자산은 PC 한 대당 약 17.62 MB이며 JS와 스트리밍 음원 전송량은 별도다. 비용 결정을 위해 새 리소스를 생성하거나 요금제를 변경하지 않았다. [Vercel Hobby 조건](https://vercel.com/docs/limits/fair-use-guidelines#commercial-usage) · [Vercel Pro 요금](https://vercel.com/docs/plans/pro-plan#pro-plan-pricing) · [Supabase 요금](https://supabase.com/pricing) · [Supabase 컴퓨트 요금](https://supabase.com/docs/guides/platform/manage-your-usage/compute)

## 테스트 프로젝트, DB와 계정

1. 운영 Supabase와 다른 프로젝트를 지정한다. 테스트 프로젝트의 Dashboard와 Vercel 분기별 환경 범위를 각각 열어 DB 연결의 프로젝트 참조, Supabase API의 프로젝트 참조, Storage 프로젝트가 서로 일치하고 운영 프로젝트 참조와 다른지 확인한다. 검수 기록에는 대상과 일치 여부만 남긴다.
2. 승인받은 테스트 프로젝트에 기존 애플리케이션 마이그레이션과 [Preview 룸 마이그레이션](../../src/db/migrations/0016_world_preview_rooms.sql)을 적용한다. 적용 전 실행 환경의 연결을 따로 확인한다. 기존 명령 `npm run db:migrate:supabase`는 로컬 `.env.local`을 읽을 수 있으므로 운영 설정이 없는 격리된 환경에서만 사용한다. [DB 준비 문서](../release-01/DATABASE_MIGRATION.md)
3. 같은 테스트 프로젝트에 트랙과 이미지용 비공개 Storage 버킷을 준비한다. 기존 저장소가 사용하는 기본 이름은 `tracks`와 `artwork`다. 이미 선택한 이름이 있으면 Preview 환경에 맞춰 등록한다. 운영 DB 복제본과 운영 Storage 파일 대신 승인된 테스트 계정, 테스트 쇼케이스, 사용권이 확인된 테스트 음원을 사용한다. [Storage·환경 변수](../release-01/STORAGE_AND_ENV.md)
4. 개발자와 파트너가 Preview 서비스 계정을 각자 생성하거나 운영자가 준비한 테스트 계정을 받는다. 서버 세션에 연결된 `profiles.public_id` UUID 두 개를 확인해 허용 목록에 넣는다. 인증 공급자의 비밀 키, 세션 토큰이나 파일 내용을 공유하지 않는다. [계정 확인 코드](../../src/venue/world-server.ts)

### Preview 환경 변수

Vercel에서 아래 설정을 Preview의 `world-multiplayer-preview` 브랜치 범위로 지정한다. 프로젝트에서 시스템 환경 변수 접근이 활성화돼 있고, 해당 배포의 `VERCEL_ENV`와 `VERCEL_GIT_COMMIT_REF`가 Vercel에서 제공되는지 확인한다. [환경 판정 코드](../../src/venue/world-environment.ts) · [Vercel 시스템 환경 변수](https://vercel.com/docs/environment-variables/system-environment-variables)

| 이름 | 확인할 값 |
| --- | --- |
| `WORLD_PREVIEW_ENABLED` | 격리 확인과 승인 뒤 Preview에서만 `1`. |
| `WORLD_PREVIEW_SUPABASE_REF`, `WORLD_PRODUCTION_SUPABASE_REF` | 각각 테스트·운영 Supabase 프로젝트 참조. 두 값은 달라야 한다. |
| `DATABASE_URL` | 테스트 프로젝트의 Postgres 또는 Supabase 풀러 연결. `POSTGRES_URL`, `SUPABASE_DATABASE_URL`을 함께 사용하는 경우 이 값들도 같은 테스트 프로젝트를 가리킨다. |
| `SUPABASE_DB_CA_CERT_BASE64` | 별도 CA 구성이 필요할 경우 테스트 연결에 해당하는 PEM 인증서를 Base64로 등록한다. 앱은 DB TLS 인증서 검증을 적용한다. |
| `SUPABASE_URL` | `https://<preview-project-ref>.supabase.co`. |
| `SUPABASE_PUBLISHABLE_KEY` | 테스트 프로젝트의 브라우저용 키. 기존 프로젝트에서는 `SUPABASE_ANON_KEY` 대체 경로를 지원한다. |
| `SUPABASE_SECRET_KEY` | 테스트 프로젝트의 서버용 키. 기존 프로젝트에서는 `SUPABASE_SERVICE_ROLE_KEY` 대체 경로를 지원한다. |
| `SUPABASE_TRACK_BUCKET`, `SUPABASE_MEDIA_BUCKET` | 테스트 프로젝트의 비공개 트랙·이미지 버킷. |
| `BETTER_AUTH_SECRET` | 운영과 다른 Preview 전용 서버 비밀값. Vercel Preview의 인증 기본 주소는 배포의 `VERCEL_URL`을 우선한다. [인증 주소 계산](../../src/auth/origins.ts) |
| `WORLD_PREVIEW_PARTICIPANTS` | 허용된 테스트 계정의 프로필 공개 UUID 두 개를 쉼표로 구분. |
| `WORLD_PREVIEW_REALTIME_JWT_SECRET` | 아래 호환성 조건을 만족하는 테스트 프로젝트 전용 서명 비밀값. 서버에서만 사용. |
| `WORLD_EASTER_ENABLED`, `WORLD_EASTER_DEVELOPER_ID`, `WORLD_EASTER_PARTNER_ID` | 특수 상호작용도 검수하도록 승인받았을 때만 `true`와 지정된 두 프로필 UUID를 등록한다. 파트너의 세션 내 동의도 필요하다. |

로컬 검수는 별도의 로컬 DB·Storage를 사용한다. `WORLD_LOCAL_PREVIEW=1`은 루프백 검수용이다. 외부 DB 또는 Supabase API가 설정된 로컬 실행은 앱에서 차단한다. 특수 상호작용 로컬 검수에는 추가로 `WORLD_EASTER_ALLOW_LOCAL=true`가 필요하다. 로컬 플래그는 Vercel Preview 설정에 포함하지 않는다.

## 비공개 Realtime과 JWT 호환성

1. 승인된 테스트 프로젝트의 Realtime 설정에서 **Allow public access**를 끈다. `realtime.messages`의 관리형 RLS가 켜져 있는지 읽기 전용으로 확인한다. 프로젝트 승인 후에만 [수신 전용 정책](preview-realtime-policies.sql)을 적용한다. 앱 마이그레이션은 이 정책 파일을 자동 실행하지 않는다. [Supabase Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization)
2. 실제 코드에서 서명 형식은 `HS256`이며 JWT 헤더에 `kid`를 붙이지 않는다. 테스트 프로젝트 Realtime이 바로 이 형식을 검증한다는 점을 확인한다. 이미 허용된 테스트 프로젝트의 Legacy 서명 비밀값을 검토할 수 있다. 가져온 대칭 키는 해당 프로젝트가 유효한 검증 키로 취급하고 실제 `kid` 없는 토큰 구독 시험을 통과한 경우에만 사용한다. 비대칭 키만 허용하거나 `kid`가 필요한 설정은 이 코드 형식과 호환된 것으로 처리하지 않는다. [Supabase JWT 서명 키](https://supabase.com/docs/guides/auth/signing-keys) · [외부 발급 JWT](https://supabase.com/docs/guides/auth/jwts#using-custom-or-third-party-jwts)
3. `WORLD_PREVIEW_REALTIME_JWT_SECRET`은 테스트 프로젝트가 검증하는 HMAC 키와 일치하는 서버 전용 값이다. 임의 문자열, 게시용 키, 서비스 API 키 또는 JWKS 공개키로 대체할 수 없다. 앱의 최소 길이 검사는 호환성을 확인하지 않으므로 승인된 두 계정의 실제 비공개 구독을 별도로 측정한다. 운영 프로젝트 서명 설정이나 키는 이 기능을 위해 변경하지 않는다.
4. 서버는 승인된 Better Auth 세션으로부터 확인한 프로필 UUID를 `sub`로 사용해 `role=authenticated`, `aud=authenticated`, `world_room=preview:release-world-01`과 15분 만료가 담긴 토큰을 발급한다. 브라우저는 해당 단기 토큰으로 `private: true` 구독을 만들고 10분 간격으로 갱신한다. 장기 서명 키와 서버 API 키는 브라우저 응답, `NEXT_PUBLIC_` 변수, 문서, 로그, 스크린샷과 Git에 포함하지 않는다. 테스트 증거에서도 단기 JWT 본문과 헤더를 가린다. [발급 코드](../../src/venue/world-server.ts) · [구독 코드](../../src/venue/use-world-presence.ts)
5. 브라우저는 Broadcast 알림만 받는다. 서버가 DB 룸 변경을 반영한 뒤 `/realtime/v1/api/broadcast`에 서버 키를 사용해 아래 JSON을 POST한다. 실제 세션과 동작의 상태는 인증된 `/api/venue/world` 응답을 사용한다. 알림 실패 시 기존 HTTP 폴링이 동작하므로 화면의 동기화만으로 Realtime 구독 성공을 판정할 수 없다. 테스트 프로젝트의 Data API와 Storage 권한도 테스트 데이터 범위에 맞춰 확인한다. [룸 API](../../src/app/api/venue/world/route.ts) · [Supabase Broadcast REST API](https://supabase.com/docs/guides/realtime/broadcast)

   ```json
   {"messages":[{"topic":"preview:release-world-01","event":"changed","private":true,"payload":{}}]}
   ```

## 승인된 Preview에서 남길 실제 검증 기록

- 보호된 Preview URL에서 승인된 두 사용자만 접근하고, 다른 계정과 비로그인 세션은 World API에 입장할 수 없는지 확인한다.
- 각자 다른 PC와 서비스 계정에서 같은 `/venue`에 입장한다. 양쪽에서 상대 닉네임, 위치, 회전, Idle·Walk 전환을 확인하고 새로고침과 퇴장 후 재입장 시 상대 아바타가 한 개만 나타나는지 확인한다. 공유 음악의 재생 위치와 경량 모드도 확인한다. 두 PC에서 같은 배포 URL과 커밋 SHA, 브라우저, 시각, 2인 FPS를 기록한다.
- 승인된 양측의 비공개 채널 구독 성공과 서버 `changed` 알림 수신을 각각 확인한다. 일반 토큰이나 잘못된 룸 클레임의 체결, 브라우저 Broadcast 전송과 Presence 게시가 거부되는지 확인한다. 사용자 기록에는 성공 여부와 상태 코드만 남긴다.
- Preview 요청이 기록한 테스트 계정, 룸과 콘텐츠를 테스트 프로젝트에서만 확인한다. `/world/manifest.json`과 GLB·라이트맵 응답은 같은 Preview 원점에서 확인하고 배포 파일 해시를 [에셋 매니페스트](../../public/world/manifest.json)와 비교한다.
- 특수 상호작용을 포함하더라도 지정 사용자 외에는 동작할 수 없고, 파트너가 동의를 끄면 실행이 거부되는지 확인한다. Production에서는 World Preview API와 해당 동작이 활성화되지 않아야 한다.

준비한 SQL은 메모리 내 PGlite의 모의 Realtime 스키마에서 검증했다. 반복 적용, 올바른 룸 클레임의 읽기, 잘못된 클레임과 브라우저 송신 거부, 별도 채널과 서버 권한 보존을 확인했다. Vercel 프로젝트 권한, Supabase의 실제 서명·수신 정책과 Preview 격리는 외부 검증 대기다.
