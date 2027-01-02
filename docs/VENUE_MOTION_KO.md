# SUBLEVEL 01 아바타 이동과 춤

2027-01-01 · 로컬 작업본 `codex/launch-prep` · B-03 리그 기준

## 바로 체험하기

운영 키와 `.env.local`이 없는 이 작업본에서 Node.js 24와 Chrome을 사용한다. 처음 설치할 때 `npm ci`를 실행한다. 이미 빌드했다면 마지막 명령만 실행한다.

```powershell
Set-Location C:\ChoKwon\first-stage-launch
npm run build
node scripts/verify-venue-local.mjs dance --interactive
```

실행할 때마다 127.0.0.1의 빈 포트와 `.data/service-03-c/dance-*` 아래 별도 PGlite DB를 사용한다. 임시 계정으로 가입해 Chrome에 로그인한 뒤 3D 공연장을 연다. 로컬 테스트에는 마이크나 공개 공연이 필요 없다. 창을 닫으면 이 명령이 띄운 서버도 종료된다. 임시 DB는 로컬에 남으며 Git에 포함되지 않는다.

| 조작 | 확인할 동작 |
| --- | --- |
| 바닥 클릭 후 WASD 또는 방향키 | 몸이 돌아가며 걷고 손을 떼면 감속한다. |
| 이동 중 Shift 누르기와 놓기 | 보폭과 팔 동작이 달라진다. 달리다가 걸을 때 발의 주기가 이어진다. |
| 벽을 비스듬히 향해 걷기 | 벽을 따라 이동한다. 정면에서 멈추면 제자리 걷기도 멎는다. |
| 1 → 2 → 5 | 골반과 어깨의 리듬, 발을 미끄러뜨리는 동작, 무릎과 손의 강세를 비교한다. |
| 1~9로 춤 선택 후 걷기 | 이동하면 춤이 멎고 정지하면 다시 시작한다. 0은 수동 춤을 해제한다. |
| 마우스 드래그, 모바일 이동 패드 | 옆에서 발 접지를 보고 패드를 짧게 눌렀을 때 이동이 이어지는지 확인한다. |

## 구현과 최적화

- `scripts/bake-venue-motion.mjs`는 원본 BVH의 기준 자세를 건너뛰고 진행 방향, 다리 길이, 바닥 높이를 맞춘다. 세계 좌표 이동을 제거하고 반복 경계를 연결한다. B-03 리그의 보행과 조깅은 골반 위치와 14개 관절의 회전, 춤은 몸통과 팔·발의 목표값을 저장한다. 원본 영상이나 음원은 쓰지 않는다.
- `src/venue/world-motion.ts`는 Three.js 클립을 공유하고 아바타별로 재생 위상과 가중치를 유지한다. 실제 이동 거리에 따라 보폭을 계산한다. 관찰자의 위치 보간에는 속도 평활화를 적용한다. 기존 네트워크 상태인 Idle과 Walk를 유지하고 조깅을 별도의 이벤트로 보내지 않는다.
- `src/venue/world-dance.ts`는 4박 위상에 1번 살사 43%, 2번 문워크 42%, 5번 찰스턴 최대 26%를 섞는다. 5번 마지막 손동작의 강세를 살리기 위해 이때는 캡처 비중을 낮춘다. 3·4·6·7·8·9번의 안무와 관객 단체 동작은 유지한다. 동작 줄이기 모드에서는 추가 댄스 캡처를 끈다.
- `src/venue/world-motor.ts`와 `src/venue/preview-scene.ts`는 걷기 1.94m/s, 조깅 최대 3.6m/s에 가감속과 대각선 속도 제한을 적용한다. 키보드 포커스가 채팅으로 바뀌거나 좌석·시점이 바뀌면 입력을 초기화한다. 터치 패드는 155ms 동안 프레임별로 이동한다.
- 공연장 준비 뒤 Rapier 0.12.0을 비동기로 로드한다. 방마다 고정 충돌체를 한 번 준비하고 자기 아바타의 캡슐에만 이동 시 충돌 질의를 수행한다. 계단·경사·무대 권한과 예약 좌석 판정은 기존 규칙을 계속 사용한다. 로딩 중이거나 실패하면 기존 이동 계산을 사용한다. 방을 닫을 때 물리 월드와 애니메이션 믹서를 해제한다.
- 별도 서버와 유료 서비스, 운영 DB 변경이 없다. 빌드에서 Rapier 지연 로딩 JS는 2,048,712바이트, 로컬 gzip 기준 751,500바이트였다. 모션 데이터 28,992바이트는 코드로 가져온다. 실제 전송량은 서버 압축과 캐시에 따라 달라진다.

