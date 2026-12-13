# WORLD-BLENDER-01 · 라운지와 무대 렌더링 마감

기준 커밋은 `6114c2ba5abc93ce72ab79a1e62f08655970bff4`다. 로컬 `/venue`에서 B(80%) 환경광을 기본으로 사용한다. 이번 변경은 WestSofa3 시범 구역, 기존 천장 암부, 무대 빔 합성의 검수판이다. Gate D의 다른 라운지·바·건축·무대 자산 적용은 시각 승인 대기 상태다.

## 라운지의 빛이 약했던 이유

아틀라스 단독 보기는 UV1에서 샘플링한 색과 조도 배치를 보여준다. PBR 합성은 아틀라스 조도를 Base Color 및 금속성에 따른 확산 반사율과 함께 평가한다. 검은 가죽과 돌에서는 표면이 반사하는 앰버 빛이 약해지며, 중성 환경 확산광과 반사도 앰버의 상대 대비를 낮춘다. UV1과 색 공간이 정상이어도 아틀라스 단독 화면과 최종 화면의 밝기는 달라진다.

WestSofa3의 가죽과 봉제선, WestTable3의 돌 상판에 한해 재질별로 베이크된 확산광을 보정했다. 가죽·봉제선은 ×2.45, 돌 상판은 ×1.45다. 콘크리트 천장 두 수광면에는 ×0.72 라이트맵 강도와 ×0.81 선형 알베도를 적용했다. 기존 텍스처와 색 공간, UV1, 환경광 기준, 노출 및 재질 반사 계산을 사용한다. 베이크를 대체하는 기존 직접광은 로더에서 숨긴다. 이 마감의 Blender 이미지는 같은 카메라에서 Cycles의 물리 조명을 보여주며, 웹은 ACES와 아틀라스 기반 PBR 합성을 사용한다.

소파 가죽·봉제선의 면적 가중 p95 베이크 확산광은 선형 휘도 `0.00102 → 0.00249`, 상판은 `0.00381 → 0.00552`로 계산됐다. 이 값은 UV1 삼각형 중심에서 샘플링한 베이크 항의 추정치다. 웹 화면의 밝기에는 다른 조명과 ACES 합성도 포함된다. [수광면 원자료](evidence/finishing/receiver-diffuse-audit.json)

로컬 진단으로 Base Color, UV1 아틀라스, 베이크 광과 재질의 합성, 환경 확산광, 환경 반사, 실시간 실내 직접광, Emissive, 빔, 바닥 반사, 톤 매핑을 비교한다. 아바타는 별도 조명 패스에서 렌더링한다. `/venue`의 톤 매핑은 재질 셰이더의 ACES 단계이며, 이 프로덕션 경로에 별도 전체 화면 후처리 패스는 없다.

## 빔의 중첩과 조명 종료

DJ 시점에서 교차 빔이 화면상 RGB를 더해 백색을 만들던 합성 경로를 프리멀티플라이드 알파의 source-over로 바꿨다. 출력 색과 불투명도에 상한을 적용하고 카메라 근처에서 부드럽게 감쇠한다. 빔 축은 기존 불투명 구조 메시의 교점에서 끝나며, 바닥 투영은 그 접점을 따라간다. 불투명 메시가 빔 표면을 가리는 깊이 테스트를 유지한다. 조명 스케줄, LED, 개인 음소거, 그래픽 품질 및 저자극 설정은 기존 `/venue` 경로를 사용한다.

REF-07, HIGH, 1536×864, B 80%, LIVE 3.2초에서 동일한 중앙홀 바닥 111,585픽셀의 각 RGB가 모두 245 이상인 픽셀이 `9,877 → 0`개로 줄었다. 개선판은 LIVE 0.8·6.4·9.6·12.8·19.2초와 동일 구도의 STANDBY·PEAK 샘플에서도 이 영역의 기준 초과 픽셀이 0개였다. 지표는 지정한 영역과 위상에 한정한다.

## Intel Iris Xe 효과별 성능

