# WORLD-RENDER-01 · Gate F 기술 검수

기준은 `codex/world-blender-01`의 `8cadd46e2bb65c96eb2416479754bda237460ba9`다. 기존 SUBLEVEL 01을 [로컬 /venue](http://127.0.0.1:3114/venue)에서 검수한다. 기준 웹은 [3112의 /venue](http://127.0.0.1:3112/venue)다. 두 서버는 각각 루프백의 로컬 계정과 저장소를 사용한다.

## 소파 아래 라이트맵

98개 수광 오브젝트와 237개 프리미티브의 기존 UV1을 삼각형 단위로 검사했다. 1024×1024의 월드 면적 가중 중앙값은 6.05 texels/m였고 같은 UV 배치의 2048에서는 12.11 texels/m다. 기존 아틀라스에서 삼각형 내부 텍셀의 중복은 0개였으며 서로 다른 차트가 4px 이내에서 만나는 경우도 없었다.

WestSofa3의 기존 스트립은 바닥에서 6.5cm 위에 놓인 폭 3.2cm의 면광원이었다. 같은 바닥 차트 안에서도 원본 RGB가 `[0,0,0] → [255,192,120] → [255,255,184] → [32,25,17]`로 뛰었다. 밝은 영역 폭은 1024와 같은 UV의 2048에서 모두 한 텍셀보다 좁았다. 삼중 선형 필터링은 이미 구워진 포화를 더 넓게 보이게 했다. 실제 웹에서 밉맵과 실시간 직접광을 각각 끈 경우에도 밝은 얼룩이 남았다.

| 대표 라운지 비교 | 샘플 | 소파 앞 바닥의 p10/중앙값 | 보행면 쪽 중앙 휘도 |
| --- | ---: | ---: | ---: |
| 기존 UV 1024 | 8 | 0.119 | 0.077 |
| 기존 UV 2048 | 8 | 0.319 | 0.107 |
| 라운지 전용 UV 1024 | 8 | 0.060 | 0.077 |
| 라운지 전용 UV 1024 | 24 | 0.339 | 0.094 |
| 라운지 전용 UV 1024, 차트 영역 필터 | 24 | 0.346 | 0.088 |
| 라운지 전용 UV 1024, 필터와 넓힌 광원 | 24 | 0.361 | 0.301 |

표는 WestSofa3 앞의 동일한 두 선에서 Cycles 선형 조도를 읽은 대표 구역 실험이다. 2048px나 필터만 적용하면 포화와 음영 편차가 남았다. 좁은 광원을 들어 올려 통로 쪽으로 이동하고 면적을 넓혔을 때 보행면 쪽의 수광이 개선됐다.

최종 베이크는 기존 1024×1024를 상단에 그대로 붙이고, 하단에 새 1024×1024를 배치한 1024×2048 단일 아틀라스다. 중앙홀과 무대 바닥은 기존 조도 텍셀과 재질을 사용한다. 양쪽 라운지 보행 상면은 39.94×44.03 texels/m의 이어진 좌표를 사용한다. 52개 수광 오브젝트를 다시 구웠고 98개/237개의 전체 수광 계약을 유지했다. 고정 여백 0.007은 조각이 많은 최종 장면에서 UV 범위를 넘겼다. 정규 차트의 여백은 0.0025로 되돌렸고 Blender 내보내기와 에셋 설치 양쪽에서 UV 범위를 확인한다.

첫 재베이크에서 바닥 이음새는 이어졌지만 실제 웹에서 좁은 얼룩이 남았다. 라운지 바닥 차트 안에서만 소파 길이 방향으로 광원을 부드럽게 잇고 밝은 점을 감쇠했다. WestSofa3 바로 앞 두 지점의 국소 휘도 변동 RMS는 각각 0.106→0.003, 0.175→0.002로 줄었다. 바닥 차트 밖의 PNG 픽셀은 이 두 번의 재베이크 사이에서 모두 동일했다. [서쪽 소파 최종 비교](evidence/gate-f/lounge-atlas-revision.jpg) · [텍스처 필터와 실시간 직접광 비교](evidence/gate-f/lightmap-sampling.jpg)

## 라운지, 바와 무대

- 기존 소파 메시와 좌판은 보존했다. 넓은 소파 하단 광원과 구역별 낮은 스트립 필, 램프가 주변으로 보내는 확산광을 베이크했다. 바닥의 접촉 명암을 남긴 채 연결된 바닥 차트에서만 노이즈와 밝은 점을 다뤘다.
- 바 뒤판의 발광을 제거하고 각 선반에 면광원을 배치했다. 병의 거칠기와 색을 조정해 선반의 정적 하이라이트가 이어지게 했다. 반복 병은 기존 불투명 배치에 남겼다. 카운터의 기존 유리잔 프리미티브 하나만 단면 투명 처리했다.
- B(80%)와 기존 ACES 노출을 사용한다. 천장 쪽 넓은 바이올렛 반사를 줄였으며, 움직이는 빔을 장비 렌즈의 지름에 맞춰 시작하게 했다. 기존 깊이 가림, 축의 충돌면 종료와 밝기 상한을 유지한다. 스폿의 확산각을 좁혀 승인된 중앙홀 바닥의 큰 반사를 보호한다.
- 네 구역의 정적 반사 프로브와 B-03, 보행 계획, 31개 좌석 앵커, 무대 제어 계약은 기준과 같은 파일이다. 런타임 변경은 공연장 렌더러와 로컬 진단에 국한된다.

## 비교 조건

기존 검수 카메라 여덟 개에서 STANDBY와 LIVE를 각각 3.2초로 고정했다. 웹 비교는 HIGH, B(80%), 1536×864다. Cycles는 768×432로 같은 16:9 시야를 렌더링하고, 같은 카메라, LED 위상, 정적 조명 배치와 입구의 B-03을 사용한다. 두 엔진의 볼륨 적산 및 톤 매핑이 달라 빔의 두께와 접촉광에 차이가 있다. Figma의 강한 무대 조명은 LIVE 비교에서 확인한다.

DJ 시점의 동일한 바닥 영역 111,585픽셀에서 RGB 세 채널이 모두 245 이상인 픽셀은 기준과 후보의 STANDBY·LIVE 모두 0개였다. LIVE에서 sRGB 휘도 p99가 200에서 194로 내려갔다. Cycles의 강한 색 안개와 웹의 가벼운 공기감, Figma 대비 병·잔의 단순한 실루엣은 시각 검수에 남는다. [8개 시점의 기준·후보 웹 화면](evidence/gate-f/paired-eight-views.jpg) · [Cycles와 실제 웹 비교](evidence/gate-f/cycles-web-eight-views.jpg) · [DJ 휘도와 카메라 원자료](evidence/gate-f/comparison-contract.json)

[STANDBY·LIVE·PEAK 조명과 LED 18.47초](evidence/gate-f/stage-motion.webm) · [WestSofa3 접근·착석·기립 5.47초](evidence/gate-f/seated-motion.webm) · [실제 착석 눈높이](evidence/gate-f/Lounge-Seated-POV.png)

## Iris Xe와 초기 로딩

성능은 Intel Iris Xe/ANGLE D3D11, Chrome, DPR 1, WebGL 버퍼 936×624에서 기존 50인 합성 배치를 사용한다. BALANCED는 입구 STANDBY, HIGH는 REF-07 LIVE다. 활성 애니메이션 조건과 포즈를 고정한 효과 분리 실험을 구분한다. 24프레임 예열 뒤 48개 렌더 간격을 각 세 번 수집한다. CPU는 렌더 콜백, GPU는 WebGL 타이머 쿼리다. 텍스처는 WebGL 스토리지 요청을 바탕으로 추정한다. 첫 진입은 따로 측정하며 첫 렌더 간격을 기록에 포함한다.

| 품질 및 조건 | FPS | 프레임 p95 (ms) | CPU (ms) | GPU (ms) | 드로콜 | 삼각형 | 텍스처 MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BALANCED 기준 재측정 | 50.53 | 33.4 | 13.2 | 8.16 | 424 | 1,110,964 | 72.78 |
| BALANCED Gate F | 59.96 | 16.8 | 9.3 | 8.32 | 424 | 1,111,084 | 78.11 |
| HIGH 기준 재측정 | 33.88 | 33.5 | 23.2 | 12.22 | 564 | 1,899,234 | 74.73 |
| HIGH Gate F | 41.14 | 33.5 | 13.2 | 12.31 | 564 | 1,899,454 | 79.98 |

이전 보관 기준은 BALANCED 49.65 FPS, HIGH 42.34 FPS다. 최종 후보 BALANCED는 이를 넘겼고 HIGH는 1.20 FPS 낮았다. 재측정쌍의 아바타 LOD는 BALANCED 근거리 8명·중거리 42명, HIGH 18명·32명으로 같았다. 보관된 BALANCED 실행은 10명·40명이었다. HIGH의 기준 재측정 범위는 31.65–50.52 FPS, 후보는 35.12–41.74 FPS다. 재측정 중앙값 차이를 GPU의 확정 절감량으로 보기는 어렵다. [기준 원자료](evidence/gate-f/performance-baseline.json) · [후보 원자료](evidence/gate-f/performance-candidate.json)

| 입장 계측 | 기준 재측정 | Gate F |
| --- | ---: | ---: |
| 탐색 시작부터 첫 장면까지 | 3,900.8ms | 4,105.3ms |
| 첫 두 렌더 간격 | 916.7ms | 900.1ms |
| 사전 셰이더 준비 | 678.9ms | 659.4ms |
| 초기 프로그램 로그 조회 합계 | 735.6ms | 712.5ms |
| 초기 텍스처 업로드 합계 | 84.5ms | 102.3ms |
| 초기 `/world` 전송 | 13,194,518B | 14,005,600B |

과거 기록의 첫 렌더 간격은 1,099.9ms였다. 이번 후보의 첫 CPU 콜백은 902.0ms였고 첫 WebGL 프로그램 사용 시의 드라이버 조회가 가장 큰 항목이다. 후보의 준비 구간은 에셋 890.2ms, 실내 환경 416.2ms, 구역 반사 171.8ms, 셰이더 준비 659.4ms였다. 초기 프레임 정체가 남았고 탐색부터 첫 장면까지의 단일 관측은 204.5ms 늘었다. 베이크와 모델을 포함한 기본 에셋 묶음은 19,001,331B에서 19,958,747B로 늘었다. 기존 서버와 DB의 운영 구성을 바꾸지 않았다.

### 고정 포즈에서 효과별 계측

| HIGH, REF-07, LIVE | FPS | CPU (ms) | GPU (ms) | 드로콜 |
| --- | ---: | ---: | ---: | ---: |
| 전체 | 35.12 | 17.5 | 17.53 | 564 |
| 빔 끔 | 42.98 | 12.4 | 11.75 | 563 |
| 절차적 LED 끔 | 33.48 | 11.0 | 16.49 | 564 |
| 바닥 반사 끔 | 33.88 | 15.1 | 20.29 | 563 |
| 바닥 투영 끔 | 30.97 | 16.7 | 20.81 | 563 |
| 물리 스폿 끔 | 35.56 | 10.5 | 18.07 | 564 |
| 라이트맵 끔 | 38.92 | 11.9 | 16.08 | 564 |
| 투명 소품 끔 | 30.00 | 14.8 | 20.32 | 555 |
| ACES 끔 | 36.46 | 17.2 | 12.15 | 564 |
| 아바타 메시 숨김 | 59.99 | 8.2 | 6.45 | 278 |
| 애니메이션 진행, 별도 순회 | 48.81 | 13.0 | 11.95 | 564 |

아바타 메시를 숨겼을 때 삼각형은 1,899,454개에서 95,454개로 줄었다. 같은 자세를 사용한 렌더 비교에서 GPU 차이는 약 11.08ms였다. 애니메이션 진행을 따로 측정한 순회가 오히려 빨라 애니메이션 자체의 시간을 이 비교로 구할 수 없다. 작은 효과 간에도 반복 실행 편차가 남았다. 50인 분리 계측과 원자료는 AVATAR-02 담당 채팅에 전달했다. [효과 분리 원자료](evidence/gate-f/performance-effects.json)

## 브라우저와 정적 검증

Webpack 프로덕션 빌드의 TypeScript 확인과 전체 Vitest 286개가 통과했다. JavaScript 도구의 구문, 두 WebM의 디코딩과 Git 차분을 확인했다. Windows에서 Biome 네이티브 실행 파일을 시작하지 못해 해당 린트 결과는 확보하지 못했다.

31개 좌석 ID와 접근·기립 좌표를 전수 비교했고, 163개의 보행·충돌·환경 및 무대 제어 노드 형상을 검증했다. Chrome과 Edge의 실제 인증 세션에서 양측 경사로, 가드 충돌, 원격 이동 및 착석·기립을 확인했다. 두 청취 계정은 같은 로컬 테스트 음원을 재생했고 위치 차이는 70.5ms였다. 개인 음소거·일시정지 중에도 공동 무대 시계가 이어졌다. 채팅과 공연자 권한은 첫 통합 실행의 시간 초과 기록을 남기고 각각 재검증했다. 채팅 클릭과 Enter 모두 서버 응답과 상대 말풍선을 확인했다. 공연자 계정은 관객이 차단되는 같은 계단으로 진입해 서버와 상대 브라우저 양쪽에서 무대 높이 0.75m를 확인했다. [좌석 계약](evidence/gate-f/seat-contract.json) · [브라우저 회귀](evidence/gate-f/functional.json) · [관객과 공연자 접근 화면](evidence/gate-f/stage-access.jpg)

웹 촬영에 사용한 매니페스트와 최종 커밋의 매니페스트는 베이크 JSON의 줄바꿈 정규화로 해시가 다르다. 모델과 이미지, 디코딩한 베이크 설정 및 다른 모든 계약은 동일하다. 성능은 최종 매니페스트에서 측정했다. [촬영판과 최종판의 동등성](evidence/gate-f/capture-release-equivalence.json)

## 재현

기존 루프백 실행에 필요한 환경 변수는 [로컬 검수 설정](../world-blender-01/REVIEW_KO.md)에 있다. 로컬 서버에 분리된 파일 DB를 사용한다.

```powershell
$base = '.data/world-render-01/runtime/public'
$gate = '.data/world-render-01/gate-f'
$blend = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
node docs/world-render-01/gate-f-bar.mjs "$base/world/underground_club_art_03.glb" "$gate/bar-check/underground_club_art_03.glb"
& $blend -b --factory-startup --python-exit-code 1 --python docs/world-render-01/gate_f_bake.py -- --model "$gate/bar-check/underground_club_art_03.glb" --base "$base/world/art-03" --plan "$base/world/art-03/club_plan.json" --output "$gate/baked" --samples 24
node docs/world-render-01/verify-geometry.mjs "$base/world/underground_club_art_03.glb" "$gate/baked/underground_club_art_03.glb"
node docs/world-render-01/install-gate-f.mjs --source "$gate/baked" --baseline $base --public public
node node_modules/vitest/vitest.mjs run --configLoader runner --maxWorkers=2 --testTimeout 30000
```

베이크 실험은 같은 명령에 `--pilot`과 별도의 출력 폴더를 지정한다. `audit_gate_f_uv.py`는 GLB·PNG·메타데이터에서 밀도와 텍셀 프로파일을 출력한다. `gate_f_cycles.py`는 원본 고정 카메라의 Cycles 렌더를 생성한다. `capture-cameras.mjs --paired-stage`는 실제 웹에서 동일한 상태의 이미지를 만든다. `compare-gate-f.mjs`는 이미지 해시와 촬영 상태, 기준·개선 자산 계약과 하이라이트 범위를 확인한다.
