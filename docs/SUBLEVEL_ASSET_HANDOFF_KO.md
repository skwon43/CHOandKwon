# SUBLEVEL 01 · 파트너 인수인계

그래픽 최적화, 무대 팔로우, 공연 종료 안내, 재공연 알림, 공연자 통계와 첫 방문 가이드가 `main`에 반영됐고 Production 배포가 성공했다. 공유 Supabase에는 0022까지 적용됐다. 아래 내용은 웹 담당자가 실제로 확인한 범위와 파트너가 이어서 작업할 항목이다.

## 바로 확인할 기준

| 항목 | 현재 상태 |
| --- | --- |
| 저장소 | [skwon43/CHOandKwon](https://github.com/skwon43/CHOandKwon) |
| 함께 작업할 기준 | `origin/main`, 웹 수정 커밋 `2509efc` 포함 |
| 운영 공연장 | [FIRST STAGE /venue](https://kc-first-stage.vercel.app/venue) |
| 공유 DB | `first-stage-shared`, 프로젝트 `ycylzlosntrooniqidcc` |
| DB 마이그레이션 | 0022까지 적용, 원장 22개가 저장소와 일치 |
| 로컬 웹 작업본 | `C:\ChoKwon\CHOandKwon`, OneDrive 밖의 로컬 경로 |

이 문서의 웹 검증 기준 커밋은 `2509efc`다. 이후 문서 커밋이 추가되므로 작업 시작 시 원격 main을 다시 확인한다. 로컬 `.env.local`과 DB·업로드 데이터는 Git에 포함되지 않는다. 환경 변수 이름은 [.env.example](../.env.example)을 참고한다.

## 이번에 반영한 변경

| 커밋 | 반영 내용 |
| --- | --- |
| [f06adf7](https://github.com/skwon43/CHOandKwon/commit/f06adf7) | 음악 반응형 무대, 연출 예약, 아바타 외형 저장, 카메라·촬영·복구 및 성능 개선 |
| [878a63e](https://github.com/skwon43/CHOandKwon/commit/878a63e) | 아트 전달 규격과 로컬 검증 인수인계 |
| [dfb903c](https://github.com/skwon43/CHOandKwon/commit/dfb903c) | [PR #21](https://github.com/skwon43/CHOandKwon/pull/21)로 위 변경을 main에 병합 |
| [bc4d6ba](https://github.com/skwon43/CHOandKwon/commit/bc4d6ba) | 공연 대기 중 수동 댄스, 0번 정지, 숫자 패드 입력과 상태 동기화 수정 |

그래픽은 어두운 공연장과 무대 집중 조명, 음악 반응형 LED·조명, 바닥으로 퍼지는 안개를 사용한다. 카메라 시점 5개, 거리 기반 음향, HUD 숨김, PNG와 12초 무음 촬영을 제공한다. 마이크에는 피크 완화와 계측을 추가했다.

외형은 Settings → My look에서 선택하고 로그인 계정에 저장한다. 기존 브라우저의 외형은 서버 기록이 없을 때 이전한다. 기본 그래픽 품질은 Auto이며 사운드체크는 Balanced다. WebGL 컨텍스트 손실 후 Low로 한 번 재시도하고 다시 실패하면 경량 모드를 유지한다.

### 그래픽과 관객 재방문 흐름

- [2509efc](https://github.com/skwon43/CHOandKwon/commit/2509efc)에서 무대 구도·조명·안개, 관객 디테일, 렌더링 해상도 자동 조절, 로컬 사운드체크를 갱신했다. `meshoptimizer`가 런타임 의존성이므로 잠금 파일과 함께 설치한다.
- 실제 계정 기반 확인은 `/venue`에서 진행한다. 첫 방문 가이드는 Controls에서 다시 열 수 있다. 관객은 재생 중과 종료 직후 팔로우할 수 있고 공연자는 무대 카드의 관객·반응·신규 팔로우 수를 눌러 집계 기준을 확인할 수 있다.
- [검증한 Production 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/DUVDsoEYdzBZxBZYo6ypGK4UbDUi)에서 두 계정으로 자체 WAV의 32초 구간을 두 차례 공연했다. [실측과 미검증 항목](../ROADMAP.md#관객-재방문-기능-production-검증)을 참고한다.
- [로컬 재현 방법](../README.md#공연-종료-카드-알림-통계-가이드-로컬-확인)과 [출시 계획](LAUNCH_PLAN_KO.md)을 함께 확인한다. 로컬 자동화 테스트는 운영 DB에서 실행하지 않는다.

### 댄스 동작과 수정 이유

기존에는 숫자로 춤을 선택해도 음악 신호가 없으면 움직이지 않았다. 현재는 공연 대기 중과 청취 허용 전에도 직접 선택한 춤을 표시한다.

| 입력 | 동작 |
| --- | --- |
| 1 | Nod |
| 2 | Rock |
| 3 | Roll |
| 4 | Pump |
| 5 | Club |
| 0 | 춤 정지 |
| WASD | 이동, 멈춘 뒤 선택한 춤 재개 |

숫자 패드도 지원한다. 채팅 입력 중에는 숫자를 춤 조작으로 처리하지 않는다. 설정 패널의 댄스 버튼도 같은 명령을 사용한다. 걷기·좌석·제스처 동작을 우선한다.

직접 선택한 춤은 음악 신호가 있으면 곡의 박자를 따르고, 신호가 없으면 공유 시각 기준 100 BPM으로 움직인다. 선택값이 없는 관객은 기존 음악 반응형 자동 동작을 유지한다. `pose.dance`는 미지정이면 자동, 0이면 정지, 1~5이면 선택한 춤이다. 서버도 이 범위를 검증한다. 동작 줄이기를 켜면 자동 댄스와 다른 사람의 춤을 생략하고 직접 선택한 자신의 춤을 표시한다. 원거리 관객은 군중 렌더링으로 단순화한다.

## Supabase와 Production 검증 결과

[0022_venue_avatar_styles.sql](../src/db/migrations/0022_venue_avatar_styles.sql)은 first-stage-shared에 적용했다. 테이블의 계정 외래 키와 삭제 전파, 외형 값 범위, UTC 타임스탬프, RLS 활성화 및 anon·authenticated의 직접 CRUD 권한 차단을 확인했다. DB에서 저장·수정·조회와 잘못된 값 거부를 확인한 뒤 테스트 트랜잭션을 롤백했다.

`npm run release:check:supabase`에서 원장 22개, 예상 테이블 34개의 RLS, 직접 클라이언트 접근 제한과 비공개 tracks·artwork 버킷 검사가 통과했다. 기존 공유 DB에 0022를 다시 적용할 필요는 없다. 새 DB는 저장소의 전체 마이그레이션을 적용한다.

- [기능 병합 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/G1kWADfwCwF3eZHsDKpWkaoynzds)에서 Source `dfb903c`, Production·Current·Ready와 운영 도메인 연결을 확인했다.
- [댄스 수정 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/2zttJGnj72ecUvsjPUzQuZSzRKs7)는 Source `bc4d6ba`의 Vercel 성공 상태를 확인했다.
- 실제 운영 Chrome Test2에서 새로 입장한 3D 화면, Connected, My look의 계정 저장 표시를 확인했다. 댄스 배포 후 공연 대기 중 4·5번 전환과 0번 정지도 직접 확인했다.
- 운영 마이크 송수신과 별도 기기 간 음질·지연은 이번 댄스 수정에서 재검증하지 않았다.

이후 배포에서도 Source SHA와 운영 도메인을 함께 대조한다. `npm run db:migrate:supabase`는 모든 미적용 파일을 실행하므로 대상 DB와 보류 목록을 먼저 확인한다.

## 실행과 재현

작업 중인 Blender 파일을 먼저 보존하고 `git fetch origin`으로 최신 main을 확인한다. 새 작업 브랜치는 최신 `origin/main`에서 시작한다. 예전 `codex/release-sec-01` 브랜치와의 차이만으로 최신 상태를 판단하지 않는다.

Node.js 24 환경에서 `npm ci` 후 `npm run soundcheck`를 실행한다. [로컬 사운드체크](http://127.0.0.1:4490/tools/soundcheck/)는 계정과 DB 없이 모의 관객과 테스트 음원을 사용한다. Play demo와 LIVE DESK에서 조명·안개·의상·시점·촬영을 비교한다.

실제 계정과 공동 동작 검사는 [README의 격리 실행 절차](../README.md#sublevel-01-로컬-사운드체크와-3d-검증)를 따른다. 새 로컬 DB와 별도 파일 저장 경로를 만들고 0022까지 적용한 서버에 `WORLD_LOCAL_PREVIEW=1`을 설정한다. `.env.local`의 공유 DB 설정이 테스트 서버에 유입되지 않는지 확인한다.

다음 명령은 테스트 터미널에서 실행한다. 예시 포트는 서버 주소에 맞춘다. 브라우저 테스트는 각자의 새 격리 서버에서 실행하고 테스트 계정을 생성한다.

```powershell
npm test
npm run typecheck
npm run build

$env:KC_SHOWCASE_TEST_ORIGIN="http://127.0.0.1:4217"
node tests/venue-dance.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN

# 별도의 격리 서버에서 공연 중 회귀 검사
$env:KC_CHECK_STAGE_MUSIC="1"
node tests/first-performance.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```

댄스 수정에서 Vitest 56파일 343건, TypeScript, Next.js 빌드와 변경 코드·테스트 9파일 Biome 검사가 통과했다. Chrome 159.0.8154.113 두 세션에서 음악 없는 1~5와 정지의 상대방 전달, 채팅 12345 입력, 숫자 패드 5, 걷기와 춤 재개를 확인했다. 숫자 패드 첫 검사는 실패했으며 물리 키 코드 인식을 추가한 뒤 통과했다.

first-performance.browser.mjs에서는 가입·음원 업로드·첫 공연·관객 재생·팔로우 유지, 무대 연출과 외형 동기화, 공연 중 춤 전달이 통과했다. 이번 문서 수정 자체에는 코드 변경이 없으므로 기존 검증 결과를 기록한다.

## Blender 작업 범위와 연동 규칙

- 첫 전달물은 기존 B-03와 같은 리그의 스킨 메시 GLB 한 벌이다. 이후 체형, 얼굴, 헤어, 의상, 신발, 액세서리와 모션을 추가한다. 별도 파일명으로 전달하고 재질·본 이름 변경표, 클립 이름, 기준 키와 발 위치를 함께 기록한다.
- 현재 스튜디오 로더는 신장 1.75m, 발바닥 높이 0m에 각각 ±0.025m 오차를 허용한다. 다른 키와 굽 높이는 로더, 카메라, 좌석 동작을 함께 조정한다. Idle과 Walk 클립을 유지한다.
- 현재 코드 댄스가 사용하는 본은 pelvis, spine_02, head 및 좌우 upperarm, lowerarm, thigh, calf, foot이다. 좌우 접미사는 _l과 _r이다. 기존 바인드 포즈와 축을 유지한다.
- 모자와 머리카락은 head에 연결하고 의상과 피부를 분리한다. 피부 재질 B03_Skin_WarmBrown과 헤어의 Dark Curl and Temple Fade 명칭, 색상 기준을 바꾸면 매핑표도 전달한다. 새 피부 텍스처에 기존 색 배율을 적용할 때 결과를 확인한다.
- 현재 외형 선택은 의상 12개, 피부색 8개, 헤어 4개, 머리색 6개, 얼굴 비율 4개다. 한 모델의 재질과 비율을 바꾸는 구조이므로 새 파츠 연동 시 기존 선택값과 원거리 표현, 머리 관통, 좌석 자세를 확인한다.
- 새 춤 클립은 기존 1 Nod, 2 Rock, 3 Roll, 4 Pump, 5 Club에 대응하는 방향으로 전달한다. 기본 BPM, 루프 시작·종료 프레임과 발 고정 구간을 적는다.
- 공연장의 출입구·계단·무대·좌석·충돌체와 조명 마커 좌표를 유지한다. 구조물과 발광 면을 구분하고 바닥에 특정 공연 색상의 고정 반사를 굽지 않는다.

[아트 매니페스트](../public/world/art-03/manifest.json)의 기존 /world/b03.glb와 /world/underground_club_art_03.glb를 비교 기준으로 사용한다. 모델을 교체하면 매니페스트 경로·바이트 수·체크섬과 로더 검증을 함께 갱신한다.

[optimized-crowd.ts](world-02-a/studio/optimized-crowd.ts)는 웹 앱이 직접 불러오는 코드다. 의상과 피부를 구분하는 `tintGroup`을 보존한다. 관련 코드는 world-crowd.ts, world-appearance.ts, world-outfits.ts, world-dance.ts에 있다. 무대 조명·LED·안개·시점·음량·선택값 저장과 동기화는 웹에서 관리한다.

GLB는 사운드체크에서 먼저 확인한 뒤 실제 /venue의 두 계정으로 외형, 걷기·춤·착석, 무대와 관객 동선 및 마이크를 검증하고 연결한다.

## 남은 검증과 다음 작업

1. 파트너의 첫 아바타 GLB를 받아 리그·재질·발 위치·착석·5종 춤과 원거리 표현을 확인한다.
2. 다른 기기와 다른 인터넷 회선에서 마이크 지연·음질·재접속을 측정한다.
3. 실제 모바일 기기와 장시간 접속, 실제 사용자가 모인 동시 공연을 확인한다.
4. 아트 교체 후 성능과 촬영, 그래픽 복구를 같은 조건으로 다시 비교한다.

앞선 로컬 24명 렌더링 표본은 High 24.6, Balanced 48.0, Low 60.0 FPS였다. 22계정 API 시험과 모의 관객 렌더링은 따로 진행했으며 실제 22명 동시 음성 수신 성능은 측정하지 않았다. 노트북 GPU 드라이버 갱신 후 짧은 WebGL 점검은 통과했지만 장시간 안정성의 근거로 사용하지 않는다.

`public/red-shift.webp`는 `2509efc`에서 추가했으며 운영 도메인에서 내려받은 파일과 로컬 원본의 SHA-256이 일치했다.

[실측과 한계](../ROADMAP.md) · [기술 결정](../DECISIONS.md) · [운영 점검 기록](release-01/OPERATIONS_READINESS_KO.md)


## B-03 아바타 연동 · 배포 전 로컬 변경 2026-12-27

- 작업 기준은 `08de2cb`이다. 이 항목은 웹 작업본의 변경이며 기존 배포 기록은 그대로 유지한다. GLB나 Blender 원본은 수정하지 않았다.
- `head`의 중립 방향, `pelvis`, `spine_02`, `spine_03`, 좌우의 `thigh`, `calf`, `foot`, `ball`, `upperarm`, `lowerarm`, `hand`, 오른손 손가락 뼈 이름과 축을 유지한다. 리그를 교체하면 스핀 도중 마이크가 입을 따르는지, 점프 착지와 드롭 자세에서 신발이 바닥을 뚫지 않는지 먼저 본다.
- 회귀 검사는 `tests/world-club-motion.test.ts`와 [그래픽 검증 가이드](GRAPHICS_01_07_KO.md)를 참고한다. 공연장 우측 댄스 도구에서 8 → 9 → 0 → Auto 순으로 확인할 수 있다.
