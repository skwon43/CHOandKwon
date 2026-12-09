# WORLD-RENDER-01 · SUBLEVEL 01 Gate D/E 검수

기준은 `codex/world-blender-01`의 `e55979cbd964f984ea88351c64fc2b56ee274be0`다. 기존 공연장 모델을 바탕으로 가구와 장비를 교체하고, 정적 조명을 다시 베이크했다. 새 시각 결과는 [로컬 `/venue`](http://127.0.0.1:3112/venue)에서 검수한다.

## 대표 라운지 제작 방식

- A는 기준 커밋의 실제 `/venue`다. B는 기준 렌더러에서 `WestSofa3` 메시만 교체했다. B의 새 표면은 기존 표면의 가까운 삼각형에서 UV1을 옮겨 기존 PNG, 머티리얼과 실시간 조명을 사용한다. A와 B는 카메라, 렌더 버퍼, 환경광 B(80%), STANDBY 3.2초를 고정했다.
- C는 같은 새 소파와 함께 전체 인테리어, UV1, Cycles 베이크 및 구역별 반사를 적용한다. C 안에서 라이트맵과 반사 토글을 다시 비교해 조명과 반사의 기여를 확인했다. B의 UV1 전사는 새 메시의 곡면에서 기존 텍셀을 보간하므로 전체 베이크에서 생기는 수광 위치 차이까지 분리한다.
- 상업 사용, 수정 및 배포 조항을 검토한 뒤, 기존 좌판 높이와 통행 폭에 맞춘 원본을 Blender에서 제작했다. 소파 가죽과 석재는 기존 PBR 이미지를 재사용하고 작은 DJ 조작부의 가공결은 새 탠전트 노멀로 베이크했다. [에셋 및 라이선스](ASSETS_KO.md)

[대표 라운지 A/B/C 비교](evidence/model-gi-abc.jpg)에서 B의 소파 실루엣과 쿠션 구성을 비교할 수 있다. C의 테이블 램프는 B보다 석재 위 빛의 범위가 뚜렷해졌지만, 웹의 소파 하단 조명은 Cycles의 연속된 띠보다 구간별 얼룩이 더 도드라진다. 바의 병 투과와 트러스에서 퍼지는 안개 표현도 Figma의 사진적 수준과 차이가 있다. 이 화면을 최종 시각 승인 전 검수에 제공한다.

## 조명과 반사

라운지 램프와 소파 하단, 바 토킥과 선반, 기둥과 계단이 만드는 직접광과 간접광을 1024×1024 Cycles 아틀라스에 기록했다. UV1 수광 개체는 62개에서 98개로, 수광 프리미티브는 237개가 됐다. 천장 반사광은 기존 실내 실험에서보다 좁고 어둡게 보정했다. 런타임으로 남긴 두 점광원의 간접분은 정적 베이크에 합성한다. B(80%) 및 기존 무대 상태에 따른 LED·빔 시계는 실제 플레이에 적용한다. [베이크 원자료](../../public/world/art-03/house-bake.json)

Cycles가 무대·중앙홀·라운지·바에서 촬영한 256×128 정적 반사 프로브를 Three.js가 PMREM으로 사전 필터링한다. 처음에는 어두운 프로브가 기존 실내 환경을 대체해 서쪽 소파 클로즈업의 휘도 중앙값이 sRGB 코드 16에서 1로 줄었다. 같은 구도에서 구역 프로브를 끄면 가죽과 황동이 다시 읽혔다. 최종판은 Three.js의 큐브 환경 텍스처를 각 파노라마에 선형 합성한 뒤 일반 PMREM 경로로 필터링한다. 같은 영역의 최종 휘도 중앙값은 22, p90은 34였다. 가구와 금속은 프레임 중 위치에 맞는 하나의 합성 프로브를 샘플링한다. HIGH에서 중앙홀 바닥 프로브와 기존 LED 바닥 반사를 각각 끌 수 있다. LOW는 하우스 기본 반사를 사용한다. 아바타의 반구광 색은 로컬 플레이어가 서 있는 구역에 따라 부드럽게 변한다. [가죽 명암 비교 원자료](evidence/lounge-luminance.json)

## 전송과 렌더링 비용

정적 라운지 가구를 좌우·전후와 재질별로 병합해 서로 다른 UV1을 유지한다. 계산된 반사 구역의 반복 스툴은 기존 인스턴싱을 사용한다. DJ 조작부에 덧댄 미세 장비 메시에는 카메라 거리 기준 LOD를 적용했다. 수광면의 셰이더와 단계별 조명은 기존 셰이더 사전 컴파일 경로에서 준비한다.

매니페스트의 기본 공연장과 B-03 자산 합계가 18,297,538바이트에서 19,001,331바이트로 늘었다. 새 프로브 네 장은 합계 149,560바이트다. 기본 아틀라스는 778,904바이트 PNG다. 검수용 선형 EXR은 Half 및 ZIP으로 압축해 2,593,438바이트를 요청하며, 원본 대비 오차가 Half 부동소수점 변환 범위임을 비교했다. 기본 다운로드 합계는 브라우저 번들과 EXR 검수 요청을 제외한 매니페스트 기준 수치다.

### Iris Xe 짝비교

ANGLE D3D11과 Chrome에서 렌더 버퍼 936×624, DPR 1, B(80%), 동작 중인 합성 B-03 50인의 초기 좌표와 클립을 고정했다. BALANCED는 입구 추적 카메라의 STANDBY 3.2초, HIGH는 REF-07의 LIVE 3.2초다. 각 항목은 24프레임 예열과 48개 실제 렌더 간격을 세 번 기록했다. CPU는 렌더 콜백의 벽시계, GPU는 WebGL 타이머 쿼리다.

| 조건 | FPS | 프레임 p95 (ms) | CPU 중앙값 (ms) | GPU 중앙값 (ms) | 드로콜 | 삼각형 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BALANCED 기준 | 47.21 | 33.5 | 10.2 | 14.12 | 451 | 1,137,898 |
| BALANCED 개선 | 49.65 | 33.4 | 11.0 | 13.66 | 454 | 1,148,338 |
| HIGH 기준 | 34.70 | 33.7 | 14.8 | 18.60 | 565 | 1,904,190 |
| HIGH 개선 | 42.34 | 33.4 | 13.9 | 12.99 | 564 | 1,899,234 |

아바타 LOD는 양쪽에서 동일했다. BALANCED는 근거리 10·중거리 40인, HIGH는 18·32인이었다. 최종 수치는 과거 HIGH 49.65 FPS와 BALANCED 약 60 FPS에는 미달했다. 이번 기준판부터 더 느리게 측정됐으므로 표는 이번 재계측의 동일 조건 비교다. [기준 원자료](evidence/performance-a.json) · [최종 원자료](evidence/performance-c.json)

첫 프레임은 4,604.9→4,837.7ms, 초기 45프레임 간격 p95는 33.5→33.3ms, 최댓값은 999.9→1,099.9ms였다. 셰이더 준비는 1,144→911.8ms였으나 입장 직후 긴 프레임은 남았다. 네트워크 기록의 전체 전송량은 13,959,657→13,719,194바이트, `/world` 요청은 13,438,607→13,194,518바이트였다. 첫 진입은 빌드별 한 번을 기록했다. 각 품질 첫 전체 샘플의 텍스처 할당량 추정치는 BALANCED 75.73→72.89MiB, HIGH 77.23→74.73MiB였다. EXR 사용 후 개선판은 PNG와 EXR 텍스처를 캐시에 함께 보관해 약 82.73MiB가 추적됐다.

| 개선판 독립 토글 | FPS 중앙값 | GPU 중앙값 (ms) |
| --- | ---: | ---: |
| HIGH 기본 | 42.34 | 12.99 |
| HIGH 구역별 프로브 끔 | 33.49 | 17.08 |
| HIGH 바닥 구역 프로브 끔 | 33.49 | 17.72 |
| HIGH LED 바닥 반사 끔 | 30.97 | 17.80 |
| HIGH 선형 EXR | 33.49 | 19.08 |
| BALANCED 입구의 DJ 미세장비 항상 표시 | 48.00 | 13.58 |

LDR은 HDR 대비 전송량과 GPU 중앙값이 낮아 기본으로 사용한다. 같은 구도 세 곳에서 PNG와 EXR의 화면 RGB 채널 차이는 평균 0.19–0.80/255였다. LDR 인코딩에서 상한을 넘은 유효 아틀라스 RGB 채널은 0.06168%다. DJ 미세장비 LOD는 입구에서 세 드로콜과 1,648개 삼각형을 줄였으며, 측정한 프레임 시간의 변동보다 작은 차이다. 프로브는 새 카메라 렌더 패스가 없는 정적 방식을 채택했다. 작고 방향이 섞인 측정 차이는 효과별 확정 절감량으로 사용하지 않았다. [PNG·EXR 화면 비교](evidence/lightmap-variants.jpg) · [픽셀 비교 원자료](evidence/hdr-screen-difference.json)

Iris Xe의 WebGL2는 BPTC와 S3TC를 보고했다. ASTC와 ETC 확장은 보고하지 않았다. KTX2와 `KHR_texture_basisu`를 적용할 때 UASTC는 노멀·ORM, ETC1S는 Base Color 후보로 남긴다. 현재 브랜치에서 KTX2 인코딩과 시각·업로드 벤치마크는 미실행이다. [Khronos glTF 확장](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_texture_basisu/README.md) · [Khronos 아티스트 가이드](https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md)

### 기존 무대 효과와 아바타 패스

최종판에서 같은 HIGH DJ 조건을 따로 세 번 반복했다. 효과만 비교하는 행은 아바타 포즈를 고정했다. 마지막 행은 렌더링과 애니메이션을 모두 사용한 점검이다. [효과 분리 원자료](evidence/performance-effects-c.json)

| HIGH 효과 분리 | FPS | CPU (ms) | GPU (ms) | 드로콜 |
| --- | ---: | ---: | ---: | ---: |
| 전체, 포즈 고정 | 30.64 | 17.3 | 17.94 | 564 |
| 빔 끔 | 33.49 | 14.9 | 16.67 | 563 |
| 절차적 LED 끔 | 38.40 | 14.6 | 14.63 | 564 |
| LED 바닥 반사 끔 | 32.73 | 15.5 | 17.38 | 563 |
| 바닥 투영 끔 | 32.00 | 13.5 | 18.58 | 563 |
| 물리 스폿 끔 | 31.65 | 15.0 | 17.46 | 564 |
| 라이트맵 끔 | 33.49 | 15.8 | 16.32 | 564 |
| 투명 소품 끔 | 34.28 | 14.8 | 17.60 | 556 |
| ACES 끔 | 36.46 | 14.6 | 16.10 | 564 |
| 아바타 패스 끔 | 60.00 | 9.0 | 8.09 | 278 |
| 전체, 애니메이션 진행 | 28.24 | 18.6 | 22.33 | 564 |

아바타 패스를 끄면 동일 장면에서 1,899,234개에서 95,234개 삼각형으로 줄었다. 비교 중 가장 큰 GPU 차이다. 투명 소품의 드로콜 여덟 개는 구분됐고, 빔 토글에는 해당 렌더 묶음의 장비 일부가 포함된다. 애니메이션 진행 점검은 앞선 짝비교 42.34 FPS와 다른 값을 기록했다. 작은 효과 차이와 따로 실행한 두 FPS 기록에는 실행 간 편차가 남는다.

## 브라우저 장면과 동작

- 기존 카메라 8개에서 Figma, 기준 웹, 개선 Cycles와 개선 웹을 비교한다. 웹은 1536×864, HIGH, B(80%), STANDBY 3.2초로 고정했다. Cycles는 동일 카메라의 640×360 정적 AgX 렌더다. [8개 고정 시점](evidence/eight-views.jpg) · [구역별 상세와 착석](evidence/region-details.jpg) · [카메라 및 자산 검증](evidence/comparison-contract.json)
- DJ 시점 LIVE 3.2초의 바닥 111,585픽셀 중 RGB 각 채널이 245 이상인 픽셀은 0개였다. 같은 영역의 sRGB 휘도 p95/p99는 188/200이었다. STANDBY·LIVE·PEAK와 세 LED 패턴의 전환을 실제 `/venue`에서 18.55초 기록했다. [반사 토글 비교](evidence/reflection-variants.jpg) · [프리셋과 LED 영상](evidence/stage-motion.webm)
- WestSofa3-01을 실제로 접근해 E키로 앉고 일어나는 7.09초 영상과 착석 눈높이 화면을 기록했다. 31개 좌석 좌판과 기존 보행·충돌·무대 제어 노드 163개의 형상 및 좌표를 검증했다. [착석 영상](evidence/seated-motion.webm) · [좌석 형상 검증](evidence/interior-geometry.json)
- Chrome·Edge 계정에서 양방향 이동, 양측 경사로 왕복, 관객 가드, 원격 착석·기립, 채팅 로그와 말풍선을 확인했다. 두 계정이 같은 테스트 음원을 재생했다. 늦은 입장 계정의 음원 위치 차이는 472ms, 공동 무대 시계는 34ms였으며 로컬 음소거·일시정지 중에도 무대 시계가 이어졌다. [두 계정 회귀 원자료](evidence/functional-c.json)

최종 렌더러의 Webpack 프로덕션 빌드, TypeScript, 변경 런타임 Biome 검사와 두 WebM의 디코딩을 확인했다. 마지막 전체 Vitest 실행은 284개가 통과했고 기존 PGlite 마이그레이션 두 건이 기본 5초를 넘겼다. 해당 파일만 `--maxWorkers=1 --testTimeout 30000`으로 재실행해 10개를 모두 통과했다.

## 재현 환경

기준판 3110, 모델 교체판 3111, 전체 개선판 3112를 루프백에서 실행했다. 각각 개발용 로컬 계정과 저장소를 사용한다. 기존 루프백 실행에 필요한 환경 변수는 [로컬 검수 설정](../world-blender-01/REVIEW_KO.md)에 있다.

```powershell
$base = '.data/world-blender-01/finish/candidate-runtime/public'
$set = '.data/world-render-01/candidate'
$blend = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
& $blend -b --python-exit-code 1 --python docs/world-render-01/build_venue.py -- --model "$base/world/underground_club_art_03.glb" --output $set --size 1024 --samples 16
& $blend -b --python-exit-code 1 --python docs/world-render-01/bake_control_normal.py --
node docs/world-render-01/embed-control-normal.mjs $set .data/world-render-01/normal/control-normal.png
& $blend -b --python-exit-code 1 --python docs/world-render-01/pack_hdr.py -- "$set/house-lightmap-source.exr" "$set/house-lightmap-zip.exr"
Copy-Item -LiteralPath "$set/house-lightmap-zip.exr" -Destination "$set/house-lightmap-source.exr" -Force
& $blend -b --python-exit-code 1 --python docs/world-render-01/render_offline.py -- --model "$set/underground_club_art_03.glb" --output .data/world-render-01/offline
node docs/world-render-01/install-assets.mjs --source $set --baseline $base --public public --probes .data/world-render-01/offline
node docs/world-render-01/verify-geometry.mjs "$base/world/underground_club_art_03.glb" public/world/underground_club_art_03.glb
```

```powershell
$root = '.data/world-render-01'
$manifest = 'public/world/art-03/manifest.json'
node docs/world-art-03/check-venue-integration.mjs --only polish-baseline --pilot-origin http://127.0.0.1:3110 --pilot-ref e55979cbd964f984ea88351c64fc2b56ee274be0 --world-render-core --output "$root/baseline/performance-core.json"
node docs/world-art-03/check-venue-integration.mjs --only polish-candidate --pilot-origin http://127.0.0.1:3112 --pilot-manifest $manifest --world-render-core --output "$root/candidate/performance-core.json"
node docs/world-blender-01/check-finish-functional.mjs --origin http://127.0.0.1:3112 --manifest $manifest --output "$root/candidate/functional"
```