## 출처와 다시 변환하는 방법

[CMU Graphics Lab](https://mocap.cs.cmu.edu/)의 모션 데이터와 [Bruce Hahne의 BVH 변환 안내](https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/READMEFIRST.txt)를 참고했다. NSF EIA-0196217 지원 자료이며 원본 데이터 자체를 재판매하지 않는다. 출처와 Apache 2.0 고지는 [LICENSES.txt](../public/world/LICENSES.txt)와 [rapier-LICENSE.txt](../public/world/rapier-LICENSE.txt)에 남겼다. [Rapier 캐릭터 컨트롤러](https://rapier.rs/docs/user_guides/javascript/character_controller/)를 사용한다.

| 원본 | 용도 | 시작 프레임 | 구간 길이 | 저장 표본 |
| --- | --- | ---: | ---: | ---: |
| 07_01 | 걷기 | 22 | 126 | 32 |
| 02_03 | 달리기 | 16 | 95 | 28 |
| 60_01 | 살사 | 149 | 256 | 56 |
| 90_32 | 문워크 | 345 | 240 | 56 |
| 93_03 | 찰스턴 | 64 | 289 | 64 |

평소에는 저장된 `public/world/b03-motion.json`을 그대로 사용한다. 리그나 원본 구간을 바꿀 때만 아래 단계를 실행한다. 이미 저장한 원본은 덮어쓰지 않는다.

```powershell
$ref = '09a07f54f3bbb58797325f009282d0b2048a2871'
$root = "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/$ref/data"
New-Item -ItemType Directory -Force -Path .data/motion-input
foreach ($id in '07_01','02_03','60_01','90_32','93_03') {
  $group = '0' + $id.Substring(0,2)
  $file = ".data/motion-input/$id.bvh"
  if (-not (Test-Path -LiteralPath $file)) {
    Invoke-WebRequest -Uri "$root/$group/$id.bvh" -OutFile $file
  }
}
node scripts/bake-venue-motion.mjs
git diff --stat -- public/world/b03-motion.json
```

## 검증 기록

Windows, Node.js 24.14.0, Next.js 16.4.6, Chrome 159.0.8154.113. 브라우저마다 독립된 임시 로그인 세션을 사용했다. 아래 명령은 이 작업본 루트에서 각각 실행한다.

```powershell
.\node_modules\.bin\vitest.cmd run --maxWorkers=1 tests/world-club-motion.test.ts tests/world-dance.test.ts tests/venue-startup.test.ts tests/world-seat-animation.test.ts tests/world-seat-render.test.ts tests/world-seats.test.ts tests/touch-motion.test.ts tests/world-preview.test.ts tests/world-production.test.ts tests/studio-motion.test.ts tests/venue-motion.test.ts tests/world-room.test.ts tests/dance-circle.test.ts tests/world-render-quality.test.ts --silent=false
npm run lint
npm run format:check
npm run typecheck
npm run build
node scripts/verify-venue-local.mjs dance
node scripts/verify-venue-local.mjs dance --without-wasm
node scripts/verify-venue-local.mjs dance --review
```

- 관련 Vitest 13개 파일 110건 통과. 실제 B-03에 대기·보행·조깅 전환을 포함해 60Hz로 480프레임을 적용했다. 발가락 관절 최저점은 바닥 아래 2.61mm로 허용치 5mm 이내였고 왼쪽 발목의 프레임 사이 최대 이동은 83.71mm였다. 신발 전체 메시의 관통을 측정한 값은 아니다.
- 얇은 벽 통과 방지와 비스듬한 벽 접촉, 역할별 무대 진입, 경사와 높은 단차, 30·60·144Hz 대각선 속도와 감속, 좌석·초기화, 캡처 반복과 좌우 대칭을 검사했다. 모션 데이터를 다시 생성해 SHA-256이 같은 것을 확인했다. 린트와 포맷 검사 518개 파일, 타입 검사, 프로덕션용 로컬 빌드가 통과했다.
- 두 세션 검사 2회 통과. 실제 Rapier 초기화, 걷기·Shift 조깅과 상대 보행, 정지, 춤 1~9와 0, 연속 2→4→6→7, 채팅과 숫자패드, 걸었다가 춤 재개, 390×844·844×390·360×740 터치 화면을 확인했다. 두 번째 검사의 보행·조깅 시점 표시는 각각 29·26 FPS였다.
- 중간 입장한 관객과 기존 사용자 사이에 8번 동작의 박자 차이를 회차당 10번 측정했다. 1박 600ms로 환산한 최댓값은 첫 회 129ms, 둘째 회 26ms였다. 검사 기준은 500ms다. 이는 화면 동작의 박자 비교이며 마이크 지연 측정이 아니다.
- `--without-wasm`은 Chrome에서 WebAssembly를 사용할 수 없게 한 뒤 대체 이동과 2번 춤을 확인했다. `--review`는 1280×720, 자동 품질의 한 세션에서 전진 중 3.264초간 109프레임, 평균 33.4 FPS였다. 감속 완료 후 1·2·5번 춤을 바꾸는 동안 캡슐 질의 누계가 136회에서 늘지 않았다. 걷기·달리기·세 가지 춤 화면은 실행마다 `.data/motion-review-*`에 남는다.
- 첫 접지 검사에서 2번의 발 높이와 5번의 마지막 손 뻗기 크기가 부족했다. 2번 위상과 5번 강세 구간 비율을 조정하고 `tests/world-club-motion.test.ts`를 포함한 검사를 다시 통과했다. 같은 오류가 의심되면 위 Vitest 명령과 `--review`로 확인한다.

## 한계와 다음 검증

같은 PC에서 게임이 함께 실행된 짧은 측정이다. 전후 FPS 개선율이나 60 FPS 지속을 입증하지 않는다. 실제 모바일 기기와 외부 회선, 장시간 밀집 관객은 별도 확인이 필요하다. 멀리 있는 군중의 단순 표현과 기존 저사양 모드는 유지했다. 다음 단계는 실제 기기에서 신발 접지와 옆모습을 확인하고 많은 관객이 동시에 춤출 때 프레임 시간을 측정하는 것이다. 운영 반영이나 Supabase 변경은 수행하지 않았다.

## 파일별 안내

- 의존성 및 저작권은 `package.json`, `package-lock.json`, `public/world/LICENSES.txt`, `public/world/rapier-LICENSE.txt`에 기록했다.
- 변환기와 모션은 `scripts/bake-venue-motion.mjs`, `public/world/b03-motion.json`, `src/venue/world-motion.ts`, `src/venue/world-dance.ts`에서 관리한다.
- 이동과 조작 안내는 `src/venue/world-motor.ts`, `src/venue/preview-scene.ts`, `src/app/venue/world-journey-copy.ts`에서 관리한다.
- 검사는 `tests/venue-motion.test.ts`와 `tests/venue-dance.browser.mjs`에 추가했다. 루트의 README, ROADMAP, DECISIONS, REPORT에서 이 문서로 연결한다.