Windows Chrome과 ANGLE D3D11에서 HIGH, 936×624, DPR 1, REF-07, LIVE 3.2초, Energy Flow, B 80%를 고정했다. 인증 브라우저 한 개에 동일한 좌표와 클립의 합성 B-03 50인(근거리 18, 중거리 32)을 배치했다. 항목마다 24프레임 예열 후 48개 프레임 간격을 세 번 기록했다. CPU는 렌더 콜백의 벽시계, GPU는 WebGL 타이머 쿼리의 제출 시간이다. 표는 반복별 통계의 중앙값이다.

| 개선판 HIGH | FPS | 프레임 p95 (ms) | CPU (ms) | GPU (ms) | 드로콜 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 전체, 포즈 고정 | 46.44 | 33.4 | 8.6 | 14.22 | 565 |
| 빔 끔 | 45.71 | 33.4 | 8.2 | 13.88 | 564 |
| 절차적 LED 끔 | 47.99 | 33.4 | 9.2 | 14.93 | 565 |
| 바닥 반사 끔 | 50.53 | 33.4 | 8.9 | 13.00 | 564 |
| 바닥 투영 끔 | 44.31 | 33.4 | 9.4 | 14.35 | 564 |
| 물리 스폿 끔 | 46.45 | 33.4 | 7.7 | 14.54 | 565 |
| 라이트맵 끔 | 48.82 | 33.4 | 7.6 | 14.07 | 565 |
| 투명 소품 끔 | 50.52 | 33.4 | 7.1 | 14.00 | 549 |
| ACES 톤 매핑 끔 | 49.66 | 33.4 | 7.7 | 13.61 | 565 |
| 아바타 패스 끔 | 60.00 | 16.8 | 4.8 | 7.81 | 279 |
| 전체, 애니메이션 진행 | 49.65 | 33.4 | 8.1 | 13.82 | 565 |

아바타 렌더링의 비용이 가장 컸다. 렌더에서 빼면 1,904,190개에서 100,190개 삼각형으로 줄며, GPU 중앙값은 6.41ms 줄었다. 포즈 고정에서도 스키닝 계산과 일부 틱을 사용하므로 두 전체 행의 차이를 애니메이션 비용으로 해석할 수 없다. 빔 토글에는 해당 렌더 묶음의 무빙헤드 일부가 함께 들어간다. LED를 끄면 GLB의 정적 표시가 보인다. 작은 GPU 차이는 반복 편차와 겹치므로 효과 제거에 따른 절감값으로 확정하지 않았다. 첫 전체 스냅샷의 텍스처 저장량 추정치는 약 77.08MiB였다. [개선판 원자료](evidence/finishing/performance-after.json)

| 기준과 개선, 애니메이션 진행 | FPS | 프레임 p95 (ms) | CPU (ms) | GPU (ms) | 드로콜 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 기준 `6114c2b`, HIGH DJ | 52.36 | 33.3 | 7.8 | 12.69 | 565 |
| 마감판, HIGH DJ | 49.65 | 33.4 | 8.1 | 13.82 | 565 |
| 기준 `6114c2b`, BALANCED 입구 | 60.00 | 16.8 | 5.5 | 9.43 | 421 |
| 마감판, BALANCED 입구 | 60.00 | 16.8 | 8.0 | 9.96 | 451 |

HIGH DJ에서 약 2.71 FPS 하락과 GPU 중앙값 1.13ms 증가를 관측했다. 빔과 바닥 반사, LED를 기본 설정에 그대로 두었다. 빌드와 겹친 기준판 첫 실행은 비교 표에서 제외했고 그 원자료는 별도로 보관했다. [기준판 원자료](evidence/finishing/performance-before.json) · [빌드 중 기준판 측정](evidence/finishing/performance-before-during-build.json)

BALANCED 비교는 입구 추적 카메라, 936×624, STANDBY, 환경광 100%, 45프레임 예열 및 90프레임 간격 3회로 WORLD-VISUAL-01의 설정을 되살렸다. 당시 55.672 FPS는 404 드로콜, 1,095,688개 삼각형, 근거리 8인 조건이었다. 이번 기준판은 421 드로콜, 1,100,524개 삼각형, 근거리 8인, 마감판은 451 드로콜, 1,137,898개 삼각형, 근거리 10인이 집계됐다. 두 빌드가 모니터 주사율 부근에 도달했으나 관측된 아바타 LOD와 렌더 부하는 서로 달랐다. 이 수치와 HIGH DJ 수치로 55.67 FPS의 완전 동일 재현을 판정하지 않았다. [WORLD-VISUAL-01 원자료](../world-visual-01/evidence/candidate-performance.json)

