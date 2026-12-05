# WORLD-ART-03 · SUBLEVEL 01 후보 검수

기준은 `codex/world-audio-fix-01`의 `e955a883f2b1a17b72a15a5c43cf50447e55bf6f`이다. 작업은 별도 관리형 워크트리의 `codex/world-art-03`에서 진행했다. 후보 SHA-256은 `aa14970300aeb259ead096c008e34e2c0f6077f06e1bf6cb3e812f8e3d1780c2`이다.

이 보고서는 모델을 제작한 시점의 검수 기록이다. 현재 로컬 `/venue`의 연결 방법과 최적화 검증은 [통합 검수](INTEGRATION_KO.md)에 있다.

## 후보 에셋과 검수 이미지

| 검수 항목 | 운영 기준 | 후보 |
| --- | --- | --- |
| 공연장 전경 | [운영](images/baseline-venue.png) | [후보](images/candidate-venue.png) |
| 전면 라운지 | [운영](images/baseline-lounge.png) | [후보](images/candidate-lounge.png) |
| 바 | [운영](images/baseline-bar.png) | [후보](images/candidate-bar.png) |
| B-03 착석 |  | [전면 소파](images/pose-sofa.png) · [측면 소파](images/pose-side-sofa.png) · [바 스툴](images/pose-bar-stool.png) |
| DJ 및 무대 |  | [무대](images/candidate-dj-stage.png) · [DJ 조작면](images/candidate-dj-console.png) |

Blender 비교 이미지는 같은 카메라와 조명으로 촬영했다. 가구 형태와 B-03 접촉점을 읽을 수 있도록 오프라인 검수용 면광을 사용했다. 브라우저 검수에서는 입구 B-03의 검은 상의가 두 버전에서 어둡게 보였다. 옷과 등 윤곽은 확인되지만 입구의 명암은 기존 조명에서 제한된다. [운영 2인 화면](performance-baseline-2.png) · [후보 2인 화면](performance-candidate-2.png)

[후보 GLB](../../public/world/underground_club_art_03.glb) · [후보 전용 충돌 계획](../../public/world/art-03/club_plan.json) · [후보 베이크 메타데이터](../../public/world/art-03/house-bake.json) · [치수 및 좌표계](MEASUREMENTS_KO.md)

## 가구와 상호작용

- 앞쪽 좌석 7개, 측면 20개, 바 스툴 4개에 총 31개 좌석 ID를 부여했다. `position`은 쿠션 표면 중심이다. `rotation`은 +Z를 기준으로 한 +Y 축 회전 라디안이다. 접근점과 기립점은 보행면 위에 있다. 스툴에는 발받침 좌표와 지지 높이를 추가했다. [좌석 명세](../../public/world/art-03/seat-anchors.json)
- 소파 좌판 높이는 0.45m다. 측면 테이블을 옆으로 옮겨 접근 위치를 만들고, 전면 테이블의 물리적 여유를 보행 검증으로 보정했다. 리턴 소파 끝의 기존 화분을 테이블 상판으로 옮겼다. 바 스툴은 좌판 0.75m, 발받침 0.31m이며 카운터 1.10m 상판 아래에 무릎 공간을 확보했다. 스툴, 측면 소파, 측면 테이블과 모니터는 유형별로 메시를 공유한다. 기존 병, 잔과 선반은 바 작업대의 앰버 간접광과 함께 배치했다.
- DJ 조작면은 무대 바닥 위 1.00m다. 기존 믹서와 데크를 내리고 양쪽에 공연자 방향 모니터를 배치했다. 공연자 좌우 접근 동선을 확인하고 부스 충돌체를 추가했다. LED 표면, 쇼 스폿과 미디어 조명, DJ 장비의 제어 위치에는 안정적인 ID를 기록했다. [무대 제어 지점](../../public/world/art-03/stage-controls.json)
- 1.75m B-03의 정적 포즈 세 종류에서 신발 밑창은 바닥 또는 발받침에서 약 1mm 위에 놓였고, 다리와 신발은 테이블 또는 카운터 메시를 통과하지 않았다. 임시 포즈의 바지와 좌석 메시에는 교차가 남아 있다. 착석 전환과 애니메이션은 WORLD-INTERACT-01에서 구현하며 의상과 쿠션의 접촉 오프셋을 조정한다. [착석 접촉 자료](pose-verification.json)

