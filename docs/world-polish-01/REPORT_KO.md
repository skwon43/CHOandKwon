# WORLD-POLISH-01 · SUBLEVEL 01 로컬 검수

기준은 `codex/world-art-03`의 `4a15f1741b2e26bff897effeeba88e9f4483266d`이다. `codex/world-polish-01`은 이 커밋에서 분기한다. 로컬 3D 모드에서 기존 `/venue`의 ART-03 매니페스트를 사용한다.

## 공간과 장식

중앙홀에서 폭이 넓은 홀 쪽 통로와 무대 쪽 좁은 통로를 통해 양쪽 0.45 m 높이의 라운지로 갈 수 있다. 네 경사로는 3 m 구간에서 최대 0.45 m 상승한다. 기존 계단과 종방향 1:12 경사로를 유지했다. 경사로 옆 단차와 데크의 닫힌 구간은 메시와 충돌체를 함께 만들었다. 바 뒤 0.358 m 진열 공간 양끝에 가드를 설치해 관객 동선을 구분했다. 서버와 렌더러는 같은 보행 계획을 사용한다. 카메라는 경사면 높이를 추적하고 원격 B-03의 발은 원격 보간 좌표의 보행면을 따른다.

기존 실내 디자인을 바탕으로 가죽, 쿠션, 콘크리트, 금속, 유리 및 발광 마감 25개를 조정했다. 반복 가구의 메시 공유와 31개 좌석의 ID, 쿠션 피벗, 접근점, 기립점은 기존 값을 사용한다. Blender Cycles로 네 경사로 포함 59개 수신 표면을 1024×1024, 24 samples로 베이크했다. 램프와 실내 간접광은 기존 atlas UV 경로를 사용한다. 카운터와 소파 아래의 조명 기구는 두 개의 배치로 렌더링한다.

## 무대와 그래픽 품질

서버 공연 시계의 진행률로 STANDBY, LIVE, PEAK를 선택한다. 켜짐과 밝기 변화는 시간에 따라 보간한다. LED는 Energy Flow, Geometric Tunnel, Particle Flow, Spectrum Style을 순환한다. 네 패턴은 모두 절차적 시각 효과다. LED의 UV 표면은 추후 아티스트와 곡명 표시에도 사용할 수 있다. 설정에서 무대 움직임과 자극 강도를 줄일 수 있다. 시스템의 모션 설정도 따른다.

| 품질 | 최대 빛기둥 | 동적 스포트라이트 | 조명 변환 갱신 |
| --- | ---: | ---: | --- |
| LOW | 2 | 0 | 최대 24 Hz |
| BALANCED | 4 | 2 | 최대 36 Hz |
| HIGH | 7 | 4 | 렌더 프레임마다 |
| AUTO | 2–4 | 0–2 | 기존 해상도 단계에 연동 |

HIGH는 환경 반사와 LED 디테일을 높인다. 현재 그래픽 설정은 기존 두 렌더 패스를 사용한다. 아바타의 무대 쪽 윤곽광을 강화하고 두 라운지를 덮는 앰버 보조광을 배치했다. 바닥과 좌석의 접촉 그림자는 인스턴스 드로 한 번으로 그린다. LOW와 BALANCED의 중거리 군중은 기존 원거리 메시 간소화를 재사용한다.

## 로컬 실행

Node.js와 잠금 파일을 사용한다. 환경 변수를 격리한 로컬 PowerShell에서 다음을 실행하고 `http://127.0.0.1:3101/venue`에서 새 로컬 계정을 만든다.

```powershell
if (-not (Test-Path node_modules)) { npm.cmd ci }
$env:WORLD_LOCAL_PREVIEW = '1'
$env:BETTER_AUTH_URL = 'http://127.0.0.1:3101'
$env:BETTER_AUTH_SECRET = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
$env:KC_DATABASE_FILE = '.data/world-polish-review/postgres.tar.gz'
$env:KC_TRACK_STORAGE_DIR = '.data/world-polish-review/tracks'
$env:KC_MEDIA_STORAGE_DIR = '.data/world-polish-review/artwork'
npm.cmd run dev -- --webpack --port 3101
```

`DATABASE_URL`, `POSTGRES_URL`, `SUPABASE_DATABASE_URL` 환경 변수가 비어 있는 세션을 사용한다. 테스트 데이터베이스, 트랙, 아트워크는 워크트리의 `.data/world-polish-review`에 생성된다. 설정의 품질 메뉴에서 LOW, BALANCED, HIGH, AUTO를 선택한다. 입력은 WASD, 마우스 카메라, E 착석·기립을 사용한다.

