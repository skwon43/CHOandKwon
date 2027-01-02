# KC / FIRST STAGE

## 2027-01-02 · SUBLEVEL 01 댄스 9종

걷기와 달리기에 이어 1~9번 춤 모두에 모션캡처를 적용했다. 로컬에서 새 빌드를 준비한 뒤 아래 체험 명령을 사용한다. 각 동작을 4박 이상 확인하고 0으로 해제한다. [원본 구간과 검증 방법](docs/VENUE_MOTION_KO.md)

## 2027-01-01 · SUBLEVEL 01 모션캡처와 이동

운영 키가 없는 작업본에서 `npm run build` 후 `node scripts/verify-venue-local.mjs dance --interactive`를 실행하면 Chrome에 로컬 임시 계정으로 입장한다. WASD로 걷고 Shift를 누른 채 이동하면 달린다. 1~9로 춤을 바꾸고 0으로 해제한다. [동작·검증·재실행 안내](docs/VENUE_MOTION_KO.md)

## 2027-01-01 · 비밀번호 재설정 검사

[0028](src/db/migrations/0028_revoke_outstanding_reset_links.sql)은 로컬 검증을 마쳤다. 운영 DB 반영은 별도 승인 대상이다. 운영 환경 변수가 없는 작업본에서 `npm run build` 후 `node scripts/verify-venue-local.mjs account`를 실행하면 Chrome과 임시 메일함으로 링크 두 개와 세션 종료를 확인한다. `node scripts/verify-venue-local.mjs auth`는 발송 설정이 없을 때의 로그인과 복귀를 Chrome·Edge에서 검사한다. 두 명령은 임시 로컬 DB를 각각 준비한다. [실측 및 한계](REPORT.md)

## 2026-12-30 · 첫 베타 공연 01~10 · Production

[기능별 사용법·검증·운영 전 확인](docs/OPENING_NIGHT_KO.md)에서 이번 변경을 확인한다. 기존 운영 키나 `.env.local`을 복사하지 않은 별도 로컬 작업본에 Node 24와 Chrome·Edge를 준비한다.

```powershell
npm ci
npm run db:migrate
npm run dev
```

