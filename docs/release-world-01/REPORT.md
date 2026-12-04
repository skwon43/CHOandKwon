# RELEASE-WORLD-01 · 사이트 공동 플레이와 Preview 인계

기존 사이트의 **Enter the venue**에서 `/venue`로 입장한다. 로컬 검수에서 두 계정으로 로그인하면 OPT-01 클럽과 B-03을 사용한다. WASD와 드래그, 마우스 휠로 이동과 카메라를 조작한다. HIGH·BALANCED·LOW는 3D의 해상도를 바꾼다. 경량 모드에서도 참여자 목록과 기존 공동 음악 플레이어를 사용한다. World Studio는 개발자 제작·비교 경로로 남는다.

## 독립 작업과 커밋

통합 기본 SHA는 `b29c5afe718e8e849a5d20e578f8f9a630d79f8b`다. 현재 작업 트리와 등록된 AVATAR-01 작업 트리를 조사했다. WORLD-NET-01은 기존 기획 채팅에서 명세를 찾았으며 기존 실행 경로의 `venue:lobby`가 2차원 위치용이라는 사실을 확인했다. 새 3차원 방은 통합 브랜치에서 구현했다. [B-03 인수](AVATAR_INTAKE_KO.md)

| 작업 | 통합 브랜치의 독립 커밋 | 로컬 원본 보관 커밋 |
|---|---|---|
| WORLD-01-B | `ddd938f` | `f6a7fa0` |
| WORLD-02-A | `e7ab10e` | `ed05ed8` |
| WORLD-ART-01 | `3385a98` | `674ce42` |
| WORLD-ART-02 | `b030be3` | `acd1213` |
| WORLD-OPT-01 | `cf39578` | `1c04652` |
| AVATAR-01 | `1738dee` | `6c223fc` |
| WORLD-EASTER-01 정책 | `f4acc66` | — |
| WORLD-NET-01 | `2990dde` | — |
| 실제 `/venue` 통합 | `fd590ad` | — |
| 배포 격리 준비 | `26f80f9` | — |
| Realtime 알림 스케줄 안정화 | `a73609d` | — |
| 정지 위치와 재접속 순서 보정 | `7a4cbba` | — |

`codex/world-source-archive`에는 Blender 원본과 개발 증거를 보존했다. 출시 준비 브랜치는 `world-multiplayer-preview`이며, 기존 미커밋 WORLD-00-B·Phase 05-A 작업은 원래 위치에 있다. 이전 시각 단계들의 최종 World Studio 통합 코드는 WORLD-OPT-01 커밋에 묶었다.

## 실제 사이트와 3차원 방

서버는 기존 Better Auth 세션에서 프로필 공개 ID와 닉네임을 읽는다. Preview 참가자 두 명을 허용 목록으로 제한한다. DB 잠금으로 계정당 하나의 활성 조작 연결을 유지하며 최신 탭이 이어받는다. 먼저 열린 탭의 종료 요청은 새 연결을 제거할 수 없다. 다른 계정은 유효 세션의 아바타만 받는다. 위치, 높이, 회전, Idle·Walk를 서버에서 선별하고 클라이언트에서 원격 위치를 보간한다. 높이와 무대 권한은 기존 보행면·충돌체와 현재 공연자 정보를 쓴다.

로컬은 격리된 PGlite와 인증된 HTTP 스냅샷을 사용한다. Preview용 별도 PostgreSQL과 Supabase 비공개 Broadcast는 상태 변경을 알리는 경로로 구성했다. 클라이언트는 기존 서버 세션으로 정본을 읽는다. 알림에 참가자 정보가 들어가지 않는다. 운영 `venue:lobby`는 기존 화면에 남는다. [Preview 구성 및 운영 격리](PREVIEW_SETUP_KO.md)

반복 검증에서 마지막 이동 입력이 서버의 속도 제한에 걸릴 때 내 아바타와 상대 화면의 정지 좌표 사이에 약 0.177m 차이가 남는 경우를 확인했다. 입력 처리가 끝나면 내 아바타가 서버 좌표와 회전에 수렴하며 보정 프레임을 다시 이동 입력으로 보내지 않는다. 최종 검사에서 마지막 걷기 프레임 직후의 예측 차이는 최대 0.78m였고, 정지 후 두 화면의 차이는 0.01m 미만으로 수렴했다. 방 전체에서 갱신 순서를 증가시켜 상대가 일시 퇴장을 놓쳐도 재접속 기록을 읽게 했다.