## 조명과 통합 경계

Blender 5.3에서 기존 ART-01·02 도구를 재사용해 가구 메시를 내보냈다. 운영 GLB에 이미 들어 있는 건축, 보행면, 라이트맵 UV, LED 프레임, 광원 데이터를 이용해 후보 패키지를 조립했다. 1024² 하우스 아틀라스는 그대로 사용한다. 형상이 바뀐 가구 수신자 8개는 메타데이터에서 제외했고, 남은 34개 수신자와 53개 UV 프리미티브에는 기존 아틀라스를 연결한다. 새 가구는 기존 하우스 조명, 낮은 금속 반사, 가죽 텍스처와 소량의 발광 재질로 읽히게 했다. 실시간 광원이나 후처리 패스의 추가 비용은 없다.

로컬 `/venue`의 ART-03 매니페스트가 후보 GLB, 충돌 계획, 베이크 메타데이터, 좌석과 무대 제어 지점을 함께 선택한다. 음향이나 조명 제어를 연동할 때는 무대 제어 지점의 ID를 사용한다. [로컬 매니페스트](../../public/world/art-03/manifest.json)

## 검증과 남은 범위

- 충돌·보행 검증은 실제 GLB에서 바닥, 장애물과 좌석을 샘플링하고 애플리케이션 이동 함수로 접근 및 기립 경로를 재검사한다. [충돌·보행 결과](COLLISION_KO.md)
- 성능은 같은 로컬 브라우저, 카메라, 해상도, BALANCED 및 B-03 조건에서 측정한다. 합성 2인과 과거와 같은 732×470의 로컬 인증 2인에서 후보는 약 60FPS를 기록했다. 936×624의 인증 2인과 합성 30·50인 조건은 후보의 FPS가 낮았다. [성능 비교](PERFORMANCE_KO.md)
- 바 뒤 직원 통로는 0.358m로 현재 B-03 충돌 지름 0.60m보다 작다. 바 좌석은 관객 쪽 접근을 기준으로 검증했다. 서비스 동선의 재설계는 공간 구조 변경이 필요한 별도 작업이다.
- 후보 배치 시 GLB 전송량은 875,912바이트 감소한다. 610,241바이트 공용 하우스 아틀라스의 전송량과 유료 인프라 요구사항에는 변화가 없다.

## 로컬 재현

별도 워크트리 루트에서 명령을 실행한다. `blender` 대신 설치된 Blender 5.3 실행 파일의 절대 경로를 지정할 수 있다.

```powershell
blender --background --factory-startup --python-exit-code 1 --python docs/world-art-03/build_candidate.py -- .
node docs/world-art-03/measure-baseline.mjs
node docs/world-art-03/verify-movement.mjs
blender --background --factory-startup --python-exit-code 1 --python docs/world-art-03/render_review.py
```

로컬 `/venue`에서 적용 상태를 검수한 뒤 WORLD-INTERACT-01에서 접근점, 쿠션 기준 위치와 포즈별 오프셋을 착석 기능에 연결한다.

## 변경 파일

- 후보 GLB는 `public/world/underground_club_art_03.glb`다. 충돌 계획, 베이크, 좌석과 무대 제어 파일은 로컬 `/venue`에서 사용하는 `public/world/art-03/`으로 이동했다.
- Blender 제작·내보내기·렌더는 `build_candidate.py`, `glb_candidate.py`, `render_review.py`다. 비교 이미지와 착석 이미지 11장을 `images/`에 저장했다.
- 실측, 보행과 접촉 검증은 `MEASUREMENTS_KO.md`, `COLLISION_KO.md`, `measure-baseline.mjs`, `verify-geometry.py`, `verify-movement.mjs`, `baseline-measurements.json`, `candidate-measurements.json`, `geometry-verification.json`, `movement-verification.json`, `pose-verification.json`이다.
- 브라우저 검증은 `PERFORMANCE_KO.md`, `benchmark.mjs`, `benchmark-client.mjs`, `check-authenticated.mjs`, `performance-evidence.json`, `authenticated-evidence.json`, `authentic-legacy-buffer-evidence.json`, `performance-baseline-2.png`, `performance-candidate-2.png`다.
- 프로젝트 이력은 `ROADMAP.md`와 `DECISIONS.md`에 기록했다.