## 검증 재실행

```powershell
npm.cmd test
npm.cmd run typecheck
node docs/world-art-03/verify-movement.mjs --output docs/world-polish-01/evidence/geometry-routes.json
node docs/world-art-03/check-venue-integration.mjs --only polish --turbopack --review --output docs/world-polish-01/evidence/comparison.json
```

벤치마크는 루프백 Next.js와 임시 PGlite를 사용한다. Chrome과 Edge의 인증 2인, 합성 관객 0·2·10·30·50인을 따로 기록한다. 732×470 및 936×624 BALANCED의 예열 후 90프레임 간격을 세 번 수집한다. 입장 직후의 첫 45개 프레임 간격도 개별 기록한다. FPS는 반복별 FPS의 중앙값이다. CPU 수치는 렌더 콜백 벽시계 시간, GPU 수치는 지원이 확인된 WebGL2 타이머 쿼리 결과다. 텍스처 메모리 추정에는 계측된 WebGL2 텍스처 할당을 사용한다. 운영 인프라와 분리된 로컬 검수다.

[보행·권한·좌석 접근 및 기립 위치 검증 자료](evidence/geometry-routes.json)

## Iris Xe 렌더링 비교

ANGLE의 Intel Iris Xe Direct3D11 하드웨어에서 측정했다. 표는 기준에서 개선으로 바뀐 수치를 표시한다. 브라우저 버전, GPU 모델과 프레임별 원자료는 JSON에 포함한다. 텍스처는 확인 가능한 WebGL2 텍스처 할당의 추정치다. [비교 원자료](evidence/comparison.json)

### 실제 인증 2인

| 렌더 버퍼 | 브라우저 | FPS | 프레임 p95 ms | CPU 중간값 ms | GPU 중간값 ms | 텍스처 MiB |
| --- | --- | --- | --- | --- | --- | --- |
| 732×470 | Chrome | 60.00 → 53.46 | 16.80 → 33.30 | 9.00 → 7.40 | 4.94 → 4.06 | 74.08 → 70.58 |
| 732×470 | Edge | 60.00 → 49.54 | 16.80 → 50.00 | 9.30 → 7.70 | 9.96 → 8.96 | 74.08 → 70.58 |
| 936×624 | Chrome | 50.47 → 59.34 | 33.40 → 16.80 | 7.90 → 9.30 | 8.40 → 5.77 | 74.08 → 70.58 |
| 936×624 | Edge | 50.94 → 58.69 | 33.40 → 16.80 | 8.90 → 10.50 | 9.01 → 10.29 | 74.08 → 70.58 |

### 합성 관객

| 렌더 버퍼 | 인원 | FPS | 프레임 p95 ms | CPU 중간값 ms | GPU 중간값 ms | 드로콜 | 삼각형 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 732×470 | 10 | 54.55 → 46.15 | 33.30 → 33.40 | 11.10 → 14.30 | 7.82 → 7.29 | 372.00 → 391.00 | 431706.00 → 428673.00 |
| 732×470 | 30 | 38.85 → 30.51 | 33.60 → 49.90 | 13.80 → 17.40 | 13.57 → 16.36 | 447.00 → 466.00 | 1153066.00 → 1088608.00 |
| 732×470 | 50 | 29.51 → 29.19 | 50.10 → 50.00 | 17.90 → 21.90 | 15.58 → 13.23 | 537.00 → 556.00 | 1853871.00 → 1748543.00 |
| 936×624 | 10 | 42.52 → 43.90 | 33.40 → 33.40 | 11.80 → 13.10 | 12.97 → 8.44 | 372.00 → 391.00 | 431706.00 → 428673.00 |
| 936×624 | 30 | 33.75 → 27.14 | 33.60 → 50.00 | 15.20 → 17.50 | 15.08 → 19.92 | 447.00 → 466.00 | 1153066.00 → 1088608.00 |
| 936×624 | 50 | 27.27 → 22.04 | 50.10 → 50.20 | 20.20 → 23.90 | 17.59 → 22.04 | 522.00 → 541.00 | 1874426.00 → 1748543.00 |

### 품질별 합성 관객 30인

