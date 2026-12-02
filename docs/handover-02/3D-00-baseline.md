# KC / FIRST STAGE · HANDOVER-02 / 3D-00

**2026-12-01 · 기준 커밋 `8b059027923b40c631bfea1662b18812e373091e` · 로컬 `chokara`**

3D와 경량 공연장 화면을 현재 프로덕션 빌드에서 캡처하고, 독립 브라우저 세션에서 정지 장면의 렌더링을 측정했습니다. 이 기록의 스크린샷과 수치는 3D-01 디자인 검토용입니다. Phase 05는 별도 승인 대기 상태입니다.

## Git 공동 개발 상태

| 대상 | 확인 결과 |
| --- | --- |
| 작업 경로 | `C:\Users\02whd\OneDrive\문서\GitHub\CHOandKwon` |
| 원격 `origin` | [02whdydrud-ctrl/CHOandKwon](https://github.com/02whdydrud-ctrl/CHOandKwon) |
| 원격 `HEAD`, `main` | `HEAD → main`, `8b05902` |
| 원격 `spike/shared-server-validation` | `8b05902` |
| 로컬 `chokara` | `8b05902`, 원격 브랜치와 업스트림 미설정 |
| 로컬 `main`과 캐시된 `origin/main` | `8b05902`. 현재 HEAD 대비 차이는 앞섬 0, 뒤처짐 0 |
| 작업 트리 | 추적 파일 변경과 스테이징 0건. 새 문서·측정 JSON·PNG는 미추적 상태 |

`git ls-remote --symref origin HEAD 'refs/heads/*'`의 원격 응답을 기준으로 비교했습니다. 원격 브랜치 발행은 GitHub Desktop에서 사용자가 진행합니다. 기존 `CHOandKwon` 저장소를 선택하고 **Current Branch**가 `chokara`인지 확인한 뒤 **Publish branch**를 누릅니다. 발행은 커밋된 이력에 적용되므로 이 문서와 PNG를 공유할 때는 별도 검토와 커밋이 필요합니다. 이후 `git branch -vv`와 `git ls-remote --heads origin refs/heads/chokara`로 연결을 확인할 수 있습니다. [GitHub Desktop Windows 안내](https://docs.github.com/en/desktop/making-changes-in-a-branch/managing-branches-in-github-desktop?platform=windows#publishing-a-branch)

## HANDOVER-01 종료 기록 변경안

[REPORT.md·ROADMAP.md 반영 문안](HANDOVER-01-record-proposal.md)에 Phase 04 구현 완료, 추가 미리 듣기 검증, `Content-Length` 관측 차이, 정식 Playwright 편입안과 줄바꿈 정책을 적었습니다. 기존 문서는 검토용 기준으로 유지했습니다.

## 스크린샷

기존 `/`와 `/venue`의 실제 브라우저 화면입니다. 공연장 캡처는 테스트용 익명 참가자 세 명을 표시했습니다. 모바일은 390 CSS px, 터치 에뮬레이션, DPR 1에서 촬영했습니다.

| 뷰포트 | 메인 홈페이지 | 3D 공연장 | 경량 공연장 |
| --- | --- | --- | --- |
| 1920×1080 | [홈](screenshots/1920x1080-home.png) | [3D](screenshots/1920x1080-venue-3d.png) | [경량](screenshots/1920x1080-venue-lite.png) |
| 1280×720 | [홈](screenshots/1280x720-home.png) | [3D](screenshots/1280x720-venue-3d.png) | [경량](screenshots/1280x720-venue-lite.png) |
| 390×844 | [홈](screenshots/390x844-home.png) | [첫 화면](screenshots/390x844-venue-3d.png) · [전체 스크롤](screenshots/390x844-venue-3d-full.png) | [첫 화면](screenshots/390x844-venue-lite.png) · [전체 스크롤](screenshots/390x844-venue-lite-full.png) |

- [아바타 확대](screenshots/1920x1080-avatar-detail.png)와 [무대 확대](screenshots/1920x1080-stage-detail.png)는 1920×1080 캔버스에서 잘라 최근접 방식으로 각각 3배, 2배 확대했습니다. 카메라와 장면은 같은 상태입니다.
- 1280×720에서는 이동 조작이 첫 화면 아래에 있습니다. 390px에서는 한 열로 배치되고 3D 화면 아래에 이동·오디오·참가자 순서로 이어집니다. 둘 다 공연장 화면에서 가로 넘침이 없음을 브라우저에서 확인했습니다.

## 3D 구조와 좌표

| 항목 | 현재 코드 기준 |
| --- | --- |
| 축과 규모 | `+Y`가 위, `−Z`가 무대 방향입니다. 바닥은 X×Z 12.4×13.5, X −6.2~6.2 / Z −7.75~5.75입니다. 무대는 10.7×3.9, X −5.35~5.35 / Z −7.05~−3.15입니다. 단위는 코드상의 월드 단위입니다. |
| 카메라 | 직교 카메라가 (0, 11.5, 15.5)에서 (0, 0.2, −1.6)을 바라봅니다. 클리핑은 0.1~60입니다. 창 크기에 맞춰 투영 영역을 조정하며, WebGL2의 안티앨리어싱을 사용하고 DPR을 1.5로 제한합니다. |
| 아바타 | 참가자별 `Group`에 다리 박스 2개, 오각형 실린더 몸통, 정이십면체 머리, 바닥 표식이 있습니다. 몸통은 5개 팔레트에서 선택되고 자신의 아바타는 링으로 표시됩니다. 네트워크 좌표를 직접 적용하며 스켈레톤·클립·보간이 없습니다. |
| 이동·충돌 | 버튼과 포커스된 방향키·WASD 입력은 0.5 단위입니다. 서버·클라이언트는 X −5~5 / Z −1.9~4.6, 즉 10×6.5 범위로 제한합니다. 스폰 후보 66개에서 기존 참가자와의 간격을 고려합니다. 이동 중 벽·장애물·아바타 충돌은 없습니다. |
| 장면·재질 | 스테이지, 벽, 스피커, 조명 봉, 부스, 바닥 선을 기본 도형으로 만듭니다. HemisphereLight 2.1과 DirectionalLight 2.3을 사용합니다. 불투명 표면은 Lambert, 원·링 표식은 Basic입니다. 3D 텍스처·실시간 그림자·후처리는 없습니다. |
| 제작 에셋과 로딩 | 공연장 캔버스가 클라이언트에서 지연 로드되면 도형을 코드에서 생성합니다. 모델 로더, GLB, Blender 원본은 없습니다. 현재 경량 화면의 WebP와 공동 청취 WAV는 `public/`에서 별도로 제공됩니다. WebGL 초기화 실패·컨텍스트 손실과 모션 감소 설정은 경량 모드로 이어질 수 있습니다. |

[장면 생성과 정리](../../src/venue/scene.ts#L48) · [좌표 검증](../../src/venue/presence.ts#L21) · [스폰과 접속 리스](../../src/venue/presence-room.ts#L10) · [캔버스와 모드 전환](../../src/app/venue/venue-experience.tsx#L12)

고정 장면은 박스 30개와 원 2개로 **32개 메시·408개 삼각형**입니다. 로컬 아바타는 **5개 메시·112개 삼각형**, 원격은 **5개 메시·80개 삼각형**입니다. 메시마다 단일 재질을 사용합니다. 아래 수치는 뷰 밖에서 생략되는 메시를 제외하기 전의 계산값입니다. 참가자 1명은 실제 캡처 계측과 일치했습니다.

| 참가자 수 | 잠재 드로콜/회 | 삼각형/회 | 지오메트리 배열 페이로드 |
| ---: | ---: | ---: | ---: |
| 1 | 37 | 520 | 33.1 KiB |
| 20 | 132 | 2,040 | 134.7 KiB |
| 30 | 182 | 2,840 | 188.3 KiB |

페이로드는 설치된 Three.js의 각 geometry 위치·법선·UV·인덱스 배열 바이트를 합산한 값입니다. 객체·재질·GPU 버퍼 오버헤드, 깊이·MSAA 프레임버퍼와 컴포지터 메모리는 별도입니다. 서버의 64명 제한은 코드 상한이며, 처리 용량은 아직 실측하지 않았습니다.

## 성능 실측

Windows 빌드 26200, Intel Core i5-1335U(논리 CPU 12), RAM 15.7 GiB, Intel Iris Xe(ANGLE/D3D11), Chrome 158.0.8127.88 headless, Playwright 1.65.1, Three.js 0.187.0, Next.js 16.4.6에서 측정했습니다. SwiftShader 허용 플래그를 사용했으며 계측된 WebGL 렌더러는 Intel Iris Xe였습니다. 기존 프로덕션 빌드를 `npm start -- --port 3002`로 열고 테스트 DB는 격리했습니다.

각 모드는 신규 브라우저 컨텍스트에서 익명 참가자 한 명, 이동·재생 입력 없이 3초 준비 후 약 8초씩 1회 관측했습니다. 참가와 오디오 상태 폴링은 활성 상태였습니다. CPU 수치는 WebGL clear 시작부터 마지막 draw 반환까지의 **제출 구간**입니다. Three.js의 전체 장면 처리 시간, GPU 완료 시간 및 화면 합성은 이 수치에 포함되지 않습니다. 메모리는 Chrome CDP `JSHeapUsedSize` 3개 표본의 중앙값입니다.

| 뷰포트 | 실제 3D 버퍼 | 3D 렌더/초 | 드로콜/삼각형 | CPU 중앙값 / p95 | 3D / 경량 JS 힙 |
| --- | --- | ---: | ---: | ---: | ---: |
| 1920×1080 | 824×530 | 2.49 | 37 / 520 | 1.2 / 1.6 ms | 10.03 / 6.18 MiB |
| 1280×720 | 722×464 | 2.49 | 37 / 520 | 0.8 / 2.2 ms | 9.43 / 5.92 MiB |
| 390×844 | 348×258 | 2.49 | 37 / 520 | 1.1 / 3.4 ms | 9.33 / 5.96 MiB |

3D에서 케이스별 20회 렌더링을 기록했습니다. 경량 모드에는 WebGL 렌더가 0회였으며 각 케이스에서 참가 상태 20회와 오디오 상태 8회 응답이 확인됐습니다. JS 힙 수치는 페이지별 표본으로, 전체 탭 프로세스나 GPU 메모리 추산에 사용할 수 없습니다. 약 8초씩 한 차례 측정한 결과이므로 해상도별 차이를 일반적인 성능 순위로 해석하기 어렵습니다. [실측 원자료](3D-00-measurements.json)

**이벤트 기반과 지속 렌더링.** 현재는 크기 변경·이동·참가 스냅샷에서 렌더링합니다. 정지 상태에서도 400ms마다 새 스냅샷을 받기 때문에 초당 약 2.5회 렌더가 관측됐습니다. 애니메이션·위치 보간을 30 FPS 또는 60 FPS에서 계속 실행하면 동일한 장면에서 제출 횟수는 약 12배 또는 24배입니다. 이는 호출 횟수 비교입니다. 실제 프레임 비용은 모델·재질·아바타 수, 애니메이션 계산과 GPU 환경에 따라 측정해야 합니다.

**`NOT_RUN`.** GPU 프레임 시간·메모리, 전체 프로세스 메모리, 최초 WebGL 초기화 시간, 고DPR·실기기·다른 브라우저, 이동 또는 음원 재생 중 부하, 20~30명 동시 접속, GLB 및 지속 렌더링 성능. 기존 HANDOVER-01 재생·이동 결과는 별도의 기능 검증입니다.

## Blender → GLB 파이프라인 제안

1. **공간 규격과 원본**을 먼저 합의합니다. 기준 스크린샷을 놓고 바닥·무대 크기, 시점과 여백을 검토합니다. 현 좌표 기준의 Y-up, −Z 무대 방향, 원점 및 월드 단위와 Blender 단위의 대응을 기록합니다. `stage`, `spawn`, `collider`처럼 런타임에서 읽을 노드 이름과 라이선스, `.blend` 원본 관리 위치를 정합니다.
2. **정적 장면 한 개**를 GLB로 내보냅니다. 카메라·조명과 입력 범위는 애플리케이션이 유지하는 안으로 시작할 수 있습니다. 기존 `buildClub` 근처에 Three.js 제공 `GLTFLoader`와 로딩·실패 처리, 모드 전환 시 늦게 로드된 리소스의 정리, 텍스처·재질 소유권 관리를 추가하는 범위입니다. 압축을 도입할 경우 별도 디코더와 전송·초기화 비용을 함께 검토합니다. [Blender glTF 2.0 내보내기](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html) · [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
3. **아바타와 카메라 확장**은 후속 검증으로 둡니다. 원점 이동 없는 idle/walk 클립, 공유 지오메트리·재질·텍스처, 인스턴스별 스켈레톤과 애니메이션 믹서를 검토합니다. 좌표 스냅샷의 표시 보간은 렌더러에서, 새 충돌 규칙은 서버·클라이언트가 공유할 계약에서 다룹니다. [Three.js SkeletonUtils](https://threejs.org/docs/pages/module-SkeletonUtils.html) · [Three.js AnimationMixer](https://threejs.org/docs/pages/AnimationMixer.html)

## 공동 개발 파일 경계

| 파일 | 변경 경계 |
| --- | --- |
| [src/venue/scene.ts](../../src/venue/scene.ts) | 3D 담당. 모델·재질·조명·카메라·자원 해제. 좌표 규약 변경은 참가 담당과 합의합니다. |
| [venue-canvas.tsx](../../src/app/venue/venue-canvas.tsx) | 3D 담당. 캔버스 마운트·해제·스냅샷 전달. 오류·대체 화면 계약 변경은 UI 담당과 검토합니다. |
| [venue-experience.tsx](../../src/app/venue/venue-experience.tsx) | 공동. 3D·경량 전환, 입력, 참가자 목록과 플레이어 조립을 담당합니다. |
| [presence.ts](../../src/venue/presence.ts), [presence-room.ts](../../src/venue/presence-room.ts), [use-presence.ts](../../src/venue/use-presence.ts), [참가 API](../../src/app/api/venue/presence/route.ts) | 참가 시스템 담당 및 공동 계약. 도형 교체는 현재 좌표 DTO를 그대로 소비할 수 있습니다. 스폰·충돌·좌표 범위나 프로토콜 변경에는 담당자 합의가 필요합니다. |
| [venue.module.css](../../src/app/venue/venue.module.css), [globals.css](../../src/app/globals.css), [venue-messages.ts](../../src/i18n/venue-messages.ts) | 공연장 UI·공용 스타일·언어 리소스는 공동 검토 대상입니다. |
| [venue.browser.mjs](../../tests/venue.browser.mjs), [audio-poc.browser.mjs](../../tests/audio-poc.browser.mjs) | 공용 인수 기준입니다. 캔버스·참가자·경량 모드가 바뀌면 기존 이동·재접속·오디오 회귀를 실행합니다. |
| [src/audio](../../src/audio), [src/auth](../../src/auth), [src/db](../../src/db), [src/tracks](../../src/tracks) | 각 시스템 담당 범위입니다. 현재 3D는 오디오 타임라인과 신원·DB·업로드 구현에 직접 의존하지 않습니다. |

음악은 독립 HTML Audio 컴포넌트가 서버 시간으로 동작합니다. 참가 API는 400ms 상태 스냅샷을, 캔버스는 그 스냅샷의 공개 ID·좌표를 소비합니다. 경량 모드에서도 같은 참가 목록과 오디오를 유지하는 점이 회귀 기준입니다.

## 3D-01 착수 조건

- 제품 소유자가 이번 스크린샷을 검토하고 첫 GLB 실험의 범위, 무대·관객 배치와 카메라 기준을 승인합니다.
- 공동 개발자가 담당 파일, 좌표·스폰·충돌 규약, Blender 원본과 GLB의 출처·관리 위치, 모델·텍스처 다운로드 및 렌더링 예산을 합의합니다.
- 같은 스크린샷 해상도와 참가 조건에서 재현할 성능 비교 항목을 결정합니다. 첫 검증은 정적 GLB와 기존 장면·경량 대체 화면을 모두 확인하고, `test:venue`와 `/venue` 오디오 회귀를 수용 기준에 포함합니다.
- 제품 소유자의 3D 개발 승인을 받은 시점에만 3D-01을 시작합니다. Phase 05는 별도 승인 항목입니다.
