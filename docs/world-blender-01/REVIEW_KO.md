# WORLD-BLENDER-01 · 서쪽 라운지와 기본 밝기 검수

기준판은 `codex/world-visual-01`의 `94053ca54c692f4dcf5c97dee9f41cd96df06b37`이다. Gate A에서 원본과 제작 경로를 확인했고, Gate B에 서쪽 라운지 `WestSofa3` 한 구역의 가구와 앰버 조명을 제작했다. Gate C에서는 환경광 네 가지를 비교한다. Gate D 전체 적용과 E 최적화, F 최종 인수는 B/C의 시각 검수 후에 진행한다. [원본 및 기준선](SOURCE_KO.md)

## Gate B · 수정 범위

소파 좌판과 등받이를 독립 쿠션으로 제작하고, 쿠션 사이의 틈, 눌린 곡면, 둥글게 다듬은 팔걸이, 봉제선, 하부 프레임과 받침을 추가했다. 블랙 석재 상판에 황동 프레임과 돔 램프, 작은 화분과 잔을 배치했다. 가죽과 석재의 Base Color, Roughness, Normal은 제작 스크립트의 원본 패턴에서 생성했다. 유리잔은 투과 계산을 사용하는 재질 없이 단순화했다.

가구 3개를 기존 위치에서 교체하고 테이블 소품을 1개 노드로 추가했다. 원본 노드의 변환과 속성, 가구 이외의 원본 메시와 UV, 충돌과 보행 데이터, 좌석 31개 및 무대 제어 ID를 보존했다. Blender에서 실제 B-03을 `WestSofa3-01`에 배치한 착석 검수 카메라를 만들었다. 변경한 가구와 기존 가구의 기준 둘레가 확인되므로 서버 측 좌석 앵커는 기존 값을 사용한다.

소파 밑 2500K 및 램프 아래 2750K에 준하는 신규 광원을 사용했다. Cycles의 정적 확산광을 기존 UV1 아틀라스에서 서쪽 시범 영역에만 합성했다. 아틀라스는 sRGB 이미지로 읽혀 기존 밝기 스케일을 유지한다. 원본 베이크의 60개 수광 노드와 10개 숨김 광원 규칙을 유지한다. 움직이는 광원은 추가 베이크에 포함되지 않는다. 나머지 구역과 바 뒤 직원 통로는 전체 적용 단계의 검토 범위다.

웹은 소파의 개별 쿠션과 가죽결이 드러난다. Cycles의 앰버 조명은 소파 아래에 넓게 퍼지며, 실제 웹에서는 더 짧고 부드러운 빛으로 보인다. Cycles 착석 렌더에서는 B-03 얼굴의 명암 분리가 약하다. 웹 실물 장면은 기존 아바타 조명 패스로 얼굴과 몸체를 별도로 비춘다. 웹 전후 촬영은 STANDBY, HIGH, 1536×864와 같은 카메라를 사용했다. Cycles 검수는 같은 프레이밍의 1024×576이다. [서쪽 라운지 비교](evidence/gate-b-lounge-comparison.jpg) · [8개 웹 시점 전후](evidence/gate-b-web-overview.jpg) · [GLB 비교 원자료](evidence/geometry-audit.json) · [국소 베이크 검증](evidence/pilot-bake.json)

보존한 277개 비대상 노드의 메시·UV 바이트를 비교했다. 모델은 **11,499,772 → 12,192,032 B**로 692,260 B 증가했고, 대상 가구와 소품의 삼각형은 **2,236 → 6,720개**다. 256² 텍스처 6개를 추가했다. 베이크는 UV1을 다시 패킹하지 않고 시범 구역 내 500픽셀만 수정했으며, 구역 외 변화와 receiver 겹침은 각각 0이다.

기준과 후보 모두 로컬 인증 계정으로 실제 WASD를 사용해 `WestSofa3-01`에 접근하고 E로 앉고 일어났다. 두 빌드의 서버 단계는 `sitting → seated → standing → released`로 일치했고, 화면의 B-03은 동일한 기립점 `[-10.6, 0.45, 0.06]`으로 복귀했다. [기준 착석 기록](evidence/baseline-seat.json) · [시범 착석 기록](evidence/pilot-seat.json)

## Gate C · 환경광 비교

| 후보 | 기준 환경광 | 독립 조정 |
| --- | --- | --- |
| A | 100% | 앰버와 무대 광원 고정 |
| B | 80% | 동일 |
| C | 65% | 동일 |
| D | 50% | 동일 |

Cycles는 AgX와 고정 Exposure를 사용하고 배경광 및 환경 보조광만 비율을 바꾼다. `/venue`는 ACES, Exposure 1.05, 룸 PMREM을 사용하며, 같은 비율로 환경 반사를 바꾸는 실험을 진단 탭에서 수행한다. 기존 아틀라스의 직접·간접광과 아바타 키·윤곽광은 비교에서 유지된다. 따라서 웹 후보 간 차이는 Cycles보다 작을 수 있으며, 양쪽의 같은 비율은 같은 화면 밝기를 뜻하지 않는다.

REF-02·04에서 A에서 D로 갈수록 조명이 닿지 않는 표면이 어두워진다. Cycles 선형 휘도 중앙값은 REF-02에서 `0.00443 → 0.00283`, REF-04에서 `0.00458 → 0.00347`로 낮아졌다. 웹에서는 회색 중간톤과 기존 바닥 스폿이 더 밝게 남는다. **B(80%)**는 바닥과 좌석이 읽히는 검수안이며, **C(65%)**는 그보다 어두운 비교안이다. D에서는 전경 가구의 윤곽이 덜 드러난다. [Cycles A–D](evidence/gate-c-cycles-comparison.jpg) · [실제 `/venue` A–D](evidence/gate-c-web-comparison.jpg) · [Cycles 측정 기록](evidence/cycles-lighting.json) · [웹 환경 강도 기록](evidence/web-lighting.json)