| 품질 | 개선판 버퍼 | FPS | GPU 중간값 ms | 개선판 텍스처 MiB |
| --- | --- | --- | --- | --- |
| LOW | 720×480 | 40.00 → 43.90 | 12.12 → 9.12 | 71.30 |
| BALANCED | 936×624 | 30.17 → 27.14 | 15.82 → 19.65 | 71.30 |
| HIGH | 1440×960 | 19.93 → 20.15 | 27.81 → 20.62 | 71.88 |
| AUTO | 936×624 | 30.51 → 30.00 | 14.69 → 10.80 | 71.88 |

### BALANCED 효과별 GPU 시간

936×624, 합성 관객 30인, LIVE 프리셋에서 빛기둥, 스포트라이트, LED를 개별로 토글했다. 효과가 동시에 실행되는 비용은 all 행에 기록했다.

| 효과 | FPS | CPU 중간값 ms | GPU 중간값 ms | 드로콜 |
| --- | --- | --- | --- | --- |
| off | 31.21 | 21.50 | 12.28 | 520 |
| beams | 28.42 | 20.00 | 17.00 | 526 |
| spotlights | 27.00 | 24.80 | 11.93 | 520 |
| display | 26.09 | 27.00 | 10.66 | 520 |
| all | 24.89 | 25.40 | 11.69 | 526 |

### 732×470 입장 직후

버전별로 Chrome과 Edge 프로세스를 새로 시작했다. 초기 프레임 p95와 가장 긴 프레임을 함께 기록했다. WebGL 호출 시간은 첫 세 번의 렌더 콜백에서 측정했다. [초기 WebGL 추적](evidence/startup-trace.json)

| 버전 | 브라우저 | 마지막 월드 응답 s | 첫 렌더 제출 s | 초기 p95 ms | 최대 간격 ms | 가장 긴 WebGL 호출 합계 |
| --- | --- | --- | --- | --- | --- | --- |
| 기준 | Chrome | 5.94 | 13.27 | 33.40 | 7316.60 | getProgramInfoLog 6371.60 ms |
| 기준 | Edge | 8.77 | 19.01 | 83.30 | 10233.30 | getProgramInfoLog 8777.50 ms |
| 개선 | Chrome | 7.35 | 11.11 | 16.90 | 1316.70 | getProgramInfoLog 1089.80 ms |
| 개선 | Edge | 10.84 | 15.73 | 66.70 | 1649.90 | getProgramInfoLog 1272.30 ms |


### 50인 비교 목표

936×624 BALANCED 합성 50인에서 GPU 쿼리를 제외하고 역사적 FPS 시험을 다시 실행했다. 중앙값은 기준 26.09 FPS, 개선 26.72 FPS였다. 두 결과 모두 기존 기록 45.38 FPS에 미달했다. GPU 쿼리를 포함한 전체 행렬에서는 기준 27.27 FPS, 개선 22.04 FPS였으며 732×470 인증 2인도 기준보다 낮았다. CPU·GPU 시간 및 기본 해상도의 조건별 차이를 후속 최적화 기준으로 사용한다. [50인 반복 원자료](evidence/historical-50.json)

### 입장 지연의 위치

732×470 기준판에서 첫 세 렌더 콜백의 `getProgramInfoLog` 합계가 Chrome 6.37초, Edge 8.78초였다. 브라우저가 병렬 셰이더 컴파일을 지원하면 3D 화면을 처음 제출하기 전에 공연장과 아바타 패스의 셰이더를 준비하도록 했다. 독립 실행에서 최대 초기 프레임 간격은 Chrome 7.32초에서 1.32초, Edge 10.23초에서 1.65초가 됐다. 첫 화면 제출까지 걸린 시간은 각각 13.27초에서 11.11초, 19.01초에서 15.73초로 줄었다.


## 자동 검증과 제한 사항

전체 Vitest 276개를 실행했다. 후속 카메라 변경에 대한 이동·좌석 검증 22개와 아바타·품질 변경에 대한 표적 검증 16개가 통과했다. 최종 Next.js 프로덕션 빌드의 TypeScript 검사가 통과했다. 31개 좌석의 서버 착석·기립, 공개 경로 12개, 무대의 공연자 접근과 관객 경계를 자동 검증했다. 기능 브라우저 검증과 프레임 측정은 같은 PC의 Chrome·Edge 로컬 환경에서 수행했다. 모바일 실기기와 다중 PC 실시간 부하는 후속 검수 항목이다.

## 운영 비용과 다음 검수

