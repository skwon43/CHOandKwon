# WORLD-RENDER-01 · Gate F 안정화와 통합 준비

그래픽 검수 기준은 `codex/world-blender-01`의 `911cd17cb8443ab049b5d78d9fdb01ef02f8bd42`다. 사용자 시각 검수는 [기존 로컬 /venue](http://127.0.0.1:3114/venue)와 [Gate F 고정 카메라 비교](evidence/gate-f/paired-eight-views.jpg)에서 진행한다. 모델, 재질, UV1, 조명, 바닥과 좌석 배치는 검수 기준 그대로 사용한다.

## Windows 린트 확인

`npm run lint`는 Biome 2.6.9의 Windows x64 실행 파일을 띄우는 단계에서 `spawnSync UNKNOWN`와 errno `-4094`를 반환했다. 실행 파일의 직접 호출에서 Windows 애플리케이션 제어 정책 차단을 확인했다. 해당 실행 파일에는 Authenticode 서명이 없었고, 세부 Code Integrity 이벤트 로그는 이 세션에서 읽을 수 없었다. 정책을 변경하지 않은 상태에서 공식 `@biomejs/wasm-nodejs@2.6.9`의 패키지 무결성을 확인해 검사했다.

WASM 워크스페이스에서 Git 스냅샷의 `biome.json`과 `.gitignore`가 선택한 추적 파일을 구문과 린트 규칙으로 검사했다. Gate F 이전 `8cadd46`과 `911cd17`에서 각각 300개 파일, 오류 0개, 동일한 기존 경고 6개가 나왔다. 변경된 공연장 런타임 네 파일에는 진단이 없었다. 두 테스트 파일에 남은 경고는 `noNonNullAssertion`이다. 검사는 Git 추적 파일과 가상 파일시스템을 사용했으며 설치된 전체 타입 선언과 네이티브 CLI 환경은 포함하지 않는다. [린트 원자료](evidence/gate-f-stabilization/biome-repository.json) · [Biome 패키지 무결성](evidence/gate-f-stabilization/biome-package.json)

## 프로덕션 빌드와 보호 계약

`911cd17`을 두 격리 폴더에 풀어 빌드했다. Windows의 공유 `node_modules` 정션을 쓰는 첫 Turbopack 실행은 `next/package.json` 해석 단계에서 실패했다. 동일 잠금파일로 폴더 내부에 `npm ci --offline --no-audit --no-fund`를 실행하자 기본 `npm run build`가 통과했다. 정션을 사용한 폴더의 Webpack 프로덕션 빌드와 독립 `npm run typecheck`도 통과했다. [Turbopack 빌드](evidence/gate-f-stabilization/build-turbopack.log) · [Webpack 빌드](evidence/gate-f-stabilization/build-webpack.log) · [타입 검사](evidence/gate-f-stabilization/typecheck.log)

전체 Vitest 44파일·286개가 통과했다. 두 빌드 입력과 작업본에서 매니페스트와 12개 에셋의 해시가 일치한다. 31개 좌석 ID 및 충돌 참조, 보행면 28개, 충돌 영역 79개 및 GLB의 보호 노드 163개를 확인했다. [전체 테스트](evidence/gate-f-stabilization/vitest.log) · [에셋·공간 계약](evidence/gate-f-stabilization/assets.json)

격리 Webpack 프로덕션 빌드에서 실제 인증 Chrome·Edge 계정으로 양방향 이동, 두 경사로 왕복, 관객 가드, 소파 착석·기립 동기화, 채팅 버튼과 상대 말풍선을 확인했다. 동일한 녹음 트랙의 늦은 입장 오차는 382.3ms, 두 공동 무대 시계의 차이는 34.6ms였다. 개인 음소거·일시정지 중에도 시계가 진행됐다. 별도의 빈 DB에서 같은 계단을 올라 관객은 경계에서 멈췄고, 공연자는 무대 높이 0.75m에 도달했다. 공연자의 바닥 높이는 서버와 상대 화면에서 일치했다. 두 실행 모두 통과했다. [두 계정 회귀 원자료](evidence/gate-f-stabilization/functional-3116.json) · [공연자 권한 원자료](evidence/gate-f-stabilization/performer-3117.json) · [실제 회귀 화면](evidence/gate-f-stabilization/functional-views.jpg)

## 셰이더 첫 사용 병목

Three.js 0.187의 `compileAsync`는 `KHR_parallel_shader_compile`의 완료 상태를 확인한다. 첫 렌더에서 유니폼이나 속성이 필요해지면 Three는 별도의 `onFirstUse` 경로에서 프로그램과 셰이더 로그를 조회하고 유니폼·속성을 준비한다. 이 시점의 동기 WebGL 호출은 아직 남아 있는 드라이버 작업을 기다릴 수 있다.

기본 Turbopack 프로덕션 빌드의 실제 `/venue`에서 Iris Xe·ANGLE D3D11·Chrome의 두 경로를 세 쌍 교차 실행했다. 936×624, 처음 입장하는 로컬 계정 및 STANDBY를 고정했다. 로컬 브라우저에서만 `LINK_STATUS`를 먼저 확인하고 성공한 링크에 한해 정보 문자열을 생략했다. 실패 링크에는 원래 로그 조회가 연결된다. 각 실행은 새 브라우저 프로필을 사용했고 OS 드라이버 캐시는 유지했다. 처음 시도는 새로운 시험 계정을 반복 등록하다 로컬 속도 제한에 걸려, 짝비교를 단일 계정으로 다시 시작했다.

| 세 번의 중앙값 | 기본 | 링크 상태를 먼저 확인 |
| --- | ---: | ---: |
| 탐색 시작부터 첫 장면까지 | 3,448.6ms | 3,430.0ms |
| 첫 두 렌더 사이 간격 | 666.7ms | 783.3ms |
| 첫 CPU 렌더 콜백 | 677.2ms | 791.7ms |
| 초기 프로그램 로그 조회 합계 | 508.9ms | 생략 |
| 초기 프로그램 상태 조회 합계 | 0.5ms | 55.9ms |
| 초기 텍스처 업로드 호출 합계 | 68.0ms | 564.1ms |

성공 프로그램 34개의 정보 문자열을 생략해도 첫 프레임의 대기가 줄지 않았다. 기록상 대기가 주로 뒤쪽 `texSubImage2D` 호출로 이동했다. 그 수치는 해당 호출의 벽시계 시간이므로 텍스처 전송 자체의 순수 비용으로 해석할 수 없다. 한 고정 화면에서 RGB 채널 평균 차이는 0.030/255였고 WebGL 오류는 없었다. 실패 링크의 시각적 동작과 다른 GPU는 이 실험 범위에 포함되지 않는다. 제품 렌더러에는 로그 생략을 적용하지 않았다. [셰이더 짝비교 원자료](evidence/gate-f-stabilization/shader-startup.json)

다음 실험 후보는 현재 품질에 실제로 필요한 입장 에셋과 텍스처 업로드를 나눠 준비하고, 자주 쓰는 첫 장면의 재질 변형이 사전 컴파일의 대상에 포함되는지 검증하는 것이다. 첫 장면까지의 시간, 첫 렌더 간격과 저장된 GPU 상태를 함께 비교한다. 시작 비용을 앞 단계에 옮기는 경우도 전체 입장 시간에 포함한다.

## 최신 main과의 통합 경계

12월 11일 08:21(미 동부 시간)에 재조회한 원격 `main`은 `49f2e37cd7a961d402f6179b88ce5f572675da09`다. 원격 소셜 브랜치의 `8818b006f446d8145aaaf4f2615d2bfd32af5706`은 그 선조다. 공통 기반은 `e955a883f2b1a17b72a15a5c43cf50447e55bf6f`이고, 최신 `main`에만 있는 커밋은 29개, 그래픽에만 있는 커밋은 38개다. 별도의 임시 Git 객체 저장소에서 `merge-tree`로 텍스트 충돌만 확인했다. [비교 원자료](evidence/gate-f-stabilization/main-graphics-comparison.json) · [원격 main 커밋](https://github.com/skwon43/CHOandKwon/commit/49f2e37cd7a961d402f6179b88ce5f572675da09) · [원격 소셜 커밋](https://github.com/skwon43/CHOandKwon/commit/8818b006f446d8145aaaf4f2615d2bfd32af5706)

| 공통 변경 경로 | 코드 검토 및 통합 시 보존할 동작 |
| --- | --- |
| `world-venue-experience.tsx` | 소셜 프로필, 팔로우·친구·DM, 상대 메뉴 및 신고 창을 유지한다. 같은 컴포넌트에 권한 있는 좌석 상태, 좌석 안내, 오디오 플레이어와 공연 상태를 연결한다. 키보드 입력과 오버레이의 포커스·메뉴 회피 위치를 같이 검증한다. |
| `world-venue-canvas.tsx` | `onSelectGuest`, `onSeatAction`, `onSeatPrompt`를 모두 전달한다. 콜백 변경으로 월드가 재생성되거나 접속이 끊기는지 확인한다. |
| `src/venue/preview-scene.ts` | 참여자 선택 링과 히트 메시를 좌석 포즈·군중 LOD와 함께 갱신한다. 램프·단차의 서버 바닥 좌표와 카메라 보간, 수광·반사 자원 생성 및 해제를 우선 검증한다. |
| `ROADMAP.md`, `DECISIONS.md` | 양쪽 이력을 보존한다. |
| HUD TSX, 공연장 CSS, 공연 테스트 픽스처 | 텍스트 충돌은 없었다. 좌석 안내와 채팅·메뉴 겹침, 탭 및 포커스 이동, 동일한 공동 시계, 피킹 뒤 아바타 이동을 브라우저에서 점검한다. |

통합 검수에서는 최신 `main`의 인증·권한·소셜 API와 접근 제어를 사용한다. 재접속 시 `activeConnectionId`를 갱신하고 `visibilityKey`가 바뀌면 숨겨진 채팅과 말풍선이 표시되지 않는지 확인한다. 신고 증거는 활성 연결 리스, 운영자 검토는 기존 운영자 권한을 유지한다. 소셜·DM 및 신고에 대응하는 마이그레이션 0018·0019와 마이그레이션 원장 권한을 보강하는 0020을 비어 있는 로컬 DB와 0017까지 적용한 복제 스냅샷에서 확인한다. 공연자 단방향 마이크의 권한·명시적 활성화와 관객이 듣는 기존 녹음 트랙을 함께 검증한다. 개인 볼륨·일시정지·마이크 설정 중에도 공동 무대 시계는 서버 시간으로 계속 진행되어야 한다.

ART-03의 렌더링 모델·보행면·충돌·좌석은 로컬 모드에서 하나의 매니페스트로 선택한다. 첫 통합 검수에서 공개/프리뷰 모드를 기존 매니페스트에 두고, 공개 ART-03 전환은 서버와 렌더러가 함께 사용하는 별도 승인 건으로 다룬다. [main의 소셜·HUD 연결](https://github.com/skwon43/CHOandKwon/blob/49f2e37cd7a961d402f6179b88ce5f572675da09/src/app/venue/world-venue-experience.tsx) · [현행 ART-03 선택](../../src/venue/world-art-release.ts)

## AVATAR-02 인수 계약

AVATAR-02 검토 기준은 `codex/avatar-02`의 `953c717eb3851f12df38d8eb3a143972858c5904`다. 그 브랜치의 프리셋과 모션은 별도 검수 장면에서 확인됐고, 현재 `/venue`는 기존 B-03 경로를 사용한다. B-03 GLB의 SHA-256은 양쪽에서 `2e39f6c2ee49de97fa22b0d50434037f6e8c40cfffc592f2df9be3c876756cf1`이다. 두 후보는 KC Humanoid v1의 53개 본 계층·바인드와 호환되고, 공용 모션 GLB는 22개 클립을 담는다. 현행 B-03 로더는 기본 외형과 얼굴 노드, 내장 `Idle/Walk`를 요구한다. [AVATAR-02 검수 기록](../../../../avatar-02/CHOandKwon/docs/avatar-02/REPORT_KO.md) · [현행 에셋 로더](../../src/venue/preview-assets.ts)

| 계약 | 검수 기준 |
| --- | --- |
| 리그와 월드 좌표 | 본 이름·계층·바인드·스킨 웨이트와 머리 앵커를 검증한다. glTF +Z를 캐릭터 전방으로 유지한다. 렌더 위치 `(x, floor, -y)`, 모델 내부 yaw 보정 π, 권한 있는 캡슐 반경 0.30m·높이 1.75m를 사용한다. 외형에 따른 크기나 머리 위치가 충돌·이동 권한에 영향을 주면 안 된다. |
| 좌석 | 31개 ID, 좌판·접근·기립 위치와 회전을 해시로 고정한다. 포즈 전환은 서버 시간의 650ms 착석·550ms 기립과 절차적 IK를 우선한다. 양발·좌판·등받이·의상 접촉, 원격 점유 및 재접속을 검증한다. 분리 검수 모델의 바닥 발 차이는 약 4.1–5.7mm였으며 기존 공연장의 경사로나 의상 관통 검증은 별도다. |
| 조명과 표시 | 공연장이 구역별 보조광·반사·그림자·저자극 옵션을 소유한다. 아바타는 호환 머티리얼·노멀·머리 기준점을 제공한다. 입구·바·라운지·무대와 착석 상태에서 얼굴, 실루엣, 명암과 말풍선 앵커를 비교한다. |
| 에셋 매니페스트 | 기존 ART-03 모델·보행·좌석·라이트맵·프로브·B-03 참조를 그대로 사용한다. 새 외형과 공용 모션은 별도로 버전과 불변 URL·바이트·해시·바인드 규격을 고정한다. 오류·구버전 클라이언트는 B-03으로 표시하고, 선택하지 않은 외형을 입장 단계에서 내려받지 않는 방식을 제안한다. |
| 재생·렌더링 | 근거리 스키닝과 중·원거리 포즈 공유, 컬링·접촉 그림자를 유지한다. 캐시는 외형·에셋 버전·LOD·모션·포즈 위상을 구분한다. 기본 네트워크 상태 `Idle/Walk`와 서버 이동 권한을 보존한다. Run/Jump는 별도 승인과 검증이 필요한 미리보기 상태다. |

## 성능 예산과 통합 검수 순서

다음 한도는 **통합 후보 채택을 위한 제안**이다. 같은 장치에서 기준과 후보를 교차 실행하고 동일한 카메라, 버퍼, 프리셋·위상, 아바타 수·좌표·LOD·애니메이션을 고정한다. 과거 관측과 비교하되 같은 날의 짝비교를 우선한다.

| 범위 | Gate F 관측 | 제안 예산 |
| --- | --- | --- |
| 공연장 렌더링 | 936×624 HIGH, REF-07 LIVE에서 무대 효과를 켜고 아바타 메시만 숨긴 전체 렌더는 GPU 6.45ms, CPU 렌더 콜백 8.2ms, 드로콜 278, 삼각형 95,454 | 동일 조건 GPU 중앙값 7.1ms 이하, 기존 드로콜·삼각형 수준 유지 |
| 아바타 렌더링 | 50인의 같은 고정 포즈에서 아바타 켬·끔의 GPU 차이 11.08ms, 드로콜 차이 286개, 삼각형 차이 1,804,000개 | GPU 증가분 11.1ms 이하, 드로콜·삼각형 차이 기준 수준 이하. 9ms는 개선 목표다. BALANCED 증가분은 기준을 먼저 계측한다. |
| 전체 활성 씬 | Iris Xe 936×624 합성 50인 BALANCED 59.96 FPS·p95 16.8ms, HIGH 41.14 FPS·p95 33.5ms | BALANCED 57 FPS 이상·p95 18.5ms 이하, HIGH 39 FPS 이상·p95 35ms 이하. 같은 날 B-03 대비 GPU 중앙값은 +1ms 이내. |
| 입장 및 에셋 | B-03 외형 5,095,008B. 후보 외형 두 개 2,735,488B·2,855,468B, 공유 모션 392,908B. 세 외형의 비압축 RGBA8·밉맵 추정 합계 약 105.8MiB. | 기본 입장 필수 전송 증가 0B, 선택한 새 외형 하나 최대 3MB와 공유 모션 최대 0.4MB 한 번. 혼합 씬의 아바타 텍스처 증가 +24MiB 이하, 첫 장면·첫 렌더 간격 p95는 각각 같은 날 기준 +150ms·+100ms 이내. |

고정 포즈의 켬·끔 차이는 아바타 패스 비용의 근사다. 믹서, 스키닝 업로드, 드로콜 및 GPU 시간을 따로 기록해 애니메이션 비용을 분리한다. GPU 쿼리의 disjoint 샘플은 이유와 수를 함께 남긴다. [기준 효과별 원자료](evidence/gate-f/performance-effects.json) · [활성 씬 원자료](evidence/gate-f/performance-candidate.json)

1. A는 `911cd17`의 B-03이다. B는 승인 후 최신 `main`의 인증·소셜과 Gate F를 결합한 B-03으로 삼는다. C는 B-03에 공용 모션만 연결한 후보, D는 여러 외형을 섞은 후보다. A↔B에서 소셜 통합 영향을 확인한 뒤, C·D는 통합판 B와 비교해 아바타 변경 비용을 판단한다.
2. 732×470·936×624, LOW·BALANCED·HIGH·AUTO에서 STANDBY/LIVE를 확인한다. 합성 0·10·30·50인과 혼합 외형 50인을 구분한다. 콜드 진입을 반복해 첫 프레임·전송·텍스처·프로그램 조회를 따로 수집하고, 예열 뒤 프레임과 해상도·LOD 분포도 남긴다.
3. 독립 인증 Chrome·Edge 계정으로 입장, 이동·좌석·관객 가드·공연자 진입, 공용 음악·말풍선·프로필·친구·DM·신고를 확인한다. 두 클라이언트의 재접속, 차단 시 표시와 접근 제한, 공동 음원 시계와 개인 설정, 저자극 및 해상도 변경 중 규칙은 함께 검증한다.
4. 고정 카메라 8개의 STANDBY/LIVE와 근접 착석·가죽·얼굴을 A~D에서 비교한다. 보호 에셋 해시와 매니페스트 계약, 실제 GPU 및 브라우저 결과가 확보된 상태에서 사용자에게 통합 여부를 제시한다.

셰이더 비교는 독립 로컬 DB를 사용하는 빌드에 `node docs/world-render-01/check-shader-startup.mjs --origin http://127.0.0.1:3118 --manifest public/world/art-03/manifest.json --output .data/world-render-01/stabilization/shader-startup`으로 실행한다. 브라우저 검증은 기존 `check-finish-functional.mjs`를 사용한다. 두 계정의 공동 청취와 공연자 계단 검사는 각자 비어 있는 트랙 저장소와 격리 DB에서 시작한다.
