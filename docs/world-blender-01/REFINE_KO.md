# WORLD-BLENDER-01 · Gate B/C 재검수

기준은 `7cb5b1033a99cb94b1d1b333b9bc04b78989ea05`다. WestSofa3와 그 주변 테이블·벽·바닥만 보완했다. 로컬 ART-03의 기본 환경광은 사용자 선택인 **B 80%**다. 72.5%와 65%는 비교 후보로 제공한다. 전체 공연장 적용은 재검수 승인을 기다린다.

## 실제 `/venue` 비교

- 쿠션·가죽, 램프·테이블, 라운지 전경, 실제 B-03 착석, 중앙홀에서 본 라운지·무대를 기준 웹, Cycles, 후보 웹의 같은 고정 구도로 비교했다. 두 웹 캡처는 1536×864 버퍼, HIGH, STANDBY, B 80%를 사용한다. Cycles는 같은 16:9 프레이밍과 카메라 화각의 768×432 렌더다. 기준 웹의 움직이는 조명은 3.2초 이후 화면을 샘플링했고 후보 웹의 진단 캡처는 3.2초를 고정했다. [5개 고정 시점 비교](evidence/refine/refine-lounge-comparison.jpg) · [기준 캡처 기록](evidence/refine-before-capture.json) · [후보 캡처 기록](evidence/refine-after-capture.json)
- `WestSofa3-01`에서 서버가 인정한 착석 중에 고정 눈높이 카메라를 사용했다. 좌석 앵커와 접근·기립 좌표, B-03 모델, 보행면, 충돌체는 기준 데이터를 사용한다. 별도로 두 소파 좌판 중심을 0.900m에서 확인했다. [착석 눈높이](evidence/refine/refine-seated-pov.jpg) · [가구 형상 검사](evidence/refine-geometry-audit.json) · [후보 착석 기록](evidence/refine-seat-after.json)
- 로컬 탭에서 B·72.5%·C를 각각 비교했다. 난간·경사로·계단·무대 색과 아바타 조명은 동일 조건으로 촬영한다. 평상시 재생 탭에서는 기존 공동 무대 시간축이 진행한다. [환경광 비교](evidence/refine/refine-environment-comparison.jpg)

## Cycles와 웹의 차이

| 점검 | 확인 내용 |
| --- | --- |
| 라이트맵 내용과 receiver | 이전 베이크는 시범 구역 500텍셀만 바꿨고 `WestSofa3`와 `WestTable3`에는 UV1이 없었다. 두 가구를 기존 아틀라스의 receiver에 추가했다. 소파 3,321텍셀, 테이블 879텍셀, 서쪽 벽 533텍셀이 바뀌었다. |
| UV 채널·패딩 | 기존 UV0와 비대상 UV1을 보존했다. 가구 UV1은 1024² 기존 아틀라스의 빈 영역에 넣었고 런타임에서 채널 1로 읽는다. 아틀라스만 표시해 실제 표면에서 배치를 확인했다. 겹침과 시범 구역 밖의 픽셀 변경은 각각 0이다. |
| GLB·Three.js 재질 | glTF의 금속·러프니스 팩과 기존 색상·노멀 텍스처를 사용한다. 로더는 필요한 표면 재질만 복제해 같은 lightMap을 연결한다. 검수 모드에서 수광 재질, 바인딩, 색 공간과 실제 노출을 기록한다. |
| 색 공간 | Base Color, Emissive와 라이트맵은 sRGB로 로드한다. Normal, Roughness, Metallic은 색 변환 없는 데이터로 샘플링한다. 회색 아틀라스 단독 화면은 채널과 에너지를 확인하기 위한 것으로 최종 재질이 곱해진 화면과 다르다. |
| 램프 발광과 간접조명 | 웹에서 발광 재질 자체는 다른 표면에 조명을 계산하지 않는다. 소파 하부와 램프 위치에 배치한 Cycles 근원으로 직접광·제한적 간접광·접촉 차폐를 구웠다. 서쪽 벽에 바닥용 경계 페더가 잘못 적용돼 워시가 억제된 것을 확인해 벽용 마스크를 분리했다. |
| 환경맵·노출 | 웹은 룸 PMREM과 ACES 1.05, Cycles는 장면 광원과 AgX를 사용한다. 웹의 B/72.5/C는 환경맵 강도만 비례 변경한다. 아틀라스, 노출, 아바타 보조광과 무대 강도는 이 비교에서 고정한다. 웹의 정적 반사는 장면 전체를 추적하는 Cycles보다 테이블 램프의 반사 범위가 작다. |
| 인스턴싱·병합 | UV1 라이트맵을 가진 가구는 반복 실내 에셋 배치에서 제외한다. 정적 건축 병합은 동일 재질과 동일 속성 레이아웃만 묶고 UV1을 함께 유지한다. 비대상 메시 232개의 데이터가 두 버전에서 일치한다. |
| 베이크·실시간 광원 중복 | 기존 라이트맵이 대체하던 10개 광원은 웹에서 숨긴다. 시범 구역의 신규 베이크 광원은 런타임 광원으로 추가하지 않는다. 공연 중 움직이는 광원과 LED는 정적 베이크에 추가하지 않았다. |