서버·DB·릴레이 증설 없이 기존 엔드포인트와 정적 자산을 사용한다. 개선판의 GLB는 11,214,196 B이고 새 라이트맵은 786,679 B다. 매니페스트의 전체 자산 합계는 16,775,077 B에서 17,168,241 B로 2.34% 증가했다. 모델 해시와 자산 바이트는 `public/world/art-03/manifest.json`에서 확인할 수 있다. 다음 검수는 사용자 장비의 실제 플레이, 모션 감소 모드와 화면의 가독성 확인이다.


## 실제 두 계정 확인

- 936×624의 인증 브라우저 두 개에서 상대 아바타의 이동을 양방향으로 받았다. 생성한 220 Hz WAV에 늦게 합류한 브라우저는 12.81초 지점에서 재생했다. 두 재생 위치의 시간 보정 후 차이는 8.08 ms였고, 한쪽의 음소거와 일시정지 동안 공동 무대 시계가 전진했다. [멀티플레이와 음악 원자료](evidence/comparison.json)
- 최종 로컬 서버의 실제 인증 두 계정이 채팅을 전송하고 수신했으며 두 요청 모두 HTTP 200이었다. 초기 개선판은 상대 채팅 행과 말풍선 표시까지 통과했다. 이후 최종 렌더링 빌드의 브라우저 채팅 재검증에서는 입력 응답과 말풍선 표시를 확인하는 동안 시간 제한을 넘겼다. [최종 채팅 전송·수신](evidence/chat-http.json)
- 브라우저에서 서쪽 라운지에 오르는 장면을 캡처했다. 관찰자에서 원격 아바타의 렌더링 발 높이와 서버 높이가 모두 0.45 m로 기록됐다. [서쪽 라운지 화면](evidence/traversal-west-hall.png)


- 라운지 경사로의 양방향 보행과 카메라 시야는 두 라운지의 자동 경로·카메라 테스트에서 통과했다. 실제 키보드 시험에서는 서쪽 착지 이후 하강 목표에서 로컬 예측 좌표가 서버 위치로 보정됐으며, 동쪽까지 연속 완주하는 브라우저 시나리오는 통과 판정을 보류했다. [두 계정 착지 로그](evidence/functional.json) · [브라우저 경로 재검증](evidence/traversal-browser.json)

검수 서버의 `/api/venue/identity`는 로컬 모드를 응답했고, 로그아웃 상태의 `/venue`는 인증 화면으로 이동했다. [로컬 플레이](http://127.0.0.1:3101/venue)

## 이미지와 영상

| 항목 | 로컬 `/venue` 캡처 |
| --- | --- |
| 인증 2인 기준 화면 | [기준 732×470](evidence/venue-polish-baseline-732x470-authenticated.png) · [개선 732×470](evidence/venue-polish-candidate-732x470-authenticated.png) |
| 인증 2인 기준 화면 | [기준 936×624](evidence/venue-polish-baseline-936x624-authenticated.png) · [개선 936×624](evidence/venue-polish-candidate-936x624-authenticated.png) |
| 공간 | [전체](evidence/polish-candidate-overview.png) · [입구](evidence/polish-candidate-entrance.png) · [중앙홀](evidence/polish-candidate-hall.png) |
| 디테일 | [무대](evidence/polish-candidate-stage.png) · [라운지](evidence/polish-candidate-lounge.png) · [바](evidence/polish-candidate-bar.png) |
| 조명 | [STANDBY](evidence/polish-candidate-standby.png) · [LIVE](evidence/polish-candidate-live.png) · [PEAK](evidence/polish-candidate-peak.png) · [저자극 설정](evidence/polish-candidate-reduced-motion.png) |
| 실제 움직임 | [조명과 네 가지 LED 패턴 WebM](evidence/polish-candidate-stage-motion.webm) |

인증 화면은 기본 카메라에서 캡처했다. 공간과 조명 디테일은 검수용 카메라로 촬영했다. 캡처 스타일은 상세 이미지에서 오버레이를 숨긴다.

## 로컬 커밋

| 단계 | 커밋 |
| --- | --- |
| A 기준선 | `e1f0fa2` |
| B 보행·경계·카메라 | `e1b08f5`, `41e5f07` |
| C 가구·재질 | `939c7ab` |
| D 베이크 | `83b4bf9` |
| E 무대·LED | `3441f8b` |
| F 품질·관중·예열 | `41100a4`, `e87c0ff`, `248649b` |
| G 통합 검수 | 이 보고서가 포함된 커밋 |

[전체 변경 파일](CHANGED_FILES.txt)
