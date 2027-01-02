# SUBLEVEL 01 아바타 이동과 춤

2027-01-02 · 로컬 작업본 `codex/launch-prep` · B-03 리그 기준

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
| 3 → 4 → 6 → 7 → 8 → 9 | 한 동작마다 최소 4박씩 보고 골반, 양팔, 점프와 스핀의 강세를 비교한다. |
| 이름표 | 3~9번처럼 팔을 드는 춤에서는 가까운 아바타의 이름표가 최대 36cm 올라간다. 정지하면 돌아오며 다른 관객의 시야 판정은 머리 위치를 따른다. |
| 1~9로 춤 선택 후 걷기 | 이동하면 춤이 멎고 정지하면 다시 시작한다. 0은 수동 춤을 해제한다. |
| 마우스 드래그, 모바일 이동 패드 | 옆에서 발 접지를 보고 패드를 짧게 눌렀을 때 이동이 이어지는지 확인한다. |

## 2027-01-02 · 나머지 여섯 안무의 실측 동작 적용

각 춤의 이름, 단축키와 4박 길이는 유지한다. 전신을 원본과 똑같이 재생하면 동작이 무대 위에서 이동하거나 박자를 벗어날 수 있다. 이를 피하기 위해 카메라 방향과 무관하게 골반 기준으로 정렬한 뒤, 무게 이동과 상체·양팔의 실측값을 기존 춤에 더한다. 발 고정과 도약 높이는 B-03의 발 위치 계산을 따른다.

| 번호 | 원본 프레임 | 변환 표본 | 관찰할 변화 |
| --- | --- | ---: | --- |
| 3 바디 롤 | 55_02 람바다 1230~1486 | 48 | 골반이 먼저 밀리고 가슴과 손목이 늦게 따라간다. |
| 4 락킹 | 14_01 복싱 266~386 | 64 | 팔꿈치와 어깨를 대각선으로 내밀고 잠깐 멈춘 뒤 두 번 짧게 친다. |
| 6 드롭 로우 | 90_30 러시안 댄스 480~714 | 48 | 무릎을 깊이 굽힌 상태에서 두 번 무게를 옮기고 한쪽 어깨부터 올라온다. |
| 7 웨이브 | 05_02 현대무용 334~588 | 48 | 손끝의 파동이 팔꿈치와 가슴을 거쳐 반대 손목으로 넘어간다. |
| 8 점프 | 49_02 연속 점프 118~336 | 64 | 두 번 뛰면서 높이 뻗는 팔을 바꾼다. 템포별 체공 시간에 맞게 캡처 구간을 늘이거나 줄인다. |
| 9 스핀 | 05_11 피루엣 113~302 | 48 + 78 | 준비 동작에서 어깨가 먼저 돌고 한 발을 축으로 회전한 뒤 대각선으로 펼친다. 회전 진행도는 149~226 프레임을 사용한다. |

- [CMU 원본 동작 목록](https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/cmu-mocap-index-text.txt)에서 원본의 설명을 볼 수 있다. 정확한 구간과 정지 타이밍은 `scripts/bake-venue-motion.mjs`의 `accents`와 `turnProgress`가 관리한다.
- 프레임마다 BVH를 해석하지 않는다. 11개 채널을 변환 단계에서 정규화하고 잡음을 줄여 정수로 저장한다. 재생 시 인접한 두 표본을 보간하고 임시 배열 하나를 재사용한다. 점프는 접지 동작을 섞은 뒤 적용한다. 축발을 회전의 중심으로 사용하고 위치 동기화 데이터는 늘리지 않는다.
- `src/venue/world-motion.ts`의 `addDancePhrase`를 일반 아바타와 `world-crowd.ts`의 단순화한 군중이 공유한다. 먼 아바타는 몸의 기울기와 회전·높이만 반영한다. `world-club-pose.ts`가 회전 진행도를 제공한다. 동작 줄이기에서는 추가 캡처와 전신 회전을 생략한다.
- 기존 걷기·조깅 및 1·2·5번 표본과 관절 목록은 이전 커밋과 동일하다. 전체 모션 JSON은 28,992 → 45,411바이트, 로컬 gzip은 12,541 → 19,134바이트다. gzip 증가분은 약 6.4KiB다. 이 값은 모션 데이터만 측정한 것으로 실제 JS 번들 전송량과 다르다.

## 구현과 최적화