- [스튜디오](http://127.0.0.1:3000/tracks)에서 4단계 진행률과 비공개 마이크 검사를 확인한다. 공연 결과가 있으면 PNG와 10초 무음 영상을 내려받을 수 있다.
- [프로필](http://127.0.0.1:3000/profile)에서 0027이 적용된 로컬 DB에 장르·대표곡·외부 계정을 저장한다. [청취](http://127.0.0.1:3000/listen)에서는 공개 일정과 이 기기의 알림을 확인한다.
- 추가 환경 변수는 없다. 3D·다중 계정 공연 검증은 개발 서버를 종료한 뒤 `npm run build`와 아래 연결된 보고서의 격리 명령으로 실행한다. 운영 Supabase에는 0027을 적용했다. 배포 점검은 연결 대상을 확인한 작업본에서 `npm run release:check:supabase`로 실행한다.

## 초대 공연 준비 · 2026-12-30 로컬 변경

- 홈의 **Play my first set**을 누르면 로그인 후 스튜디오의 준비 안내가 열린다. 트랙 미리 듣기에서 비공개 리허설을 시작하고 보컬 효과를 조절한 뒤 **Save on this device**로 저장한다. **Reset & forget**으로 지운다. 마이크는 공연장에서 직접 켜야 한다.
- 관객은 **My mix → Auto mix → Tune auto mix**에서 음성 감지와 반주가 돌아오는 시간을 고른다. 기기 자체 음량만 지원하는 환경에서는 자동 조절이 제한된다. 공연장 설정의 화면 유지 옵션은 지원 기기에서만 보이고 기본값은 꺼짐이다.
- `/support`에 권리·계정 문의 경로가 있다. 실제 연락을 받으려면 공개 문의 전용 `KC_SUPPORT_EMAIL`이 필요하다. 운영자 화면에서 설정 여부와 주간 활동을 확인한다.
- [변경점, 검증 및 첫 초대 공연 진행표](docs/INVITE_READINESS_KO.md) · Docker가 없는 경우에도 `node scripts/rehearse-backup-restore.mjs --embedded`로 테스트 전용 DB와 파일을 복원할 수 있다.

## 라이브 공연에서 내 소리 조절하기

- 관객은 재생 후 `/venue` 오른쪽의 **My mix**를 연다. `/listen`에서는 로그인하지 않아도 재생 버튼 아래에서 조절할 수 있다.
- **Auto mix**가 기본값이다. 공연자가 말하거나 노래하는 것으로 감지되면 반주를 35%까지 낮춘다. 보컬은 100%로 유지한다. 짧은 숨 고르기를 지나 조용해지면 마이크가 켜져 있어도 반주가 100%로 돌아온다. 보컬을 더 선명하게 듣고 싶으면 **Vocal focus**로 반주를 18%까지 낮추거나 **Voice only**로 반주만 끈다. **Track only**는 목소리만 끈다.
- 라이브 보컬이 연결된 상태에서 **Ⅱ**는 반주만 일시정지한다. **▶**로 현재 공연 위치에 복귀한다. **Voice only**를 선택한 경우에는 반주가 무음으로 계속 재생되므로 **Auto mix**를 누르면 음악이 다시 들린다. 전체 음소거는 보컬과 반주를 함께 끈다. **■**는 청취를 끝낸다.
- 수동 설정은 이번 공연과 내 브라우저에만 적용된다. 자동으로 되돌리려면 **Auto mix**를 누른다. 채널별 음량을 지원하지 않는 환경에서는 켜기·끄기를 사용한다.
- 공연자가 송출을 시작하면 마이크 버튼에 연결 수가 표시된다. 마이크 패널에서 **Voice connections** 수를 확인할 수 있다. 0이면 아직 연결된 상대가 없으며, 연결된 브라우저도 소리를 꺼 둘 수 있다.
- 운영 환경 변수가 없는 로컬 전용 사본에서 `npm run build` 후 `node scripts/verify-venue-local.mjs voice --mix`를 실행하면 가상 입력으로 확인할 수 있다. Chrome과 Edge를 사용한다. [자동 덕킹 재현 방법](docs/VENUE_UI_01_07_KO.md#관객용-자동-덕킹)에는 Windows 오프라인 합성 대사로 음성·무음 전환을 검사하는 명령이 있다.

### 관객 입장과 음성 연결을 따로 확인하는 방법

운영 환경 변수가 없는 로컬 사본에서 `npm run build`를 먼저 실행한다. 아래 명령은 각각 임시 로컬 DB와 Chrome 가상 마이크, Edge 관객을 이용한다. 시간 비교 시 한 번에 하나씩 실행한다.

- `node scripts/verify-venue-local.mjs voice --startup-only --meter`로 마이크가 켜진 공연에 입장한다. `venueReadyMs`는 입장 화면 준비까지, `venueToVoiceMs`는 입장부터 첫 음성 감지까지의 시간이다. 테스트 계정 준비는 제외한다.
- `node scripts/verify-venue-local.mjs voice --startup-only --meter --music-first`로 반주를 먼저 재생한 뒤 마이크를 켠다. `Music-only entry`에서 `peers`와 `scans`가 모두 0인지, `Receiver startup`에서 첫 연결 1개로 음성이 수신되는지 검사한다. `lateMicMs`는 공연자의 마이크 시작 조작부터 관객 음성 감지까지다. 이 경우 `micMs`에는 마이크를 켜기 전 대기 시간도 포함된다.
- `node scripts/verify-venue-local.mjs voice --mix --meter --late-entry`는 마이크 송출 후 31초 기다려 시작 신호가 만료된 상태로 입장한다. 관객 재접속 10회와 공연자 수동 재시작까지 검사한다.
- `node scripts/verify-venue-local.mjs voice --stage --startup-only --meter`는 3D 공연장에서 마이크 사전 점검 후 입력 선택 목록과 송출을 검사한다.

### 입장 지연과 연결 신호 유실 재현

로컬 전용 환경에서 빌드 후 아래 명령을 순서대로 실행한다. 외부 TURN이나 실제 마이크는 필요 없다. 브라우저와 서버를 같은 컴퓨터에서 실행하므로 다른 앱의 CPU 부하와 실행 순서를 함께 기록한다.

```powershell
node scripts/verify-venue-local.mjs voice --startup-only --meter --timing
node scripts/verify-venue-local.mjs voice --startup-only --meter --render --timing
node scripts/verify-venue-local.mjs voice --startup-only --meter --drop-offer --timing --drop-start
node scripts/verify-venue-local.mjs voice --mix --meter --late-entry --drop-rejoin --timing --drop-start
node scripts/verify-venue-local.mjs voice --render --settled --meter --drop-rejoin --timing
node scripts/verify-venue-local.mjs voice --stage --drop-rejoin --drop-start --meter --timing
node scripts/verify-venue-local.mjs voice --stage --drop-rejoin --drop-start --meter --timing --low --settled
node scripts/verify-venue-local.mjs voice --stage --drop-rejoin --drop-start --meter --timing --low --settled --no-local-metrics
```

- `--render`는 공연자 쪽에서 3D를 사용한다. 첫 명령과 같은 순서로 관객이 들어온다. `--render --settled`는 공연장 화면을 30프레임 넘게 그린 뒤 공연자가 듣기를 시작한다. 입장 직후 결과와 나눠 기록한다. `--stage`는 별도의 사전 점검과 춤 동작을 포함한다. `--render` 또는 `--stage`에 `--low`를 추가하면 공연자 화면의 설정에서 낮은 품질을 선택하고 렌더러에 반영됐는지 확인한 뒤 시작한다.
- Windows에서 `--background-browser`를 추가하면 자동화용 브라우저를 여는 프로세스의 우선순위를 낮춘다. 서버와 이미 실행 중인 앱의 설정은 바꾸지 않는다. 부하 비교 시 같은 우선순위 조건을 사용한다.
- `--no-local-metrics`는 이 로컬 음성 검사에서만 공연 통계 집계와 그에 따른 통계 저장을 생략한다. 일반 실행과 비교하기 위한 선택 항목이며 계정 생성과 파일 등록에 따른 저장은 유지한다. 통계가 켜진 기본 검사의 통과로 간주할 수 없다.
- `--timing`은 로컬 서버에만 시간 측정기를 붙인다. `voice-timing listen`이 관객 조작의 기준 시각이다. GET과 POST는 응답 종료 시각, 소요 시간, 상태 순이다. `lag`는 서버 타이머 지연, `snapshot`은 로컬 DB 내보내기와 압축의 합이다. 단위는 ms이며 HTTP 처리 전 대기와 브라우저 내부 작업은 별도다.
- `--drop-start`는 공연자가 마이크를 처음 켰을 때 시작 신호만 누락시키고 동일 신호를 한 번 재전송하는지 확인한다. `--drop-offer`는 첫 제안 전송을 한 번 차단한다. 재시도까지 1.5초 미만, 같은 제안 두 번, 응답 한 번을 확인한다. `--drop-rejoin`은 첫 네 회차에 각각 복귀 요청 유실, 같은 요청의 중복 접수, 연결 제안 유실, 응답 유실을 재현한다. 중복 요청에 같은 접수 번호가 돌아오는지 확인한다. 중단 후 새 음성 스트림 수신, 음악 및 음성 5초 이내 복귀, 재생 위치 차이 500ms 이하를 검사한다.

## 2026-12-28 출시 준비 01~04

[변경 내용과 검증 기록](docs/LAUNCH_01_04_KO.md)에서 계정·임시 운영 권한, 마이크 진단, 동시 접속 비용, 모바일 동작을 확인한다. 이번 코드는 **0024와 0025가 적용된 DB**를 사용한다. 2026-12-28 운영 DB에 두 마이그레이션을 적용하고 [Production](https://kc-first-stage.vercel.app)에 배포했다. 복구 메일 설정과 서로 다른 실기기·회선에서의 마이크 리허설은 남아 있다. 실제 외부 TURN 중계 측정 결과는 [연결 검증 기록](docs/VOICE_NETWORK_KO.md)에 정리했다.

- 로컬 전용 사본은 외부 DB·Storage 값과 `.env.local`이 없는 상태로 준비한다. `npm ci`, `npm run db:migrate`, `npm run dev` 순서로 시작한다. 브라우저 검증은 개발 서버와 분리한 사본에서 `npm run build` 후 `node scripts/verify-venue-local.mjs account`로 실행한다. 시나리오마다 빈 로컬 DB와 임의 포트를 만들며 외부 메일은 발송하지 않는다.
- 이메일 확인은 서버 환경 변수 `RESEND_API_KEY`, `KC_RESET_EMAIL_FROM`, `KC_VERIFY_EMAIL=1`이 모두 있을 때 프로필에서 사용한다. 마지막 옵션이 없으면 전자의 두 값은 비밀번호 복구에만 쓰인다.
- [마이크 외부 연결 설정과 검증](docs/VOICE_NETWORK_KO.md) · STUN은 `WEBRTC_STUN_URLS=stun:stun.cloudflare.com:3478`로 설정한다. TURN은 무료 전용 Turnix 프로젝트의 `TURNIX_API_TOKEN` 또는 별도 coturn의 `WEBRTC_TURN_URLS`, `WEBRTC_TURN_SECRET`으로 설정한다. 중계 키 없이도 직접 연결을 시도한다. 서버용 비밀값을 소스와 브라우저에 넣지 않는다. [.env.example](.env.example)

신진·독립 아티스트가 첫 관객을 만나는 공동 청취 및 공연 프로젝트다. 홈페이지는 현재 공연과 대기열, 새로 등록된 공개 음악, 아티스트를 보여준다. `Discover music`으로 음악을 탐색하고 `Enter the venue`로 공동 공연장에 들어갈 수 있다. 하단의 `Try shared listening`은 공동 청취 데모를 연다.

**SUBLEVEL 01 파트너 안내** · [인수인계 및 Blender 규격](docs/SUBLEVEL_ASSET_HANDOFF_KO.md) · [검증 내역](ROADMAP.md)

이 브랜치의 3D 공연장은 `0022_venue_avatar_styles.sql`이 필요하다. DB 적용 전 자동 배포에 주의한다. 그래픽만 확인하려면 `npm ci` 후 `npm run soundcheck`를 실행한다.

## 현재 상태

**현재 `main`에는 음악·아티스트 탐색, 보관함, Studio, 이미지, 전역 플레이어, 일정·무료 예약, 3D 공동 공연장과 인증 채팅이 통합돼 있다. Stage Credits 경제 구현은 별도 승인 전까지 보류한다.**

2026-12-06에 `.env.local`이 가리키는 Supabase에 `0001`~`0020`이 모두 적용됐음을 체크섬 원장으로 확인했다. 소셜·신고용 `0018`·`0019`를 적용했고, `0020`으로 마이그레이션 원장의 RLS와 브라우저 역할 접근 차단을 추가했다. `tracks`·`artwork` 버킷의 비공개 여부, 크기와 MIME 제한도 자동 점검을 통과했다. Vercel 환경별 DB가 같은 프로젝트인지 여부는 배포마다 별도로 대조한다.

MEDIA-01에서는 Profile에서 사진과 배너, Studio의 각 곡에서 커버를 선택해 크롭·등록·교체·삭제할 수 있다. 입력은 JPG·PNG·WebP, 10MiB, 24메가픽셀까지다. 등록 시 사용 권한을 확인한다. 개발 서버에서 `0011`이 적용되면 로컬 이미지 저장 기본 위치는 `.data/tracks/artwork`이며 `KC_MEDIA_STORAGE_DIR`로 변경할 수 있다.

Supabase 모드에서는 `SUPABASE_MEDIA_BUCKET`으로 별도의 비공개 이미지 버킷을 지정한다. 격리 환경의 버킷 초기화 명령은 `npm run storage:setup:media`다. 서버는 승인된 정규화 이미지에만 공개 경로를 제공한다. MEDIA-01 브라우저 검증은 `KC_MEDIA_TEST_ORIGIN`과 `KC_MEDIA_TEST_ID`를 신규 격리 DB의 검증용 값으로 지정한 뒤 `npm run test:media -- http://127.0.0.1:3001`로 실행한다.

PLAYER-01에서는 하단 플레이어에서 공동 청취를 시작한 뒤 서비스 화면과 공연장을 이동할 수 있다. 공연장 퇴장은 아바타와 송출을 정리한다. 공동 청취를 끄려면 플레이어에서 End listening을 선택한다. Studio에서는 전환을 확인한 뒤 소유자 미리 듣기를 재생하고 Return to live로 현재 공연에 돌아간다. 새로고침하면 Join listening을 다시 선택한다.

프로젝트를 처음 보는 사람이나 개발 에이전트는 [REPORT.md](REPORT.md)에서 제품 목표, 구현 범위와 검증 결과를 확인한다. 작업을 시작할 때는 [AGENTS.md](AGENTS.md)를 읽고 [ROADMAP.md](ROADMAP.md)에서 승인 범위와 다음 완료 기준을 확인한다.

## 로컬 실행

Node.js 24 LTS와 npm을 권장한다. 지원 Node.js 범위는 `package.json`에 명시되어 있다. 명령은 이 저장소 루트에서 실행한다. Windows PowerShell에서 실행 정책이 `npm.ps1`을 차단하면 아래 명령의 `npm` 대신 `npm.cmd`를 사용한다.

```sh
npm ci
npm run db:migrate
npm run dev
```

Phase 03 인증을 사용하기 전에 `.env.example`을 `.env.local`로 복사하고 `BETTER_AUTH_SECRET`을 32바이트 이상의 임의 값으로 바꾼다. 아래 명령으로 값을 생성할 수 있으며 출력값 자체는 Git에 넣지 않는다.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

`BETTER_AUTH_URL`은 실제 로컬 주소와 포트를 사용한다. 기본값은 `http://127.0.0.1:3000`이다. `npm run dev`와 `npm start`는 시작 전에 마이그레이션을 자동 실행한다. 데이터는 기본적으로 Git에서 제외된 `.data/kc-postgres.tar.gz`에 저장된다.

음원 파일은 기본적으로 `.data/tracks`에 저장된다. 다른 로컬 경로를 사용할 때만 `KC_TRACK_STORAGE_DIR`을 설정한다. 이 경로와 데이터베이스 스냅샷은 Git에 포함하지 않는다.

공용 Supabase + Vercel 배포에는 다음 환경 변수가 필요하다.

- `DATABASE_URL`: Vercel용 Supabase Transaction Pooler 연결 문자열
- `SUPABASE_DB_CA_CERT_BASE64`: Supabase Database settings의 SSL Configuration에서 내려받은 CA 인증서를 Base64로 인코딩한 값. TLS 인증서 검증에 사용한다.
- `BETTER_AUTH_SECRET`: 배포 환경 전용 고유 시크릿
- `BETTER_AUTH_URL`: 실제 프로덕션 도메인의 전체 HTTPS 주소
- `SUPABASE_URL`: Supabase 프로젝트 URL
- `SUPABASE_PUBLISHABLE_KEY`: 브라우저 직접 업로드와 Realtime에 쓰는 공개 키
- `SUPABASE_SECRET_KEY`: 서버 전용 Secret key. 기존 프로젝트는 `SUPABASE_SERVICE_ROLE_KEY`를 사용할 수 있다.
- `SUPABASE_TRACK_BUCKET`: 비공개 버킷 이름. 기본값은 `tracks`
- `SUPABASE_MEDIA_BUCKET`: 비공개 아트워크 버킷 이름. 기본값은 `artwork`
- `WEBRTC_STUN_URLS`: 선택 항목. 쉼표로 구분한 `stun:` 또는 `stuns:` URL. 로컬 검증에는 필요 없으며 TURN 자격 증명은 지원하지 않는다.

DB 주소와 Secret key는 서버 전용이며 Git이나 브라우저 코드에 넣지 않는다. Supabase Storage 설정 스크립트는 비공개 버킷, MP3/WAV 형식과 50MB 크기 제한을 설정한다. DB 마이그레이션과 버킷 설정은 배포 전에 로컬에서 실행한다. 두 스크립트는 `.env.local`을 자동으로 읽는다.

배포 후에는 `kc_migrations`의 최신 파일, 실제 테이블과 RLS를 확인한 다음 인증 계정 두 개로 공연장 접속, 채팅 왕복·재접속과 공동 음악을 확인한다. Git SHA가 다른 Preview를 Production으로 승격하지 말고 Vercel Deployment의 Source SHA가 배포하려는 `main`과 일치하는지 먼저 대조한다.

Supabase Dashboard의 **Database → Settings → SSL Configuration**에서 CA 인증서를 내려받아 PowerShell에서 Base64로 인코딩하는 방식을 권장한다. 결과를 `.env.local`과 Vercel의 Preview/Production에 `SUPABASE_DB_CA_CERT_BASE64`로 등록한다. 인증서 자체는 비밀 키가 아니지만 연결 대상 확인을 위한 신뢰 정보이므로 해당 프로젝트의 인증서만 사용한다. 값이 없으면 운영체제의 신뢰 저장소로 검증하고, 값을 제공했는데 올바르지 않으면 안전하지 않게 우회하지 않고 오류를 반환한다.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\prod-ca-2021.crt"))
npm run db:migrate:supabase
npm run storage:setup:supabase
npm run storage:setup:media
npm run release:check:supabase
```

공연 직전에는 연결 대상을 확인하고 `npm run release:check:supabase -- --opening`으로 무대 운영 권한, 신고 교대 공백·미처리 건수와 공개 채팅 정리 지연까지 점검할 수 있다. 미처리 건수는 인계용 정보다. 담당자 권한과 실제 대기 여부는 모두 확인한다. [신고 처리와 교대 절차](docs/world-social-03/MODERATION_KO.md)

`release:check:supabase`는 데이터를 변경하지 않고 로컬 SQL 파일과 `kc_migrations` 체크섬, 예상 테이블과 RLS, `anon`·`authenticated`의 서버 전용 테이블 직접 권한, 두 Storage 버킷 설정을 검사한다. 실패하면 배포를 진행하지 말고 먼저 출력된 누락 마이그레이션이나 설정 차이를 해결한다. 비밀값과 연결 문자열은 출력하지 않는다.

로컬과 Supabase 마이그레이션은 적용된 SHA-256을 새로 쓰지 않는다. SQL 원문이 일치하거나 UTF-8 파일의 전체 줄바꿈이 LF와 CRLF 사이에서만 바뀐 경우 재실행할 수 있다. Supabase는 전용 연결에서 마이그레이션마다 SQL과 체크섬 등록을 같은 트랜잭션으로 처리한다.

Vercel에는 `DATABASE_URL`, `BETTER_AUTH_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, Secret key와 버킷 이름을 Production 및 Preview에 등록한다. `BETTER_AUTH_URL`은 Production에 실제 도메인으로만 설정한다. Preview가 같은 Supabase 프로젝트를 사용하면 Preview 테스트 데이터도 같은 DB와 Storage에 저장된다.

Supabase 모드에서 브라우저는 서명된 업로드 주소로 파일을 직접 올리고, 서버가 실제 형식·크기·길이를 확인한 후 트랙으로 등록한다. 소유자 미리 듣기는 짧게 만료되는 서명 주소를 사용한다. 오디오 데모의 시작 시각은 DB에 저장하고, 공연장 접속 정보는 Supabase Realtime으로 전달한다. 로컬 PGlite 계정과 업로드 파일은 Supabase로 자동 이전되지 않는다.

브라우저에서 [로컬 랜딩](http://127.0.0.1:3000)을 연다. 3000번 포트가 점유되어 있으면 `.env.local`의 URL과 실행 포트를 함께 바꾸고 `npm run dev -- --port 3001`처럼 실행한다. 외부 계정이나 유료 서비스는 필요하지 않다.

## 계정과 프로필

1. 랜딩의 `Sign in` 또는 [`/auth`](http://127.0.0.1:3000/auth)에서 계정을 만든다. 이메일, 10~128자 비밀번호, 표시 이름은 필수이며 아티스트 이름과 소개는 선택 사항이다.
2. [`/profile`](http://127.0.0.1:3000/profile)에서 표시 이름, 아티스트 이름, 소개, 활동 지역, 시간대와 선호 언어를 수정한다. 표시 이름은 중복될 수 있고 공개 UUID가 계정을 구분한다.
3. 로그인한 상태로 `/venue`에 들어가면 다른 참가자에게 공개 표시 이름이 보인다. 이메일과 내부 사용자 ID는 전달되지 않는다. 로그아웃해도 비로그인 게스트로 공동 청취와 공연장 이용을 계속할 수 있다.

## 음원 업로드와 트랙 관리

1. 로그인 후 [`/tracks`](http://127.0.0.1:3000/tracks)를 연다.
2. 제목, 선택 설명, Human-made·AI-assisted·AI-generated 분류, MP3 또는 WAV 파일과 권리 보유 확인을 제출한다.
3. 서버는 확장자·선언 MIME과 실제 MP3 프레임 또는 RIFF/WAVE 청크, 50MB 크기 제한과 10분 길이 제한을 확인한다.
4. 목록에서 메타데이터와 향후 쇼케이스 사용 가능 상태를 수정하거나 파일을 삭제한다. 같은 파일의 중복 등록은 현재 허용한다.

트랙은 계정 소유자만 목록·수정·삭제할 수 있다. 활성 트랙의 공개 API는 제목, 설명, 길이, 콘텐츠 유형과 공개 아티스트 정보만 반환하며 이메일, 내부 사용자 ID, 저장 경로와 원본 파일명은 제외한다. 사용자는 권리 확인된 활성 트랙을 커뮤니티 쇼케이스 대기열에 등록할 수 있다. 진행 중이거나 예정된 공연이 끝난 뒤에는 같은 아티스트도 다시 신청할 수 있다.

각 트랙의 `Preview track` 버튼은 로그인한 소유자에게만 원본을 전달한다. `/api/tracks/[publicId]/audio`는 브라우저 탐색을 위한 Range 요청을 지원하고 다른 계정에는 파일 존재 여부를 숨긴다. 쇼케이스 신청에 성공하면 `/venue`로 이동한다. 첫 곡은 즉시 시작하고 뒤의 공연은 앞 곡의 실제 서버 검증 길이 뒤에 배정된다. 진행 중이거나 예정된 트랙만 비활성화·삭제를 막고 완료 뒤에는 다시 관리할 수 있다. 다른 참가자는 현재 곡과 순서를 보고 같은 서버 시각으로 청취하며, 곡 파일은 공연이 실제 진행 중일 때만 공개된다. Stage Credits 차감·예약과 미래 날짜의 쇼케이스 개설은 이 단계에 포함하지 않는다.

## 음악과 아티스트 탐색

- [`/discover`](http://127.0.0.1:3000/discover)에서 로그인 없이 곡명 또는 아티스트명으로 검색한다. 활성 상태이고 권리 확인을 마친 곡만 목록에 표시한다.
- [`/discover/artists`](http://127.0.0.1:3000/discover/artists)에서 아티스트를 찾고 공개 프로필 ID로 열린 상세 화면에서 소개와 공개 음악을 확인한다. 아티스트명을 설정한 계정과 공개 음악을 등록한 계정이 탐색 대상이다.
- 현재 공연과 다음 공연은 기존 쇼케이스의 서버 순서를 표시한다. 진행 중인 공연의 입장 링크는 `/venue`로 연결된다. 탐색 화면에는 곡 파일과 소유자 미리 듣기 링크를 제공하지 않는다.
- 공개 JSON 조회는 `/api/discovery/tracks`, `/api/discovery/artists`, `/api/discovery/artists/[publicId]`에서 제공한다. `q`는 최대 100자, `page`는 1~100이다. 페이지당 최대 20건을 반환한다.

## 팔로우와 개인 보관함

- 로그인한 뒤 공개 탐색 또는 아티스트 상세에서 아티스트를 팔로우하거나 곡을 저장한다. 비로그인 상태의 로그인 링크는 인증 성공 후 같은 탐색 경로와 검색 조건으로 돌아온다.
- [`/library`](http://127.0.0.1:3000/library)에서 본인의 팔로우·저장 목록과 팔로우한 아티스트의 현재·다음 공연을 확인한다. 공연장 입장과 재생에는 기존 쇼케이스 상태와 재생 권한을 사용한다.
- 비활성화하거나 권리를 철회한 곡은 보관함에서 숨긴다. 다시 공개하면 저장 상태가 돌아오며, 곡을 영구 삭제하면 저장 관계도 정리된다. 저장된 곡에도 기존 소유자 미리 듣기 권한을 적용한다.
- 인증 API `/api/engagement/follows`와 `/api/engagement/saved-tracks`에서 `GET`으로 본인의 목록을 읽는다. 각 경로에 `/{publicId}`를 붙이면 `GET`으로 상태를 확인하고 `PUT`·`DELETE`로 등록·해제한다. 요청 사용자는 서버 세션에서 확인한다.

## 공동 청취 데모

1. 두 브라우저에서 같은 로컬 서버의 [`/audio-poc`](http://127.0.0.1:3000/audio-poc) 페이지를 연다.
2. 첫 번째 브라우저에서 `Join listening`을 누르고 잠시 후 두 번째 브라우저에서도 참여한다. 곡명, 재생 위치, 연결 상태를 비교한다.
3. 연결 복구를 확인하려면 한 브라우저의 개발자 도구 Network 탭에서 Offline을 적용했다가 해제한다. `Reconnecting` 상태에서 일시 정지한 브라우저가 다시 `Connected`로 표시되며 현재 구간을 재생한다.

`Basement Signal`은 이 데모를 위해 합성한 48초 PCM WAV다. `node scripts/generate-audio-poc.mjs`로 같은 파일을 다시 만들 수 있다.

## 가상 공연장

1. 독립된 두 브라우저에서 같은 로컬 서버의 [`/venue`](http://127.0.0.1:3000/venue)를 연다. 참가자 목록과 발밑 원으로 자신의 아바타를 찾는다.
2. 한 브라우저에서 이동 버튼을 누르거나, 버튼에 포커스를 두고 방향키 또는 WASD로 움직인다. 두 화면에서 아바타 위치를 비교한다.
3. 쇼케이스에 등록된 현재 공연에서 두 브라우저가 `Join listening`을 누르면 같은 곡과 위치로 청취한다. 대기열은 `/tracks`에서 등록하며, 신청 성공 시 공연장으로 이동한다. 한 곡이 끝나면 다음 곡으로 자동 전환된다. `Use lightweight mode`에서도 청취와 참가자 목록을 확인할 수 있다.
4. 현재 공연자의 브라우저에서 `Start microphone`을 누르고 권한을 허용한다. 관객 브라우저의 별도 라이브 음성 플레이어에 마이크가 연결되며, 관객의 박수·하트·불꽃 반응은 공연자 화면에도 표시된다. 피드백 방지를 위해 헤드폰을 사용한다.
5. `Leave venue`로 나가거나, 개발자 도구의 Offline을 켰다가 해제해 다른 브라우저의 참가자 표시를 확인한다.

마이크는 녹음 트랙과 분리된 단방향 WebRTC PoC다. `localhost` 또는 HTTPS에서만 브라우저 권한을 정상적으로 사용할 수 있다. 기본 구성에는 TURN 서버가 없으므로 서로 다른 NAT의 인터넷 사용자 연결은 보장하지 않으며, Supabase Realtime Broadcast 신호도 권위 있는 인증 채널로 취급하지 않는다. 관객 음성, 녹음과 음성 신고·차단은 아직 구현하지 않았다.

공연자는 **Live vocal controls**에서 입력 장치와 Natural·Warm·Bright·Speech 프리셋을 선택하고 게인, 로우컷, 음색, 컴프레서와 리버브를 조절할 수 있다. 입력 장치와 에코 제거·노이즈 억제·자동 게인은 마이크를 다시 시작할 때 적용되고 나머지 효과는 라이브 중 변경된다. GarageBand나 다른 DAW의 Auto-Tune을 사용하려면 DAW의 가상 오디오 출력을 입력 장치로 선택한다. 내장 음정 보정은 아직 제공하지 않는다. [보컬 체인 범위](docs/live-vocal-controls-01/REPORT_KO.md)

## 검사

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

`npm run format`은 소스와 설정 파일의 포맷을 정리한다. `npm run test:watch`는 테스트를 변경할 때 다시 실행한다. 단위 테스트는 랜딩 문구, 서버 시간 기준, 반복·일회성 재생 경계, WAV 길이, 공연장 접속 상태와 프로필 입력 검증을 확인한다.

브라우저 실측에는 설치된 Chrome과 Edge가 필요하다. `npm run build` 후 첫 터미널에서 `npm start -- --port 3001`, 두 번째 터미널에서 `npm run test:audio-poc -- http://127.0.0.1:3001`을 실행한다. 정상 재생·중간 입장·재접속의 측정 방법과 기록은 [ROADMAP.md](ROADMAP.md)에 있다.

공연장 검증과 `/venue` 공동 청취 검증은 각각 비어 있는 격리 DB에서 실행한다. 두 검사 모두 실제 테스트용 계정·음원·공연을 만들므로 아래 쇼케이스 격리 절차를 사용한다. `/audio-poc` 데모 경로의 검사는 공연 등록 없이 실행할 수 있다.

PLAYER-01 회귀도 새 격리 DB에서 실행한다. 서버를 연 뒤 두 번째 터미널에서 `KC_PLAYER_TEST_ORIGIN`에 검증용 로컬 주소를 설정하고 `npm run test:player -- http://127.0.0.1:3001`을 실행한다. `KC_PLAYER_SCREENSHOT_DIR`을 설정하면 데스크톱·모바일 PNG와 재생 연속성 측정 JSON도 저장한다.

인증 검증은 비어 있는 테스트용 데이터베이스와 프로덕션 서버를 실행한 뒤 다음 명령을 사용한다. 두 계정 가입, 잘못된 로그인, 권한 분리, 공개 응답, 로그아웃, 공연장 신원 전환과 390px 화면을 검사한다.

```powershell
$env:KC_AUTH_TEST_ID="restart-proof"
npm run test:auth -- http://127.0.0.1:3001
```

`npm run test:auth-persistence -- http://127.0.0.1:3001 restart-proof`는 동일한 `KC_DATABASE_FILE`로 서버를 재시작한 뒤 위 테스트가 만든 기존 계정과 프로필을 확인한다. `npm run test:auth-expiry -- http://127.0.0.1:3001`은 가입 후 보호 경로에서 정상 응답, 만료 뒤 `401` 및 로그인 화면 이동을 검증한다. 별도 서버와 테스트 명령에 같은 `KC_SESSION_EXPIRES_IN`을 지정한다. 로컬 DB 스냅샷 저장 때문에 가입 직후 세션이 만료되는 환경에서는 8초를 사용할 수 있다. 만료 변수는 테스트 전용이며 서비스 기본값은 604800초다.

Phase 04 검증은 비어 있는 테스트 데이터베이스와 저장 경로를 지정한 서버에서 실행한다.

```powershell
$env:KC_TRACK_TEST_ID="phase04-local"
npm run test:tracks -- http://127.0.0.1:3001
```

서버를 같은 `KC_DATABASE_FILE`과 `KC_TRACK_STORAGE_DIR`로 재시작한 뒤 출력된 테스트 이메일과 제목을 사용해 `npm run test:tracks-persistence -- http://127.0.0.1:3001 <email> "<title>"`을 실행한다. 테스트는 WAV·MP3 정상 등록, 위조 형식, 과대 파일, 초과 길이, 권리 누락, 중복 정책, 소유권·출처 검증, 공개 응답 분리, 새로고침과 390px 화면을 확인한다.

쇼케이스 브라우저 검증은 비어 있는 임시 DB와 저장 경로에서 실행한다. `.env.local`의 원격 자격 증명이 섞이지 않도록 PowerShell의 빈 환경 변수를 그대로 넘기는 대신 Node `--env-file`을 사용한다. 아래 설정은 테스트용 로컬 자격 증명만 담으며 저장소에 추가하지 않는다. 첫 터미널에서 다음을 실행한다.

```powershell
$testRoot = Join-Path $env:TEMP "kc-phase04-showcase-$([Guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Force -Path $testRoot | Out-Null
$envFile = Join-Path $testRoot "isolation.env"
@"
DATABASE_URL=
POSTGRES_URL=
SUPABASE_DATABASE_URL=
SUPABASE_DB_CA_CERT_BASE64=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_ANON_KEY=
NODE_ENV=production
BETTER_AUTH_SECRET=local-only-showcase-test-secret-change-before-deploy
BETTER_AUTH_URL=http://127.0.0.1:3001
KC_DATABASE_FILE=$testRoot\showcase-db.tar.gz
KC_TRACK_STORAGE_DIR=$testRoot\tracks
"@ | Set-Content -Path $envFile -Encoding Ascii
'DATABASE_URL','POSTGRES_URL','SUPABASE_DATABASE_URL','SUPABASE_DB_CA_CERT_BASE64','SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY','NODE_ENV','BETTER_AUTH_SECRET','BETTER_AUTH_URL','KC_DATABASE_FILE','KC_TRACK_STORAGE_DIR' | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }
node --env-file="$envFile" scripts/migrate-database.mjs
node --env-file="$envFile" node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3001
```

서버를 실행한 채 두 번째 터미널에서 테스트를 실행한다. 계정 둘이 각자 WAV를 등록하고, 공연 순서·겹침 방지·권한 경계·청취 중 자동 곡 전환, 가상 마이크 연결과 관객 반응 전달을 확인한다.

```powershell
$env:KC_SHOWCASE_TEST_ID="phase04-showcase-local"
npm run test:showcase -- http://127.0.0.1:3001
```

공연장 검사는 대기열이 빈 화면과 실제 음원으로 시작한 활성 공연을 확인한다. `/venue` 공동 청취 검사는 활성 공연을 만들고 기존 재생 위치·중간 입장·재접속 기준을 적용한다. 위 격리 설정으로 원격 자격 증명을 비우고, 검사마다 새 임시 DB·저장 경로로 서버를 시작한다. 테스트 프로세스에서 실제 루프백 서버의 출처를 명시한 뒤 아래 둘 중 하나를 실행한다.

```powershell
$env:KC_SHOWCASE_TEST_ORIGIN="http://127.0.0.1:3001"
npm run test:venue -- http://127.0.0.1:3001
# 새 격리 DB와 저장 경로로 서버를 재시작한 뒤 실행한다.
npm run test:audio-poc -- http://127.0.0.1:3001 /venue
```

쇼케이스에는 `0008_phase04_showcase.sql`과 `0009_phase04_showcase_lifecycle.sql`, 개인 보관함에는 `0010_service02_artist_engagement.sql`이 필요하다. 로컬에서는 시작 시 마이그레이션을 적용한다. Supabase 적용은 배포 환경 승인 후 진행한다.

SERVICE-01 브라우저 검사는 위와 같은 방법으로 원격 자격 증명을 비운 신규 임시 DB와 저장 경로를 사용한다. 설치된 Chrome에서 합성 음원을 등록하고 공개 탐색, 권한, 공연장 연결과 390px 화면을 확인한다. 필요하면 `KC_DISCOVERY_SCREENSHOT_DIR`에 캡처 경로를 지정한다.

```powershell
$env:KC_DISCOVERY_TEST_ORIGIN="http://127.0.0.1:3001"
npm run test:discovery -- http://127.0.0.1:3001
```

SERVICE-02 브라우저 검사도 원격 자격 증명을 비운 신규 임시 DB와 저장 경로를 사용한다. 재시작 검사까지 동일한 테스트 ID, DB 스냅샷과 저장 경로를 사용한다. 필요하면 `KC_LIBRARY_SCREENSHOT_DIR`에 캡처 경로를 지정한다.

```powershell
$env:KC_LIBRARY_TEST_ORIGIN="http://127.0.0.1:3001"
$env:KC_LIBRARY_TEST_ID=[Guid]::NewGuid().ToString('N')
npm run test:library -- http://127.0.0.1:3001
# 같은 테스트용 환경으로 서버를 재시작한 뒤 실행한다.
npm run test:library -- http://127.0.0.1:3001 --persist
```

UI-01 홈페이지 검사도 원격 자격 증명을 비운 신규 임시 DB와 저장 경로를 사용한다. 비어 있는 상태를 먼저 검사하고 합성 음원을 통해 활성 공연, 다음 공연, 공개 목록을 확인한다. 필요하면 `KC_HOME_SCREENSHOT_DIR`로 활성 화면을 캡처할 경로를 지정한다.

```powershell
$env:KC_HOME_TEST_ORIGIN="http://127.0.0.1:3001"
$env:KC_SHOWCASE_TEST_ORIGIN="http://127.0.0.1:3001"
npm run test:home -- http://127.0.0.1:3001
```

## 프로젝트 문서

| 문서 | 내용 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 첨부 원문의 영어 Master Guideline |
| [PRODUCT.md](PRODUCT.md) | 목적, 핵심 경험, MVP 범위와 지표 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 로컬 구현과 후속 시스템 경계 |
| [ROADMAP.md](ROADMAP.md) | 단계별 작업, 완료 기준과 검증 기록 |
| [DECISIONS.md](DECISIONS.md) | 적용한 선택, 잠정 수치와 미정 사양 |
| [DESIGN.md](DESIGN.md) | 시각 방향, 랜딩과 공연장 원칙 |
| [REPORT.md](REPORT.md) | Phase 00~04 개발 보고 요약과 인수인계 |
| [Virtual_Concert_Platform.md](Virtual_Concert_Platform.md) | 저장소의 초기 기획 및 플랫폼 탐색 기록. 현재 제품 범위는 [PRODUCT.md](PRODUCT.md) 기준 |

## SUBLEVEL 01 로컬 사운드체크와 3D 검증

프로젝트 루트에서 `npm run soundcheck`를 실행하고 [로컬 사운드체크](http://127.0.0.1:4490/tools/soundcheck/)에서 왼쪽 아래 재생 버튼을 누른다. 실제 공연장 렌더러에 모의 관객과 로컬 음악을 연결한다. 브라우저에서 선택한 파일은 업로드되지 않는다.

- 고화질 측정은 [High 사운드체크](http://127.0.0.1:4490/tools/soundcheck/?quality=high&stats=1)를 사용한다. 넓은 화면 오른쪽 위의 HIGH 옆 숫자는 실제 3D 내부 배율이다. 재생 후 10초가 지나면 최근 약 10초에 렌더링한 프레임 수를 경과 시간으로 나눈 10S AVG가 표시된다. 같은 구간을 비교하려면 같은 창 크기와 관객 수로 Replay intro를 누른 뒤 같은 시점에서 읽는다. 탐색, 일시 정지, 창 숨김, 화질 변경 시 집계를 다시 시작한다.
- WASD 또는 방향키로 걷고 드래그로 시점을 바꾼다. 터치 화면에서는 Walk를 누르고 방향 패드를 쓴다. Stage view로 무대 정면에 돌아간다.
- 숫자 1~5로 춤을 고르고 0으로 멈춘다. H로 조작부를 숨기고 H 또는 Esc로 복원한다.
- Live desk에서 Cinema, Portrait, Free, 조명, 안개, Replay intro, Outro를 확인한다. 자유 카메라는 WASD와 R·Q를 사용한다.
- Save PNG와 12s silent는 현재 렌더링 해상도로 공연장만 저장한다. 고해상도로 찍으려면 품질을 High로 바꾼다. 녹화에는 음원과 마이크가 포함되지 않는다.

실제 계정, 마이크와 연출 예약 검사는 위의 격리 서버 설정을 사용한다. 각 시나리오마다 새 임시 DB와 별도 저장 경로를 만든다. 빌드 후 서버에 `WORLD_LOCAL_PREVIEW=1`을 설정하고 `scripts/migrate-database.mjs`로 0022까지 적용한 뒤 서버를 실행한다. 실제 Supabase가 설정된 개발 서버에서는 실행하지 않는다. 다음은 테스트 터미널에서 사용하는 명령이다.

```powershell
$env:KC_SHOWCASE_TEST_ORIGIN="http://127.0.0.1:3001"
$env:KC_CHECK_STAGE_MUSIC="1"
$env:KC_CHECK_VENUE_MIC="0"
node tests/first-performance.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
# 각각 새 격리 서버에서 독립 실행
$env:KC_CHECK_VENUE_MIC="1"
node tests/first-performance.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
node tests/world-extras.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
node tests/world-load.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```

첫 검사는 공연자와 관객의 동기화, 두 번째는 Chrome 가상 마이크, 세 번째는 모바일 크기·파일 내용·그래픽 복구, 네 번째는 22개 API 계정을 확인한다. 기존 `test:player`는 별도 서버에서 `WORLD_LOCAL_PREVIEW=0`으로 실행한다. 세부 실측과 한계는 [ROADMAP.md](ROADMAP.md)에 있다.

## 공연 종료 카드, 알림, 통계, 가이드 로컬 확인

위의 격리 서버 절차를 따라 외부 DB와 스토리지 연결 변수를 비운다. 시나리오마다 새 `KC_DATABASE_FILE`과 `KC_TRACK_STORAGE_DIR`을 쓰고 `WORLD_LOCAL_PREVIEW=1`로 실행한다. 테스트가 가입·업로드·공연 등록을 하므로 공유 Supabase에 연결된 서버에서 실행하지 않는다.

```powershell
$env:KC_SHOWCASE_TEST_ORIGIN="http://127.0.0.1:3001"
node tests/world-journey.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```

Chrome의 공연자와 관객 세션에서 프로젝트 WAV의 앞 25초를 두 차례 재생한다. 첫 공연 후에는 실제 공개 일정의 빈 상태를 보고, 두 번째 종료 시에는 다음 예약이 있는 경우를 검증하기 위해 관객의 공개 일정 응답만 모의한다. 단위 테스트는 `npm test -- tests/world-stage-program.test.ts`로 실행한다. 기존 첫 공연 테스트는 다른 새 격리 DB로 실행한다.

직접 확인하려면 `/venue`에 입장해 첫 가이드를 완료하고 Controls에서 다시 열어 본다. 관객은 공연 중이나 종료 직후 무대 카드에서 팔로우할 수 있다. 공연자는 무대 카드의 숫자를 펼쳐 통계 기준을 확인할 수 있다. 다음 공연은 이전에 팔로우한 계정으로 로그인한 탭에서 확인한다.


## 초대 베타 기능 01~09

비회원 청취는 `/listen`, 공연 일정과 이미지 내보내기는 `/showcases`, 공연자 대기실과 단체 댄스는 `/venue`, 종료된 공연 결과는 `/tracks`, 무대 운영자 통계는 `/showcases/manage`에서 확인한다.

집계는 기본적으로 꺼져 있다. 로컬에서 `npm ci`, `npm run db:migrate`로 0023까지 적용하고 서버 설정 `KC_SHOW_METRICS=1`을 지정한다. 실제 운영 DB 연결이 없는 격리 사본을 사용한다. [검증 절차와 기능별 안내](docs/BETA_01_09_KO.md)를 참고한다.

## SUBLEVEL 01 공연장 UI 미리보기

로컬 테스트용 사본에서 `npm run build` 후 `node scripts/verify-venue-local.mjs rehearsal`을 실행한다. 테스트용 Chrome 창에서 **Join listening**을 누르면 개인 리허설을 시작할 수 있다. 창을 닫으면 해당 서버가 종료된다. 공연 중 상단에서 공연자 콘솔과 몰입 모드를 열고, Esc로 메뉴에 복귀한다. [조작법 및 자동 검증](docs/VENUE_UI_01_07_KO.md)

## 출시 준비 01–10

[기능별 동작, 검증 명령과 운영 전환 순서](docs/LAUNCH_01_10_KO.md)를 참고한다. 로컬 SMTP·외부 마이크 송출 없이 격리한 환경에서 테스트한다. `WORLD_AUDIENCE_LIMIT`은 선택적인 3D 관객 입장 상한, `KC_SUPPORT_EMAIL`은 공개 문의처다. `KC_REACTION_TIMELINE=1`은 0026 적용을 확인한 뒤 `KC_SHOW_METRICS=1`과 함께 사용한다.