접촉 차폐로 서쪽 좌석 띠의 80텍셀이 어두워졌다. 시범 아틀라스 합성에서 채널 클리핑은 검출되지 않았다. 반경과 색 온도가 다른 직접광을 국부적으로 구워 램프 아래 석재, 쿠션과 벽, 소파 앞 바닥을 구분한다. 웹의 돌 상판에는 앰버 조명이 닿지만 소파 바로 아래의 반사 범위와 간접광 강도는 Cycles보다 작다. 기준용 아틀라스 단독 장면은 동일 진단 렌더러에 `7cb5b10` 자산의 실제 SHA-256을 검증해 재생했다. [아틀라스 단독과 합성 비교](evidence/refine/refine-lightmap-comparison.jpg) · [베이크 및 채널 검증](evidence/refine-bake.json) · [GLB·텍스처 차이](evidence/refine-assets-audit.json) · [기준 자산 재생 기록](evidence/refine-baseline-lightmap.json) · [후보 런타임 재질 기록](evidence/refine-runtime.json)

GLB는 12,192,032 → 12,359,516 B, 기존 1024² 아틀라스는 745,506 → 760,223 B다. 가죽과 석재의 256² PBR 이미지 수를 유지했다. Git의 LF 체크아웃에서도 해시가 일치하도록 베이크 JSON을 LF로 기록한다.

## 무대 확인

STANDBY와 LIVE를 같은 DJ 카메라에서 확인했다. 후보의 LIVE 3.2초·B 80%에서 중앙 바닥 표본의 RGB 각 채널이 245 이상인 픽셀은 **8.85%**였다. LED 바닥 반사·실제 스폿·투영 풀을 함께 끄면 **6.64%**, 볼류메트릭 빔만 끄면 **0%**가 됐다. 빔이 화면에서 겹치며 가산 합성되는 것이 흰색 하이라이트의 주원인이다. 효과 토글은 로컬 진단에만 적용하며 일반 LIVE 장면에는 밝은 바닥 하이라이트가 남는다. 별도의 중앙홀 LIVE 화면에서 바이올렛·청록 LED와 빔을 확인했다. [DJ 하이라이트 분리 비교](evidence/refine/refine-dj-comparison.jpg) · [픽셀 표본과 임계값](evidence/refine/refine-dj-pixels.json) · [중앙홀 LIVE](evidence/refine/refine-hall-live.png)

## 중간 성능

두 로컬 프로덕션 빌드의 Intel Iris Xe에서 카메라·화각·936×624 버퍼, STANDBY, B 80%를 양쪽에 고정했다. 각 표본은 예열 45프레임 뒤 90개 프레임 간격을 기록했다. 이어진 3회 표본의 중앙값을 비교했다. CPU는 렌더 콜백의 벽시계, GPU는 WebGL 타이머 쿼리, 텍스처 MiB는 할당 추정치다. [기준 원자료](evidence/refine-performance-before.json) · [후보 원자료](evidence/refine-performance-after.json)

이 카메라에서 확인한 각 행의 드로콜·텍스처 할당은 같은 값이고, 시범 가구의 삼각형 68개가 늘었다. 인증 2인 Chrome HIGH는 57.45 → 52.43 FPS로 낮아졌으며 프레임 p95는 16.90 → 33.30 ms로 증가했다. 합성 50인은 BALANCED에서 증가했고 HIGH에서는 19.78 → 16.72 FPS로 낮아졌다. 개별 메시와 조명 효과가 차지하는 비용은 이번 전체 장면 계측에서 분리되지 않았다.

### 인증 2인