- `scripts/bake-venue-motion.mjs`는 원본 BVH의 기준 자세를 건너뛰고 진행 방향, 다리 길이, 바닥 높이를 맞춘다. 세계 좌표 이동을 제거하고 반복 경계를 연결한다. B-03 리그의 보행과 조깅은 골반 위치와 14개 관절의 회전, 춤은 몸통과 팔·발의 목표값을 저장한다. 원본 영상이나 음원은 쓰지 않는다.
- `src/venue/world-motion.ts`는 Three.js 클립을 공유하고 아바타별로 재생 위상과 가중치를 유지한다. 실제 이동 거리에 따라 보폭을 계산한다. 관찰자의 위치 보간에는 속도 평활화를 적용한다. 기존 네트워크 상태인 Idle과 Walk를 유지하고 조깅을 별도의 이벤트로 보내지 않는다.
- `src/venue/world-dance.ts`는 4박 위상에 1번 살사 43%, 2번 문워크 42%, 5번 찰스턴 최대 26%를 섞는다. 5번 마지막 손동작의 강세를 살리기 위해 이때는 캡처 비중을 낮춘다. 나머지 6개는 위 표의 실측 동작을 더한다. 동작 줄이기 모드에서는 추가 댄스 캡처를 끈다.
- `src/venue/world-motor.ts`와 `src/venue/preview-scene.ts`는 걷기 1.94m/s, 조깅 최대 3.6m/s에 가감속과 대각선 속도 제한을 적용한다. 키보드 포커스가 채팅으로 바뀌거나 좌석·시점이 바뀌면 입력을 초기화한다. 터치 패드는 155ms 동안 프레임별로 이동한다.
- 공연장 준비 뒤 Rapier 0.12.0을 비동기로 로드한다. 방마다 고정 충돌체를 한 번 준비하고 자기 아바타의 캡슐에만 이동 시 충돌 질의를 수행한다. 계단·경사·무대 권한과 예약 좌석 판정은 기존 규칙을 계속 사용한다. 로딩 중이거나 실패하면 기존 이동 계산을 사용한다. 방을 닫을 때 물리 월드와 애니메이션 믹서를 해제한다.
- 별도 서버와 유료 서비스, 운영 DB 변경이 없다. 빌드에서 Rapier 지연 로딩 JS는 2,048,712바이트, 로컬 gzip 기준 751,500바이트였다. 모션 데이터는 코드로 가져온다. 실제 전송량은 서버 압축과 캐시에 따라 달라진다.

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
foreach ($id in '07_01','02_03','60_01','90_32','93_03','55_02','14_01','90_30','05_02','49_02','05_11') {
  $group = '0' + $id.Substring(0,2)
  $file = ".data/motion-input/$id.bvh"
  if (-not (Test-Path -LiteralPath $file)) {
    Invoke-WebRequest -Uri "$root/$group/$id.bvh" -OutFile $file
  }
}
node scripts/bake-venue-motion.mjs
git diff --stat -- public/world/b03-motion.json
```

## 검증 명령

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

### 2027-01-02 · 아홉 안무

- 관련 Vitest 13개 파일 124건, 518개 파일 린트·포맷 검사, 타입 검사와 빌드가 통과했다. 처음 변환기를 분리할 때 관절 이름 목록의 참조가 끊겨 기존 보행 변환이 중단됐다. 첫 표본에서 목록을 구하도록 고치고 변환을 재실행해 이전 다섯 클립이 유지되며 재생성 결과가 동일한 것을 확인했다.
- 새 안무는 좌우 반전, 4박 반복, 상체와 팔의 실제 변화량, 동작 줄이기에서 기존 안무 유지, 3개 템포의 착지, 좌우 한 바퀴 회전을 검사했다. 실제 B-03 리그의 지지 발 미끄러짐·발끝 높이와 마이크 위치에 대한 기존 검사도 통과했다.
- 이전 체험 창에 영향을 주지 않기 위해 현재 작업본에서 실행에 필요한 파일만 별도 폴더로 복사하고 단일 워커로 빌드했다. 운영 데이터 없이 로컬 PGlite와 Chrome을 사용했다. 첫 화면 검토에서 높이 든 손과 이름표가 겹쳐 3~9번 안무에 표시 여백을 추가했다. 최종 단일 세션은 1280×720 자동 품질에서 걷기 3.09초간 101프레임(32.7 FPS), 1~9번 춤 선택부터 목표 박자까지의 구간은 스크린샷 저장 시간을 빼고 합계 13.81초간 540프레임(39.1 FPS)이었다. 정지 후 아홉 춤을 바꾸는 동안 이동 질의 누계가 133회에서 늘지 않았다. 이름표가 춤에 따라 올라가고 0으로 해제하면 제자리로 돌아오는 것을 확인했다. 게임과 이전 체험 창이 함께 실행 중이어서 단독 실행 기준의 개선율로 해석하지 않는다.
- 독립된 두 Chrome 세션에서 1~9번 전환과 0번 해제, 연속 입력과 채팅, 이동 후 춤 재개, 모바일 화면 3종을 확인했다. 첫 회 중간 입장 시 박자 차이 최대 239ms였다. 이름표 수정 후 8번을 춘 상태로 관객이 새로고침해 다시 듣기에 참여하는 구간에서 박자 값 누락으로 한 차례 실패했다. 당시 어느 화면의 값이 비었는지는 기록이 없어 원인은 미확정이다. 두 화면이 모두 8번을 재생하고 있는지 먼저 확인하고 측정 도중 누락이 있으면 상태를 남기도록 테스트를 수정했다. 재검사에서는 연속 10쌍이 92·142·102·92·84·142·92·125·41·18ms로 모두 500ms 이내였다. 1박 600ms인 테스트 곡의 두 화면 간 위상 차이이며 재접속 소요 시간이 아니다. 혼잡한 상황에서 반복 검증이 필요하다. WebAssembly를 차단한 별도 검사에서도 대체 이동과 2번 춤을 확인했다. 외부 회선과 실제 휴대전화, 장시간 테스트는 이번 검사에서 제외했다.
- 재현하려면 위 명령 중 `dance --review`로 아홉 자세를 촬영하고 `dance`로 두 계정의 재생을 확인한다. 두 검사 모두 별도 체험 창을 닫은 상태에서 실행하면 자원 경합을 줄일 수 있다.

### 2027-01-01 · 최초 세 안무와 걷기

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
