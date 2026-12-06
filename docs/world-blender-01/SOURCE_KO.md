# GATE A · SUBLEVEL 01 원본 및 기준선

인수 기준은 `codex/world-visual-01`의 `94053ca54c692f4dcf5c97dee9f41cd96df06b37`이다. 작업 분기 시점에 기준 이후 커밋과 작업 트리 변경은 없었다. 로컬 `/venue`는 ART-03 릴리스 매니페스트를 읽고 공간 계약과 B-03을 결합한다. [로컬 자산 선택](../../src/venue/world-art-release.ts) · [런타임 매니페스트](../../public/world/art-03/manifest.json)

## Blender 원본의 확인 범위

로컬 `codex/world-source-archive`의 `6c223fcdd45965d206ff1ae07cdb1f2f6d1a8fb0`에 초기 블록아웃, ART-01, ART-02, OPT-01과 B-03 제작 파일이 있다. 네 공연장 원본은 OneDrive의 원래 체크아웃 `%USERPROFILE%/OneDrive/문서/GitHub/CHOandKwon`의 동일 상대 경로에도 보관돼 있다. 파일의 Git blob과 SHA-256을 각각 대조했다. [자산 검증 원자료](source-contract.json)

| 원본 | 아카이브 내부 경로 | 용량 | SHA-256 |
| --- | --- | --- | --- |
| OPT-01 하우스 베이크 편집 파일 | `docs/world-opt-01/house-bake-preview.blend` | 9,002,844 B | `b3c48caeb93855ac4d1e834d995179333f6f884c1d6dc138f0742ed13eb8c71b` |
| ART-02 인테리어 제작 파일 | `docs/world-art-02/underground_club_art02.blend` | 7,811,015 B | `6a3d1b9eed7aae986e802c4e93fb24d7458f41919fcd947702d08b119e6bb3dc` |
| B-03 아바타 제작 파일 | `docs/avatar-01/assets/b03.blend` | 5,414,728 B | `910fec9722a7237c3745b65d1218b03bca5b1315362a113d45f20eabcd07d3e6` |

Blender 5.3.0에서 OPT-01 원본을 오프라인·자동 스크립트 비활성 상태로 열었다. 장면 이름은 `WORLD-OPT-01 Baked House Preview`이며 Cycles, AgX, 미터 단위다. 메시 210개, 광원 36개, 카메라 8개, 엠프티 16개, 패킹된 파일 이미지 21개가 있다. 충돌체 54개, 보행면 24개, 마커 16개에 태그가 있으나 현대 무대 `objectId`는 없다. OPT-01은 제작 원본과 과거 배치의 출처로 유효하다. 현재 31개 좌석, 4개 횡단 경사로, 13개 무대 제어 ID를 포함하는 ART-03 이후의 정확한 `.blend`는 로컬 Git과 확인한 OneDrive 원본 경로에서 찾지 못했다. [OPT-01 제작 보고서](../world-opt-01/REPORT.md) · [ART-03 후보 보고서](../world-art-03/REPORT_KO.md)

## 실제 런타임 제작 경로

1. 블록아웃, ART-01과 ART-02가 Blender에서 건축, 소품, 텍스처와 조명을 만들었다. OPT-01이 Cycles 베이크와 런타임 GLB를 작성했다. [블록아웃](../world-01-b/blockout.py) · [ART-01 표면 생성](../world-art-01/art_surfaces.py) · [ART-02 인테리어](../world-art-02/build_interior.py) · [OPT-01 하우스 베이크](../world-opt-01/bake_house.py)
2. ART-03은 보존할 건축, UV와 계약을 유지한 채 Blender 파생 가구와 무대 조작물을 GLB에 조립했다. POLISH에서 횡단 경사로와 물리 가드를 추가하고 수광부를 베이크했다. [ART-03 후보 생성](../world-art-03/build_candidate.py) · [GLB 조립기](../world-art-03/glb_candidate.py) · [POLISH 보행면](../world-polish-01/build_traversal.py)
3. VISUAL의 `117cbb5`가 Blender 생성 메시와 재질, 기구를 조립했다. 그 GLB의 SHA-256 `2fce8a6a44445a3f7063874df26bad782628bf32f2f178d606d59710f21c2cc0`은 실제 하우스 베이크 메타데이터의 `sourceSha256`과 정확히 같다. `59b6726`에서 UV1과 베이크를 붙인 최종 GLB를 만들었으며 `94053ca`까지 같은 바이너리를 사용한다. [VISUAL 정적 모델](../world-visual-01/build_visual.py) · [VISUAL 베이크](../world-visual-01/bake_visual_house.py)

