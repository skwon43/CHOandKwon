# WORLD-02-A · Underground Club 3인칭 플레이 검수

WORLD-01-B의 블록아웃과 좌표계를 사용해 아바타를 조작할 수 있는 로컬 World Studio를 구축했다. 입장점에서 중앙 플로어, 양측 라운지, 전면 소셜 라운지, 바 앞, 무대 앞을 직접 확인할 수 있다. 이번 검수의 대상은 공간 크기, 시야, 이동과 카메라다.

## 직접 플레이

로컬 주소는 [World Studio](http://127.0.0.1:4312/)다. 화면을 클릭하고 **WASD**로 이동한다. 마우스를 드래그하면 시점이 회전하며 휠로 카메라 거리를 조절한다. **입장 위치로**를 눌러 시작점과 기본 카메라를 복원한다.

| 시점 | 조작과 용도 |
|---|---|
| 3인칭 추적 | 아바타를 걷게 하고 이동 방향을 바꾼다. 스테이지 중앙축과 전경의 아바타는 REF-04의 구도를 참고했다. |
| 자유 카메라 | WASD로 카메라를 움직이고 Q/E로 높이를 조절한다. 드래그와 휠은 방향과 화각을 바꾼다. |
| 관람 카메라 | 기존 REF-01~05 구도에서 배치를 확인한다. REF-01은 컷어웨이다. |

**검수 역할**을 공연자로 바꾸면 같은 입장점에서 스태프 구획과 무대 접근을 검토할 수 있다. **로컬 테스트 관객**은 0·5·15·30·50명을 지원한다. **충돌체 표시**는 54개 프록시를 화면에 표시한다. **GLB 교체**는 기존 보행면·충돌체·마커·카메라 계약에 맞는 파일을 받는다. 읽기에 실패하면 직전 모델에서 계속 플레이할 수 있다.

## 인수와 렌더링 경로

- [WORLD-01-B 공간 명세](../world-01-b/SPACE_SPEC_KO.md), [5개 원본과 기존 Blender/Chrome 비교](../world-01-b/compare.html), [기존 브라우저 검증](../world-01-b/web/browser-verification.json)을 인수 기준으로 사용했다. 전용 미리보기의 이동 방식도 검토했다.
- `underground_club.blend`, `underground_club.glb`, `blockout.py`, `club_plan.json`은 기존 위치에서 사용한다. 공간 파일을 복제하거나 치수·구획을 재편하지 않았다. GLB SHA-256은 `ecb157cd534a34d5a3e469668af8dbf2ad4865f185d310bad090dcda4ef34753`, 평면 SHA-256은 `d165100d31d997747b41dc52f040ffab50abd768ad1ebe95c5e384e451dcb3a8`이다.
- 서비스 `/venue`와 Studio는 `src/venue/render-surface.ts`에서 동일한 Three.js WebGL2 캔버스, 리사이즈, 렌더 호출과 해제를 사용한다. 기존 서비스의 카메라·장면·참석 인터페이스는 기존 경로에서 유지한다. Studio는 루프백에서만 번들을 응답하는 별도 프로세스다.
- Blender의 `[x, y, z]`를 Three.js의 `[x, z, −y]`로 사용한다. 렌더의 GLB와 이동의 공간 명세를 로드할 때 ID와 경계를 비교한다. 충돌체·카메라 충돌은 같은 계획의 서로 다른 계산을 사용한다.

## 아바타와 검증 범위

Blender 5.3의 Python API로 신장 1.75m, 발 원점, 22개 본의 휴머노이드 스킨을 제작했다. 의상은 기본 상·하의와 신발을 사용했다. Blender에서 재가져온 GLB는 `Idle` 3.0초와 `Walk` 1.2초의 제자리 루프를 보존한다. 원점 이동은 브라우저가 적용하고, 보행 방향과 캐릭터 회전을 연동한다. Blender MCP는 활성 씬과 생성 원본 헤더를 조회하는 데 사용했고 에셋 작성·저장·내보내기는 격리 CLI에서 실행했다. [아바타 검증 근거](avatar/verification.json)

정적 관객 배치는 같은 스켈레톤의 복제본을 독립 Idle 위상으로 움직인다. 간격은 관객 사이의 최소 중심 거리다. 카메라 화면 안의 관객 수는 흉부 높이 투영을 기준으로 하며 다른 관객에 가려진 경우도 포함한다. 관객과 공연자 구분은 검수용 로컬 규칙이다. Studio는 실제 사용자 위치, 회원, 음악, 예약 또는 데이터베이스를 사용하지 않는다.

## 실제 브라우저 및 회귀 검증

| 검증 항목 | 결과 | 확인 내용 |
|---|---|---|
| 3인칭·자유·관람 시점 | **PASS** | 실제 키와 마우스로 Idle→Walk, 이동 방향 전환, 카메라 회전·휠·높이 조절, 관람 구도, 시작 위치 복원을 실행했다. |
| 공용 동선 | **PASS** | 입구, 댄스 플로어, 양쪽 라운지, 전면 소셜 라운지, 바 앞, 무대 앞에 접근했다. 양쪽 경사로와 계단으로 +0.45m 라운지에 올랐다. |
| 캐릭터 충돌과 출입 | **PASS** | 포털 벽 `PortalWest`와 바 스툴 `BarStool2`가 이동을 막았다. 관객은 무대와 뒤쪽 보조 공간 접근이 차단됐고 공연자는 +0.75m 무대와 백스테이지에 도달했다. 입구에서 S를 눌렀을 때 Y≈−15.65에서 `walk_boundary`가 이탈을 막았다. |
| 별도 카메라 충돌 | **PASS** | 아바타를 정지한 채 카메라를 움직였다. 전면 벽 `FacadeWest`에서 카메라 거리가 요청한 4.70m에서 2.77m로 줄었다. 별도 단위 검사에서 기둥 충돌, 모서리 전환, 천장과 단차도 확인했다. |
| GLB 생명주기·디버그 표시 | **PASS** | 로컬 GLB 재로딩과 색이 다른 호환 GLB 교체, 잘못된 파일의 오류와 직전 모델 유지, 기본 모델 복구 및 충돌체 표시를 확인했다. |
| 기존 공연장 | **PASS** | 새 공통 모듈을 사용하는 로컬 Next 소스에서 기존 Chrome·Edge 테스트를 실행했다. 공동 오디오 지속, 참가자 이동·재연결·퇴장, 경량 모드, WebGL 없는 390px 모드, 모션 감소 동작이 통과했다. |
| TypeScript 및 관련 단위 검사 | **PASS** | 타입 검사와 4개 파일 24개 Vitest 검사가 통과했다. 이 중 Studio 충돌·역할·배치 검사는 9개다. |

공연자 백스테이지 접근은 무대 벽 옆 약 0.90m 폭의 기존 통로를 사용했다. 브라우저에서 한 명의 통과를 확인했다. 입장 직후에는 전면 공간의 깊이 때문에 카메라가 당겨지고, 플로어 진입 뒤에는 REF-04와 같이 아바타 전신과 무대가 한 화면에 들어온다. 전체 공간 구조는 모델과 평면 해시로 대조했다. [조작·이동 검증 기록](studio-browser-verification.json) · [기존 공연장 테스트 로그](venue-regression.log)

## 관객 밀도와 렌더링 성능

같은 14×18m 플로어와 REF-01 컷어웨이에서 비교했다. 5명에서는 빈 구역이 넓게 보였고, 15명부터 여러 부분에 관객이 분포했다. 30·50명에서도 양측 라운지와 무대 경계가 읽혔지만 중앙부의 관객 간격이 좁아졌다. 이 배치는 한 명씩 있는 로컬 모형이며 군중의 이동·대기열 수용은 별도 검증 대상이다.

| 로컬 관객 | 화면 범위 안 인원 | 최소 중심 간격 | FPS | 프레임 간격 p95 | CPU 제출 p95 | 드로콜 / 삼각형 |
|---|---:|---:|---:|---:|---:|---:|
| [5명](screenshots/studio-crowd-5.png) | 5 | 2.88m | 60.00 | 16.8ms | 2.0ms | 220 / 22,718 |
| [15명](screenshots/studio-crowd-15.png) | 15 | 1.01m | 59.99 | 16.8ms | 3.0ms | 310 / 49,998 |
| [30명](screenshots/studio-crowd-30.png) | 30 | 0.95m | 60.00 | 16.9ms | 3.7ms | 445 / 90,918 |
| [50명](screenshots/studio-crowd-50.png) | 50 | 0.95m | 59.99 | 16.8ms | 4.5ms | 625 / 145,478 |

Windows 26200, i5-1335U, Intel Iris Xe의 ANGLE D3D11, 헤드리스 Chrome 158.0.8127.89의 WebGL2에서 측정했다. 페이지는 1440×960, 캔버스는 1164×889, DPR 1이다. 조건별로 예열 후 프레임 간격 120개를 측정했다. CPU 제출 수치는 GPU 완료를 포함하지 않는다.

## 실행과 재현

저장소 루트에서 실행한다. 브라우저 브랜치나 외부 웹 호스팅 설정은 필요 없다.

```powershell
node docs/world-02-a/studio/serve.mjs --port 4312
node docs/world-02-a/check-studio.mjs http://127.0.0.1:4312/
npm test -- tests/studio-motion.test.ts tests/venue-presence.test.ts tests/audio-timeline.test.ts tests/audio-inspection.test.ts
node docs/world-02-a/run-venue-regression.mjs
```

아바타를 다시 생성하거나 검증할 때는 설치된 Blender를 오프라인 백그라운드로 실행한다.

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$avatar = 'docs/world-02-a/avatar'
& $blender --offline-mode --factory-startup --disable-autoexec --background --python-exit-code 1 --python "$avatar/build_avatar.py" -- --output $avatar --preview
& $blender --offline-mode --factory-startup --disable-autoexec --background "$avatar/avatar.blend" --python-exit-code 1 --python "$avatar/verify_avatar.py" -- "$avatar/avatar.glb" "$avatar/verification.json"
```

## 변경 파일

| 파일 | 범위 |
|---|---|
| `src/venue/render-surface.ts`, `src/venue/scene.ts` | 운영 공연장과 Studio의 공통 렌더링 수명주기 추출 |
| `src/venue/studio-motion.ts`, `tests/studio-motion.test.ts` | 보행과 카메라 충돌, 관객·공연자 접근, 관객 배치 검증 |
| `docs/world-02-a/studio/` | 로컬 서버, Studio 화면, 모델·애니메이션·카메라 제어 |
| `docs/world-02-a/avatar/` | bpy 제작·검증 코드, Blender 원본, GLB, 렌더와 데이터 |
| `docs/world-02-a/check-studio.mjs`, `run-venue-regression.mjs` | 실제 브라우저 검증, 기존 경로 회귀 및 격리된 실행 환경 |
| `ROADMAP.md`, `DECISIONS.md` | 검수 상태와 공통 렌더링 및 로컬 역할 분리 결정 기록 |

Studio 관객은 실접속이나 서버 성능 지표에 포함되지 않는다. 이번 수치는 단일 로컬 데스크톱의 검수 기준선이다. 인체 배치와 디자인, 보행 속도, 카메라 거리는 사용자 검수 후 결정한다.
