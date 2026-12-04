# WORLD-01-B · Underground Club 블록아웃 검수

2026-12-04 기준으로 REF-01의 건축 구획과 REF-04의 중앙 관객 시야를 구현했다. 24×32m 실내, 6m 천장, 14×18m 중앙 플로어, 14×5m 후면 무대를 잠정 검수안으로 제출한다. 입구, 곡면 라운지, 바, 양측 라운지, 후면 보조실을 포함한다.

## 기존 작업 확인

시작 시 로컬 `chokara-dev`의 HEAD는 `b29c5af`였고, 추적 파일에는 변경이 없었다. 기존 비추적 산출물 `docs/phase-05-a/`와 `docs/world-00-b/`를 보존했다. WORLD-00-B의 Blender 5.3 재생성·내보내기 방식을 이어 썼다. 로컬에서 WORLD-00-C와 WORLD-01-A의 완료 기록 및 World Studio의 구현은 찾지 못했다.

운영 `/venue`는 Three.js의 절차형 메시와 고정 직교 카메라를 사용한다. 현재 참가자 위치는 X −5…5, Z −1.9…4.6의 2차원 범위에 제한된다. 24×32m 공간, 경사로, 단차, 3인칭 카메라를 검증하려면 별도 실행 경로가 필요했다. 설치된 Three.js의 `WebGLRenderer`와 `GLTFLoader`로 루프백 미리보기만 구현했다. 로컬 미리보기는 로그인, 참석, 오디오 또는 예약 API를 호출하지 않는다.

## 검증 결과

| 항목 | 결과 | 근거 |
|---|---|---|
| 레퍼런스·설계 | **PASS** | 5장 검토, 치수 평면도·종단면도, 좌표·동선 매니페스트와 잠정 결정 기록. |
| Blender 제작 및 원본 재열기 | **PASS** | Blender 5.3.0의 별도 씬을 생성했다. 네이티브 MCP로 저장 원본을 임시 링크해 REF 카메라 5개, 충돌체 54개, 지지면 24개를 확인한 뒤 기존 활성 씬과 선택·저장 상태를 복원했다. |
| 이동·체격·가시성 | **PASS** | Blender의 지오메트리 검사 16개 통과. 공용 동선 8개에서 바닥 지지점 7,390개를 확인했고, 입구 유효 개구 4.60×3.70m, 경사로 폭 1.60m·경사 8.33%, 계단 최대 단 높이 0.15m를 검증했다. 눈높이 1.62m에서 무대와 LED로 향하는 시야가 확보됐다. |
| GLB와 매니페스트 | **PASS** | 내보낸 GLB에 지지면 24개, 충돌체 54개, 마커 16개, 시각용 가구 연결 20개, 카메라 5개가 있다. 브라우저에서 원본 크기와 축, 오브젝트 위치를 비교했다. |
| 브라우저 로딩·재로딩·오류 복구 | **PASS** | 실제 Chrome WebGL2에서 GLB를 로드해 렌더링했다. 재로딩 및 의도한 로컬 GLB 404 이후 정상 URL에서 복구했다. |
| 브라우저 이동 | **PASS** | 1.75m 크기 표식으로 키보드 이동을 실행했다. 공용 경로 8개, 양쪽 경사로와 계단의 +0.45m 상승, 포털 벽·바 가구·라운지 단차·무대 접근 차단을 확인했다. |
| Blender와 브라우저 비교 | **PASS** | 5개 카메라의 동일한 16:9 구도에서 주요 구조물의 화면상 위치와 깊이를 확인했다. |
| 기존 관객 좌표·오디오 회귀 | **PASS** | 기존 `venue-presence`, `audio-timeline`, `audio-inspection` 테스트 3개 파일의 15건이 통과했다. |

검증 자료는 [Blender 정적 검사](evidence/movement.json), [네이티브 MCP 기록](evidence/native-mcp.json), [Chrome 검사 및 성능](web/browser-verification.json)에 있다. `.blend`는 199,409바이트, GLB는 477,612바이트다.

## 비교 관찰

| 구도 | 두 렌더에서 확인한 내용 |
|---|---|
| REF-01 | 동일한 컷어웨이에서 전면 입구, 긴 양측 라운지, 중앙 플로어, 무대, 보조 구획을 확인했다. 관람 시점에는 외벽과 천장을 표시한다. |
| REF-02 | 낮은 테이블과 좌측 라운지 너머로 바와 무대가 구분된다. 중앙 입구 포털이 오른쪽 전경에 보이는 것은 REF-01 평면을 적용한 결과다. |
| REF-03 | LED·부스 중심축, 양측 스피커, 모니터와 무대 계단의 배치가 맞는다. |
| REF-04 | 무대 중앙축, 좌우 단차·계단, 천장 트러스의 반복이 맞는다. Blender의 별도 분위기 렌더는 보라·청록 무대광과 따뜻한 주변광을 검토하기 위한 것이다. |
| REF-05 | 포털 기둥 사이에 무대와 LED가 보이고, 입구에서 중앙 플로어까지 같은 레벨로 이어진다. |