[로컬 `/venue`](http://127.0.0.1:3105/venue)에서 검수용 계정을 만든 뒤 WASD로 움직이고 E로 착석한다. 조명 후보는 [로컬 진단 탭](http://127.0.0.1:3105/venue?worldDiagnostics=1)의 콘솔에서 `setVenueEnvironmentPreview(1)`, `(0.8)`, `(0.65)`, `(0.5)`를 각각 호출해 비교한다. 기본 탭은 기존 환경광을 사용한다. 선택한 후보는 이후 전체 적용에서 반사와 베이크 조정의 기준이 된다.

브라우저 검수에서 HIGH 바닥 반사 셰이더의 변수 `patch`가 GLSL 예약어에 해당해 컴파일이 실패함을 확인했다. 변수를 `surfaceVariance`로 바꾸고 실제 캔버스 촬영에 컴파일 오류 검사를 추가했다. 품질선, 공동 무대 시계, 저자극 UI와 기존 프리셋은 그대로 사용한다. 공용 코드 접점은 `src/venue/preview-scene.ts`, `world-stage-lighting.ts`, `world-stage-reflections.ts`다.

## 원본 보관 및 재현

Blender 5.3의 백그라운드 실행을 사용했다. MCP는 로컬 9876에 연결되지 않았고 설치 애드온은 서버가 요구하는 프로토콜 18보다 이전 버전이다. 세션 외부에 있는 애드온이나 기존 원본은 편집하지 않았다.

- `.data/world-blender-01/gate-b/west-lounge-source.blend`는 고밀도 서쪽 가구와 패킹된 재질 원본이다.
- `.data/world-blender-01/gate-b/blender/sublevel-01-lounge-pilot.blend`는 전체 치수와 파일럿을 함께 여는 편집 장면이다. 각 컬렉션, 기존 고정 시점 8개, 추가 근접 카메라, B-03과 좌석 표시를 포함한다.
- 두 `.blend`는 작업 트리의 로컬 보관 경로에 있고 아래 스크립트로 재생성할 수 있다. 전체 검수 장면은 Blender 5.3에서 다시 열어 카메라 8개, 좌석·접근·기립 표시 93개, B-03 리그와 패킹 이미지 33개를 확인했다. 첨부 레퍼런스는 검수 자료로 사용했다. 가구와 신규 텍스처는 저장소의 기존 제작 도구로 생성했다. [편집 장면 구성과 B-03 핏](evidence/blender-scene.json)

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$base = '.data/world-blender-01/base'
$pilot = '.data/world-blender-01/gate-b'
node -e "const fs=require('node:fs'); const cp=require('node:child_process'); const paths=['world/underground_club_art_03.glb','world/art-03/house-lightmap.png','world/art-03/house-bake.json'];fs.mkdirSync(process.argv[1],{recursive:true});for(const path of paths)fs.writeFileSync(process.argv[1]+'/'+path.split('/').at(-1),cp.execFileSync('git',['show','94053ca:public/'+path],{maxBuffer:24000000}));" $base
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/build_lounge.py -- --model "$base/underground_club_art_03.glb" --output "$pilot/underground_club_art_03.glb" --blend "$pilot/west-lounge-source.blend"
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/bake_lounge.py -- --model "$pilot/underground_club_art_03.glb" --base-atlas "$base/house-lightmap.png" --base-manifest "$base/house-bake.json" --output-dir $pilot --samples 20
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/review_scene.py -- --model "$pilot/underground_club_art_03.glb" --output "$pilot/blender" --pilot --save --width 1024 --samples 12 --views REF-04 REF-06 Lounge-Cushions Lounge-Seated Lounge-Table
& $blender --background --factory-startup --python-exit-code 1 --python docs/world-blender-01/lighting.py -- --model "$pilot/underground_club_art_03.glb" --pilot --width 512 --samples 6 --cameras REF-02 REF-04
node docs/world-blender-01/install-lounge.mjs $pilot
```

기준 빌드와 후보 빌드의 웹 촬영은 `docs/world-visual-01/capture-cameras.mjs`로 각각 수행한다. STANDBY와 Energy Flow를 고정하고 `--camera-pack docs/world-blender-01/pilot-cameras.json --stage-preset STANDBY --west-sofa`를 사용한다. 웹 환경광 비교는 `--lighting-levels --camera-ids REF-02,REF-04`를 추가한다.

로컬에서 서버를 다시 실행할 경우 워크트리의 `node_modules`를 준비한 뒤, 검수 저장소 경로를 다음과 같이 지정한다.

```powershell
$env:WORLD_LOCAL_PREVIEW = '1'
$env:BETTER_AUTH_URL = 'http://127.0.0.1:3105'
$env:BETTER_AUTH_SECRET = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
$env:KC_DATABASE_FILE = '.data/world-blender-01/production-review/postgres.tar.gz'
$env:KC_TRACK_STORAGE_DIR = '.data/world-blender-01/production-review/tracks'
$env:KC_MEDIA_STORAGE_DIR = '.data/world-blender-01/production-review/artwork'
npm.cmd run build -- --webpack
npm.cmd run start -- --port 3105
```

TypeScript 검사, Webpack 프로덕션 빌드, 좌석·아바타·무대 관련 Vitest 52개가 통과했다. Iris Xe 936×624에서 합성 50인 55.67 FPS와 인증 2인 56.25/54.54 FPS는 Gate A가 기록한 인수 기준이다. 이번 시범 자산의 동일 조건 반복 계측과 전체 기능 회귀는 Gate E에서 수행한다.