WORLD-EASTER-01은 지정한 두 계정, 상대방의 명시적 동의, 양측 접속, 1.5m 거리와 2초 간격을 서버에서 확인한다. F 입력의 연출은 허가된 이벤트에만 연결한다. 일반 참여, 음악, 계정 상태와 별개이며 운영에서는 라우트와 기능이 비활성이다. 아바타나 공연장 원본에 신규 아트워크를 추가하지 않았다.

## 배포 파일

| `/world` 파일 | 크기 |
|---|---:|
| `underground_club_baked.glb` | 11,894,860 B |
| `b03.glb` | 5,095,008 B |
| `house-lightmap.png` | 610,241 B |
| `club_plan.json` | 12,508 B |
| `house-bake.json` | 6,109 B |
| `manifest.json` | 1,190 B |
| `LICENSES.txt` | 566 B |
| **합계** | **17,620,482 B** |

실제 Next 경로는 Preview 전용 화면과 서버 API, 월드 전송·충돌·렌더 모듈, 선택형 연출 권한, 별도 방 마이그레이션이다. 출시 파일은 `/public/world`에 설치했다. `.vercelignore`는 제작 증거, 로컬 데이터베이스와 원본 파일을 배포 소스에서 제외하고 앱이 재사용하는 Studio 런타임 모듈을 포함한다. [경로·원본 해시](../../public/world/manifest.json)

로컬에서 배포 제외 패턴을 대조해 GLB·라이트맵 경로와 런타임 모듈 4개가 포함되고 Blender 원본·검수 PNG·로컬 DB·`.env.local`이 제외되는 것을 확인했다. [전체 변경 파일 목록](CHANGED_FILES.txt)

## 실제 브라우저 검증

격리된 Next.js Production Build에서 독립 Chrome 158과 Edge 158에 서로 다른 Better Auth 계정으로 로그인했다. 두 브라우저는 같은 Intel Iris Xe PC에서 실제 `/venue`를 열었다. **B-03 두 체와 닉네임, 양방향 WASD·회전, 원격 Idle·Walk와 보간 재생을 확인했다.** 보간은 두 방향에서 96·64프레임 관측됐고, 정지 좌표는 두 방향에서 수렴했다. 여섯 런타임 애셋과 월드 GET 7건·POST 247건이 HTTP 200이었으며 브라우저 외부 요청 및 페이지 오류는 0건이었다. 초기 POST 원본 확인을 서비스의 공통 검사로 맞추고 정지 좌표를 보정한 최종 앱 소스로 재검증했다. [검증 원자료](evidence/two-browser-world.json)

| 항목 | 로컬 결과 |
|---|---|
| 동시 로그인·직접 주소 | 두 계정과 두 렌더 액터를 확인. 로그인 전 월드 API 401 |
| 같은 계정 중복 탭 | 새 탭이 조작을 이어받음. 이전 탭을 닫는 동안 상대 화면의 37개 표본에서 아바타 한 체 유지 |
| 재접속 | 짧은 단절 후 122ms에 재접속하며 위치 유지. 긴 단절에서는 약 5.50초에 사라졌고, 다시 연결한 뒤 856ms에 같은 공개 ID로 복귀 |
| 음악과 경량 모드 | 기존 쇼케이스 플레이어가 정상 재생. 늦은 입장·경량 모드·3D 복귀·새로고침 후 재참여의 안정화된 재생 위치 차이 138·106·107·100ms |
| HIGH·BALANCED·LOW | 2인 조건에서 세 모드 약 60 FPS. 새로고침과 경량 모드 전환 후 참가자 상태 유지 |

