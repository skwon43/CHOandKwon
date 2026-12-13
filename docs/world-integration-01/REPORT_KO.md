# WORLD-INTEGRATION-01-A · 최신 소셜과 Gate F 통합

로컬 통합 브랜치는 `codex/world-integration-01`이다. [통합 /venue](http://127.0.0.1:3120/venue)에서 최신 소셜과 Gate F를 함께 검수한다. [Gate F 비교용 /venue](http://127.0.0.1:3114/venue)는 별도 로컬 DB를 사용한다. 외형은 두 판 모두 기존 B-03이다.

작업 시작 시 `git ls-remote`로 확인한 원격 `main`은 `49f2e37cd7a961d402f6179b88ce5f572675da09`였다. 최초 통합 커밋 `fb36347f5375090c2c2106e4b476d39fe49634ca`의 다른 부모는 그래픽 기준 `9b1f62c45f69097b6f2a1e650b747c40d4f80b58`이다. 이 작업은 원본 그래픽·아바타 작업트리와 분리했다.

## 충돌과 런타임 경계

| 변경 파일 | 양쪽 동작을 연결한 방식 |
| --- | --- |
| `world-venue-experience.tsx` | 인증 연결 리스와 차단 가시성 키를 채팅과 말풍선에 전달한다. 상대 프로필·친구·DM·신고 및 미니멀 HUD가 좌석 상태와 같은 장면을 사용한다. 공유 음악 플레이어의 시계를 렌더러에 전달한다. 채팅과 확인창의 입력 차단을 이동·착석에도 사용한다. 경량 모드로 전환할 때 이전 장면의 접근 안내를 지운다. |
| `world-venue-canvas.tsx` | 선택, 착석 요청, 착석 안내 콜백을 동일한 렌더러에 전달한다. 품질·카메라·입력 및 렌더러 정리 흐름을 유지한다. |
| `preview-scene.ts` | Gate F 장면과 서버 좌석 포즈에 main의 선택 링, 아바타 우클릭·탭 및 이름표를 연결한다. 실제 착석 메시를 선택하며 원거리 인스턴스는 재사용하는 선택 영역으로 선택한다. 정적 장면 가림은 병합된 모델을 기준으로 검사한다. 화면에 쓰는 카메라를 투영과 선택에 공유한다. 착석 포즈가 바뀐 뒤 첫 선택 요청에서만 스킨 메시의 경계를 다시 계산한다. |
| `world-seat-control.tsx` | 좌석 버튼 영역을 상대 메뉴 회피 대상에 포함해 착석 안내와 프로필 조작을 분리한다. |
| `world-music-profile.tsx`, `library-action.tsx` | 공개 아티스트의 상세 프로필은 기존 팔로우 API와 공용 라이브러리 액션을 사용한다. 성공 응답으로 버튼 상태를 갱신해 페이지를 새로고침하지 않는다. 일반 관객 프로필은 기존대로 표시한다. |
| `ROADMAP.md`, `DECISIONS.md` | 두 브랜치의 개발 이력을 모두 보존한다. |

HUD와 공연장 CSS의 자동 병합, 채팅 가시성, 플레이어 도킹·풀스크린, 공유 시계와 좌석 입력 영역을 브라우저에서 함께 검증했다. [그래픽 기준 이후 제품·스크립트·테스트 변경 파일](evidence/changed-app-files.txt)

## 에셋과 DB

Gate F 매니페스트 SHA-256은 `40c0956a8d3bf6dd80786647ad9820e72a52505ecf52a26e43b36e4d98bfce1a`다. 양쪽 서버에서 동일한 12개 에셋을 해시로 대조했다. 모델·재질, B(80%) 기본 환경광, 라이트맵·프로브, 동적 빔·LED와 31개 좌석, 보행면 28개, 충돌 영역 79개를 보존했다. [에셋 원자료](evidence/assets.json) · [공개 ART-03 전환 계약](ART_03_RELEASE_KO.md)

실제 로컬 마이그레이션 러너로 빈 PGlite DB와 기존 0017까지 적용한 브라우저 검수 DB의 복제본을 각각 검증했다. 신규 설치는 20개를 적용했다. 업그레이드는 0018·0019·0020만 적용했고, 기존 원장의 체크섬·시각과 25개 기존 테이블의 행·값 해시를 보존했다. 재실행은 신규 마이그레이션을 추가하지 않았다. 원장·소셜·신고 테이블 6개에 RLS가 적용됐고, 테스트 역할 `anon`, `authenticated`, `PUBLIC`은 테이블과 시퀀스 2개에 접근할 수 없었다. [PGlite 원자료](evidence/pglite-migrations.json)

## AVATAR-02 인수 상태

AVATAR-02 로컬 검토 기준은 `953c717eb3851f12df38d8eb3a143972858c5904`다. 해당 브랜치의 후보 외형은 KC Humanoid v1의 본 53개 및 바인드·스킨 계약을 공유하고, 공용 모션 GLB는 22개 클립을 보유한다. 현행 제품은 B-03의 기존 로더와 내장 `Idle/Walk` 계약으로 실행한다. 이후에는 고정된 B-03 통합판에서 공용 모션을 먼저 검증하고, 이후 해시·바인드 및 외형별 LOD가 고정된 별도 매니페스트의 혼합 외형을 검증한다. 기존 B-03은 기본 및 폴백 경로로 둔다. [Gate F 통합 준비의 리그·좌석 계약](../world-render-01/GATE_F_STABILIZATION_KO.md)

## 빌드와 정적 검사

최종 제품 소스로 Turbopack 및 Webpack 프로덕션 빌드와 별도의 Next.js 경로 타입 생성·TypeScript 검사를 실행했다. 네이티브 Biome 2.6.9는 Windows 애플리케이션 제어 정책에서 차단되어 같은 버전의 공식 WASM과 저장소 설정으로 추적 파일 344개를 검사했다. 오류는 0개였고 기존 경고 6개는 Gate F 기준과 같았다. [Turbopack](evidence/build-turbopack-final.log) · [Webpack](evidence/build-webpack-final.log) · [타입](evidence/typecheck-final.log) · [Biome](evidence/biome-wasm.json)

최종 소스에서 다른 작업을 종료한 뒤 전체 Vitest **48파일·304개**가 72.64초에 통과했다. 병행 실행 중 기존 오프라인 운영자 CLI 한 건이 자체 45초 제한을 0.18초 넘겼고, 단독 재실행에서는 9.36초에 통과했다. 테스트와 제한 시간은 기존대로 유지했다. [최종 전체 실행](evidence/vitest-quiet-final.log) · [병행 실행](evidence/vitest-final.log) · [운영자 CLI 재검증](evidence/vitest-operator-retry.log)

## 실제 브라우저 회귀

| 검수 영역 | 확인한 결과 |
| --- | --- |
| 입장과 이동 | 인증 Chrome·Edge에서 입장, 양방향 이동, 두 경사로 왕복과 관객 가드를 확인했다. 경사로 위 0.45m와 중앙홀 0m가 양쪽 클라이언트 및 서버에서 일치했다. 초기 통합 실행의 착석 부분은 시간 제한에 걸렸고, 최종 빌드에서 별도로 재검증했다. [이동·채팅·음원 결과](evidence/graphics-initial.json) |
| 착석 및 아바타 선택 | 최종 빌드의 세 독립 계정에서 `FrontLoungeRear-05`에 E로 앉고 일어났고, 상대가 착석 포즈와 정확한 우클릭 선택 링을 확인했다. 초기 착석 아바타 선택 실패는 B-03 스킨 메시가 서 있을 때의 경계를 캐시한 탓이었다. 실제 같은 좌표에서 재실행해 통과했다. [최종 브라우저 결과](evidence/seated-social-final.json) · [선택 화면](evidence/seated-avatar-menu.jpg) |
| 동시 착석·세션 교체 | 서로 다른 두 인증 계정이 같은 좌석을 동시에 요청했다. 한 계정만 좌석을 얻고 다른 계정은 `occupied`를 받았다. 같은 계정의 두 번째 연결이 활성화되자 이전 채팅 리스는 403, 새 연결은 200이었다. [동시 앵커 요청과 세션 교체](evidence/seat-race-api.json) |
| 소셜과 개인정보 | 실제 데스크톱 아바타 메뉴에서 프로필·친구 요청·수락과 한글·이모지 DM을 검증했다. 전체 채팅과 말풍선에서 차단 계정의 메시지를 숨기고, 차단되지 않은 세 번째 계정은 같은 메시지를 받았다. 재접속 뒤에도 차단이 유지됐다. 전체화면과 모바일의 오프라인 DM, 읽지 않은 메시지 배지와 읽음 처리, 터치 차단·해제를 검증했다. [3계정 API](evidence/social-api.json) · [소셜 UI](evidence/social-ui.json) |
| 팔로우 | 최종 빌드의 경량 `/venue` 참가자 명단에서 공개 아티스트의 프로필을 열었다. 브라우저 버튼으로 팔로우·해제한 뒤 각 상태를 서버에서 재조회했다. 두 번 모두 같은 프로필 창이 열려 있었다. [브라우저 팔로우 결과](evidence/artist-follow.json) |
| 신고 처리 | 접수한 실제 채팅 신고를 운영 UI에서 검토 및 해결했다. 전환과 감사 정보가 로컬 DB에 저장됐고, 신고 대상과 공연 운영 권한만 가진 계정은 처리 권한이 없었다. [운영자 결과](evidence/moderation.json) |
| 공연·공동 재생·마이크 | 같은 계단에서 관객은 경계에 멈췄고 공연자는 서버와 상대 화면에서 높이 0.75m에 도달했다. 두 계정은 같은 녹음 음원을 재생했고 개인 음소거·정지 중에도 공동 조명 시계가 진행됐다. 공연자는 직접 시작하기 전 캡처 0회, 시작 뒤 WebRTC 음성 한 트랙이 전달됐다. 관객은 마이크 제어를 받지 않았고 서버가 방송 요청 두 종류를 403으로 거부했다. 원자료의 추가 초기 이벤트 검사에서 픽스처의 정상 `loadstart`가 섞여, 그 실행의 수동 종료·퇴장 정리는 판정에서 제외했다. [무대 권한](evidence/performer-access.json) · [마이크 원자료](evidence/microphone-focused.json) |

## 성능 재현 조건

실제 `/venue` 두 판을 같은 Chrome, Iris Xe·ANGLE D3D11, DPR 1에서 교차 측정한다. 732×470·936×624에 같은 렌더 배율을 사용해 4개 품질과 합성 0·10·30·50명을 비교한다. 고정 검수 카메라, 환경광 B(80%), Energy Flow의 공연 위상 3.2초와 동일한 B-03·LOD 분포를 확인한다. LOW·BALANCED·AUTO는 REF-01 STANDBY, HIGH는 REF-07 LIVE다. AUTO의 실제 적응 해상도는 별도 기록한다.

936×624 HIGH에서는 같은 고정 포즈에서 아바타 메시 표시 여부만 바꾼다. 공연장 수치는 기존 무대 효과를 켜고 아바타 메시를 숨긴 전체 GPU 렌더다. 아바타 표시 증가분은 이 짝비교의 차이다. 첫 렌더 간격과 전체 입장 시간은 새로운 Chrome 프로세스에서 스테디 프레임과 분리한다. Windows 드라이버의 캐시는 유지한다.

### 예열 뒤 FPS 중앙값

각 열은 합성 인원 조건의 Gate F → 통합판이다. 32개 조건을 세 번 짝비교했고, 실제 렌더 버퍼·프리셋·B-03·LOD 일치 검사를 통과했다.

| 버퍼 | 품질 | 0인 | 10인 | 30인 | 50인 |
| --- | --- | ---: | ---: | ---: | ---: |
| 732×470 | LOW | 60.00 → 60.00 | 49.66 → 54.34 | 56.46 → 52.36 | 58.77 → 51.43 |
| 732×470 | BALANCED | 60.00 → 60.01 | 57.60 → 57.61 | 60.00 → 47.21 | 51.44 → 51.44 |
| 732×470 | HIGH | 60.00 → 60.01 | 56.48 → 55.38 | 55.39 → 57.59 | 52.36 → 44.30 |
| 732×470 | AUTO 고정 | 60.01 → 60.00 | 56.48 → 55.40 | 58.77 → 52.36 | 48.80 → 48.01 |
| 936×624 | LOW | 60.01 → 60.00 | 56.47 → 55.38 | 60.00 → 53.32 | 56.47 → 57.59 |
| 936×624 | BALANCED | 60.00 → 60.01 | 57.59 → 57.60 | 56.48 → 58.77 | 48.00 → 48.82 |
| 936×624 | HIGH | 60.00 → 60.00 | 60.00 → 58.77 | 50.53 → 48.80 | 43.63 → 40.56 |
| 936×624 | AUTO 고정 | 60.01 → 60.00 | 58.77 → 57.59 | 50.53 → 57.59 | 48.81 → 46.45 |

936×624 합성 50인에서 **BALANCED 48.82 FPS는 57 FPS 목표 미달**이고, **HIGH 40.56 FPS는 39 FPS 목표를 충족**했다. HIGH의 프레임 p95는 33.4→49.9ms로 길어졌다. 같은 조건에서 564개 드로콜과 1,899,454개 삼각형, 텍스처 할당 추정 82,884,900B가 일치했다. BALANCED의 데이터는 고정 REF-01 카메라에서 얻은 값이며, 앞선 Gate F의 입구 추적 카메라 값과 조건이 다르다.

936×624 HIGH 고정 포즈의 공연장 GPU 중앙값은 5.85→**7.01ms**, 아바타 표시의 회차별 GPU 증가분 중앙값은 5.90→**8.35ms**였다. 통합판은 각각 7.1ms와 11.1ms 이내였다. 초기 936×624의 마지막 통합 회차에서 렌더 표본 수집이 45초 제한을 넘겼다. 당시 호스트 시각이 크게 바뀌었지만 지연 원인은 확인하지 못했다. 그 회차의 두 판을 같은 조건의 새 Chrome에서 다시 실행했고, 중단된 로그를 보존했다. [성능 원자료](evidence/performance-warm.json) · [중단 기록](evidence/performance-warm-interrupted.log)

고정 비교 밖에서 AUTO를 그대로 켠 합성 50인 관측은 해상도마다 한 번 실행했다. 732×470 조건의 실제 버퍼는 두 판 모두 563×362였고 FPS는 48.98→44.44였다. 936×624 조건에서는 720×480과 49.20→46.45 FPS였다.

### 첫 입장

| 조건 | 탐색 시작 → 첫 장면 | 첫 두 렌더 간격 | 초기 렌더 p95 |
| --- | ---: | ---: | ---: |
| 732×470 | 2,938.5→3,112.4ms | 649.9→583.5ms | 16.9→16.9ms |
| 936×624 | 2,907.6→2,980.2ms | 600.0→583.4ms | 17.5→33.2ms |

해상도마다 두 판을 각각 세 번 실행했다. 936×624 통합판의 초기 WebGL 프로그램 로그 조회 합계 중앙값은 454.8ms, 텍스처 업로드 호출 합계는 71.9ms였다. 각 수치는 호출이 끝날 때까지 걸린 시간이다. 입장 때 전송한 `/world` 자산은 두 판 모두 14,005,600바이트였고, 첫 장면까지 걸린 시간은 렌더 사이 간격과 별도로 기록했다. [첫 입장 원자료](evidence/performance-fresh.json)

## 로컬 실행과 재현

아래 명령은 비어 있는 새 로컬 파일 DB의 예다. 검수 서버 3120과 별개로 실행할 수 있다.

```powershell
$env:WORLD_LOCAL_PREVIEW = '1'
$env:BETTER_AUTH_URL = 'http://127.0.0.1:3135'
$env:BETTER_AUTH_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:KC_DATABASE_FILE = '.data/world-integration-01/local-3135/postgres.tar.gz'
$env:KC_TRACK_STORAGE_DIR = '.data/world-integration-01/local-3135/tracks'
$env:KC_MEDIA_STORAGE_DIR = '.data/world-integration-01/local-3135/artwork'
npm.cmd ci --offline --no-audit --no-fund
npm.cmd run build
npm.cmd run typecheck
npm.cmd run db:migrate
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3135
```

Webpack은 `npm.cmd run build -- --webpack`으로 검증한다. 마이그레이션 재현 스크립트는 `check-pglite-migrations.mjs`, 세 계정 브라우저 시나리오는 `check-seated-social.mjs`, 팔로우 회귀는 `check-artist-follow.mjs`에 있다. 성능 비교는 `docs/world-art-03/check-venue-integration.mjs`에 `--integration-baseline`, `--integration-candidate`, `--output`을 전달한다. `--integration-warm-only`와 `--integration-fresh-only`로 두 종류의 계측을 분리할 수 있다.