Gate B/C 편집 기준은 해당 GLB와 동시 버전의 보행, 충돌, 좌석, 무대 및 하우스 계약이다. Blender는 수정할 메시를 제작하고 검수하는 원본으로 사용한다. 런타임 내보내기에서 변경 범위의 메시·머티리얼·UV를 합성하고 보호 노드 이름, 변환, 속성, UV0 및 바이트를 대조한다. 하우스 베이크를 교체할 경우 UV1과 atlas, 수광 노드, 숨길 광원, 원본 GLB 해시, 웹 매니페스트를 한 버전으로 묶는다. 제작 컬렉션은 Blender 안에서 유지하고 런타임 ID는 기존 계약으로 관리한다.

## 모델·텍스처·공간 계약

| 대상 | 확인한 기준 |
| --- | --- |
| GLB 2.0 | `public/world/underground_club_art_03.glb`, 11,499,772 B. SHA-256 `9c9441d8d4dca386af8f3cf9f5ee6fa708c50d2434e221a12071b853daffac11`. 장면 루트 노드 280개가 평면 구조이며 자식 노드는 없다. 메시 199개, 프리미티브 382개, 재질 77개, 내장 PNG 20개. |
| 좌표와 치수 | glTF `[X, 높이, 입구 방향 Z]`는 Blender·공간 계획 `[X, 무대 방향 Y, 높이]`로 변환된다. 내부 24×32m, 천장 하단 6m, 무대 14×5m 및 높이 0.75m, 측면 데크 높이 0.45m. 주 무대 입구와 스태프 구간의 접근 충돌체 3개. |
| 보행, 충돌, 앵커 | `walk_surface_id` 28개와 `collision_id` 79개, `marker_id` 16개가 JSON과 일치했다. 좌석 ID 31개는 소파 27개와 바 스툴 4개다. 기존 동선 기준 B-03의 충돌 지름은 0.60m다. 바 카운터/선반 프록시 간 폭 0.35m이며 ART-03의 시각 메시 측정값은 약 0.358m다. |
| 무대 | `objectId` 13개 및 `stage_led_bar`의 L/R을 보존한다. LED 본체, 미디어 스필, 7개 스폿, DJ 콘솔·모니터가 포함된다. 계약 목록의 GLB 노드명과 제어 지점 위치가 일치했다. |
| 카메라 | GLB 안에는 과거 REF-01~05와 AR2 점검 카메라 3개가 있다. 현재 웹 비교의 REF-01~08은 별도 카메라 JSON의 월드 위치·주시점·수직 FOV를 사용한다. |
| PBR 입력 | 내장 PNG 20개의 원본 이름·해상도·SHA-256과 재질 슬롯을 기록했다. baseColor 및 emissive는 sRGB, 노멀과 러프니스·메탈릭은 비색상 채널이다. 모델과 별도로 공유 아틀라스 PNG 한 장을 로드한다. |
| 하우스 아틀라스 | `public/world/art-03/house-lightmap.png`, 745,430 B, SHA-256 `8d2cbbcc8f9e4dc8f9a3c470fde461fcc85a5c9b1c18ac29511119d3b0a1f1b4`. Cycles 1024²·24샘플, 수광 노드 60개, UV1 프리미티브 111개, 광원 대체 10개. 런타임은 sRGB, 채널 1, `flipY=false`, `atlasIntensity=6.143254164072092`를 적용한다. |

[공간 계획](../../public/world/art-03/club_plan.json) · [좌석 계약](../../public/world/art-03/seat-anchors.json) · [무대 계약](../../public/world/art-03/stage-controls.json) · [베이크 매니페스트](../../public/world/art-03/house-bake.json) · [노드 ID·텍스처·해시 원자료](source-contract.json)

### 현재 밝기 경로