HIGH의 브라우저 뷰포트는 1440×960, 실제 3D 버퍼는 814×523이었다. Chrome은 **60.00 FPS**, 프레임 p95 16.8ms, 286 드로콜·119,964 삼각형이었다. Edge는 **60.00 FPS**, 프레임 p95 16.8ms, 288 드로콜·136,716 삼각형이었다. BALANCED 버퍼는 732×470, LOW 버퍼는 610×392였다. 실제 Preview의 원격 지연과 두 물리 PC 조건은 로컬 동시 세션 결과와 별도로 측정해야 한다. [Chrome](evidence/chrome-venue-two-accounts.png) · [Edge](evidence/edge-venue-two-accounts.png) · [경량 모드](evidence/edge-venue-lite.png)

Vitest 직렬 전체 실행에서 **32개 파일, 183개 테스트**가 통과했다. Next Production Build는 3D 플래그를 사용하는 검수와 기존 화면을 사용하는 회귀 구성에서 모두 통과했다. Git 커밋의 5개 주요 에셋 바이트와 SHA-256을 배포 매니페스트와 대조했다. Preview Realtime 구독 정책은 인메모리 PGlite의 모의 `realtime` 스키마에서 반복 적용, 미승인 수신·송신 차단, 기존 채널 보존을 확인했다. 실제 Supabase WebSocket 호환성 확인은 Preview 설정 단계에 남는다. [빌드 기록](evidence/release-results.json)

기존 인증, 기존 공연장·WebGL 폴백, 쇼케이스, 지속 재생 플레이어의 브라우저 회귀가 통과했다. 예약에서는 다른 계정의 동시 신청과 같은 계정의 중복 신청이 각각 201·409로 처리됐고, 응답 유실 복구, 취소, 권한, 모바일 화면과 서버 재시작 후 예약 보존을 확인했다. 실시간 예약 재생으로 중간 입장·재접속, 두 공연 사이 무음, 다음 공연 시작과 오프라인 DB 감사도 확인했다. 기존 화면에서 3D Preview API는 404였다. [서비스 회귀 결과](evidence/regressions-results.json) · [예약 경합](evidence/reservation-booking-proof.json) · [예약 재생](evidence/scheduled-playback-proof.json)

특수 연출은 별도 격리 Production Build에서 실제 인증 계정 세 개로 검사했다. HTTP에서는 제삼자·파트너의 실행, 동의 전 실행, 연속 입력과 동의 철회 후 실행이 차단됐다. Chrome 두 세션에서 권한을 받은 개발자의 F 입력 이후 같은 서버 이벤트와 상대 아바타의 반응이 양쪽 화면에 표시됐고, 동의 전과 철회 후 F 입력에서 요청이 전송되지 않았다. [서버 검증](evidence/world-easter-http.json) · [브라우저 연출](evidence/world-easter-browser.json) · [실행 기록](evidence/easter-results.json)

## Preview 배포 판정

로컬 사이트 통합과 Production Build는 통과했다. 실제 Vercel 프로젝트의 Git 설정은 현재 접근으로 확인할 수 없었고 Production Branch, 파트너의 Deployment Protection 권한, 독립 Supabase 프로젝트·서명 키와 비공개 채널 핸드셰이크도 실제 환경의 증거가 없다. 현재 통합 브랜치의 Git 자동 배포를 차단해 뒀으므로, 해당 설정과 권한이 확인된 뒤에만 Preview를 진행한다. 운영 브랜치와 데이터의 변경 없이 준비 파일을 로컬에 둔다. [외부 설정 확인 기록](PREVIEW_SETUP_KO.md)

## 재현과 Push 대상

```powershell
npm test -- tests/world-preview.test.ts tests/world-gesture.test.ts tests/studio-motion.test.ts
npm test -- --no-file-parallelism
node docs/release-world-01/run-local-checks.mjs build
node docs/release-world-01/run-local-checks.mjs release
node docs/release-world-01/run-local-checks.mjs regressions
node docs/release-world-01/run-local-checks.mjs easter
```

명령은 복제한 로컬 프로젝트와 새 테스트 DB를 사용한다. 실제 Preview에는 격리 환경과 파트너 권한 확인이 선행한다. 사용자 승인 후 발행할 브랜치는 아래 대상이다. 현재 Vercel Git 자동 배포 규칙에서 해당 브랜치는 중지 상태다.

```powershell
git push -u origin world-multiplayer-preview
```
