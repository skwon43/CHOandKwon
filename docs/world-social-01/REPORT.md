# WORLD-SOCIAL-01 · 공연장 전체 채팅

기준 커밋은 WORLD-UI-01-A의 `aba29df38912947b0bfb6dd8076767a66f0d1ddb`다. 3D `/venue`의 채팅은 데스크톱에서 축소 상태로 열리고 좁은 화면에서는 우측 채팅 아이콘으로 연다. 이전 메시지는 기록 상단에서 추가 조회한다. 말풍선은 화면에 보이는 가까운 아바타에 최대 5개를 표시한다. 설정의 말풍선 체크박스를 끄면 소셜 메시지는 채팅창에서 계속 읽을 수 있다.

## 메시지 저장과 전송

- `/api/venue/world/chat`은 기존 인증 세션과 현재 공연장 접속 ID를 확인한다. 서버가 기존 방 키와 공개 프로필의 발신자 정보를 결정한다.
- 최근 메시지를 가져온 후 ID 기준으로 앞 방향 증분 조회한다. 앞 방향 커서와 과거 기록 조회를 분리한다. 연결 복구 후 이전 커서부터 이어서 읽고, 동일 ID의 메시지는 한 번 표시한다.
- 한 방의 INSERT 순서와 커밋 순서를 맞춰 커서가 완료되지 않은 쓰기를 건너뛰는 일을 방지한다. 계정별 최소 전송 간격은 1초이며 10초에 최대 5회다. 같은 요청 ID를 재전송하면 원본 메시지를 반환한다. 전송 응답이 유실되어도 발신자에게만 반환되는 요청 ID로 폴링 결과를 확인하고 입력창을 정리한다.
- 메시지는 유니코드 코드 포인트 기준 200자까지 저장한다. 채팅창은 일반 텍스트로 출력한다. 말풍선은 줄바꿈을 접고 최대 60개의 글자 묶음을 받아 5초 동안 표시한다. 8m 이내의 아바타만 대상으로 삼는다. 처음 불러온 기록에서 5초 이상 지난 메시지는 채팅창에만 표시하고, 증분 폴링에서 새로 받은 건은 전송 지연이 있어도 한 번 표시한다.

## 로컬 실행

기존 `WORLD_LOCAL_PREVIEW=1` 실행 경로에서 독립적인 `KC_DATABASE_FILE`을 지정하고 로컬 앱을 실행한다. 이때 `npm run dev`의 기존 마이그레이션 단계가 해당 로컬 DB에 적용된다. 두 브라우저에서 테스트 계정을 각각 생성하고 `/venue`에 입장한다.

```powershell
npm test -- --configLoader native --no-cache
npm run build -- --webpack
$env:KC_SHOWCASE_TEST_ORIGIN = "http://127.0.0.1:3000"
$env:KC_WORLD_CHAT_EVIDENCE = ".data/world-social-01/evidence"
node tests/world-chat.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```

브라우저 테스트는 별도의 루프백 서버와 전용 DB를 사용해 임시 계정, 공연 및 원본 테스트 WAV를 생성한다. 동일 조건의 FPS 기준선은 기준 커밋으로 실행 중인 별도 루프백 서버에서 동일 테스트에 `--baseline` 옵션을 붙여 수집한다.

## 검증 조건과 로컬 한계

- Chrome과 Edge의 별도 인증 세션에서 2개 아바타, Intel Iris Xe, 1450×760 CSS 픽셀, DPR 1, BALANCED 조건으로 3.5초씩 세 번 측정했다. 두 브라우저 모두 FPS 중앙값은 기존과 채팅 적용 후 약 60이었다. 프레임 간격 p95는 Chrome 16.80 → 16.90ms, Edge 16.80 → 16.80ms다.
- 최종 브라우저 검증에서 양방향 전송, 한글 IME, 이동 및 카메라 추적, 5초 표시, 응답 유실 복구, 재접속, 390×740 레이아웃, 전체화면을 통과했다. 두 세션의 실제 WAV 재생 위치 차이는 샘플 시점에 42ms였고, 개인 일시정지 및 재개를 확인했다.
- 로컬 브라우저 전달 시간은 2.001초, 3.771초, 15.466초였다. 로컬 PGlite에서는 쓰기 뒤 압축 스냅샷을 저장하는 동안 HTTP 응답과 후속 조회가 지연될 수 있다. Supabase에서의 전달 시간은 별도로 측정해야 한다.
- 전체 Vitest 첫 실행에서는 기존 0014 마이그레이션 테스트 한 건이 시간 제한에 도달했다. 해당 파일을 단독 재실행했을 때 두 테스트가 모두 통과했다. 채팅 API, 말풍선, 시야·이동 관련 최종 집중 테스트 19개와 Webpack 프로덕션 빌드를 통과했다.

## Supabase 마이그레이션

1. 승인된 격리 테스트 DB의 연결 문자열을 기존 서버용 변수로 설정한다. `DATABASE_URL`, `POSTGRES_URL`, `SUPABASE_DATABASE_URL` 가운데 실제 사용할 대상을 확인한다. `DATABASE_URL`이 우선한다.
2. 해당 테스트 프로젝트의 DB에 `npm run db:migrate:supabase`를 실행한다. 기존 마이그레이션 도구가 `0017_world_chat_messages.sql`과 원장 기록을 같은 트랜잭션에 적용한다. 이 마이그레이션은 메시지 테이블과 인덱스를 추가하고 RLS와 클라이언트 역할 직접 접근 제한을 적용한다.
3. 마이그레이션 원장, 서버 계정의 테이블 접근, 인증된 두 계정의 조회·전송을 확인한다. 기존 운영 DB 적용 및 코드 배포는 담당자 승인 뒤 같은 순서로 진행한다. 애플리케이션을 이전 버전으로 되돌려도 신규 테이블은 남겨 메시지를 보존할 수 있다.

## 변경 파일

| 범위 | 경로 |
| --- | --- |
| 채팅창, HUD와 입력 | `src/app/venue/world-venue-chat.tsx`, `world-venue-chat.module.css`, `world-venue-hud.tsx`, `world-venue-hud.module.css`, `world-venue-experience.tsx` |
| 말풍선과 렌더러 | `src/app/venue/world-venue-bubble.module.css`, `world-venue-canvas.tsx`, `src/venue/preview-scene.ts`, `world-avatar-chat.ts`, `studio-motion.ts` |
| 채팅 전송과 권한 | `src/app/api/venue/world/chat/route.ts`, `src/app/api/venue/world/route.ts`, `src/venue/use-world-chat.ts`, `use-world-presence.ts`, `world-chat-contract.ts`, `world-chat-server.ts`, `world-server.ts` |
| 저장소 및 문구 | `src/db/migrations/0017_world_chat_messages.sql`, `src/db/types.ts`, `src/i18n/world-chat-messages.ts`, `world-venue-hud-messages.ts` |
| 검증 | `tests/world-chat.test.ts`, `world-chat.browser.mjs`, `world-avatar-chat.test.ts`, `world-venue-ui.browser.mjs`, `showcase-browser-fixture.mjs`, `studio-motion.test.ts`, `vitest.config.mts` |
| 프로젝트 기록 | `DECISIONS.md`, `ROADMAP.md`, `docs/world-social-01/REPORT.md` |