Blender 구조 컷은 Workbench의 그림자와 캐비티를, 브라우저는 Three.js의 기본 PBR 재질과 검토용 광원을 사용했다. 밝기와 그림자 차이가 있다. Blender 면광원과 분위기 렌더의 효과는 GLB에 포함하지 않았다. [5개 구도 나란히 보기](compare.html)

## 로컬 성능 기준선

Windows 빌드 26200, i5-1335U, Intel Iris Xe(ANGLE D3D11), 헤드리스 Chrome 158.0.8127.89, Three.js r187, WebGL2에서 측정했다. 캡처 해상도는 960×540, DPR은 1이다.

| 지표 | 측정값 |
|---|---:|
| GLB | 477,612바이트 / 가시 모델 총 6,454삼각형 |
| 카메라별 드로콜 · 그려진 삼각형 | REF-01 165 · 6,286 / REF-02 158 · 6,154 / REF-03 70 · 3,778 / REF-04 107 · 4,450 / REF-05 139 · 5,098 |
| 최초 로드 · 첫 프레임 제출 | 54.9ms · 175.1ms |
| 재로딩 · 첫 프레임 제출 | 24.4ms · 41.7ms |
| REF-04 프레임 측정 | 약 60.0fps, 181프레임, 프레임 간격 p50 16.7ms / p95 16.8ms |
| REF-04 CPU 렌더 제출 | p50 0.7ms / p95 1.0ms |

로드는 로컬 요청과 파싱 시간이다. CPU 제출에는 GPU 완료와 화면 합성이 포함되지 않는다. 추가 인프라 비용 없이 로컬 제작·검증을 실행했다.

## 검증 중 발견한 문제

- 처음 컷어웨이에서 가까운 외벽이 전면 라운지와 바를 가렸다. 컷어웨이 전용으로 가까운 외벽 상부와 지붕을 숨겼다. 플레이 모드의 외벽과 충돌 범위는 유지했다.
- 처음 GLB에서 측면 가구의 연결 정보와 실제 충돌체가 같은 속성 키를 썼다. 일부 가구가 브라우저에서 숨겨졌다. 시각 오브젝트는 `related_collision_id`로 연결하고, `Collider_` 오브젝트만 실제 충돌체로 읽도록 수정했다. 최종 GLB로 5개 화면과 이동 검사를 다시 실행했다.

## 재현

기존 의존성과 로컬 Blender 5.3을 사용한다. 작업 경로는 저장소 루트다.

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$world = 'docs/world-01-b'
python -B "$world/draw_plan.py"
& $blender --offline-mode --factory-startup --disable-autoexec --background --python-exit-code 1 --python "$world/blockout.py" -- --plan "$world/club_plan.json" --output $world
& $blender --offline-mode --factory-startup --disable-autoexec --background --python-exit-code 1 --python "$world/verify_movement.py" -- --plan "$world/club_plan.json" --blend "$world/underground_club.blend" --output "$world/evidence/movement.json"
node "$world/web/check-world.mjs"
node "$world/web/check-world.mjs" --serve
```

`--serve`가 출력한 `127.0.0.1` 주소에서 5개 카메라와 이동 모드를 확인할 수 있다. 자동 검증 모드는 실행 뒤 서버와 브라우저를 정리한다. 비교 페이지도 Chrome에서 열어 5개 섹션과 이미지 15개가 표시되는지 검사했다. [브라우저 실행 상세](web/README.md)

변경 범위는 `docs/world-01-b/`의 도면·모델·검증 코드와 산출물, `ROADMAP.md`와 `DECISIONS.md`의 이번 검수 기록이다. 기존 서비스 회귀 검사는 `npm test -- tests/venue-presence.test.ts tests/audio-timeline.test.ts tests/audio-inspection.test.ts`로 실행했다.

## 사용자 검수 범위

치수·구획·시야를 검토한다. 현 단계의 웹 성능은 단일 로컬 참관자 기준이며 운영 또는 멀티플레이 부하를 검증한 수치로 사용하지 않는다. 정식 이동·권한 동기화, 모바일·경량 모드 연동, 오디오 연동, 접근성 규격과 공연자 경사 접근은 별도 검증 대상이다. 공간 구조가 승인된 뒤에 최종 가구·재질·LED·조명·아바타를 추가한다.