Blender 원본의 AgX와 Three.js 렌더의 ACES Filmic은 다른 색 관리다. 웹 ART 조명 초기화는 Exposure 1.05, 64픽셀 RoomEnvironment PMREM, 환경 강도 0.16을 사용한다. 실제 ART-03 무대 품질 갱신의 건축/효과 환경 강도는 LOW 0.088/0.11, BALANCED 0.136/0.17, HIGH 0.224/0.28이다. 별도 아바타 장면은 Hemisphere 0.68, 방향광 0.54와 0.41, 앰버 점광원과 공유 환경 반사를 사용한다. 기존 바·라운지 점광원 두 개는 웹에서 직접 광원으로 유지하며, 베이크는 이 두 광원의 간접 성분을 0.6 가중으로 포함한다. 동적으로 움직이는 무대 스폿은 이 하우스 베이크 대상과 별도로 관리한다. [웹 색 관리](../world-02-a/studio/art-light.ts) · [하우스 자산 로더](../../src/venue/preview-assets.ts) · [무대 품질 예산](../../src/venue/world-stage-lighting.ts) · [아바타 조명](../../src/venue/preview-scene.ts)

### 제작 출처와 라이선스

공연장 메시·PBR 텍스처·하우스 라이트맵과 B-03 의상·헤어·애니메이션은 FIRST STAGE 제작물이다. 아바타 바탕은 MakeHuman Community MPFB 2.0.18 및 MakeHuman System Assets의 CC0 1.0으로, 장면에서 실제 아바타를 사용할 때 기존 등록부를 따른다. 사용자가 제공한 마스터 8장은 검수 자료로 등록되어 있다. [월드 라이선스](../../public/world/LICENSES.txt) · [마스터 등록부](../world-visual-01/references/manifest.json)

## 전후 비교에 사용할 실제 웹 기준

WORLD-BLENDER-01의 전 화면은 이전 검수의 최종 `after` 8장이다. 각 PNG의 SHA-256을 기존 캡처 기록과 대조했다. 동일 좌표와 1536×864, HIGH, LIVE Energy Flow의 3.2초 구간을 사용한다. 8개 시점, 렌즈와 밝기 설정을 맞춘 후 새 오프라인 렌더와 인증 웹 렌더에 각각 이름을 붙인다. [고정 카메라](../world-visual-01/cameras.json) · [94053ca 실제 웹 화면 8장과 촬영 기록](../world-visual-01/evidence/after/capture.json) · [이전 참조·전후 비교표](../world-visual-01/evidence/reference-before-after.jpg)

| 조건 | BALANCED 732×470 | BALANCED 936×624 |
| --- | --- | --- |
| 인증 2인 Chrome FPS 중앙값 | 58.69 | 56.25 |
| 인증 2인 Edge FPS 중앙값 | 58.69 | 54.54 |
| 합성 10 / 30 / 50인 FPS 중앙값 | 60.00 / 60.00 / 52.42 | 59.97 / 60.00 / 55.67 |
| Chrome 첫 장면 / 초기 프레임 간격 p95·최댓값 | 3.376 s / 16.8·666.644 ms | 2.101 s / 16.9·332.7 ms |
| Edge 첫 장면 / 초기 프레임 간격 p95·최댓값 | 4.200 s / 66.7·933.4 ms | 2.336 s / 33.4·450.0 ms |

기존 Intel Iris Xe D3D11 측정을 기준으로 사용한다. 예열 45프레임, 실행마다 프레임 간격 90개, 조건별 세 번 반복한 중앙값이다. 7개 릴리스 자산 본문은 총 17,417,811 B이며 실제 브라우저 첫 입장 전송량 기록은 별도로 보존한다. [실측 원자료](../world-visual-01/evidence/candidate-performance.json) · [CPU·GPU·드로콜과 품질별 기준](../world-visual-01/REPORT_KO.md#iris-xe-실측)

## 재현과 보관

저장소 루트에서 다음 명령으로 파일과 계약을 읽고 SHA-256을 다시 검증한다. 로컬 제작 파일 사본이 있는 경우 `--authoring-root`로 그 체크아웃을 지정해 아카이브 blob과 비교한다.

```powershell
python docs/world-blender-01/inspect_source.py
python docs/world-blender-01/inspect_source.py --authoring-root '%USERPROFILE%/OneDrive/문서/GitHub/CHOandKwon'
```

아카이브에서 native 원본만 다시 확보하려면 `.data` 아래에 ZIP을 만들 수 있다.

```powershell
New-Item -ItemType Directory -Force '.data/world-blender-01' | Out-Null
git archive --format=zip --output='.data/world-blender-01/native-predecessors.zip' 6c223fcdd45965d206ff1ae07cdb1f2f6d1a8fb0 docs/world-opt-01/house-bake-preview.blend docs/world-art-02/underground_club_art02.blend docs/avatar-01/assets/b03.blend
```