## 검수 환경

검수 진입 주소는 [로컬 `/venue`](http://127.0.0.1:3110/venue)다. 고정 카메라와 밝기 비교는 [로컬 진단 탭](http://127.0.0.1:3110/venue?worldDiagnostics=1)에서 실행했다. 모델과 UV1은 기준의 `16fd4ebf18989c70553ddc9278b3f823edc3aabdc5f55538024c64a6fe58775a` GLB를 사용한다. 모델, 보행 계획, 라이트맵과 설정, 좌석과 무대 데이터, B-03의 매니페스트 합계는 두 판 모두 18,297,538바이트다. 브라우저 번들 전송량과 초기 로딩 시간은 이 합계에 포함되지 않는다.

### 화면과 영상

- 원본 Figma 8장, 기준 WebGL, Blender Cycles, 마감 WebGL을 나란히 볼 수 있다. 웹은 1536×864 HIGH, B 80%, STANDBY/Energy Flow 3.2초를 두 판에서 고정했다. Cycles는 1024×576, 8샘플, AgX로 렌더링했다. [고정 카메라 8개 비교](evidence/finishing/finish-overview.jpg) · [웹 기준 촬영 기록](evidence/finishing/before-capture.json) · [웹 마감 촬영 기록](evidence/finishing/after-capture.json) · [Cycles 렌더 기록](evidence/finishing/cycles-render-audit.json)
- WestSofa3 가죽과 봉제선, 테이블과 램프, 바, 천장, 바닥, 실제 B-03 착석과 눈높이를 비교한다. 램프의 국부 수광과 테이블 엣지는 읽히지만 참조의 강한 광택과 테이블 아래의 복잡한 반사, 라운지 전역의 연속 앰버 라인은 남은 시각 차이다. [재질·착석 근접 비교](evidence/finishing/finish-details.jpg) · [마감판 착석 원자료](evidence/finishing/after-west-sofa-seat.json)
- 무대 색과 빔은 유지되고, 정적 Cycles 화면과 WebGL의 움직이는 빔·반사 표현이 다르다. 18.53초 영상은 실제 브라우저 검수 모드에서 STANDBY, LIVE, PEAK와 세 LED 패턴을 실행한 기록이다. [DJ 시점 비교](evidence/finishing/finish-dj-phases.jpg) · [효과별 픽셀 원자료](evidence/finishing/finish-dj-pixels.json) · [조명 및 LED 영상](evidence/finishing/stage-motion.webm)
- 정적 합성과 무대 효과를 분리한 28개 장면을 최종 로컬 브라우저에서 촬영했다. 이 촬영에서 셰이더 컴파일 오류가 없었다. [렌더링 요소 비교](evidence/finishing/finish-render-layers.jpg) · [촬영 조건과 원자료](evidence/finishing/finish-diagnostics.json)

### 실제 플레이 회귀

- Chrome과 Edge의 인증 계정 두 개가 좌우 라운지 경사로를 왕복했다. 반대편 브라우저도 양쪽 상단 `0.45m`와 중앙홀 `0.00m`를 확인했다. 관객 경계 충돌과 원격 `FrontLoungeRear-05` 착석·해제도 확인했다. [보행 화면](evidence/finishing/finish-traversal.jpg) · [멀티플레이 원자료](evidence/finishing/finish-functional.json)
- 실제 WASD와 E로 `WestSofa3-01`에서 `sitting → seated → standing → released`를 확인했다. 31개 좌석 전체의 기존 ID 및 접근·기립 경로는 자동 회귀 검사를 거쳤다. [착석 원자료](evidence/finishing/after-west-sofa-seat.json)
- 두 계정에서 서로 이동을 보고, 채팅 POST 200과 상대 로그·말풍선을 확인했다. 별도의 전달 검사에서도 여섯 메시지가 도착했다. 원본 테스트 음원은 25.36초에 늦게 합류했고 편차는 약 100ms였다. 한쪽의 음소거·일시정지 중에도 공동 무대 시계는 이어졌다. [채팅 전달 원자료](evidence/finishing/finish-chat-delivery.json) · [공동 음악 원자료](evidence/finishing/finish-shared-audio.json)

Webpack 프로덕션 빌드와 TypeScript 검사, 변경한 런타임 및 테스트 파일 7개의 Biome 검사, 전체 Vitest 44개 파일의 테스트 285개가 통과했다. 첫 전체 Vitest 실행에서 빌드와 Cycles 렌더가 겹쳐 PGlite 테스트 4개가 시간 초과됐다. 검수 실행이 끝난 뒤 워커 2개로 다시 실행해 통과를 확인했다.

### 변경 파일

| 범위 | 파일 |
| --- | --- |
| 웹 재질과 진단 | `src/venue/preview-assets.ts`, `src/venue/preview-scene.ts`, `src/venue/world-lightmap-review.ts` |
| 무대 빔 | `src/venue/world-stage-effects.ts`, `src/venue/world-stage-lighting.ts` |
| Blender | `docs/world-blender-01/review_scene.py` |
| 회귀 | `tests/world-lightmap-review.test.ts`, `tests/world-stage-lighting.test.ts` |
| 촬영·기능 검수 | `docs/world-blender-01/finishing-cameras.json`, `finish-diagnostics.mjs`, `compare-finish.mjs`, `check-finish-functional.mjs`, `docs/world-visual-01/capture-cameras.mjs`, `docs/world-visual-01/verify-seated-view.mjs`, `docs/world-polish-01/verify-traversal.mjs` |
| 계측과 문서 | `docs/world-art-03/check-venue-integration.mjs`, `docs/world-blender-01/evidence/finishing/`, `ROADMAP.md`, `DECISIONS.md` |

### 재현 명령

같은 워크트리의 로컬 DB·저장소를 쓰도록 [프로덕션 검수 설정](REVIEW_KO.md)을 적용한 뒤, 기준 SHA의 로컬 서버와 현재 빌드를 각각 실행한다. 아래 명령의 `3106`은 기준 서버, `3110`은 수정된 진단을 포함한 서버다.

```powershell
$capture = 'docs/world-visual-01/capture-cameras.mjs'
$cameras = 'docs/world-blender-01/finishing-cameras.json'
$data = '.data/world-blender-01'
node $capture --origin http://127.0.0.1:3106 --output "$data/finishing/before" --expected-commit 6114c2ba5abc93ce72ab79a1e62f08655970bff4 --camera-pack $cameras --stage-preset STANDBY --environment-scale 0.8 --freeze-stage-phase --west-sofa --seated-pov --strict-rendering
node $capture --origin http://127.0.0.1:3110 --output "$data/finishing/after" --expected-manifest public/world/art-03/manifest.json --camera-pack $cameras --stage-preset STANDBY --environment-scale 0.8 --freeze-stage-phase --west-sofa --seated-pov --record-stage --finish-diagnostics --strict-rendering
blender -b --python docs/world-blender-01/review_scene.py -- --model public/world/underground_club_art_03.glb --output "$data/finish/blender" --camera-pack $cameras --environment 0.8 --ceiling-albedo 0.81 --width 1024 --samples 8 --views REF-01 REF-02 REF-03 REF-04 REF-05 REF-06 REF-07 REF-08 --save
node docs/world-blender-01/compare-finish.mjs --input "$data/finishing" --cycles-dir "$data/finish/blender"
node docs/world-art-03/check-venue-integration.mjs --only polish-baseline --pilot-origin http://127.0.0.1:3106 --pilot-ref 6114c2ba5abc93ce72ab79a1e62f08655970bff4 --finish-effects --output "$data/finish/performance-before.json"
node docs/world-art-03/check-venue-integration.mjs --only polish-candidate --pilot-origin http://127.0.0.1:3110 --pilot-manifest public/world/art-03/manifest.json --finish-effects --output "$data/finish/performance-after.json"
```