| 품질·조건 | FPS | 프레임 p95 ms | CPU ms | GPU ms | 드로콜 | 삼각형 | 텍스처 MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BALANCED · Chrome | 58.70 → 55.67 | 16.90 → 33.30 | 11.70 → 11.60 | 4.92 → 4.85 | 296 → 296 | 149026 → 149094 | 75.24 → 75.24 |
| BALANCED · Edge | 59.35 → 58.07 | 16.90 → 16.90 | 12.90 → 12.90 | 12.33 → 11.85 | 296 → 296 | 149026 → 149094 | 75.24 → 75.24 |
| HIGH · Chrome | 57.45 → 52.43 | 16.90 → 33.30 | 11.00 → 12.60 | 5.63 → 5.26 | 297 → 297 | 149660 → 149728 | 75.24 → 75.24 |
| HIGH · Edge | 58.69 → 57.45 | 16.90 → 18.40 | 12.60 → 13.90 | 11.83 → 11.78 | 297 → 297 | 149660 → 149728 | 75.24 → 75.24 |

### 합성 군중

| 품질·조건 | FPS | 프레임 p95 ms | CPU ms | GPU ms | 드로콜 | 삼각형 | 텍스처 MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BALANCED · 10인 | 35.06 → 32.14 | 49.60 → 50.00 | 15.80 → 15.80 | 16.39 → 16.50 | 411 → 411 | 389738 → 389806 | 75.58 → 75.58 |
| BALANCED · 30인 | 29.51 → 27.14 | 49.90 → 50.00 | 18.60 → 16.90 | 19.05 → 24.54 | 441 → 441 | 774972 → 775040 | 75.69 → 75.69 |
| BALANCED · 50인 | 26.47 → 32.14 | 50.10 → 33.60 | 20.80 → 20.30 | 23.10 → 16.64 | 456 → 456 | 1122832 → 1122900 | 75.69 → 75.69 |
| HIGH · 10인 | 34.18 → 35.53 | 33.50 → 33.50 | 14.90 → 15.00 | 16.66 → 16.38 | 412 → 412 | 427746 → 427814 | 75.69 → 75.69 |
| HIGH · 30인 | 22.04 → 20.53 | 66.50 → 66.60 | 25.60 → 23.20 | 22.60 → 27.43 | 607 → 607 | 1149346 → 1149414 | 76.40 → 76.40 |
| HIGH · 50인 | 19.78 → 16.72 | 66.80 → 83.30 | 29.50 → 29.20 | 20.18 → 42.42 | 682 → 682 | 1870946 → 1871014 | 76.69 → 76.69 |

## 로컬에서 검수

[로컬 `/venue`](http://127.0.0.1:3106/venue)는 같은 공연장 엔트리와 인증을 사용한다. WASD로 이동하고 E로 앉거나 일어난다. [진단 탭](http://127.0.0.1:3106/venue?worldDiagnostics=1) 콘솔의 `setVenueEnvironmentPreview(0.8)`에 `0.725` 또는 `0.65`를 지정해 비교할 수 있다. `setVenueLightmapPreview(true)`는 아틀라스만 표시하고 `false`는 합성 장면을 돌려놓는다.

편집 장면은 `.data/world-blender-01/refine/blender/sublevel-01-lounge-pilot.blend`, 고밀도 서쪽 가구는 `.data/world-blender-01/refine/west-lounge-source.blend`에 저장했다. 아래 명령은 이전 B atlas에서 빛을 다시 덧셈하지 않도록 `94053ca`의 원본 아틀라스에서 합성을 시작한다.

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$base = '.data/world-blender-01/refine/rebuild-base'
$out = '.data/world-blender-01/refine/rebuild'
node -e "const fs=require('node:fs'); const cp=require('node:child_process'); fs.mkdirSync(process.argv[1],{recursive:true}); for(const name of ['underground_club_art_03.glb','art-03/house-lightmap.png','art-03/house-bake.json'])fs.writeFileSync(process.argv[1]+'/'+name.split('/').at(-1),cp.execFileSync('git',['show','94053ca:public/world/'+name],{maxBuffer:24000000}));" $base
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/build_lounge.py -- --model "$base/underground_club_art_03.glb" --output "$out/unbaked.glb" --blend "$out/west-lounge-source.blend"
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/bake_lounge.py -- --refined --model "$out/unbaked.glb" --base-atlas "$base/house-lightmap.png" --base-manifest "$base/house-bake.json" --output-dir "$out/assets" --samples 20
node docs/world-blender-01/check-refine-assets.mjs "$out/assets"
node docs/world-blender-01/install-lounge.mjs "$out/assets"
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/review_scene.py -- --model "$out/assets/underground_club_art_03.glb" --output "$out/blender" --camera-pack docs/world-blender-01/refine-cameras.json --pilot --save --environment .8 --samples 8 --width 768 --views Lounge-Cushions Lounge-Table Lounge-Wide Lounge-Seated Refine-Hall Lounge-Seated-POV
```
